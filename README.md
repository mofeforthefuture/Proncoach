# Pronunciation Coach

A Next.js app that scores how closely your pronunciation matches a reference
recording. Listen to a word (e.g. the Yoruba word _Wá_), record yourself, and
get an intonation score plus tips on what to fix.

## How scoring works

Everything runs **in the browser** — no API keys, no backend.

1. Both the reference clip and your recording are decoded with the Web Audio API.
2. A pitch tracker (normalised autocorrelation) extracts the **fundamental
   frequency over time** — the intonation contour.
3. Contours are converted to semitones and centred on each speaker's median
   pitch, so a naturally high or low voice isn't penalised.
4. Dynamic Time Warping (DTW) aligns the two contours and measures how closely
   their **shape** matches, plus pitch level and pace.
5. You get an overall score (0–100), three sub-scores, and targeted feedback.

See [`src/lib/pitch.ts`](src/lib/pitch.ts).

## Reference audio

Add native recordings to [`public/audio/`](public/audio) named to match the
`audioUrl` values in [`src/lib/words.ts`](src/lib/words.ts) (e.g. `wa.mp3`).
If a word has no reference file, you can record one in-app to use as the
reference.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. Microphone access requires `localhost` or HTTPS.

## Deploy to Vercel

Push to a Git repo and import it on Vercel — it's a standard Next.js app and
needs no environment variables. Or run `npx vercel`.
# Proncoach
