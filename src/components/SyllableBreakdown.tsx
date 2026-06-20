"use client";

import type { SyllableResult, ToneShape } from "@/lib/pitch";

export default function SyllableBreakdown({ result }: { result: SyllableResult }) {
  if (result.scores.length === 0) return null;

  return (
    <div className="mt-5 border-t border-slate-100 pt-5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
        Syllable breakdown
      </h3>

      {result.countMismatch && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {result.countMismatch}
        </p>
      )}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {result.scores.map((s) => {
          const good = s.toneMatch && Math.abs(s.pitchDeviationSemitones) <= 1.5;
          return (
            <div
              key={s.index}
              className={`rounded-xl border p-3 ${
                good
                  ? "border-emerald-100 bg-emerald-50"
                  : "border-slate-100 bg-slate-50"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-500">
                  Syllable {s.index + 1}
                </span>
                <span
                  className={`text-sm ${good ? "text-emerald-600" : "text-amber-500"}`}
                >
                  {good ? "✓" : "✗"}
                </span>
              </div>

              <div className="mt-2 flex items-center gap-3">
                {/* Reference tone */}
                <div className="text-center">
                  <div className="text-[10px] uppercase tracking-wide text-slate-400">
                    Target
                  </div>
                  <ToneBadge tone={s.refTone} />
                </div>

                <span className="text-slate-300">→</span>

                {/* Attempt tone */}
                <div className="text-center">
                  <div className="text-[10px] uppercase tracking-wide text-slate-400">
                    Yours
                  </div>
                  <ToneBadge
                    tone={s.attTone}
                    highlight={!s.toneMatch}
                  />
                </div>

                {/* Pitch deviation */}
                {Math.abs(s.pitchDeviationSemitones) > 0.5 && (
                  <div className="ml-auto text-right">
                    <div className="text-[10px] uppercase tracking-wide text-slate-400">
                      Pitch
                    </div>
                    <div
                      className={`text-xs font-semibold tabular-nums ${
                        Math.abs(s.pitchDeviationSemitones) <= 1.5
                          ? "text-slate-500"
                          : s.pitchDeviationSemitones > 0
                          ? "text-sky-600"
                          : "text-violet-600"
                      }`}
                    >
                      {s.pitchDeviationSemitones > 0 ? "+" : ""}
                      {s.pitchDeviationSemitones} st
                    </div>
                  </div>
                )}
              </div>

              {!good && (
                <p className="mt-2 text-xs text-slate-600">{s.tip}</p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const TONE_CONFIG: Record<
  ToneShape,
  { label: string; bg: string; text: string; icon: string }
> = {
  high:     { label: "High",    bg: "bg-sky-100",     text: "text-sky-700",     icon: "⁻" },
  mid:      { label: "Mid",     bg: "bg-slate-100",   text: "text-slate-600",   icon: "—" },
  low:      { label: "Low",     bg: "bg-violet-100",  text: "text-violet-700",  icon: "₋" },
  rising:   { label: "Rising",  bg: "bg-emerald-100", text: "text-emerald-700", icon: "↗" },
  falling:  { label: "Falling", bg: "bg-rose-100",    text: "text-rose-700",    icon: "↘" },
  unvoiced: { label: "Silent",  bg: "bg-gray-100",    text: "text-gray-500",    icon: "·" },
};

function ToneBadge({
  tone,
  highlight = false,
}: {
  tone: ToneShape;
  highlight?: boolean;
}) {
  const cfg = TONE_CONFIG[tone];
  return (
    <span
      className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${cfg.bg} ${cfg.text} ${
        highlight ? "ring-2 ring-red-300" : ""
      }`}
    >
      <span>{cfg.icon}</span>
      <span>{cfg.label}</span>
    </span>
  );
}
