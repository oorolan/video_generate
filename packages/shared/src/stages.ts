import type { StageName } from "./schemas.js";

export interface StageDefinition {
  name: StageName;
  label: string;
  agent: string;
  description: string;
  editable: boolean;
  downstream: StageName[];
}

export const STAGE_ORDER: StageName[] = [
  "research",
  "script",
  "voice_subtitles",
  "scenes",
  "assets",
  "render",
  "copy_qa",
  "publish",
];

export const STAGE_DEFINITIONS: Record<StageName, StageDefinition> = {
  research: {
    name: "research",
    label: "Investigación y Tendencias",
    agent: "Researcher & Hook Strategist",
    description: "Investiga el tema, ángulos virales y hechos clave para el gancho inicial.",
    editable: true,
    downstream: ["script", "voice_subtitles", "scenes", "assets", "render", "copy_qa"],
  },
  script: {
    name: "script",
    label: "Guion y Narración",
    agent: "Scriptwriter Agent",
    description: "Estructura hook, desarrollo y CTA optimizado para retención corta.",
    editable: true,
    downstream: ["voice_subtitles", "scenes", "assets", "render", "copy_qa"],
  },
  scenes: {
    name: "scenes",
    label: "Planificación de Escenas",
    agent: "Visual & Scene Planner",
    description: "Define plantilla, transiciones, efecto pixelado y prompts visuales por beat.",
    editable: true,
    downstream: ["assets", "render"],
  },
  assets: {
    name: "assets",
    label: "Assets Visuales y Música",
    agent: "Asset Director",
    description: "Resuelve fondos pixel/gameplay, clips de stock, imágenes IA y música.",
    editable: true,
    downstream: ["render"],
  },
  voice_subtitles: {
    name: "voice_subtitles",
    label: "Voz en Off y Subtítulos",
    agent: "Voice & Alignment Engine",
    description: "Genera el audio TTS y sincroniza los subtítulos palabra por palabra.",
    editable: true,
    downstream: ["scenes", "assets", "render", "copy_qa"],
  },
  render: {
    name: "render",
    label: "Render HyperFrames + FFmpeg",
    agent: "HyperFrames GSAP & FFmpeg Renderer",
    description: "Compone el MP4 adaptativo con Stickman Studio, mezcla efectos sonoros y normaliza audio (-14 LUFS).",
    editable: false,
    downstream: ["copy_qa"],
  },
  copy_qa: {
    name: "copy_qa",
    label: "Copywriting SEO y QA",
    agent: "Social Copywriter & QA",
    description: "Genera títulos, descripciones, hashtags y valida límites de YT/IG/FB.",
    editable: true,
    downstream: [],
  },
  publish: {
    name: "publish",
    label: "Publicación Social",
    agent: "Social Publisher",
    description: "Publica o programa en YouTube Shorts.",
    editable: false,
    downstream: [],
  },
};

export function getDownstreamStages(stage: StageName): StageName[] {
  return STAGE_DEFINITIONS[stage].downstream;
}
