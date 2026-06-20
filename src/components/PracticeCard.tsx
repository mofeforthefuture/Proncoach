"use client";

import { useEffect, useRef, useState } from "react";
import type { Word } from "@/lib/words";
import {
  analyzeContour,
  decodeToMono,
  scoreAttempt,
  scoreSyllables,
  segmentSyllables,
  type Contour,
  type ScoreResult,
  type SyllableResult,
} from "@/lib/pitch";
import { getPhoneticScore } from "@/lib/aiScore";
import SyllableBreakdown from "./SyllableBreakdown";

type Status = "idle" | "recording" | "scoring";

type AnalyzedAudio = {
  blob: Blob;
  samples: Float32Array;
  contour: Contour;
};

export default function PracticeCard({ word }: { word: Word }) {
  const [status, setStatus] = useState<Status>("idle");
  const [result, setResult] = useState<ScoreResult | null>(null);
  const [syllableResult, setSyllableResult] = useState<SyllableResult | null>(null);
  const [transcription, setTranscription] = useState<string | null>(null);
  const [aiPending, setAiPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attemptUrl, setAttemptUrl] = useState<string | null>(null);

  const [refAudio, setRefAudio] = useState<AnalyzedAudio | null>(null);
  const [refReady, setRefReady] = useState(false);
  const [customRefUrl, setCustomRefUrl] = useState<string | null>(null);
  const [recordingTarget, setRecordingTarget] = useState<"attempt" | "reference">("attempt");

  const mediaRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(word.audioUrl);
        if (!res.ok) throw new Error("no file");
        const blob = await res.blob();
        const samples = await decodeToMono(blob);
        const contour = analyzeContour(samples);
        if (!cancelled) {
          setRefAudio({ blob, samples, contour });
          setRefReady(true);
        }
      } catch {
        if (!cancelled) setRefReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, [word.audioUrl]);

  function playReference() {
    const src = customRefUrl ?? word.audioUrl;
    new Audio(src).play().catch(() => setError("Couldn't play the reference audio."));
  }

  async function startRecording(target: "attempt" | "reference") {
    setError(null);
    setResult(null);
    setSyllableResult(null);
    setTranscription(null);
    setRecordingTarget(target);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType });
        await handleRecording(blob, target);
      };
      recorder.start();
      mediaRef.current = recorder;
      setStatus("recording");
    } catch {
      setError("Microphone access was blocked. Allow mic access and try again.");
      setStatus("idle");
    }
  }

  function stopRecording() {
    mediaRef.current?.stop();
  }

  async function handleRecording(blob: Blob, target: "attempt" | "reference") {
    setStatus("scoring");
    try {
      const samples = await decodeToMono(blob);
      const contour = analyzeContour(samples);
      const url = URL.createObjectURL(blob);

      if (target === "reference") {
        setRefAudio({ blob, samples, contour });
        setCustomRefUrl(url);
        setStatus("idle");
        return;
      }

      setAttemptUrl(url);

      if (!refAudio) {
        setError("Set a reference first — play or record the correct pronunciation.");
        setStatus("idle");
        return;
      }

      // DSP scoring (instant) — show results immediately without the AI score.
      const dspScore = scoreAttempt(refAudio.contour, contour, null);

      const refSyllables = segmentSyllables(refAudio.samples, refAudio.contour);
      const attSyllables = segmentSyllables(samples, contour);
      const sylResult = scoreSyllables(refSyllables, refAudio.contour, attSyllables, contour);

      setResult(dspScore);
      setSyllableResult(sylResult);
      setStatus("idle");

      // AI phonetic scoring via Groq Whisper — transcribes the attempt and
      // compares to the target word. Runs after DSP so the user sees scores
      // immediately; this updates the overall once Groq responds.
      setAiPending(true);
      const aiResult = await getPhoneticScore(blob, word.text, word.languageCode);
      setAiPending(false);

      if (aiResult !== null) {
        const finalScore = scoreAttempt(refAudio.contour, contour, aiResult.phoneticScore);
        setResult(finalScore);
        setTranscription(aiResult.transcription);
      }
    } catch {
      setError("Something went wrong analysing the audio. Try again.");
      setStatus("idle");
      setAiPending(false);
    }
  }

  const hasReference = !!refAudio;
  const usingCustomRef = !!customRefUrl;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-3xl font-semibold tracking-tight">{word.text}</div>
          <div className="mt-1 text-sm text-slate-500">
            {word.language} · {word.meaning}
          </div>
        </div>
        <button
          onClick={playReference}
          disabled={!hasReference}
          className="shrink-0 rounded-full bg-slate-900 px-4 py-2 text-sm font-medium text-white transition enabled:hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          ▶ Listen
        </button>
      </div>

      {!refReady && (
        <p className="mt-4 text-sm text-slate-400">Loading reference…</p>
      )}

      {refReady && !hasReference && (
        <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          No reference audio for this word yet. Record the correct pronunciation
          once to use as the reference.
          <button
            onClick={() => startRecording("reference")}
            disabled={status !== "idle"}
            className="mt-2 block rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
          >
            Record reference
          </button>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {status === "recording" ? (
          <button
            onClick={stopRecording}
            className="flex items-center gap-2 rounded-full bg-red-600 px-5 py-2.5 text-sm font-semibold text-white"
          >
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-white" />
            Stop{recordingTarget === "reference" ? " (reference)" : ""}
          </button>
        ) : (
          <button
            onClick={() => startRecording("attempt")}
            disabled={status === "scoring" || !hasReference}
            className="rounded-full bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition enabled:hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            🎙 Record your attempt
          </button>
        )}

        {status === "scoring" && (
          <span className="text-sm text-slate-500">Analysing…</span>
        )}

        {attemptUrl && status === "idle" && (
          <button
            onClick={() => new Audio(attemptUrl).play()}
            className="text-sm font-medium text-indigo-600 hover:underline"
          >
            Play your recording
          </button>
        )}

        {hasReference && (
          <button
            onClick={() => startRecording("reference")}
            disabled={status !== "idle"}
            className="text-xs text-slate-400 hover:text-slate-600 disabled:opacity-50"
          >
            {usingCustomRef ? "Re-record reference" : "Use my own reference"}
          </button>
        )}
      </div>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      {result && <ScorePanel result={result} aiPending={aiPending} transcription={transcription} />}
      {syllableResult && <SyllableBreakdown result={syllableResult} />}
    </div>
  );
}

function ScorePanel({
  result,
  aiPending,
  transcription,
}: {
  result: ScoreResult;
  aiPending: boolean;
  transcription: string | null;
}) {
  return (
    <div className="mt-6 border-t border-slate-100 pt-5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-slate-400">
            Overall
          </div>
          <div className={`text-5xl font-bold ${scoreColor(result.overall)}`}>
            {result.overall}
            <span className="text-xl text-slate-400">/100</span>
          </div>
        </div>

        {/* AI status badge */}
        {aiPending ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-600">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-indigo-500" />
            AI scoring…
          </span>
        ) : result.aiEnabled ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
            ✓ AI scored
          </span>
        ) : (
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-400">
            DSP only · add HF_TOKEN for AI
          </span>
        )}
      </div>

      <div className={`mt-4 grid gap-3 ${result.phonetic !== null ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
        {result.phonetic !== null && (
          <Metric label="Phonetic" value={result.phonetic} ai />
        )}
        <Metric label="Intonation" value={result.intonation} />
        <Metric label="Pitch level" value={result.pitchLevel} />
        <Metric label="Pace" value={result.pace} />
      </div>

      <ul className="mt-5 space-y-2">
        {result.tips.map((tip, i) => (
          <li key={i} className="flex gap-2 text-sm text-slate-600">
            <span className="text-indigo-500">•</span>
            <span>{tip}</span>
          </li>
        ))}
      </ul>

      {transcription && (
        <p className="mt-4 text-xs text-slate-400">
          Whisper heard: <span className="font-medium text-slate-600">&ldquo;{transcription}&rdquo;</span>
        </p>
      )}
    </div>
  );
}

function Metric({ label, value, ai }: { label: string; value: number; ai?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ${ai ? "bg-indigo-50 ring-1 ring-indigo-100" : "bg-slate-50"}`}>
      <div className={`text-xs font-medium ${ai ? "text-indigo-500" : "text-slate-500"}`}>
        {label}{ai && " ✦"}
      </div>
      <div className="mt-1 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
          <div
            className={`h-full rounded-full ${barColor(value)}`}
            style={{ width: `${value}%` }}
          />
        </div>
        <span className="w-8 text-right text-sm font-semibold tabular-nums">
          {value}
        </span>
      </div>
    </div>
  );
}

function scoreColor(v: number) {
  if (v >= 80) return "text-emerald-600";
  if (v >= 55) return "text-amber-500";
  return "text-red-500";
}

function barColor(v: number) {
  if (v >= 80) return "bg-emerald-500";
  if (v >= 55) return "bg-amber-400";
  return "bg-red-400";
}
