import type { TtsProvider } from "./schemas.js";

export interface CuratedVoice {
  id: string;
  name: string;
  locale: string;
  languageLabel: string;
  accentLabel: string;
  gender: "Femenina" | "Masculina" | "Neutral";
  styleTag: string;
  sampleText: string;
  provider: TtsProvider;
}

export const CURATED_VOICES: CuratedVoice[] = [
  {
    id: "es-MX-DaliaNeural",
    name: "Dalia",
    locale: "es-MX",
    languageLabel: "Español",
    accentLabel: "México",
    gender: "Femenina",
    styleTag: "Clara, storytelling dinámico",
    sampleText: "Hola, así sonará la narración de tu próximo YouTube Short.",
    provider: "edge_tts",
  },
  {
    id: "es-MX-JorgeNeural",
    name: "Jorge",
    locale: "es-MX",
    languageLabel: "Español",
    accentLabel: "México",
    gender: "Masculina",
    styleTag: "Segura, datos y misterio",
    sampleText: "Pocos conocen este secreto oculto que está cambiando todo.",
    provider: "edge_tts",
  },
  {
    id: "es-ES-ElviraNeural",
    name: "Elvira",
    locale: "es-ES",
    languageLabel: "Español",
    accentLabel: "España",
    gender: "Femenina",
    styleTag: "Expresiva, editorial",
    sampleText: "Descubre en menos de un minuto lo que nadie te contó hoy.",
    provider: "edge_tts",
  },
  {
    id: "es-ES-AlvaroNeural",
    name: "Álvaro",
    locale: "es-ES",
    languageLabel: "Español",
    accentLabel: "España",
    gender: "Masculina",
    styleTag: "Profunda, documental",
    sampleText: "Esta historia real comienza con un detalle casi imposible de creer.",
    provider: "edge_tts",
  },
  {
    id: "es-AR-ElenaNeural",
    name: "Elena",
    locale: "es-AR",
    languageLabel: "Español",
    accentLabel: "Argentina",
    gender: "Femenina",
    styleTag: "Cálida, cercana",
    sampleText: "Escuchá esta historia porque el final te va a sorprender.",
    provider: "edge_tts",
  },
  {
    id: "es-AR-TomasNeural",
    name: "Tomás",
    locale: "es-AR",
    languageLabel: "Español",
    accentLabel: "Argentina",
    gender: "Masculina",
    styleTag: "Enérgica, ritmo rápido",
    sampleText: "Tres datos increíbles que tenés que saber antes de dormir.",
    provider: "edge_tts",
  },
  {
    id: "es-CO-SalomeNeural",
    name: "Salomé",
    locale: "es-CO",
    languageLabel: "Español",
    accentLabel: "Colombia",
    gender: "Femenina",
    styleTag: "Fresca, juvenil",
    sampleText: "Quédate hasta el final porque el último dato es el mejor.",
    provider: "edge_tts",
  },
  {
    id: "es-CO-GonzaloNeural",
    name: "Gonzalo",
    locale: "es-CO",
    languageLabel: "Español",
    accentLabel: "Colombia",
    gender: "Masculina",
    styleTag: "Firme, narrador clásico",
    sampleText: "La verdad detrás de este fenómeno te dejará pensando hoy.",
    provider: "edge_tts",
  },
  {
    id: "en-US-AriaNeural",
    name: "Aria",
    locale: "en-US",
    languageLabel: "English",
    accentLabel: "US",
    gender: "Femenina",
    styleTag: "Expressive, viral Shorts",
    sampleText: "Wait until you hear the hidden truth behind this story.",
    provider: "edge_tts",
  },
  {
    id: "en-US-GuyNeural",
    name: "Guy",
    locale: "en-US",
    languageLabel: "English",
    accentLabel: "US",
    gender: "Masculina",
    styleTag: "Crisp, documentary",
    sampleText: "Most people miss this detail, and it changes everything.",
    provider: "edge_tts",
  },
];

export const OPENAI_VOICES: CuratedVoice[] = [
  {
    id: "alloy",
    name: "Alloy",
    locale: "multi",
    languageLabel: "Multilingüe",
    accentLabel: "Neutro",
    gender: "Neutral",
    styleTag: "Equilibrada y versátil",
    sampleText: "Así sonará la narración de tu próximo video con OpenAI TTS.",
    provider: "openai",
  },
  {
    id: "nova",
    name: "Nova",
    locale: "multi",
    languageLabel: "Multilingüe",
    accentLabel: "Natural",
    gender: "Femenina",
    styleTag: "Brillante y conversacional",
    sampleText: "Descubre esta historia en menos de un minuto.",
    provider: "openai",
  },
  {
    id: "onyx",
    name: "Onyx",
    locale: "multi",
    languageLabel: "Multilingüe",
    accentLabel: "Grave",
    gender: "Masculina",
    styleTag: "Profunda y cinematográfica",
    sampleText: "Pocas personas conocen lo que ocurrió realmente aquella noche.",
    provider: "openai",
  },
  {
    id: "shimmer",
    name: "Shimmer",
    locale: "multi",
    languageLabel: "Multilingüe",
    accentLabel: "Suave",
    gender: "Femenina",
    styleTag: "Cálida y emotiva",
    sampleText: "Una historia que demuestra cómo una idea cambia el mundo.",
    provider: "openai",
  },
  {
    id: "coral",
    name: "Coral",
    locale: "multi",
    languageLabel: "Multilingüe",
    accentLabel: "Expresiva",
    gender: "Femenina",
    styleTag: "Directa y moderna",
    sampleText: "Quédate hasta el final para descubrir el dato más sorprendente.",
    provider: "openai",
  },
  {
    id: "echo",
    name: "Echo",
    locale: "multi",
    languageLabel: "Multilingüe",
    accentLabel: "Clara",
    gender: "Masculina",
    styleTag: "Narrativa y serena",
    sampleText: "Todo comenzó con un pequeño experimento olvidado en un laboratorio.",
    provider: "openai",
  },
  {
    id: "sage",
    name: "Sage",
    locale: "multi",
    languageLabel: "Multilingüe",
    accentLabel: "Serena",
    gender: "Femenina",
    styleTag: "Educativa y documental",
    sampleText: "Analicemos paso a paso qué provocó este fenómeno.",
    provider: "openai",
  },
  {
    id: "ash",
    name: "Ash",
    locale: "multi",
    languageLabel: "Multilingüe",
    accentLabel: "Firme",
    gender: "Masculina",
    styleTag: "Ágil para Shorts",
    sampleText: "Tres razones clave que explican este misterio.",
    provider: "openai",
  },
];

export const ELEVENLABS_PRESET_VOICES: CuratedVoice[] = [
  {
    id: "21m00Tcm4TlvDq8ikWAM",
    name: "Rachel",
    locale: "multi",
    languageLabel: "Multilingüe v2",
    accentLabel: "Estudio",
    gender: "Femenina",
    styleTag: "Narración clara y equilibrada",
    sampleText: "Así sonará tu narración con ElevenLabs Multilingual v2.",
    provider: "elevenlabs",
  },
  {
    id: "pNInz6obpgDQGcFmaJgB",
    name: "Adam",
    locale: "multi",
    languageLabel: "Multilingüe v2",
    accentLabel: "Profunda",
    gender: "Masculina",
    styleTag: "Documental y suspenso",
    sampleText: "Esta es la historia oculta detrás de uno de los mayores inventos.",
    provider: "elevenlabs",
  },
  {
    id: "EXAVITQu4vr4xnSDxMaL",
    name: "Sarah / Bella",
    locale: "multi",
    languageLabel: "Multilingüe v2",
    accentLabel: "Cercana",
    gender: "Femenina",
    styleTag: "Emocional y expresiva",
    sampleText: "Escucha con atención porque el final te sorprenderá.",
    provider: "elevenlabs",
  },
  {
    id: "ErXwobaYiN019PkySvjV",
    name: "Antoni",
    locale: "multi",
    languageLabel: "Multilingüe v2",
    accentLabel: "Dinámica",
    gender: "Masculina",
    styleTag: "Educativa y versátil",
    sampleText: "Hoy te explico cómo funciona esto en menos de sesenta segundos.",
    provider: "elevenlabs",
  },
];

export function getVoicesForProvider(provider: TtsProvider): CuratedVoice[] {
  if (provider === "openai") return OPENAI_VOICES;
  if (provider === "elevenlabs") return ELEVENLABS_PRESET_VOICES;
  return CURATED_VOICES;
}

export function findCuratedVoice(voiceId: string, provider: TtsProvider = "edge_tts"): CuratedVoice {
  const list = getVoicesForProvider(provider);
  return (
    list.find((v) => v.id === voiceId) ??
    CURATED_VOICES.find((v) => v.id === voiceId) ??
    list[0]
  );
}
