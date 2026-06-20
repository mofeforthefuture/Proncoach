// Client-side intonation analysis — pitch contours, syllable segmentation,
// DTW-based scoring, and per-syllable tone feedback.

export type PitchFrame = {
  time: number; // seconds
  freq: number; // Hz, 0 when unvoiced/silent
};

export type Contour = {
  frames: PitchFrame[];
  voicedFreqs: number[];
  duration: number;
};

// ─── Tone shape labels ────────────────────────────────────────────────────────
// For tonal languages like Yoruba we care about the direction *and* level of
// pitch within each syllable, not just whether it's "high" or "low" globally.
export type ToneShape =
  | "high"     // level, above the speaker's median
  | "mid"      // level, near the speaker's median
  | "low"      // level, below the speaker's median
  | "rising"   // pitch climbs through the syllable
  | "falling"  // pitch falls through the syllable
  | "unvoiced"; // no voiced frames detected (e.g. a clipped recording)

export type Syllable = {
  index: number;
  startTime: number; // seconds
  endTime: number;   // seconds
  pitchFrames: PitchFrame[];
  tone: ToneShape;
  avgPitchHz: number; // 0 when unvoiced
};

export type SyllableScore = {
  index: number;
  refTone: ToneShape;
  attTone: ToneShape;
  toneMatch: boolean;
  // Positive = your pitch was above reference; negative = below. In semitones.
  pitchDeviationSemitones: number;
  tip: string;
};

export type SyllableResult = {
  scores: SyllableScore[];
  countMismatch: string | null; // human-readable note if syllable counts differ
};

// ─── Audio decoding ───────────────────────────────────────────────────────────

const SAMPLE_RATE = 16000;
const FRAME_SIZE = 1024; // ~64 ms
const HOP_SIZE = 256;    // ~16 ms
const MIN_FREQ = 70;
const MAX_FREQ = 400;

// Energy envelope constants (separate from pitch frames — finer resolution).
const E_FRAME = 160;  // ~10 ms
const E_HOP = 80;     // ~5 ms
const E_SMOOTH = 8;   // smoothing half-window (frames) → ~40 ms
const MIN_SYLLABLE_GAP = 6; // minimum energy-valley frames between syllables

export async function decodeToMono(blob: Blob): Promise<Float32Array> {
  const arrayBuf = await blob.arrayBuffer();
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const ctx = new Ctx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
    const mono = downmix(decoded);
    return resample(mono, decoded.sampleRate, SAMPLE_RATE);
  } finally {
    ctx.close();
  }
}

function downmix(buf: AudioBuffer): Float32Array {
  if (buf.numberOfChannels === 1) return buf.getChannelData(0).slice();
  const len = buf.length;
  const out = new Float32Array(len);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < len; i++) out[i] += ch[i] / buf.numberOfChannels;
  }
  return out;
}

function resample(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return input;
  const ratio = to / from;
  const outLen = Math.round(input.length * ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcPos = i / ratio;
    const i0 = Math.floor(srcPos);
    const i1 = Math.min(i0 + 1, input.length - 1);
    const frac = srcPos - i0;
    out[i] = input[i0] * (1 - frac) + input[i1] * frac;
  }
  return out;
}

// ─── Pitch detection ──────────────────────────────────────────────────────────

function detectPitch(frame: Float32Array): number {
  let rms = 0;
  for (let i = 0; i < frame.length; i++) rms += frame[i] * frame[i];
  rms = Math.sqrt(rms / frame.length);
  if (rms < 0.01) return 0;

  const minLag = Math.floor(SAMPLE_RATE / MAX_FREQ);
  const maxLag = Math.floor(SAMPLE_RATE / MIN_FREQ);

  let bestLag = -1;
  let bestCorr = 0;
  let prevCorr = 0;
  let goingUp = false;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    let energy = 0;
    for (let i = 0; i < frame.length - lag; i++) {
      corr += frame[i] * frame[i + lag];
      energy += frame[i + lag] * frame[i + lag];
    }
    const norm = energy > 0 ? corr / Math.sqrt(energy) : 0;
    if (norm > prevCorr) {
      goingUp = true;
    } else if (goingUp && norm > bestCorr) {
      bestCorr = norm;
      bestLag = lag - 1;
      goingUp = false;
    }
    prevCorr = norm;
  }

  if (bestLag <= 0 || bestCorr < 0.3) return 0;
  return SAMPLE_RATE / bestLag;
}

export function analyzeContour(samples: Float32Array): Contour {
  const frames: PitchFrame[] = [];
  const voicedFreqs: number[] = [];

  for (let start = 0; start + FRAME_SIZE <= samples.length; start += HOP_SIZE) {
    const frame = samples.subarray(start, start + FRAME_SIZE);
    const freq = detectPitch(frame);
    const time = start / SAMPLE_RATE;
    frames.push({ time, freq });
    if (freq > 0) voicedFreqs.push(freq);
  }

  return { frames, voicedFreqs, duration: samples.length / SAMPLE_RATE };
}

// ─── Energy envelope & syllable segmentation ──────────────────────────────────

function energyEnvelope(samples: Float32Array): Float32Array {
  const n = Math.floor((samples.length - E_FRAME) / E_HOP) + 1;
  const env = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = i * E_HOP;
    let sum = 0;
    for (let j = s; j < s + E_FRAME && j < samples.length; j++) {
      sum += samples[j] * samples[j];
    }
    env[i] = Math.sqrt(sum / E_FRAME);
  }
  // Smooth with a moving average.
  const smoothed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    let cnt = 0;
    for (let j = Math.max(0, i - E_SMOOTH); j <= Math.min(n - 1, i + E_SMOOTH); j++) {
      acc += env[j];
      cnt++;
    }
    smoothed[i] = acc / cnt;
  }
  return smoothed;
}

// Returns syllable boundary times in seconds by finding energy peaks separated
// by valleys. Each returned interval is [startSec, endSec].
function syllableBoundaries(
  samples: Float32Array
): Array<{ startSec: number; endSec: number }> {
  const env = energyEnvelope(samples);
  const maxE = Math.max(...env);
  if (maxE === 0) return [{ startSec: 0, endSec: samples.length / SAMPLE_RATE }];

  const threshold = maxE * 0.15; // ignore frames below 15% of peak energy

  // Find all local maxima above threshold that are separated by at least
  // MIN_SYLLABLE_GAP frames.
  const peaks: number[] = [];
  for (let i = 1; i < env.length - 1; i++) {
    if (env[i] > env[i - 1] && env[i] >= env[i + 1] && env[i] > threshold) {
      if (peaks.length === 0 || i - peaks[peaks.length - 1] >= MIN_SYLLABLE_GAP) {
        peaks.push(i);
      } else if (env[i] > env[peaks[peaks.length - 1]]) {
        // Stronger peak at same location — replace.
        peaks[peaks.length - 1] = i;
      }
    }
  }

  if (peaks.length <= 1) {
    // Single syllable or couldn't segment — treat as one.
    return [{ startSec: 0, endSec: samples.length / SAMPLE_RATE }];
  }

  // Between consecutive peaks, find the valley index (minimum energy).
  const boundaries: number[] = [0]; // in energy-frame indices
  for (let p = 0; p < peaks.length - 1; p++) {
    let valleyIdx = peaks[p];
    let minVal = env[peaks[p]];
    for (let k = peaks[p]; k <= peaks[p + 1]; k++) {
      if (env[k] < minVal) {
        minVal = env[k];
        valleyIdx = k;
      }
    }
    boundaries.push(valleyIdx);
  }
  boundaries.push(env.length - 1);

  const totalSec = samples.length / SAMPLE_RATE;
  const frameToSec = (f: number) =>
    Math.min((f * E_HOP) / SAMPLE_RATE, totalSec);

  const segments: Array<{ startSec: number; endSec: number }> = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    segments.push({
      startSec: frameToSec(boundaries[i]),
      endSec: frameToSec(boundaries[i + 1]),
    });
  }
  return segments;
}

// ─── Tone classification ──────────────────────────────────────────────────────

function hzToSemitones(freq: number, ref: number): number {
  return 12 * Math.log2(freq / ref);
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Classifies the tone shape of a syllable's pitch frames relative to the
// speaker's overall median pitch.
function classifyTone(frames: PitchFrame[], globalMedianHz: number): ToneShape {
  const voiced = frames.filter((f) => f.freq > 0);
  if (voiced.length < 2) return "unvoiced";

  const semis = voiced.map((f) => hzToSemitones(f.freq, globalMedianHz));
  const times = voiced.map((f) => f.time);

  // Linear regression to get slope (semitones/second).
  const n = voiced.length;
  const meanT = times.reduce((a, b) => a + b, 0) / n;
  const meanS = semis.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (times[i] - meanT) * (semis[i] - meanS);
    den += (times[i] - meanT) ** 2;
  }
  const slope = den > 0 ? num / den : 0; // semitones per second

  // Threshold: ±4 semitones/second = clearly directional movement.
  if (slope > 4) return "rising";
  if (slope < -4) return "falling";

  // Level tone — classify by average position relative to speaker median.
  if (meanS > 1.5) return "high";
  if (meanS < -1.5) return "low";
  return "mid";
}

// ─── Public API: segmentation ─────────────────────────────────────────────────

export function segmentSyllables(
  samples: Float32Array,
  contour: Contour
): Syllable[] {
  const globalMedian = median(contour.voicedFreqs) || 150;
  const segs = syllableBoundaries(samples);

  return segs.map((seg, i) => {
    const frames = contour.frames.filter(
      (f) => f.time >= seg.startSec && f.time < seg.endSec
    );
    const voicedFrames = frames.filter((f) => f.freq > 0);
    const avgPitchHz =
      voicedFrames.length > 0
        ? voicedFrames.reduce((a, f) => a + f.freq, 0) / voicedFrames.length
        : 0;

    return {
      index: i,
      startTime: seg.startSec,
      endTime: seg.endSec,
      pitchFrames: frames,
      tone: classifyTone(frames, globalMedian),
      avgPitchHz,
    };
  });
}

// ─── Public API: syllable-level scoring ───────────────────────────────────────

export function scoreSyllables(
  refSyllables: Syllable[],
  refContour: Contour,
  attSyllables: Syllable[],
  attContour: Contour
): SyllableResult {
  const refMed = median(refContour.voicedFreqs) || 150;
  const attMed = median(attContour.voicedFreqs) || 150;

  // Normalise attempt pitch to reference speaker's median so we compare *shape*,
  // not absolute Hz (a man vs woman voice won't auto-fail).
  let countMismatch: string | null = null;
  if (refSyllables.length !== attSyllables.length) {
    countMismatch =
      refSyllables.length > attSyllables.length
        ? `The reference has ${refSyllables.length} syllable${refSyllables.length > 1 ? "s" : ""} — we only detected ${attSyllables.length} in your recording. Make sure you say every syllable clearly.`
        : `We detected ${attSyllables.length} syllable${attSyllables.length > 1 ? "s" : ""} in your recording but the reference only has ${refSyllables.length}. Try not to add extra sounds.`;
  }

  // Match syllables by index up to the shorter list.
  const pairCount = Math.min(refSyllables.length, attSyllables.length);
  const scores: SyllableScore[] = [];

  for (let i = 0; i < pairCount; i++) {
    const ref = refSyllables[i];
    const att = attSyllables[i];

    const toneMatch = ref.tone === att.tone || ref.tone === "unvoiced" || att.tone === "unvoiced";

    // Pitch deviation: compare avg pitches in semitones, normalised to each
    // speaker's median so a naturally high voice isn't penalised.
    const refSemi = ref.avgPitchHz > 0 ? hzToSemitones(ref.avgPitchHz, refMed) : 0;
    const attSemi = att.avgPitchHz > 0 ? hzToSemitones(att.avgPitchHz, attMed) : 0;
    const pitchDeviationSemitones = parseFloat((attSemi - refSemi).toFixed(1));

    const tip = buildTip(i + 1, ref.tone, att.tone, pitchDeviationSemitones);

    scores.push({
      index: i,
      refTone: ref.tone,
      attTone: att.tone,
      toneMatch,
      pitchDeviationSemitones,
      tip,
    });
  }

  return { scores, countMismatch };
}

function buildTip(
  syllableNum: number,
  ref: ToneShape,
  att: ToneShape,
  deviationSemitones: number
): string {
  const s = `Syllable ${syllableNum}`;

  if (att === "unvoiced") {
    return `${s}: we couldn't detect a clear pitch — make sure this syllable is voiced.`;
  }
  if (ref === att && Math.abs(deviationSemitones) <= 1.5) {
    return `${s}: good match.`;
  }

  const parts: string[] = [];

  if (ref !== att) {
    parts.push(`should be ${toneLabel(ref)}, yours sounds ${toneLabel(att)}`);
  }

  if (Math.abs(deviationSemitones) > 1.5) {
    parts.push(
      deviationSemitones > 0
        ? `pitch is a bit too high (${deviationSemitones > 0 ? "+" : ""}${deviationSemitones} st)`
        : `pitch is a bit too low (${deviationSemitones} st)`
    );
  }

  return `${s}: ${parts.join("; ")}.`;
}

function toneLabel(t: ToneShape): string {
  switch (t) {
    case "high":    return "high (level, elevated)";
    case "mid":     return "mid (level, neutral)";
    case "low":     return "low (level, depressed)";
    case "rising":  return "rising";
    case "falling": return "falling";
    case "unvoiced":return "silent/unvoiced";
  }
}

// ─── Whole-clip scoring (unchanged) ──────────────────────────────────────────

function normalizedSemitoneTrack(contour: Contour): number[] {
  const med = median(contour.voicedFreqs) || 150;
  return contour.frames
    .filter((f) => f.freq > 0)
    .map((f) => hzToSemitones(f.freq, med));
}

function dtwDistance(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0) return Infinity;
  const n = a.length;
  const m = b.length;
  const prev = new Float64Array(m + 1).fill(Infinity);
  const curr = new Float64Array(m + 1).fill(Infinity);
  prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    curr[0] = Infinity;
    for (let j = 1; j <= m; j++) {
      const cost = Math.abs(a[i - 1] - b[j - 1]);
      curr[j] = cost + Math.min(prev[j], curr[j - 1], prev[j - 1]);
    }
    prev.set(curr);
  }
  return prev[m] / (n + m);
}

export type ScoreResult = {
  overall: number;
  phonetic: number | null; // null = AI scoring not available
  intonation: number;
  pitchLevel: number;
  pace: number;
  tips: string[];
  aiEnabled: boolean;
};

export function scoreAttempt(
  reference: Contour,
  attempt: Contour,
  phoneticScore: number | null = null
): ScoreResult {
  const tips: string[] = [];

  if (attempt.voicedFreqs.length < 3) {
    return {
      overall: 0,
      phonetic: phoneticScore,
      intonation: 0,
      pitchLevel: 0,
      pace: 0,
      tips: ["We couldn't hear a clear voice. Try recording again, a bit louder and closer to the mic."],
      aiEnabled: phoneticScore !== null,
    };
  }

  const refTrack = normalizedSemitoneTrack(reference);
  const attTrack = normalizedSemitoneTrack(attempt);
  const dtw = dtwDistance(refTrack, attTrack);
  const intonation = clamp(100 - (dtw / 6) * 100);

  const refMed = median(reference.voicedFreqs) || 150;
  const attMed = median(attempt.voicedFreqs) || 150;
  const semitoneGap = Math.abs(hzToSemitones(attMed, refMed));
  const pitchLevel = clamp(100 - (semitoneGap / 7) * 100);

  const refDur = voicedSpan(reference);
  const attDur = voicedSpan(attempt);
  const ratio = refDur > 0 ? attDur / refDur : 1;
  const paceDev = Math.abs(Math.log2(ratio || 1));
  const pace = clamp(100 - (paceDev / 1) * 100);

  const refRange = semitoneRange(reference, refMed);
  const attRange = semitoneRange(attempt, attMed);

  if (semitoneGap > 2) {
    tips.push(
      attMed > refMed
        ? "Your overall pitch is higher than the reference — try saying it in a slightly lower, more relaxed tone."
        : "Your overall pitch is lower than the reference — lift your voice a little."
    );
  }
  if (ratio > 1.25) {
    tips.push("You said it more slowly than the reference. Try to keep it tighter and quicker.");
  } else if (ratio < 0.8) {
    tips.push("You said it faster than the reference. Slow down slightly and let each tone land.");
  }
  if (attRange < refRange - 1.5) {
    tips.push("Your tone was a bit flat. This word has more pitch movement — let your voice rise and fall more.");
  } else if (attRange > refRange + 2.5) {
    tips.push("Your pitch swung more than the reference. Smooth it out a little.");
  }
  if (intonation < 60) {
    tips.push("The shape of your intonation differs from the reference. Listen again and mimic where the voice rises and falls.");
  }
  if (tips.length === 0) {
    tips.push("Great match! Your intonation closely follows the reference.");
  }

  // When AI phonetic score is available it dominates — saying the wrong word
  // should tank the score even if the pitch contour happens to match.
  const overall =
    phoneticScore !== null
      ? Math.round(phoneticScore * 0.45 + intonation * 0.35 + pitchLevel * 0.1 + pace * 0.1)
      : Math.round(intonation * 0.55 + pitchLevel * 0.2 + pace * 0.25);

  return {
    overall: clamp(overall),
    phonetic: phoneticScore,
    intonation: Math.round(intonation),
    pitchLevel: Math.round(pitchLevel),
    pace: Math.round(pace),
    tips,
    aiEnabled: phoneticScore !== null,
  };
}

function voicedSpan(c: Contour): number {
  const voiced = c.frames.filter((f) => f.freq > 0);
  if (voiced.length < 2) return 0;
  return voiced[voiced.length - 1].time - voiced[0].time;
}

function semitoneRange(c: Contour, med: number): number {
  if (c.voicedFreqs.length < 2) return 0;
  const semis = c.voicedFreqs.map((f) => hzToSemitones(f, med));
  return Math.max(...semis) - Math.min(...semis);
}

function clamp(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}
