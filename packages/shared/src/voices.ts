export interface CuratedVoice {
  id: string;
  name: string;
  locale: string;
  languageLabel: string;
  gender: "Femenina" | "Masculina";
  styleTag: string;
  sampleText: string;
}

export const CURATED_VOICES: CuratedVoice[] = [
  {
    id: "es-MX-DaliaNeural",
    name: "Dalia",
    locale: "es-MX",
    languageLabel: "Español (México)",
    gender: "Femenina",
    styleTag: "Clara · Storytelling viral",
    sampleText: "Hola, así sonará la narración de tu próximo YouTube Short.",
  },
  {
    id: "es-MX-JorgeNeural",
    name: "Jorge",
    locale: "es-MX",
    languageLabel: "Español (México)",
    gender: "Masculina",
    styleTag: "Segura · Datos y misterio",
    sampleText: "Pocos conocen este secreto oculto que está cambiando todo.",
  },
  {
    id: "es-ES-ElviraNeural",
    name: "Elvira",
    locale: "es-ES",
    languageLabel: "Español (España)",
    gender: "Femenina",
    styleTag: "Expresiva · Editorial",
    sampleText: "Descubre en menos de un minuto lo que nadie te contó hoy.",
  },
  {
    id: "es-ES-AlvaroNeural",
    name: "Álvaro",
    locale: "es-ES",
    languageLabel: "Español (España)",
    gender: "Masculina",
    styleTag: "Profunda · Documental",
    sampleText: "Esta historia real comienza con un detalle casi imposible de creer.",
  },
  {
    id: "es-AR-ElenaNeural",
    name: "Elena",
    locale: "es-AR",
    languageLabel: "Español (Argentina)",
    gender: "Femenina",
    styleTag: "Cálida · Cercana",
    sampleText: "Escuchá esta historia porque el final te va a sorprender.",
  },
  {
    id: "es-AR-TomasNeural",
    name: "Tomás",
    locale: "es-AR",
    languageLabel: "Español (Argentina)",
    gender: "Masculina",
    styleTag: "Enérgica · Shorts rápidos",
    sampleText: "Tres datos increíbles que tenés que saber antes de dormir.",
  },
  {
    id: "es-CO-SalomeNeural",
    name: "Salomé",
    locale: "es-CO",
    languageLabel: "Español (Colombia)",
    gender: "Femenina",
    styleTag: "Fresca · Juvenil",
    sampleText: "Quédate hasta el final porque el último dato es el mejor.",
  },
  {
    id: "es-CO-GonzaloNeural",
    name: "Gonzalo",
    locale: "es-CO",
    languageLabel: "Español (Colombia)",
    gender: "Masculina",
    styleTag: "Firme · Narrador clásico",
    sampleText: "La verdad detrás de este fenómeno te dejará pensando hoy.",
  },
  {
    id: "en-US-AriaNeural",
    name: "Aria",
    locale: "en-US",
    languageLabel: "English (US)",
    gender: "Femenina",
    styleTag: "Expressive · Viral Shorts",
    sampleText: "Wait until you hear the hidden truth behind this story.",
  },
  {
    id: "en-US-GuyNeural",
    name: "Guy",
    locale: "en-US",
    languageLabel: "English (US)",
    gender: "Masculina",
    styleTag: "Crisp · Documentary",
    sampleText: "Most people miss this detail, and it changes everything.",
  },
];

export function findCuratedVoice(voiceId: string): CuratedVoice {
  return CURATED_VOICES.find((v) => v.id === voiceId) ?? CURATED_VOICES[0];
}
