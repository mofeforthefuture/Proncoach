export type AiScoreResult = {
  phoneticScore: number; // 0-100
  transcription: string; // what Whisper heard
  targetNormalized: string; // normalized target for debugging
};

export async function getPhoneticScore(
  attBlob: Blob,
  targetWord: string,
  languageCode: string
): Promise<AiScoreResult | null> {
  try {
    const form = new FormData();
    form.append("attempt", attBlob, `attempt.${mimeToExt(attBlob.type)}`);
    form.append("targetWord", targetWord);
    form.append("languageCode", languageCode);

    const res = await fetch("/api/score", { method: "POST", body: form });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      phoneticScore: number | null;
      transcription?: string;
      targetNormalized?: string;
      reason?: string;
    };

    if (data.phoneticScore === null || data.phoneticScore === undefined) {
      return null;
    }

    return {
      phoneticScore: data.phoneticScore,
      transcription: data.transcription ?? "",
      targetNormalized: data.targetNormalized ?? "",
    };
  } catch {
    return null;
  }
}

function mimeToExt(mime: string): string {
  if (mime.includes("webm")) return "webm";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4")) return "mp4";
  if (mime.includes("wav")) return "wav";
  return "webm";
}
