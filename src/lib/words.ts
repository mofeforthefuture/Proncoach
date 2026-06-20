export type Word = {
  id: string;
  text: string;
  language: string;
  // ISO 639-1 code passed to Whisper for better transcription accuracy.
  languageCode: string;
  meaning: string;
  audioUrl: string;
};

export const WORDS: Word[] = [
  {
    id: "wa",
    text: "Wá",
    language: "Yoruba",
    languageCode: "yo",
    meaning: "Come",
    audioUrl: "/audio/wa.mp3",
  },
  {
    id: "omo",
    text: "Ọmọ",
    language: "Yoruba",
    languageCode: "yo",
    meaning: "Child",
    audioUrl: "/audio/omo.mp3",
  },
  {
    id: "ile",
    text: "Ilé",
    language: "Yoruba",
    languageCode: "yo",
    meaning: "House",
    audioUrl: "/audio/ile.mp3",
  },
  {
    id: "eko",
    text: "Èkó",
    language: "Yoruba",
    languageCode: "yo",
    meaning: "Lagos",
    audioUrl: "/audio/eko.mp3",
  },
];
