import PracticeCard from "@/components/PracticeCard";
import { WORDS } from "@/lib/words";

export default function Home() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-12">
      <header className="mb-10">
        <h1 className="text-3xl font-bold tracking-tight">Pronunciation Coach</h1>
        <p className="mt-2 text-slate-600">
          Listen to a native pronunciation, record yourself saying it, and get
          scored on your intonation — with tips on what to fix.
        </p>
      </header>

      <div className="space-y-5">
        {WORDS.map((word) => (
          <PracticeCard key={word.id} word={word} />
        ))}
      </div>

      <footer className="mt-12 text-center text-xs text-slate-400">
        Scoring runs entirely in your browser. Add reference audio in{" "}
        <code className="rounded bg-slate-100 px-1 py-0.5">/public/audio</code>.
      </footer>
    </main>
  );
}
