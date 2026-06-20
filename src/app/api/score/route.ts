import { NextRequest, NextResponse } from "next/server";

// We use Groq's whisper-large-v3 for transcription-based phonetic scoring.
// Strategy: transcribe the learner's attempt, strip diacritics from both the
// transcription and the target word, then compute normalised Levenshtein
// similarity.  "Wrong word" → very different string → low phonetic score.
// Same word, wrong tone → strings match → high phonetic score (tone is handled
// by the DSP intonation score separately).
//
// Groq is used because:
// - Whisper large-v3 is available on their free tier
// - Sub-second response (no cold-start problem)
// - Supports Yoruba (yo), Igbo (ig), Hausa (ha) via Whisper's multilingual model

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/audio/transcriptions";
const GROQ_MODEL = "whisper-large-v3";
const TIMEOUT_MS = 20_000;

export async function POST(req: NextRequest) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { phoneticScore: null, reason: "GROQ_API_KEY not configured" }
    );
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form data." }, { status: 400 });
  }

  const attEntry = form.get("attempt");
  const targetWord = form.get("targetWord");
  const languageCode = form.get("languageCode");

  if (!(attEntry instanceof Blob) || typeof targetWord !== "string") {
    return NextResponse.json(
      { error: "Expected 'attempt' blob and 'targetWord' string." },
      { status: 400 }
    );
  }

  const transcription = await transcribe(
    attEntry,
    typeof languageCode === "string" ? languageCode : undefined,
    apiKey
  );

  if (transcription === null) {
    return NextResponse.json({ phoneticScore: null, reason: "transcription_failed" });
  }

  const normalizedTarget = normalizeText(targetWord);
  const normalizedTranscription = normalizeText(transcription);

  const similarity = jaroWinkler(normalizedTarget, normalizedTranscription);
  // Map Jaro-Winkler [0,1] → [0,100]. A score of 0.85+ is a strong match.
  const phoneticScore = Math.round(Math.max(0, Math.min(1, similarity)) * 100);

  return NextResponse.json({
    phoneticScore,
    transcription,
    targetNormalized: normalizedTarget,
    transcriptionNormalized: normalizedTranscription,
  });
}

async function transcribe(
  audio: Blob,
  languageCode: string | undefined,
  apiKey: string
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const form = new FormData();
    // Groq accepts webm/ogg directly from MediaRecorder.
    form.append("file", audio, `audio.${mimeToExt(audio.type)}`);
    form.append("model", GROQ_MODEL);
    form.append("response_format", "json");
    if (languageCode) form.append("language", languageCode);

    const res = await fetch(GROQ_ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(`Groq API ${res.status}:`, text.slice(0, 200));
      return null;
    }

    const data = (await res.json()) as { text?: string };
    return typeof data.text === "string" ? data.text.trim() : null;
  } catch (err) {
    if ((err as { name?: string }).name === "AbortError") {
      console.error("Groq request timed out");
    } else {
      console.error("transcribe() error:", err);
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function mimeToExt(mime: string): string {
  if (mime.includes("webm")) return "webm";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4")) return "mp4";
  if (mime.includes("wav")) return "wav";
  return "webm";
}

// Strip diacritics, lowercase, and collapse whitespace so "Wá", "wa", "WA"
// all normalise to "wa" before comparison.
function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // strip combining diacritics
    .replace(/[^\p{L}\p{N}\s]/gu, "") // keep only letters, numbers, spaces
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

// Jaro-Winkler similarity — better than Levenshtein for short strings because
// it rewards matching prefixes (common in tonal language syllables).
function jaroWinkler(s1: string, s2: string): number {
  if (s1 === s2) return 1;
  if (s1.length === 0 || s2.length === 0) return 0;

  const matchDist = Math.max(Math.floor(Math.max(s1.length, s2.length) / 2) - 1, 0);
  const s1Matches = new Array<boolean>(s1.length).fill(false);
  const s2Matches = new Array<boolean>(s2.length).fill(false);

  let matches = 0;
  let transpositions = 0;

  for (let i = 0; i < s1.length; i++) {
    const start = Math.max(0, i - matchDist);
    const end = Math.min(i + matchDist + 1, s2.length);
    for (let j = start; j < end; j++) {
      if (s2Matches[j] || s1[i] !== s2[j]) continue;
      s1Matches[i] = true;
      s2Matches[j] = true;
      matches++;
      break;
    }
  }

  if (matches === 0) return 0;

  let k = 0;
  for (let i = 0; i < s1.length; i++) {
    if (!s1Matches[i]) continue;
    while (!s2Matches[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }

  const jaro =
    (matches / s1.length + matches / s2.length + (matches - transpositions / 2) / matches) / 3;

  // Winkler prefix bonus (up to 4 chars).
  let prefix = 0;
  for (let i = 0; i < Math.min(4, Math.min(s1.length, s2.length)); i++) {
    if (s1[i] === s2[i]) prefix++;
    else break;
  }

  return jaro + prefix * 0.1 * (1 - jaro);
}
