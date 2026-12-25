import { z } from "zod";
import {
  CopyQaStageOutputSchema,
  ResearchStageOutputSchema,
  SceneAnimationSpecSchema,
  ScenePlanItemSchema,
  ScenesStageOutputSchema,
  ScriptStageOutputSchema,
  StickmanOutfitAccessorySchema,
  StickmanMoodSchema,
  TemplateIdSchema,
  buildSpokenSentenceWindows,
  countSvgInternalAnimations,
  countSvgPrimitives,
  extractAnchorPhraseFromText,
  regionToXPercent,
  resolveStickmanStageDimensions,
  sanitizeVectorSvg,
  validateSemanticScenePlan,
  type AssetsStageOutput,
  type CopyQaStageOutput,
  type ProjectConfig,
  type ResearchStageOutput,
  type ResolvedSceneAsset,
  type ScenesStageOutput,
  type ScriptStageOutput,
  type SocialPlatform,
  type StickmanCastMember,
  type TemplateId,
  type VideoAspectRatio,
  type VisualBible,
  type VoiceSubtitlesStageOutput,
} from "@video-gen/shared";
import { resolveBackgroundMusicUrl } from "../media/musicFinder.js";
import { getSupabaseAdmin } from "../supabase.js";
import { evaluateSlideshowRisk } from "./antiSlideshowGate.js";
import { generateImageWithGemini, generateStructuredJson } from "./geminiClient.js";
import {
  downloadInternetMediaLocally,
  resolveVisualStylePromptHint,
  saveGeneratedImageLocally,
  searchInternetMediaForCue,
  searchStockMediaFallback,
  generateCinematicSceneImage,
} from "./imageProviders.js";
import { getActiveUserKeys } from "../userKeysContext.js";

/**
 * Deterministic scene-count guard ported from MIT-licensed
 * `06pratyush/ai-video-pipeline` (`app/backend/pipeline/gemma_client.py:fit_to_scenes`).
 */
export function clampScenePlanCount(
  scenes: ScenesStageOutput["scenes"],
  maxScenes = 100,
): ScenesStageOutput["scenes"] {
  if (scenes.length <= maxScenes) return scenes;
  const clamped = scenes.slice(0, maxScenes);
  const lastTargetEnd = scenes[scenes.length - 1].endSec;
  clamped[clamped.length - 1] = {
    ...clamped[clamped.length - 1],
    endSec: Math.max(clamped[clamped.length - 1].endSec, lastTargetEnd),
  };
  return clamped;
}

export function resolveDesiredSceneCount(
  durationSec: number,
  editingPace: "slow" | "balanced" | "dynamic" = "dynamic",
): number {
  const secPerScene = editingPace === "dynamic" ? 4.0 : editingPace === "slow" ? 6.2 : 5.0;
  const raw = Math.round(Math.max(12, durationSec) / secPerScene);
  return Math.max(4, Math.min(100, raw));
}

export function chunkSpokenWindows<T>(windows: T[], chunkSize = 12): T[][] {
  const size = Math.max(1, chunkSize);
  const out: T[][] = [];
  for (let i = 0; i < windows.length; i += size) {
    out.push(windows.slice(i, i + size));
  }
  return out;
}

/**
 * Aligns planned scenes deterministically to measured TTS `WordTiming[]` windows so every
 * scene's `startSec`, `endSec`, `spokenText`, and `triggerPhrase` match real spoken audio.
 */
export function alignScenesToSpokenWindows(
  scenes: ScenesStageOutput["scenes"],
  voice?: VoiceSubtitlesStageOutput | null,
): ScenesStageOutput["scenes"] {
  if (scenes.length === 0) return scenes;
  const words = voice?.words ?? [];
  if (words.length === 0) {
    return scenes.map((s) => {
      const anchor =
        s.animation?.triggerPhrase?.trim() ||
        (s.spokenText ? extractAnchorPhraseFromText(s.spokenText) : undefined);
      if (!anchor || s.animation?.triggerPhrase) return s;
      return {
        ...s,
        animation: s.animation
          ? { ...s.animation, triggerPhrase: anchor }
          : SceneAnimationSpecSchema.parse({ triggerPhrase: anchor }),
      };
    });
  }

  const windows = buildSpokenSentenceWindows(words, scenes.length, voice?.audioDurationSec);
  if (windows.length === 0) return scenes;

  const matchedCount = Math.min(scenes.length, windows.length);
  const aligned: ScenesStageOutput["scenes"] = [];
  for (let i = 0; i < matchedCount; i += 1) {
    const s = scenes[i]!;
    const w = windows[i]!;
    const isLast = i === matchedCount - 1;
    const endSec = isLast ? windows[windows.length - 1]!.endSec : w.endSec;
    const spokenText = isLast && windows.length > matchedCount
      ? windows.slice(i).map((tail) => tail.spokenText).join(" ")
      : w.spokenText;
    const anchor = s.animation?.triggerPhrase?.trim() || extractAnchorPhraseFromText(spokenText);

    aligned.push({
      ...s,
      startSec: w.startSec,
      endSec: Math.max(w.startSec + 0.05, endSec),
      spokenText,
      animation: s.animation
        ? { ...s.animation, triggerPhrase: anchor }
        : anchor
          ? SceneAnimationSpecSchema.parse({ triggerPhrase: anchor })
          : undefined,
    });
  }
  return aligned;
}

/**
 * Resolves style-specific SVG art direction instructions matching `MotionVisualStyle`.
 */
export function buildSvgStyleDirective(
  visualStyle: string = "flat_vector",
  customVisualStyle?: string,
): string {
  let base: string;
  switch (visualStyle) {
    case "isometric":
      base =
        "ESTILO ISOMÉTRICO 3D (isometric): Proyección axonométrica uniforme a 30°/150° con volumen geométrico claro: cara superior más luminosa, cara izquierda tono medio y cara derecha sombreada; arquitectura, plataformas y objetos técnicos con líneas limpias y perspectiva 3D coherente.";
      break;
    case "line_art":
      base =
        "ESTILO LINE-ART LUMINOSO (line_art): Trazo editorial continuo y estilizado sobre fondo nocturno profundo (#070b1a-#0f172a), siluetas definidas por líneas nítidas brillantes (stroke='#38bdf8' / '#facc15' / '#f8fafc', fill='none' o rellenos translúcidos sutiles), alto contraste y minimalismo dramático.";
      break;
    case "whiteboard":
      base =
        "ESTILO PIZARRA / CÓMIC EDITORIAL (whiteboard): Papel claro o pizarra cálida (#fffbeb / #fef3c7) en sceneBackgroundSvg, ilustraciones estilo boceto con trazo de marcador oscuro (#1e293b, stroke-linecap='round', stroke-linejoin='round'), sombreados rayados o punteados y acentos selectivos de color rotulador.";
      break;
    case "infographics":
      base =
        "ESTILO INFOGRAFÍA VECTORIAL (infographics): Composición limpia editorial de datos, iconos esquemáticos nítidos, flechas vectoriales y jerarquía clara sobre fondo contrastado.";
      break;
    case "flat_vector":
    default:
      base =
        "ESTILO VECTORIAL 2D CEL-SHADED (flat_vector): Ilustración editorial moderna tipo Kurzgesagt/Vox, formas geométricas limpias, gradientes suaves, contornos oscuros definidos y cel-shading multicapa con luz y sombra bien marcadas.";
      break;
  }
  return customVisualStyle?.trim()
    ? `${base}\nINDICACIÓN PERSONALIZADA DEL USUARIO (PRIORIDAD): ${customVisualStyle.trim()}`
    : base;
}

const BatchIdeationSchema = z.object({
  researchSummary: z.string(),
  ideas: z
    .array(
      z.object({
        topic: z.string(),
        title: z.string(),
        instruction: z.string(),
        recommendedTemplate: TemplateIdSchema,
      }),
    )
    .min(2)
    .max(5),
});

export async function generateBatchIdeasAgent(params: {
  prompt: string;
  count: number;
  enableResearch: boolean;
  defaultTemplate: TemplateId;
  language: string;
}) {
  const { data, groundingSources } = await generateStructuredJson({
    systemPrompt: `Eres el Estratega Jefe de Contenido Viral para YouTube Shorts.
Tu trabajo es transformar una instrucción en lenguaje natural en exactamente ${params.count} ideas distintas y virales de videos cortos (${params.language}).
Responde SIEMPRE en JSON válido con las claves: researchSummary (string) e ideas (array de ${params.count} objetos con topic, title, instruction, recommendedTemplate: "hyperframes_motion").`,
    userPrompt: `Instrucción del usuario: "${params.prompt}"
Plantilla preferida: ${params.defaultTemplate}
Idioma: ${params.language}
Genera ${params.count} ángulos diferentes, concretos y con alto potencial de retención.`,
    schema: BatchIdeationSchema,
    useSearchGrounding: params.enableResearch,
  });

  return { ...data, sources: groundingSources };
}

export async function researcherAgent(params: {
  topic: string;
  userInstruction: string;
  language: string;
  enableResearch: boolean;
  referenceContext?: string;
  feedbackPrompt?: string;
}): Promise<ResearchStageOutput> {
  const { data, groundingSources } = await generateStructuredJson({
    systemPrompt: `Eres el Agente 1 (Investigador Editorial y Estratega de Contexto).
Tu trabajo es investigar a fondo el tema (usando búsqueda cuando esté disponible y analizando cualquier material aportado) para que el video NO suene genérico ni fragmentado.
Debes entregar obligatoriamente:
1. "niche": categoría temática precisa.
2. "angle": tesis central o hilo conductor claro con enfoque atractivo para audiencia general.
3. "trendingHooks": 3 frases de apertura distintas que generen curiosidad o impacto sin sensacionalismo vacío.
4. "keyFacts": 4 a 6 puntos verificables y contextualizados en ${params.language} que incluyan:
   - Quién es la persona, autor, obra, versículo o evento mencionado y en qué época/contexto surgió (puesta en contexto esencial para quien ve el video desde cero).
   - Datos concretos, citas explicadas con claridad o hechos históricos/científicos relevantes.
   - Qué enseñanza, contraste o conclusión clave cierra la historia.
5. "recommendedTemplate": "hyperframes_motion".
6. "sources": fuentes reales encontradas o referenciadas.`,
    userPrompt: `Tema: ${params.topic}
Instrucción editorial: ${params.userInstruction}
Idioma: ${params.language}
${params.referenceContext ? `\nMaterial fuente / contexto aportado por el usuario (úsalos como base, verifícalos y amplía su contexto histórico/temático):\n${params.referenceContext.slice(0, 8000)}` : ""}
${params.feedbackPrompt ? `Ajuste solicitado por el usuario: ${params.feedbackPrompt}` : ""}`,
    schema: ResearchStageOutputSchema,
    useSearchGrounding: params.enableResearch,
    temperature: 0.3,
  });

  return {
    ...data,
    sources: groundingSources.length > 0 ? groundingSources : data.sources,
  };
}

const VerbatimSegmentsSchema = z.object({
  title: z.string().min(1),
  hook: z.string().min(1),
  beats: z.array(ScriptStageOutputSchema.shape.beats.element).min(2),
  estimatedDurationSec: z.number().min(5).max(3600),
  cta: z.string(),
});

function summarizeLongTextForPrompt(text: string, maxChars = 6000): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  const headLen = Math.round(maxChars * 0.55);
  const tailLen = Math.round(maxChars * 0.35);
  return `${clean.slice(0, headLen)}\n\n[... sección intermedia omitida (${clean.length} caracteres totales) ...]\n\n${clean.slice(-tailLen)}`;
}

/**
 * Deterministic fallback when segmenting a very long user-provided verbatim script
 * so Agente 2 never fails due to LLM JSON formatting issues.
 */
export function buildDeterministicScriptSegments(
  topic: string,
  fullScript: string,
): ScriptStageOutput {
  const trimmed = fullScript.trim();
  const sentences = trimmed
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const totalWords = trimmed.split(/\s+/).filter(Boolean).length;
  const totalSec = Math.max(15, Math.min(3600, Math.round(totalWords / 2.4)));

  const labels: Array<"hook" | "context" | "body" | "twist" | "cta"> = [
    "hook",
    "context",
    "body",
    "twist",
    "cta",
  ];
  const bucketCount = Math.min(5, Math.max(2, sentences.length));
  const beats: ScriptStageOutput["beats"] = [];

  for (let i = 0; i < bucketCount; i++) {
    const startIdx = Math.floor((i * sentences.length) / bucketCount);
    const endIdx = Math.floor(((i + 1) * sentences.length) / bucketCount);
    const sliceText = sentences.slice(startIdx, endIdx).join(" ").trim() || trimmed.slice(0, 120);
    const summary = sliceText.slice(0, 160);
    const label = i === bucketCount - 1 ? "cta" : labels[Math.min(i, labels.length - 2)];
    beats.push({
      id: `beat-${i + 1}`,
      label,
      text: summary,
      durationSec: Math.max(3, Math.round(totalSec / bucketCount)),
      visualCue: summary,
    });
  }

  return {
    title: topic.slice(0, 90) || "Historia narrada",
    hook: beats[0]?.text || trimmed.slice(0, 120),
    beats,
    fullNarration: trimmed,
    estimatedDurationSec: totalSec,
    cta: beats[beats.length - 1]?.text || "Suscríbete para más.",
  };
}

const ScriptCritiqueSchema = z.object({
  score: z.number().min(0).max(10),
  issues: z.array(z.string()).max(4),
});

export async function scriptwriterAgent(params: {
  topic: string;
  userInstruction: string;
  research?: ResearchStageOutput | null;
  config: ProjectConfig;
  feedbackPrompt?: string;
  previousScript?: ScriptStageOutput | null;
}): Promise<ScriptStageOutput> {
  const preserveVerbatim = Boolean(params.config.preserveVerbatimScript && params.config.providedScript);

  if (preserveVerbatim && params.config.providedScript) {
    const exactScript = params.config.providedScript.trim();
    const wordCount = exactScript.split(/\s+/).filter(Boolean).length;
    const estSeconds = Math.max(15, Math.min(3600, Math.round(wordCount / 2.4)));

    try {
      const { data } = await generateStructuredJson({
        systemPrompt: `Eres el Agente 2 (Script Segmenter).
El usuario entregó su guion exacto (ya guardado aparte en el servidor).
NO devuelvas el campo "fullNarration" ni copies párrafos largos en el JSON.
Solo devuelve JSON compacto con:
- "title": título llamativo (< 90 chars)
- "hook": frase inicial breve (<= 140 chars)
- "beats": 4 a 8 objetos en orden cronológico cubriendo todo el guion { id, label ("hook"|"context"|"body"|"twist"|"cta"), text (resumen fiel de 12-22 palabras conservando personajes, lugares y acciones clave de esa parte), durationSec (suma aprox ${estSeconds}), visualCue (qué personajes, escenario y acción deben verse) }
- "estimatedDurationSec": ${estSeconds}
- "cta": frase breve de cierre`,
        userPrompt: `Tema: ${params.topic}
Instrucción: ${params.userInstruction}
Guion completo (${wordCount} palabras, ~${estSeconds}s):
"""
${summarizeLongTextForPrompt(exactScript, 11000)}
"""
${params.feedbackPrompt ? `Ajuste solicitado: ${params.feedbackPrompt}` : ""}`,
        schema: VerbatimSegmentsSchema,
      });

      return {
        ...data,
        fullNarration: exactScript,
      };
    } catch (err) {
      console.warn(
        "[scriptwriterAgent] Fallback determinista activado para guion largo:",
        (err as Error).message,
      );
      return buildDeterministicScriptSegments(params.topic, exactScript);
    }
  }

  const systemPrompt = `Eres el Agente 2 (Guionista Principal de Documentales y Narrativas Cortas).
Redacta un guion ORIGINAL, completo, claro y autónomo pensado para ser escuchado en voz alta de principio a fin.
REGLAS ESTRICTAS DE CALIDAD:
- Idioma: ${params.config.language}.
- Tono narrativo: ${params.config.tone}.
${params.config.narratorInstructions ? `- Instrucciones de estilo de voz/narrador del usuario: ${params.config.narratorInstructions}` : ""}
- Duración objetivo: ~${params.config.targetDurationSec} segundos (aprox ${Math.round(params.config.targetDurationSec * 2.4)} palabras en fullNarration).
- REGLA VISUAL POR ORACIÓN (CRÍTICA PARA ESCENAS SVG): redacta CADA frase de forma pictórica y concreta (sujetos reales, objetos físicos, criaturas, lugares o acciones visibles en pantalla). EVITA frases genéricas sin imagen mental (ej. "pero esto es muy importante", "la historia cambió para siempre") sin explicar qué ocurre visualmente. Así cada segmento del guion genera una ilustración única y fiel.
- Estilo visual activo: ${params.config.dominantStyle || "flat_vector"}${params.config.customVisualStyle ? ` (${params.config.customVisualStyle})` : ""}.
- PROHIBIDO copiar texto crudo con viñetas (), anotaciones entre corchetes [como estas], comandos del prompt ("genera video de este tema...") ni iniciar o terminar frases cortadas. Reescribe TODO en prosa natural, fluida y didáctica.
${params.config.hyperframesTheme === "stickman_mentality" ? "- ESTILO STICKMAN MENTALITY ACTIVO: estructura el guion con contrastes psicológicos memorables (Iniciador vs Terminador, Motivación vs Disciplina, Esfuerzo invisible vs Resultado) y frases breves reflexivas ideales para comparar dos stickmen o metáforas visuales en fondo oscuro.\n" : ""}- Estructura narrativa OBLIGATORIA en 5 beats (la suma de durationSec ~ ${params.config.targetDurationSec}s):
  1. "hook": Apertura magnética VISUAL e impactante diseñada para retener en los primeros 1.5s–2.0s con un contraste inmediato, paradoja o pregunta visual potente sin decir "Hola chicos" ni rodeos lentos.
  2. "context": Puesta en contexto obligatoria (presenta quién, cuándo, qué obra/pasaje o fenómeno se analiza para que cualquier persona entienda la base desde cero).
  3. "body": Desarrollo profundo y bien conectado de los puntos clave (explica citas o datos con lenguaje claro, mostrando progresión lógica).
  4. "twist": Clímax, contraste revelador o implicación práctica/histórica del tema.
  5. "cta": Conclusión completa que cierre la idea de forma memorable y haga un llamado limpio a seguir/comentar.
- En cada beat incluye un "visualCue" concreto y descriptivo estilo caricatura/ilustración animada (ej. "personaje mirando un televisor retro con estática", "cerebro cartoon con autopistas brillantes") de qué objetos exactos y acciones de personajes deben verse en pantalla. PROHIBIDO inventar porcentajes, estadísticas o cifras si no provienen de la investigación.
- "fullNarration" debe unir exactamente los 5 beats en texto continuo natural listo para TTS sin emojis ni etiquetas de sección.
Devuelve JSON con: title, hook, beats (id, label, text, durationSec, visualCue), fullNarration, estimatedDurationSec, cta.`;

  const userPrompt = `Tema principal: ${params.topic}
Instrucción editorial: ${params.userInstruction}
${params.config.referenceContext ? `\nMaterial fuente de referencia (extrae sus ideas y citas, contextualízalas con tu investigación y NO lo copies literalmente):\n${params.config.referenceContext.slice(0, 8000)}` : ""}
${params.research ? `Investigación del Agente 1:\n- Nicho/Ángulo: ${params.research.niche} — ${params.research.angle}\n- Hechos y contexto investigado:\n  * ${params.research.keyFacts.join("\n  * ")}\n- Hooks sugeridos: ${params.research.trendingHooks.join(" | ")}` : ""}
${params.previousScript ? `Guion anterior a mejorar: ${summarizeLongTextForPrompt(params.previousScript.fullNarration, 3000)}` : ""}
${params.feedbackPrompt ? `Feedback del usuario para regenerar: ${params.feedbackPrompt}` : ""}`;

  const { data } = await generateStructuredJson({
    systemPrompt,
    userPrompt,
    schema: ScriptStageOutputSchema,
    temperature: 0.35,
  });

  // Auto-critica (no bloqueante): puntua el guion contra la instruccion del usuario
  let scriptCritique: { score: number; issues: string[] } | null = null;
  try {
    const crit = await generateStructuredJson<{ score: number; issues: string[] }>({
      systemPrompt: `Eres un Critico Editorial exigente especializado en guiones para video corto.
Evalua el guion de 1 a 10 considerando:
1. COHERENCIA: la narracion sigue una linea logica sin saltos ni frases incompletas.
2. CUMPLIMIENTO: el guion respeta la instruccion editorial del usuario y el feedback recibido.
3. HOOK: los primeros 2 segundos enganchan sin rodeos.
4. PICTORICO: cada frase evoca una imagen concreta (sujetos/acciones visibles), sin abstracciones sin imagen.
5. DURACION: la extension de fullNarration es apropiada para la duracion objetivo.
Si score >= 7, issues debe ser []. Si score < 7, lista maximo 4 problemas concretos y accionables.
Devuelve JSON con: score (number 0-10), issues (string[]).`,
      userPrompt: `Tema: ${params.topic}
Instruccion del usuario: ${params.userInstruction || "(ninguna)"}
${params.feedbackPrompt ? `Feedback del usuario: ${params.feedbackPrompt}` : ""}
Idioma: ${params.config.language}
Guion a evaluar:
${data.fullNarration.slice(0, 6000)}`,
      schema: ScriptCritiqueSchema,
      temperature: 0.2,
    });
    scriptCritique = crit.data;
  } catch (critiqueErr) {
    console.warn("[scriptwriterAgent] Auto-critica fallo (no bloquea el pipeline):", (critiqueErr as Error).message);
  }
  if (scriptCritique && scriptCritique.score < 7 && scriptCritique.issues.length > 0) {
    console.log(`[scriptwriterAgent] Auto-critica score=${scriptCritique.score}/10; regenerando con correcciones...`);
    const revised = await generateStructuredJson({
      systemPrompt,
      userPrompt: `${userPrompt}\n\nCRITICA DE CALIDAD (corrige estos puntos OBLIGATORIAMENTE):\n${scriptCritique.issues.map((i) => `- ${i}`).join("\n")}`,
      schema: ScriptStageOutputSchema,
      temperature: 0.3,
    });
    return revised.data;
  }

  return data;
}

const VALID_ENTITY_ROLES = new Set(["hero", "supporting", "prop", "graphic", "context"]);
const VALID_ENTITY_KINDS = new Set(["character", "object", "graphic", "environment"]);
const VALID_REGIONS = new Set(["left", "center", "right", "upper_left", "upper_right", "background"]);
const VALID_SHOT_TYPES = new Set([
  "establishing_wide",
  "medium_shot",
  "two_shot",
  "over_shoulder",
  "low_angle_hero",
  "close_up",
  "dynamic_action",
]);
const VALID_MOODS = new Set(["celestial", "mystery", "energy", "tech", "nature", "dramatic"]);
const VALID_SFX_CUES = new Set(["none", "whoosh", "whip", "ding", "vineBoom", "uiSwitch"]);
const VALID_CAMERA_MOVES = new Set([
  "parallax_float",
  "punch_in",
  "zoom_out",
  "pan_left",
  "pan_right",
  "shake_impact",
  "tilt_up",
  "tilt_down",
  "dolly_forward",
  "pull_back",
]);
const VALID_SVG_MOTIONS = new Set(["hero_entrance", "float", "walk_bob", "pulse", "shake", "none"]);
const VALID_TRANSITIONS = new Set([
  "cut",
  "fade",
  "zoom_in",
  "zoom_out",
  "slide",
  "whip_pan",
  "zoom_through",
  "impact_flash",
]);
const VALID_WEATHERS = new Set(["clear", "windy", "leaves", "rain", "snow", "embers", "sparks"]);
const VALID_VISUAL_STYLES = new Set(["flat_vector", "isometric", "line_art", "whiteboard", "infographics"]);
const VALID_ATMOSPHERES = new Set([
  "studio_minimal",
  "cyber_grid",
  "dawn_battle",
  "night_camp",
  "ancient_gate",
  "city_modern",
  "space_cosmos",
  "sacred_light",
  "nature_horizon",
]);
const VALID_CELESTIALS = new Set(["none", "sun_rays", "moon_crescent", "starfield", "storm_clouds", "nebula"]);
const VALID_SCENE_PROPS = new Set(["none", "campfire", "floating_cards", "holo_screen", "ancient_tablet", "trophy", "rocket_pad"]);
const VALID_SVG_MOTIFS = new Set(["story_spark", "city_network", "growth_rocket", "brain_idea", "time_clock", "global_world", "team_collab"]);
const VALID_VISUAL_FX = new Set(["none", "light_burst", "speed_lines", "floating_embers", "shockwave_ring", "lightning"]);
const VALID_PROP_INTERACTIONS = new Set(["none", "collide", "orbit", "transfer_beam", "repel", "converge", "stack_rise"]);
const VALID_MG_KINDS = new Set(["none", "planet_rotation", "bar_chart", "comparison", "formula_card", "timeline_arc", "map_route"]);

function coerceCameraMove(val: unknown): string {
  const s = typeof val === "string" ? val.trim() : "";
  if (VALID_CAMERA_MOVES.has(s)) return s;
  if (s === "zoom_in") return "punch_in";
  return "parallax_float";
}

const VALID_TEMPLATES = new Set([
  "animated_story",
  "narrative_scenes",
  "gameplay_pixelated",
  "hyperframes_motion",
]);
const VALID_MUSIC_MOODS = new Set(["epic", "mystery", "calm", "tech", "dramatic", "upbeat"]);
const VALID_VISUAL_TYPES = new Set(["ai_image", "stock_video", "stock_image", "gameplay_loop", "pixel_art"]);
const VALID_AUDIO_EVENT_TYPES = new Set(["whoosh", "whip", "riser", "boom", "ding", "chime", "footsteps", "gasp"]);

export function normalizeSceneRaw(raw: unknown, fallbackBeatId: string, idx = 0): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const sc = { ...(raw as Record<string, unknown>) };
  if (sc.id === undefined || sc.id === null || sc.id === "") {
    sc.id = `scene_${idx + 1}`;
  }
  if (sc.beatId === undefined || sc.beatId === null || sc.beatId === "") {
    sc.beatId = fallbackBeatId;
  }
  if (!VALID_VISUAL_TYPES.has(String(sc.visualType ?? ""))) {
    sc.visualType = "ai_image";
  }
  if (typeof sc.searchQuery !== "string" || !sc.searchQuery.trim()) {
    sc.searchQuery = typeof sc.imagePrompt === "string" ? sc.imagePrompt.slice(0, 40) : "story scene";
  }
  if (sc.animation && typeof sc.animation === "object") {
    const a = { ...(sc.animation as Record<string, unknown>) };
    if (Array.isArray(a.entities)) {
      a.entities = a.entities.map((e, eIdx) => {
        if (!e || typeof e !== "object") return e;
        const ent = { ...(e as Record<string, unknown>) };
        const r = String(ent.role ?? "hero");
        ent.role = VALID_ENTITY_ROLES.has(r) ? r : eIdx === 0 ? "hero" : "supporting";
        const k = String(ent.kind ?? "object");
        ent.kind = VALID_ENTITY_KINDS.has(k) ? k : "object";
        const reg = String(ent.region ?? "center");
        ent.region = VALID_REGIONS.has(reg) ? reg : "center";
        return ent;
      });
    }
    if (Array.isArray(a.audioEvents)) {
      a.audioEvents = a.audioEvents.map((ev) => {
        if (!ev || typeof ev !== "object") return ev;
        const item = { ...(ev as Record<string, unknown>) };
        if (!VALID_AUDIO_EVENT_TYPES.has(String(item.type ?? ""))) {
          item.type = "whoosh";
        }
        return item;
      });
    }
    if (typeof a.cameraIntent === "string") {
      a.cameraIntent = { move: coerceCameraMove(a.cameraIntent), intent: a.cameraIntent.slice(0, 110) };
    } else if (a.cameraIntent && typeof a.cameraIntent === "object") {
      const ci = { ...(a.cameraIntent as Record<string, unknown>) };
      ci.move = coerceCameraMove(ci.move);
      if (ci.targetRegion && !VALID_REGIONS.has(String(ci.targetRegion))) ci.targetRegion = "center";
      a.cameraIntent = ci;
    }
    if (Array.isArray(a.cameraBeats)) {
      const normalizedBeats = a.cameraBeats.map((cb) => {
        if (!cb || typeof cb !== "object") return cb;
        const b = { ...(cb as Record<string, unknown>) };
        const coerced = coerceCameraMove(b.move);
        b.move = coerced === "shake_impact" ? "punch_in" : coerced;
        if (b.targetRegion && !VALID_REGIONS.has(String(b.targetRegion))) b.targetRegion = "center";
        if (typeof b.strength === "number") {
          b.strength = Math.min(0.85, Math.max(0.35, b.strength));
        }
        return b;
      });
      // Keep 1 single calm camera trajectory per scene so Shorts never whiplash left->right mid-clip
      const firstBeat = normalizedBeats[0];
      a.cameraBeats =
        firstBeat && typeof firstBeat === "object"
          ? [{ ...(firstBeat as Record<string, unknown>), startRatio: 0, endRatio: 1 }]
          : normalizedBeats.slice(0, 1);
    }
    if (a.shotType !== undefined) {
      const st = String(a.shotType);
      a.shotType = VALID_SHOT_TYPES.has(st)
        ? st
        : st === "wide_shot"
          ? "establishing_wide"
          : st === "closeup"
            ? "close_up"
            : "medium_shot";
    }
    if (a.mood !== undefined && !VALID_MOODS.has(String(a.mood))) {
      a.mood = "dramatic";
    }
    if (a.sfxCue !== undefined) {
      const cue = String(a.sfxCue);
      a.sfxCue = VALID_SFX_CUES.has(cue)
        ? cue
        : cue.includes("ding") || cue.includes("chime")
          ? "ding"
          : cue.includes("boom")
            ? "vineBoom"
            : "whoosh";
    }
    if (a.cameraMove !== undefined) a.cameraMove = coerceCameraMove(a.cameraMove);
    a.character = "none";
    a.actors = [];
    const textForMotionCheck = `${String(sc.spokenText ?? "")} ${String(sc.imagePrompt ?? "")}`;
    const allowsImpactShake = /(terremoto|sismo|temblor|explosi[oó]n|estruendo|choque|impacto|earthquake)/i.test(
      textForMotionCheck,
    );
    if (a.svgMotion !== undefined && !VALID_SVG_MOTIONS.has(String(a.svgMotion))) {
      a.svgMotion = "hero_entrance";
    } else if (a.svgMotion === "shake" && !allowsImpactShake) {
      a.svgMotion = "hero_entrance";
    }
    if (a.semanticTransition !== undefined && !VALID_TRANSITIONS.has(String(a.semanticTransition))) a.semanticTransition = "fade";
    if (a.weather !== undefined && !VALID_WEATHERS.has(String(a.weather))) a.weather = "clear";
    if (a.visualStyle !== undefined && !VALID_VISUAL_STYLES.has(String(a.visualStyle))) a.visualStyle = "flat_vector";
    if (a.atmosphere !== undefined && !VALID_ATMOSPHERES.has(String(a.atmosphere))) a.atmosphere = "studio_minimal";
    if (a.celestialBody !== undefined && !VALID_CELESTIALS.has(String(a.celestialBody))) a.celestialBody = "none";
    if (a.sceneProp !== undefined && !VALID_SCENE_PROPS.has(String(a.sceneProp))) a.sceneProp = "none";
    if (a.svgMotif !== undefined && !VALID_SVG_MOTIFS.has(String(a.svgMotif))) a.svgMotif = "story_spark";
    if (a.visualFx !== undefined && !VALID_VISUAL_FX.has(String(a.visualFx))) a.visualFx = "none";
    if (a.propInteraction !== undefined && !VALID_PROP_INTERACTIONS.has(String(a.propInteraction))) a.propInteraction = "none";
    if (a.motionGraphic && typeof a.motionGraphic === "object") {
      const mg = { ...(a.motionGraphic as Record<string, unknown>) };
      if (!VALID_MG_KINDS.has(String(mg.kind ?? "none"))) mg.kind = "none";
      a.motionGraphic = mg;
    }
    sc.animation = a;
  }
  return sc;
}

export async function scenePlannerAgent(params: {
  templateId: TemplateId;
  script: ScriptStageOutput;
  config: ProjectConfig;
  voice?: VoiceSubtitlesStageOutput | null;
  feedbackPrompt?: string;
  deferSvgArt?: boolean;
}): Promise<ScenesStageOutput> {
  const isSvgStory = true;
  const isPixel = false;

  const actualDurationSec = params.voice?.audioDurationSec ?? params.script.estimatedDurationSec;
  const desiredWindowCount = resolveDesiredSceneCount(actualDurationSec, params.config.editingPace);
  const spokenWindows = params.voice?.words?.length
    ? buildSpokenSentenceWindows(params.voice.words, desiredWindowCount, actualDurationSec)
    : [];

  const paceGuide =
    spokenWindows.length > 0
      ? `EXACTAMENTE ${spokenWindows.length} escenas sincronizadas a las ventanas reales de audio adjuntas (total ${actualDurationSec.toFixed(2)}s)`
      : params.config.editingPace === "dynamic"
        ? "8 a 14 escenas legibles (~3.8s a 4.8s c/u)"
        : params.config.editingPace === "slow"
          ? "5 a 9 escenas pausadas (~5.5s a 7.0s c/u)"
          : "7 a 12 escenas equilibradas (~4.5s a 5.5s c/u)";
  const customStyleRule = params.config.customVisualStyle
    ? `- INDICACIÓN VISUAL PERSONALIZADA DEL USUARIO (OBLIGATORIA): "${params.config.customVisualStyle}". Aplícala en visualBible.artStyle y en cada imagePrompt.`
    : "";
  const aspectNote =
    params.config.aspectRatio && params.config.aspectRatio !== "9:16"
      ? `- Relación de aspecto objetivo: ${params.config.aspectRatio}.`
      : "";
  const stickmanThemeNote =
    "- ESTILO ÚNICO STICKMAN STUDIO (OBLIGATORIO): define en visualBible.cast de 1 a 5 personajes recurrentes con rol, color, accesorios/vestimenta (crown, royal_robe, shadow_cloak, halo_aura, suit_tie, hoodie, chains_shackles, etc.) y diseño coherente de principio a fin. Cada escena describe escenarios y objetos literales acordes a spokenText (prohibido repetir clichés de gimnasio/bambú/acantilados en historias narrativas).";
  const dominantStyleHint = params.config.dominantStyle
    ? params.config.dominantStyle === "vector_characters"
      ? `- Estilo dominante preferido: "vector_characters" (usa visualStyle="flat_vector" centrado en PERSONAJES expresivos de cuerpo entero definidos en visualBible.characters ejecutando acciones concretas).`
      : `- Estilo dominante preferido por el usuario: "${params.config.dominantStyle}".`
    : "";

  const plannerSystemPrompt = (sceneCountForCall: number) => `Eres el Agente 3 (Director Visual y Storyboarder Cinematográfico para Videos SVG Multicapa).
REGLA SUPREMA DE COMPRENSIÓN SIN AUDIO:
Cada escena corresponde a una frase hablada exacta ("spokenText"). Alguien que vea el video SIN SONIDO debe entender exactamente de qué habla esa frase solo mirando los dibujos y su acción.

PROHIBIDO usar "alex" o un presentador fijo repetido.
REGLAS DE REPRESENTACIÓN LITERAL POR FRASE:
- Si "spokenText" habla de PERSONAS, relaciones, emociones, conversaciones, pareja o acciones humanas (ej. "hablar con la chica que te gusta", "alguien nervioso", "un científico"): incluye esos personajes en "visualBible.characters" (máximo 4 personajes recurrentes con ropa/peinado/corona/colores definidos) y descríbelos en "imagePrompt" realizando la acción exacta (postura, expresión facial, interacción, entorno real como cafetería, parque, templo, cueva o escritorio).
- Si "spokenText" habla de CONCEPTOS abstractos o ideas (ej. "disponibilidad total", "ansiedad vs autenticidad", "cambias el juego"): tradúcelo a una ESCENA VISUAL CONCRETA e inconfundible. PROHIBIDO dibujar círculos vacíos, cápsulas geométricas o nodos abstractos sin rostro/ropa/contexto.

PLANTILLA ACTIVA: ${params.templateId}.
${stickmanThemeNote}
${dominantStyleHint}
${customStyleRule}
${aspectNote}

REGLAS ESTRICTAS DEL PLAN VISUAL:
1. "visualBible": define:
   - "artStyle": "Stickman Studio — Animación Adaptativa por Guion".
   - "palette": 4-5 colores hex armonizados con buen contraste.
   - "cast": array de 1 a 5 personajes recurrentes del guion ({ "castId": "slug_corto", "name": "...", "bodyColor": "#f8fafc", "accentColor": "#facc15", "accessories": ["crown"|"fallen_crown"|"halo_aura"|"royal_robe"|"shadow_cloak"|"dark_horns_aura"|"suit_tie"|"hoodie"|"cap"|"headband"|"chains_shackles"|"sword_shield"|"scroll_book"|"staff"|"briefcase"|"glasses"|"apron"], "scale": 1.0, "defaultMood": "neutral"|"focused"|"awe"|"sorrow"|"angry"|"determined"|"anxious"|"triumph" }).
   - "characters": resumen textual equivalente para compatibilidad.
   - "settings": lista de 2 a 4 AMBIENTES / LOCACIONES recurrentes del guion ({ "name": "...", "architecture": "elementos del lugar, mobiliario, ventanas, paredes o terreno", "lighting": "fuente de luz, sombras y atmósfera" }).
2. Idioma obligatorio en pantalla ("calloutBadge", "infographicTitle", "infographicData[].label", "propText", "motionGraphic.title"): "${params.config.language}".
3. Genera EXACTAMENTE ${sceneCountForCall} escenas en orden cronológico. Si recibes "Ventanas reales medidas de la locución", respeta exactamente sus (startSec, endSec) y copia en cada escena su "spokenText".
4. En cada escena escribe:
   - "imagePrompt" (inglés, 30-50 palabras): describe de forma ULTRA CONCRETA para el ilustrador SVG: [1] Escenario/lugar exacto, [2] Sujetos u objetos centrales con rasgos físicos de visualBible, [3] Acción física literal acorde a "spokenText", [4] Qué elementos internos se animan. PROHIBIDO pedir textos/botones como "Subscribe" dentro de la imagen.
   - "searchQuery" (2-4 palabras descriptivas).
5. En CADA escena define "animation":
   - "narrativeIntent": 1 frase explicando qué ve el espectador y qué idea visual comunica.
   - "hookImpact": true en escena 1 para arranque potente en los primeros 1.5s.
   - "atmosphere": escenario acorde ("studio_minimal", "city_modern", "cyber_grid", "space_cosmos", "sacred_light", "nature_horizon", "night_camp").
   - "entities" (1 a 4 elementos): { id, kind: "character" | "object", label, role: "hero" | "supporting" | "prop" | "graphic" | "context", region: "left" | "center" | "right" | "upper_left" | "upper_right" }.
   - "actors": []
   - "character": "none".
   - "cameraBeats": [{ startRatio: 0, endRatio: 1, move, targetRegion, strength: 0.65 }] con "move" de ("dolly_forward" | "pull_back" | "pan_left" | "pan_right" | "tilt_up" | "tilt_down" | "punch_in"). PROHIBIDO "shake_impact", quakeIntensity > 0 o "shake".
   - "cameraIntent": { move: "dolly_forward"|"pan_left"|"pan_right"|"pull_back"|"punch_in", targetRegion: "center" }.
   - "semanticTransition": "cut" | "fade" | "zoom_in" | "zoom_out" | "slide" | "whip_pan" | "zoom_through" | "impact_flash".
   - "triggerPhrase": 1 a 3 palabras EXACTAS literales de "spokenText".
   - "svgCueReveals": 0 a 2 objetos [{ "cueId": "cue-1", "phrase": "...", "defaultRatio": 0.45 }].
   - "calloutBadge": etiqueta breve (2-4 palabras en ${params.config.language}) SOLO en ~30-45% de las escenas clave (omítelo en la mayoría).
   - "audioEvents" (1 a 2): { type: "whoosh" | "whip" | "riser" | "boom" | "ding" | "chime" | "footsteps" | "gasp", cause, triggerPhrase, atRatio }.
   - "motionGraphic": { kind: "none" } por defecto.
   - "visualStyle": "flat_vector" | "isometric" | "line_art" | "whiteboard" | "infographics".
   - "shotType": alterna entre "establishing_wide", "medium_shot", "two_shot", "over_shoulder", "low_angle_hero", "close_up", "dynamic_action".
   - "mood": SOLO "celestial" | "mystery" | "energy" | "tech" | "nature" | "dramatic".
   - "sfxCue": SOLO "none" | "whoosh" | "whip" | "ding" | "vineBoom" | "uiSwitch".
   - "svgMotion": "hero_entrance" | "float" | "walk_bob" | "pulse".
   - "cameraMove", "weather", "accentColor", "visualFx".
   - "dominantStyle": SOLO uno de ("flat_vector" | "isometric" | "line_art" | "infographics" | "whiteboard").
   - "musicMood": SOLO uno de ("epic" | "mystery" | "calm" | "tech" | "dramatic" | "upbeat").
   - En CADA escena incluye obligatoriamente "id" ("scene_1", "scene_2"...), "beatId" (ej. "${params.script.beats[0]?.id ?? "b1"}") y deja vacíos sceneBackgroundSvg, midgroundSvg y foregroundSvg.
- Si es "gameplay_pixelated": visualType = "gameplay_loop" o "pixel_art", pixelEffect = true.`;

  const preprocessPlanPayload = (raw: unknown, startOffset = 0) => {
    if (!raw || typeof raw !== "object") return raw;
    const obj = { ...(raw as Record<string, unknown>) };
    if (!VALID_TEMPLATES.has(String(obj.templateId ?? ""))) {
      obj.templateId = params.templateId;
    }
    if (!VALID_VISUAL_STYLES.has(String(obj.dominantStyle ?? ""))) {
      obj.dominantStyle = "flat_vector";
    }
    if (!VALID_MUSIC_MOODS.has(String(obj.musicMood ?? ""))) {
      obj.musicMood = "dramatic";
    }
    if (obj.visualBible && typeof obj.visualBible === "object") {
      const vb = { ...(obj.visualBible as Record<string, unknown>) };
      if (typeof vb.artStyle !== "string" || !vb.artStyle.trim()) {
        vb.artStyle = "editorial 2D cel-shaded vector";
      }
      if (Array.isArray(vb.characters)) {
        vb.characters = vb.characters.slice(0, 8).map((ch, ci) => {
          if (typeof ch === "string") return { name: `Personaje ${ci + 1}`, appearance: ch };
          if (!ch || typeof ch !== "object") return { name: `Personaje ${ci + 1}`, appearance: "stylized editorial character" };
          const c = { ...(ch as Record<string, unknown>) };
          const app = c.appearance ?? c.description ?? c.visualDescription ?? c.details ?? c.clothing ?? c.traits;
          c.name = typeof c.name === "string" && c.name.trim() ? c.name : `Personaje ${ci + 1}`;
          c.appearance =
            typeof app === "string" && app.trim()
              ? app
              : Object.entries(c)
                  .filter(([k]) => k !== "name")
                  .map(([k, v]) => `${k}: ${String(v)}`)
                  .join(", ") || "stylized editorial character";
          return c;
        });
      }
      if (Array.isArray(vb.cast)) {
        vb.cast = vb.cast.slice(0, 5).map((member, ci) => {
          const m = member && typeof member === "object" ? { ...(member as Record<string, unknown>) } : {};
          const rawId = typeof m.castId === "string" && m.castId.trim() ? m.castId : `char_${ci + 1}`;
          const castId = rawId.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 30) || `char_${ci + 1}`;
          const rawAcc = Array.isArray(m.accessories) ? m.accessories : [];
          const accessories = rawAcc
            .map((a) => StickmanOutfitAccessorySchema.safeParse(String(a).trim()))
            .filter((r) => r.success)
            .map((r) => r.data)
            .slice(0, 3);
          const moodParsed = StickmanMoodSchema.safeParse(String(m.defaultMood ?? "neutral").trim());
          return {
            castId,
            name: typeof m.name === "string" && m.name.trim() ? m.name.trim().slice(0, 46) : `Personaje ${ci + 1}`,
            bodyColor: /^#[0-9a-fA-F]{3,8}$/.test(String(m.bodyColor ?? "")) ? String(m.bodyColor) : "#f8fafc",
            accentColor: /^#[0-9a-fA-F]{3,8}$/.test(String(m.accentColor ?? "")) ? String(m.accentColor) : "#facc15",
            accessories,
            scale: typeof m.scale === "number" ? Math.max(0.55, Math.min(1.45, m.scale)) : 1,
            defaultMood: moodParsed.success ? moodParsed.data : "neutral",
          };
        });
      }
      obj.visualBible = vb;
    }
    const defaultBeatId = String(params.script.beats[0]?.id ?? "beat-1");
    if (Array.isArray(obj.scenes)) {
      obj.scenes = obj.scenes.map((sc, idx) => {
        const beatFallback = String(
          params.script.beats[Math.min(startOffset + idx, Math.max(0, params.script.beats.length - 1))]?.id ?? defaultBeatId,
        );
        return normalizeSceneRaw(sc, beatFallback, startOffset + idx);
      });
    }
    return obj;
  };

  const runPlannerCall = async (extraFeedback?: string): Promise<ScenesStageOutput> => {
    const combinedFeedback = [params.feedbackPrompt, extraFeedback].filter(Boolean).join(" | ");

    // For >14 scenes, plan in chunks of 12 windows anchored to Chunk 1's VisualBible so 50-100 scene scripts never truncate JSON
    if (spokenWindows.length > 14) {
      const windowChunks = chunkSpokenWindows(spokenWindows, 12);
      const firstWindows = windowChunks[0]!;
      const { data: firstPlan } = await generateStructuredJson({
        model: selectSvgArtModel(getActiveUserKeys()),
        systemPrompt: `${plannerSystemPrompt(firstWindows.length)}\nDevuelve JSON con: templateId, dominantStyle, musicMood, visualBible, pixelIntensity, crtEffect, scenes (ScenePlanItem[]).`,
        userPrompt: `Título: ${params.script.title}
Guion completo: ${summarizeLongTextForPrompt(params.script.fullNarration, 11000)}
Bloque 1 de ${windowChunks.length} — Ventanas reales a planificar (${firstWindows.length} escenas):\n${JSON.stringify(firstWindows.map((w) => ({ sceneIndex: w.index + 1, startSec: w.startSec, endSec: w.endSec, spokenText: w.spokenText })), null, 2)}
Beats:
${JSON.stringify(params.script.beats, null, 2)}
${combinedFeedback ? `Ajuste visual solicitado: ${combinedFeedback}` : ""}`,
        schema: ScenesStageOutputSchema,
        preferQuality: true,
        maxOutputTokens: 16384,
        preprocess: (raw) => preprocessPlanPayload(raw, 0),
      });

      const ChunkScenesSchema = z.object({ scenes: z.array(ScenePlanItemSchema).min(1) });
      const allScenes: ScenesStageOutput["scenes"] = [...firstPlan.scenes];

      const remainingChunks = windowChunks.slice(1);
      for (let i = 0; i < remainingChunks.length; i += 2) {
        const pair = remainingChunks.slice(i, i + 2);
        const pairResults = await Promise.all(
          pair.map(async (winChunk, pairOffset) => {
            const chunkGlobalIdx = i + pairOffset + 1;
            const startSceneNum = winChunk[0]!.index;
            try {
              const { data: chunkData } = await generateStructuredJson({
                model: selectSvgArtModel(getActiveUserKeys()),
                systemPrompt: `${plannerSystemPrompt(winChunk.length)}\nUsa OBLIGATORIAMENTE esta visualBible ya establecida:\n${JSON.stringify(firstPlan.visualBible ?? {})}\nDevuelve SOLO JSON con: { "scenes": ScenePlanItem[] } cubriendo exactamente estas ${winChunk.length} ventanas en orden.`,
                userPrompt: `Título: ${params.script.title}
Bloque ${chunkGlobalIdx + 1} de ${windowChunks.length} — Ventanas reales (${winChunk.length} escenas, ids desde "scene_${startSceneNum + 1}"):\n${JSON.stringify(winChunk.map((w) => ({ sceneIndex: w.index + 1, startSec: w.startSec, endSec: w.endSec, spokenText: w.spokenText })), null, 2)}`,
                schema: ChunkScenesSchema,
                preferQuality: true,
                maxOutputTokens: 16384,
                preprocess: (raw) => preprocessPlanPayload(raw, startSceneNum),
              });
              return chunkData.scenes;
            } catch (err) {
              console.warn(`[scenePlanner] Fallback determinista para bloque ${chunkGlobalIdx + 1}:`, (err as Error).message);
              const shotCycle = ["medium_shot", "close_up", "two_shot", "establishing_wide", "low_angle_hero"] as const;
              const moveCycle = ["dolly_forward", "pan_left", "pan_right", "pull_back", "punch_in"] as const;
              return winChunk.map((w) =>
                ScenePlanItemSchema.parse(
                  normalizeSceneRaw(
                    {
                      id: `scene_${w.index + 1}`,
                      beatId: params.script.beats[0]?.id ?? "beat-1",
                      startSec: w.startSec,
                      endSec: w.endSec,
                      spokenText: w.spokenText,
                      visualType: "ai_image",
                      searchQuery: w.spokenText.split(/\s+/).slice(0, 4).join(" "),
                      imagePrompt: `Editorial 2D cel-shaded vector scene illustrating: ${w.spokenText}. Characters match visualBible cleanly.`,
                      animation: {
                        shotType: shotCycle[w.index % shotCycle.length],
                        cameraMove: moveCycle[w.index % moveCycle.length],
                        weather: "clear",
                        visualStyle: firstPlan.dominantStyle ?? "flat_vector",
                      },
                    },
                    String(params.script.beats[0]?.id ?? "beat-1"),
                    w.index,
                  ),
                ),
              );
            }
          }),
        );
        for (const list of pairResults) {
          allScenes.push(...list);
        }
      }

      return {
        ...firstPlan,
        scenes: clampScenePlanCount(allScenes, 100),
      };
    }

    const { data } = await generateStructuredJson({
      model: selectSvgArtModel(getActiveUserKeys()),
      systemPrompt: `${plannerSystemPrompt(spokenWindows.length || 8)}\nDevuelve JSON con: templateId, dominantStyle, musicMood, visualBible, pixelIntensity, crtEffect, scenes (ScenePlanItem[]).`,
      userPrompt: `Título: ${params.script.title}
Guion completo: ${summarizeLongTextForPrompt(params.script.fullNarration, 11000)}
${spokenWindows.length > 0 ? `Ventanas reales medidas de la locución (${spokenWindows.length} escenas, ${actualDurationSec.toFixed(2)}s reales — respeta 1 escena por ventana):\n${JSON.stringify(spokenWindows.map((w) => ({ sceneIndex: w.index + 1, startSec: w.startSec, endSec: w.endSec, spokenText: w.spokenText })), null, 2)}` : ""}
Beats:
${JSON.stringify(params.script.beats, null, 2)}
${combinedFeedback ? `Ajuste visual solicitado: ${combinedFeedback}` : ""}`,
      schema: ScenesStageOutputSchema,
      preferQuality: true,
      maxOutputTokens: 16384,
      preprocess: (raw) => preprocessPlanPayload(raw, 0),
    });
    return {
      ...data,
      scenes: clampScenePlanCount(data.scenes, 100),
    };
  };

  let data = await runPlannerCall();
  const initialRisk = evaluateSlideshowRisk({
    ...data,
    templateId: params.templateId,
  });
  const minRecommendedScenes =
    isSvgStory && params.script.estimatedDurationSec >= 40 && params.config.editingPace === "dynamic"
      ? 12
      : 0;
  const needsMoreScenes = minRecommendedScenes > 0 && data.scenes.length < minRecommendedScenes;

  if ((initialRisk.verdict === "revise" || needsMoreScenes) && !params.feedbackPrompt && spokenWindows.length <= 14) {
    const extraReason = needsMoreScenes
      ? `Divide el video de ${Math.round(params.script.estimatedDurationSec)}s en al menos ${minRecommendedScenes} escenas para cubrir todo el guion.`
      : "";
    console.warn(
      `[antiSlideshow] Plan inicial con riesgo ${initialRisk.score}/5 (scenes=${data.scenes.length}): ${initialRisk.reasons.join("; ")} ${extraReason}. Refinando...`,
    );
    data = await runPlannerCall(
      `CORRIGE ESTO: ${[...initialRisk.reasons, extraReason].filter(Boolean).join(" ")}`,
    );
  }

  const speechAlignedScenes = alignScenesToSpokenWindows(data.scenes, params.voice);

  const enrichedScenes = speechAlignedScenes.map((s, idx) => {
    const existingSvg = s.animation?.svgMarkup
      ? sanitizeVectorSvg(s.animation.svgMarkup, { defaultViewBox: "0 0 360 360" })
      : null;

    const rawStyle = s.animation?.visualStyle ?? data.dominantStyle ?? "flat_vector";
    const hasRealInfographicData =
      (s.animation?.infographicData?.length ?? 0) > 0 ||
      Boolean(s.animation?.motionGraphic && s.animation.motionGraphic.kind !== "none");
    const safeVisualStyle =
      rawStyle === "infographics" && !hasRealInfographicData
        ? "flat_vector"
        : rawStyle === "vector_characters"
          ? "flat_vector"
          : rawStyle;

    const sanitizedActors = (s.animation?.actors ?? [])
      .filter((a) => a.archetype !== "none")
      .map((a) => ({
        ...a,
        archetype: a.archetype === "alex" ? ("narrator" as const) : a.archetype,
      }));
    const rawChar = s.animation?.character ?? "none";
    const resolvedCharacter =
      rawChar !== "none" && rawChar !== "alex"
        ? rawChar
        : sanitizedActors[0]?.archetype ?? "none";

    return {
      ...s,
      pixelEffect: isPixel ? s.pixelEffect : false,
      overlayText: undefined,
      animation:
        isSvgStory
          ? {
            narratorVisible: false,
            character: resolvedCharacter,
            characterPose: sanitizedActors[0]?.pose ?? s.animation?.characterPose ?? "explaining",
            emotion: sanitizedActors[0]?.emotion ?? s.animation?.emotion ?? "calm",
            actors: sanitizedActors,
            narrativeIntent: s.animation?.narrativeIntent,
            entities: s.animation?.entities?.map((e) =>
              e.kind === "character" && e.archetype === "alex" ? { ...e, archetype: "narrator" as const } : e,
            ),
            cameraIntent: s.animation?.cameraIntent,
            cameraBeats: s.animation?.cameraBeats,
            audioEvents: s.animation?.audioEvents,
            semanticTransition: s.animation?.semanticTransition,
            hookImpact: s.animation?.hookImpact ?? (idx === 0 ? true : undefined),
            propInteraction: s.animation?.propInteraction,
            visualStyle: safeVisualStyle,
            atmosphere: s.animation?.atmosphere ?? "studio_minimal",
            celestialBody: s.animation?.celestialBody ?? "none",
            sceneProp: s.animation?.sceneProp ?? "none",
            propText: s.animation?.propText?.trim() || undefined,
            crowdCount: s.animation?.crowdCount ?? 0,
            svgMotif: s.animation?.svgMotif ?? "story_spark",
            infographicTitle: s.animation?.infographicTitle,
            infographicData: s.animation?.infographicData ?? [],
            motionGraphic: s.animation?.motionGraphic,
            whiteboardCaption: s.animation?.whiteboardCaption,
            shotType: s.animation?.shotType ?? "medium_shot",
            mood: s.animation?.mood ?? "dramatic",
            accentColor: s.animation?.accentColor ?? "#FACC15",
            calloutBadge: s.animation?.calloutBadge?.trim() || undefined,
            triggerPhrase: s.animation?.triggerPhrase?.trim() || undefined,
            cameraMove: s.animation?.cameraMove ?? "parallax_float",
            sfxCue: s.animation?.sfxCue ?? "whoosh",
            visualFx: s.animation?.visualFx ?? "none",
            weather: s.animation?.weather ?? "clear",
            windIntensity: s.animation?.windIntensity,
            quakeIntensity: s.animation?.quakeIntensity,
            timeMood: s.animation?.timeMood,
            actionBeats: s.animation?.actionBeats ?? [],
            svgMotion: s.animation?.svgMotion && s.animation.svgMotion !== "none" ? s.animation.svgMotion : "hero_entrance",
            svgProps: undefined,
            svgMarkup: existingSvg ?? undefined,
            svgCueReveals: s.animation?.svgCueReveals,
            sceneBackgroundSvg: undefined,
            midgroundSvg: undefined,
            foregroundSvg: undefined,
          }
          : s.animation,
    };
  });

  const basePlan: ScenesStageOutput = {
    ...data,
    templateId: params.templateId,
    dominantStyle:
      data.dominantStyle === "vector_characters" ? "flat_vector" : (data.dominantStyle ?? "flat_vector"),
    pixelIntensity: isPixel ? params.config.pixelIntensity : 0,
    crtEffect: isPixel ? params.config.crtEffect : false,
    scenes: enrichedScenes,
  };

  const validated = validateSemanticScenePlan(basePlan);
  if (validated.warnings.length > 0) {
    console.info(`[semanticValidator] ${validated.warnings.join(" | ")}`);
  }

  const skipHeavySvg = Boolean(params.deferSvgArt);

  let withSvgArt = validated.plan.scenes;
  if (isSvgStory && !skipHeavySvg) {
    const svgMap = await enrichStickmanScenesWithStageSvg({
      scenes: validated.plan.scenes,
      script: params.script,
      aspectRatio: params.config.aspectRatio,
      cast: validated.plan.visualBible?.cast ?? [],
      customVisualStyle: params.config.customVisualStyle,
    });
    withSvgArt = validated.plan.scenes.map((sc) => {
      const pair = svgMap.get(sc.id);
      if (!pair || !sc.animation) return sc;
      return {
        ...sc,
        animation: {
          ...sc.animation,
          sceneBackgroundSvg: pair.sceneBackgroundSvg ?? sc.animation.sceneBackgroundSvg,
          svgMarkup: pair.svgMarkup ?? sc.animation.svgMarkup,
        },
      };
    });
  }

  return {
    ...validated.plan,
    scenes: withSvgArt,
  };
}

/**
 * Regenerates a single scene within an existing storyboard while preserving timing and regenerating all 4 SVG layers.
 */
export async function regenerateSingleSceneAgent(params: {
  templateId: TemplateId;
  script: ScriptStageOutput;
  config: ProjectConfig;
  existingPlan: ScenesStageOutput;
  sceneId: string;
  feedbackPrompt?: string;
}): Promise<ScenesStageOutput> {
  const target = params.existingPlan.scenes.find((s) => s.id === params.sceneId);
  if (!target) {
    throw new Error(`No se encontró la escena "${params.sceneId}" para regenerar.`);
  }
  const beat = params.script.beats.find((b) => String(b.id) === String(target.beatId));
  const { data } = await generateStructuredJson({
    systemPrompt: `Eres el Director Visual de VideoForge AI (motor SVG multicapa sincronizado a la voz).
Tu tarea es REDISEÑAR ÚNICAMENTE LA ESCENA "${target.id}" manteniendo exactamente id="${target.id}", beatId="${target.beatId}", startSec=${target.startSec} y endSec=${target.endSec}.
PROHIBIDO usar "alex". Describe en imagePrompt una escena concreta, literal e inconfundible acorde a la frase narrada (con personajes de visualBible si la frase trata de personas, o escenario y objetos literales con partes animables). Deja actors: [] y vacíos sceneBackgroundSvg, midgroundSvg, svgMarkup y foregroundSvg (el ilustrador SVG los dibujará enseguida).
Devuelve el objeto JSON completo de esa única escena (ScenePlanItem).`,
    userPrompt: `Título del video: ${params.script.title}
Biblia visual del video: ${JSON.stringify(params.existingPlan.visualBible ?? {})}
Frase narrada (${target.startSec}s–${target.endSec}s): ${target.spokenText ?? beat?.text ?? target.imagePrompt}
Escena actual: ${JSON.stringify({ ...target, animation: { ...target.animation, svgProps: undefined, svgMarkup: undefined, sceneBackgroundSvg: undefined, midgroundSvg: undefined, foregroundSvg: undefined } })}
Indicaciones del usuario para mejorar esta escena: ${params.feedbackPrompt || "Hazla más expresiva, literal respecto a la frase narrada y con formas claras y animación interna."}`,
    schema: ScenePlanItemSchema,
    preferQuality: true,
    preprocess: (raw) => normalizeSceneRaw(raw, String(target.beatId)),
  });

  const cleanTarget: ScenesStageOutput["scenes"][number] = {
    ...data,
    id: target.id,
    beatId: target.beatId,
    startSec: target.startSec,
    endSec: target.endSec,
    spokenText: data.spokenText?.trim() || target.spokenText,
    pixelEffect: false,
    overlayText: undefined,
    animation: data.animation
      ? {
        ...data.animation,
        actors: [],
        character: "none",
        triggerPhrase: data.animation.triggerPhrase ?? target.animation?.triggerPhrase,
        svgProps: undefined,
        svgMarkup: undefined,
        sceneBackgroundSvg: undefined,
        midgroundSvg: undefined,
        foregroundSvg: undefined,
      }
      : target.animation,
  };

  const singleValidated = validateSemanticScenePlan({
    ...params.existingPlan,
    scenes: [cleanTarget],
  });

  const regeneratedMap = await enrichStickmanScenesWithStageSvg({
    scenes: singleValidated.plan.scenes,
    script: params.script,
    aspectRatio: params.config.aspectRatio,
    cast: params.existingPlan.visualBible?.cast ?? [],
    customVisualStyle: params.config.customVisualStyle,
  });
  const baseSc = singleValidated.plan.scenes[0]!;
  const regenPair = regeneratedMap.get(baseSc.id);
  const regeneratedScene =
    regenPair && baseSc.animation
      ? {
          ...baseSc,
          animation: {
            ...baseSc.animation,
            sceneBackgroundSvg: regenPair.sceneBackgroundSvg ?? baseSc.animation.sceneBackgroundSvg,
            svgMarkup: regenPair.svgMarkup ?? baseSc.animation.svgMarkup,
          },
        }
      : baseSc;

  return {
    ...params.existingPlan,
    scenes: params.existingPlan.scenes.map((s) => (s.id === target.id ? regeneratedScene : s)),
  };
}

const MultiLayerSvgBatchSchema = z.object({
  illustrations: z.array(
    z.object({
      sceneId: z.union([z.string(), z.number()]).transform(String),
      sceneBackgroundSvg: z.string(),
      midgroundSvg: z.string().default(""),
      svgMarkup: z.string(),
      foregroundSvg: z.string().default(""),
    }),
  ),
});

function resolveAspectViewBox(aspectRatio: VideoAspectRatio = "9:16"): string {
  if (aspectRatio === "16:9") return "0 0 1920 1080";
  if (aspectRatio === "1:1") return "0 0 1080 1080";
  return "0 0 1080 1920";
}

export function resolveSceneIllustratorPromptText(
  script: ScriptStageOutput,
  scene: ScenesStageOutput["scenes"][number],
): string {
  if (scene.spokenText?.trim()) return scene.spokenText.trim();
  const beat = script.beats.find((b) => String(b.id) === String(scene.beatId));
  if (beat?.text) return beat.text;
  const totalSec = Math.max(1, script.estimatedDurationSec);
  const ratioStart = Math.max(0, Math.min(1, scene.startSec / totalSec));
  const ratioEnd = Math.max(ratioStart, Math.min(1, scene.endSec / totalSec));
  const startChar = Math.floor(ratioStart * script.fullNarration.length);
  const endChar = Math.min(script.fullNarration.length, Math.ceil(ratioEnd * script.fullNarration.length) + 120);
  return script.fullNarration.slice(Math.max(0, startChar - 40), endChar).trim();
}

const SimpleObjectPropsBatchSchema = z.object({
  props: z.array(
    z.object({
      sceneId: z.union([z.string(), z.number()]).transform(String),
      propId: z.union([z.string(), z.number()]).transform(String).default("prop-1"),
      svgMarkup: z.string(),
    }),
  ),
});

/**
 * Compact batch synthesizer that turns semantic `object` entities (up to 3 per scene)
 * into transparent 360x360 cel-shaded vector props populated into `scene.animation.svgProps`.
 */
export async function enrichScenesWithSimpleObjectProps(
  scenes: ScenesStageOutput["scenes"],
  script: ScriptStageOutput,
  visualBible?: VisualBible,
): Promise<ScenesStageOutput["scenes"]> {
  const propRequests: Array<{
    sceneId: string;
    propId: string;
    objectLabel: string;
    region: "left" | "center" | "right" | "upper_left" | "upper_right" | "background";
    spokenScriptSlice: string;
    accentColor: string;
  }> = [];

  for (const s of scenes) {
    const anim = s.animation;
    if (!anim) continue;
    if ((anim.svgProps?.length ?? 0) > 0 && anim.svgProps!.every((p) => Boolean(p.svgMarkup))) {
      continue;
    }
    const objEntities = (anim.entities ?? []).filter((e) => e.kind === "object").slice(0, 3);
    if (objEntities.length === 0) continue;

    for (let oi = 0; oi < objEntities.length; oi++) {
      const ent = objEntities[oi]!;
      propRequests.push({
        sceneId: s.id,
        propId: ent.id || `prop-${oi + 1}`,
        objectLabel: ent.label || s.searchQuery,
        region: ent.region,
        spokenScriptSlice: resolveSceneIllustratorPromptText(script, s),
        accentColor: anim.accentColor ?? "#FACC15",
      });
    }
  }

  const capped = propRequests.slice(0, 14);
  if (capped.length === 0) return scenes;

  const generatedMap = new Map<string, string>();
  const CHUNK = 7;

  for (let start = 0; start < capped.length; start += CHUNK) {
    const chunk = capped.slice(start, start + CHUNK);
    try {
      const { data } = await generateStructuredJson({
        systemPrompt: `Eres un Diseñador Editorial Senior de Iconografía Vectorial.
Para cada item solicitado, dibuja ÚNICAMENTE el objeto indicado en "objectLabel" con detalle editorial cel-shaded, volumen, luces/brillos (<linearGradient>/<radialGradient> con ids únicos por propId) y contornos limpios (#0f172a, stroke-width 5-6) dentro de viewBox="0 0 360 360".
REGLAS ESTRICTAS:
- PROHIBIDO dibujar humanos, caras anime, ojos, texto largo o cajas/fondos oscuros rectangulares.
- Fondo 100% transparente (NO agregues <rect width="360" height="360"> de fondo).
- Usa 14 a 28 primitivas bien estructuradas (<path>, <circle>, <rect>, <polygon>, <ellipse>) centradas en (180, 180), agregando brillos internos y sombras para que luzca nítido en primer plano.
- Paleta sugerida: ${JSON.stringify(visualBible?.palette ?? ["#0f172a", "#38bdf8", "#facc15", "#f8fafc"])}.
Devuelve JSON: { "props": [{ "sceneId": "...", "propId": "...", "svgMarkup": "<svg viewBox=\\"0 0 360 360\\">...</svg>" }] }.`,
        userPrompt: JSON.stringify(chunk),
        schema: SimpleObjectPropsBatchSchema,
        timeoutMs: 45_000,
        maxOutputTokens: 10240,
        temperature: 0.35,
      });

      for (const item of data.props) {
        const clean = sanitizeVectorSvg(item.svgMarkup, {
          defaultViewBox: "0 0 360 360",
          preserveAspectRatio: "xMidYMid meet",
          idPrefix: `prop-${item.sceneId}-${item.propId}`,
        });
        if (clean && countSvgPrimitives(clean) >= 4) {
          generatedMap.set(`${item.sceneId}::${item.propId}`, clean);
        }
      }
    } catch (err) {
      console.warn(
        "[simpleObjectProps] Fallback sin SVG prop:",
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  return scenes.map((s) => {
    const anim = s.animation;
    if (!anim) return s;
    const objEntities = (anim.entities ?? []).filter((e) => e.kind === "object").slice(0, 3);
    if (objEntities.length === 0) return s;

    const slotX = objEntities.length === 1 ? [50] : objEntities.length === 2 ? [31, 69] : [24, 50, 76];
    const nextProps = objEntities
      .map((ent, oi) => {
        const pid = ent.id || `prop-${oi + 1}`;
        const existing = anim.svgProps?.find((p) => p.id === pid)?.svgMarkup;
        const svgMarkup = generatedMap.get(`${s.id}::${pid}`) ?? existing;
        if (!svgMarkup) return null;
        const xFromRegion = ent.region !== "center" ? regionToXPercent(ent.region) : (slotX[oi] ?? 50);
        return {
          id: pid,
          label: ent.label,
          region: ent.region,
          xPercent: xFromRegion,
          yPercent: ent.region.startsWith("upper") ? 36 : anim.actors.length > 0 ? 44 : 48,
          scale: objEntities.length >= 2 ? 0.96 : 1.05,
          motion: anim.svgMotion ?? "float",
          svgMarkup,
        };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);

    if (nextProps.length === 0) return s;

    return {
      ...s,
      animation: {
        ...anim,
        svgProps: nextProps,
        svgMarkup: anim.svgMarkup ?? nextProps[0]?.svgMarkup,
      },
    };
  });
}

export function selectSvgArtModel(keys?: {
  geminiModel?: string;
  geminiAvailableModels?: string[];
}): string | undefined {
  const available = keys?.geminiAvailableModels ?? [];
  const avail = new Set(available);
  const userChoice = keys?.geminiModel?.trim();

  if (userChoice && !userChoice.includes("lite") && (avail.size === 0 || avail.has(userChoice))) {
    return userChoice;
  }

  for (const candidate of [
    "gemini-2.5-pro",
    "gemini-2.5-flash",
    "gemini-flash-latest",
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite-preview",
    "gemini-3.1-flash-lite",
  ]) {
    if (avail.has(candidate)) return candidate;
  }
  return userChoice || undefined;
}

function pickSvgArtModel(): string | undefined {
  return selectSvgArtModel(getActiveUserKeys());
}

/**
 * Synthesizes a clean style-and-mood-coherent 2-layer backdrop (`bg`, `mid`) specific to a
 * single scene when AI generation drops only background layers, avoiding cross-scene copying.
 */
export function buildProceduralSceneBackdropSvg(
  scene: ScenesStageOutput["scenes"][number],
  aspectRatio: VideoAspectRatio = "9:16",
): { bg: string; mid: string } {
  const viewBox = resolveAspectViewBox(aspectRatio);
  const { width, height } = resolveAspectDimensions(aspectRatio);
  const anim = scene.animation;
  const accent = /^#[0-9a-fA-F]{3,8}$/.test(anim?.accentColor || "") ? anim!.accentColor : "#38BDF8";
  const mood = anim?.mood ?? "dramatic";
  const [topCol, midCol, botCol] =
    mood === "celestial"
      ? ["#0c1445", "#1e1b4b", "#090d1e"]
      : mood === "nature"
        ? ["#052e16", "#064e3b", "#041612"]
        : mood === "tech"
          ? ["#04182b", "#0f172a", "#020617"]
          : mood === "energy"
            ? ["#2e1065", "#4c1d95", "#090d1a"]
            : ["#090d1f", "#1e293b", "#050814"];

  const horizonY = Math.round(height * 0.72);
  const bg = `<svg viewBox="${viewBox}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="proc-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${topCol}"/><stop offset="58%" stop-color="${midCol}"/><stop offset="100%" stop-color="${botCol}"/></linearGradient><radialGradient id="proc-glow" cx="50%" cy="38%" r="48%"><stop offset="0%" stop-color="${accent}" stop-opacity="0.32"/><stop offset="100%" stop-color="${accent}" stop-opacity="0"/></radialGradient></defs><rect width="${width}" height="${height}" fill="url(#proc-sky)"/><circle cx="${Math.round(width * 0.5)}" cy="${Math.round(height * 0.38)}" r="${Math.round(width * 0.45)}" fill="url(#proc-glow)"/></svg>`;

  const mid = `<svg viewBox="${viewBox}" xmlns="http://www.w3.org/2000/svg"><path d="M0 ${horizonY} Q${Math.round(width * 0.25)} ${horizonY - 90} ${Math.round(width * 0.5)} ${horizonY - 25} T${width} ${horizonY - 15} L${width} ${height} L0 ${height} Z" fill="${botCol}" opacity="0.86"/><path d="M0 ${horizonY + 60} Q${Math.round(width * 0.35)} ${horizonY + 10} ${width} ${horizonY + 55} L${width} ${height} L0 ${height} Z" fill="${midCol}" opacity="0.52"/><line x1="0" y1="${horizonY + 60}" x2="${width}" y2="${horizonY + 60}" stroke="${accent}" stroke-width="3" opacity="0.35"/></svg>`;
  return { bg, mid };
}

export function chunkScenesForSvgBatch<T>(items: T[], batchSize = 3): T[][] {
  const size = Math.max(1, batchSize);
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    batches.push(items.slice(i, i + size));
  }
  return batches;
}

function scoreMultiLayerSvg(layers?: {
  bg?: string;
  mid?: string;
  subject?: string;
  fg?: string;
}): number {
  if (!layers) return 0;
  return (
    countSvgPrimitives(layers.bg) +
    countSvgPrimitives(layers.mid) +
    countSvgPrimitives(layers.subject) * 2 +
    countSvgPrimitives(layers.fg) +
    countSvgInternalAnimations(layers.subject) * 6 +
    countSvgInternalAnimations(layers.mid) * 2
  );
}

const SplitEnvironmentLayersSchema = z.object({
  sceneBackgroundSvg: z.string(),
  midgroundSvg: z.string(),
  foregroundSvg: z.string().default(""),
});

const SplitSubjectLayerSchema = z.object({
  svgMarkup: z.string(),
});

function resolveAspectDimensions(aspectRatio: VideoAspectRatio = "9:16"): { width: number; height: number } {
  if (aspectRatio === "16:9") return { width: 1920, height: 1080 };
  if (aspectRatio === "1:1") return { width: 1080, height: 1080 };
  return { width: 1080, height: 1920 };
}

/**
 * Extracts dominant stop/fill palette colors and semantic group IDs from a valid SVG
 * so subsequent scenes reuse consistent colors and character anatomy.
 */
export function extractVisualAnchorFromSvg(svg: string | undefined, maxColors = 8): {
  colors: string[];
  groups: string[];
} {
  if (!svg) return { colors: [], groups: [] };
  const colorCounts = new Map<string, number>();
  for (const m of svg.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
    const hex = m[0].toLowerCase();
    colorCounts.set(hex, (colorCounts.get(hex) ?? 0) + 1);
  }
  const colors = [...colorCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxColors)
    .map(([c]) => c);

  const groups: string[] = [];
  for (const m of svg.matchAll(/<g[^>]*\sid=["']([^"']+)["']/gi)) {
    const id = m[1]?.trim();
    if (id && !groups.includes(id) && groups.length < 8) {
      groups.push(id);
    }
  }
  return { colors, groups };
}

/**
 * Evaluates whether a 4-layer SVG illustration has sufficient geometric detail,
 * animation cues, and focal framing rather than primitive triangle/circle placeholders.
 */
export function evaluateMultiLayerSvgQuality(
  layers: { bg?: string; mid?: string; subject?: string; fg?: string } | undefined,
  aspectRatio: VideoAspectRatio = "9:16",
): { ok: boolean; reasons: string[] } {
  if (!layers) return { ok: false, reasons: ["sin capas SVG"] };
  const reasons: string[] = [];
  const subShapes = countSvgPrimitives(layers.subject);
  const subAnims = countSvgInternalAnimations(layers.subject);
  const bgShapes = countSvgPrimitives(layers.bg);
  const midShapes = countSvgPrimitives(layers.mid);
  const subLen = layers.subject?.length ?? 0;
  const midLen = layers.mid?.length ?? 0;

  if (!layers.bg || bgShapes < 8) reasons.push(`fondo pobre (${bgShapes} primitivas)`);
  if (!layers.mid || midShapes < 10 || midLen < 650) {
    reasons.push(`escenario midground pobre (${midShapes} primitivas, ${midLen} chars)`);
  }
  if (!layers.subject || subShapes < 14 || subLen < 1200) {
    reasons.push(`sujeto demasiado simple (${subShapes} primitivas, ${subLen} chars)`);
  }
  if (layers.subject && !/<(?:linearGradient|radialGradient)\b/i.test(layers.subject)) {
    reasons.push("sujeto plano sin gradientes ni cel-shading");
  }
  if (
    [layers.bg, layers.mid, layers.subject, layers.fg]
      .filter(Boolean)
      .some((l) => /<text\b[^>]*>[\s\S]*?(?:suscr[ií]|subscribe|like|comenta|comparte|s[ií]gueme|http)/i.test(l!))
  ) {
    reasons.push("texto de botón/UI prohibido dentro del SVG");
  }
  if (subAnims < 2) {
    reasons.push(`pocas animaciones SMIL internas (${subAnims})`);
  }
  if (layers.subject) {
    const rectCount = (layers.subject.match(/<rect\b/gi) ?? []).length;
    const curvedPathCount = (layers.subject.match(/<path\b[^>]*\bd\s*=\s*["'][^"']*[cCqQsSaA]/gi) ?? []).length;
    if (rectCount >= 5 && rectCount > curvedPathCount * 1.5 && curvedPathCount < 6) {
      reasons.push(
        `demasiados rectángulos rígidos tipo bloque (${rectCount} rect vs ${curvedPathCount} trazos curvos); dibuja anatomía y formas orgánicas con curvas Q/C`,
      );
    }
  }

  // Reject compositions where >85% of subject Y-coordinates are trapped in bottom 22%
  if (layers.subject) {
    const { height } = resolveAspectDimensions(aspectRatio);
    const yValues: number[] = [];
    for (const m of layers.subject.matchAll(/\b(?:cy|y|y1|y2)=["']([\d.]+)["']/gi)) {
      const y = Number(m[1]);
      if (Number.isFinite(y) && y >= 0 && y <= height) yValues.push(y);
    }
    if (yValues.length >= 6) {
      const heroBandCount = yValues.filter((y) => y >= height * 0.16 && y <= height * 0.78).length;
      if (heroBandCount === 0) {
        reasons.push("sujeto apilado en el borde inferior fuera del foco central");
      }
    }
  }

  return { ok: reasons.length === 0, reasons };
}

export async function enrichScenesWithMultiLayerSvgArt(
  scenes: ScenesStageOutput["scenes"],
  script: ScriptStageOutput,
  visualBible?: VisualBible,
  aspectRatio: VideoAspectRatio = "9:16",
  customVisualStyle?: string,
  narratorInstructions?: string,
): Promise<ScenesStageOutput["scenes"]> {
  const targets = scenes.filter(
    (s) =>
      s.animation &&
      !(s.animation.visualStyle === "infographics" && (s.animation.infographicData?.length ?? 0) > 0) &&
      (!s.animation.sceneBackgroundSvg || !s.animation.svgMarkup),
  );
  if (targets.length === 0) return scenes;

  const viewBox = resolveAspectViewBox(aspectRatio);
  const layoutGuide =
    aspectRatio === "16:9"
      ? "Lienzo horizontal 1920x1080: deja libre el 16% inferior (y > 900) para subtítulos; sitúa el horizonte/piso en y=720..880 y la acción principal entre x=260..1660, y=140..860."
      : aspectRatio === "1:1"
        ? "Lienzo cuadrado 1080x1080: deja libre el 18% inferior (y > 885) para subtítulos; sitúa el horizonte/piso en y=720..860 y la acción principal entre x=140..940, y=120..850."
        : "Lienzo vertical 1080x1920: deja libre el 18% superior (y: 0..345) abierto para subtítulos; sitúa el horizonte/suelo en y=1320..1580 y los personajes/objetos GRANDES y centrados ocupando y=420..1460, x=110..970 (NUNCA apilados abajo en y>1500).";

  const svgModel = pickSvgArtModel();
  const svgMap = new Map<
    string,
    { bg?: string; mid?: string; subject?: string; fg?: string }
  >();
  let visualAnchorHint = "";

  const serializedBible = JSON.stringify(
    visualBible ?? {
      artStyle: customVisualStyle || "rich layered editorial 2D vector illustration",
      palette: ["#0f172a", "#38bdf8", "#facc15", "#f8fafc"],
      characters: [],
      settings: [],
    },
  );
  const creatorBriefLine = narratorInstructions?.trim()
    ? `Pedido exacto del creador para este video: "${narratorInstructions.trim().slice(0, 400)}"`
    : "";

  const buildBriefForScene = (s: ScenesStageOutput["scenes"][number]) => {
    const idx = scenes.findIndex((item) => item.id === s.id);
    const prevScene = idx > 0 ? scenes[idx - 1] : undefined;
    const visualStyle = s.animation?.visualStyle ?? "flat_vector";
    return {
      visualStyle,
      styleDirective: buildSvgStyleDirective(visualStyle, customVisualStyle),
      brief: {
        sceneId: s.id,
        spokenScriptSlice: resolveSceneIllustratorPromptText(script, s),
        triggerPhrase: s.animation?.triggerPhrase,
        svgCueReveals: s.animation?.svgCueReveals ?? [],
        narrativeIntent: s.animation?.narrativeIntent,
        description: s.imagePrompt,
        previousSceneContext: prevScene
          ? {
              sceneId: prevScene.id,
              spokenSlice: resolveSceneIllustratorPromptText(script, prevScene),
              settingDescription: prevScene.imagePrompt,
            }
          : null,
        entities: (s.animation?.entities ?? []).map((e) => ({
          kind: e.kind,
          label: e.label,
          region: e.region,
        })),
        visualStyle,
        shotType: s.animation?.shotType ?? "medium_shot",
        mood: s.animation?.mood ?? "dramatic",
        weather: s.animation?.weather ?? "clear",
        accentColor: s.animation?.accentColor ?? "#FACC15",
      },
    };
  };

  const mergeLayers = (
    sceneId: string,
    candidate: { bg?: string; mid?: string; subject?: string; fg?: string },
  ) => {
    const prev = svgMap.get(sceneId);
    if (!prev || scoreMultiLayerSvg(candidate) >= scoreMultiLayerSvg(prev)) {
      svgMap.set(sceneId, {
        bg: candidate.bg ?? prev?.bg,
        mid: candidate.mid ?? prev?.mid,
        subject: candidate.subject ?? prev?.subject,
        fg: candidate.fg ?? prev?.fg,
      });
    }
  };

  const requestSvgBatch = async (
    batchScenes: ScenesStageOutput["scenes"][number][],
    extraHint?: string,
  ) => {
    const briefs = batchScenes.map((s) => buildBriefForScene(s));
    const leadBrief = briefs[0]!;
    const sceneIdsCsv = batchScenes.map((s) => `"${s.id}"`).join(", ");
    const cueNotes = briefs
      .filter((b) => b.brief.svgCueReveals.length > 0)
      .map(
        (b) =>
          `${b.brief.sceneId}: usa <g id="${b.brief.svgCueReveals[0]?.cueId ?? "cue-1"}"> para "${b.brief.svgCueReveals[0]?.phrase}"`,
      )
      .join("; ");

    const { data } = await generateStructuredJson({
      model: svgModel,
      preferQuality: true,
      systemPrompt: `Eres un Ilustrador Editorial Vectorial Senior (nivel Kurzgesagt / Vox).
Ilustra LAS ${batchScenes.length} ESCENAS (${sceneIdsCsv}) del video "${script.title}" en 4 CAPAS SVG coordinadas usando exactamente viewBox="${viewBox}" (SIN imágenes externas, SIN <script>, SIN bloques de texto largos).
${creatorBriefLine}

REGLA DE COMPRENSIÓN SIN AUDIO Y CONTINUIDAD AMBIENTAL (CRÍTICA):
Quien vea cada ilustración SIN escuchar el audio debe reconocer al instante los personajes, animales y objetos concretos mencionados en "spokenScriptSlice" y sentir un AMBIENTE rico, detallado y coherente con "visualBible.settings" y "previousSceneContext".
Dibuja tanto la escena/objetos concretos como el entorno que los rodea (arquitectura, muebles, ventanas con luz, suelo con líneas de perspectiva, árboles, cielo o techo detallado).

ESTILO Y COORDENADAS:
${leadBrief.styleDirective}
${layoutGuide}

BIBLIA VISUAL Y DE AMBIENTES OBLIGATORIA (MANTÉN ROPA, COLORES Y RASGOS IDÉNTICOS EN TODAS LAS ESCENAS):
${serializedBible}
${visualAnchorHint ? `\nANCLA DE CONSISTENCIA DE ESCENA 1 (reutiliza estos tonos exactos y estilo): ${visualAnchorHint}` : ""}

REQUISITOS ESTRICTOS DE ANATOMÍA, OBJETOS Y DETALLE (PROHIBIDO FORMAS ABSTRACTAS NI BLOQUES TIPO LEGO):
- PROHIBIDO representar un personaje u animal con un solo círculo, óvalo, triángulo o rectángulos rígidos (<rect> tipo Lego/robot plano).
  * Personas: traza siluetas orgánicas con curvas suaves (<path d="M... Q/C ...">), torso con ropa/pliegues/cinturón, cuello, cabeza proporcionada (~1/6 del cuerpo), peinado/sombrero/corona idéntico entre escenas, cejas, ojos con esclerótica y pupilas, expresión facial acorde, brazos articulados curvos y manos sujetando props.
  * Animales/objetos/metáforas concretas (ej. cerebro con engranajes, extintor, casco, planos, balanza, pergamino, león, gallina): silueta inconfundible e internos ricos con sombras de contacto opacity="0.22".
- NUNCA metas un <rect> opaco cubriendo todo el lienzo en "midgroundSvg" ni "svgMarkup" (deben ser 100% transparentes para no tapar el fondo ni destruir el parallax).
- AMBIENTE RICO EN DETALLES: el fondo y el plano medio NO pueden ser 3 rectángulos vacíos; agrega haces de luz, ramas, mobiliario, estanterías, ventanas y profundidad.
- ARQUITECTURA MODULAR: cuando existan elementos repetidos/simétricos, defínelos en <defs><g id="pieza-..."> y reutilízalos con <use href="#pieza-..." />; usa <linearGradient> / <radialGradient> con fill="url(#...)".
${cueNotes ? `- REVELADO POR PALABRA: ${cueNotes}` : ""}

ANIMACIÓN INTERNA SUAVE (SIN TEMBLORES NI SALTOS BRUSCOS):
- En cada "svgMarkup" incluye 2 a 4 etiquetas <animateTransform> o <animate> suaves (repeatCount="indefinite", dur="2.2s" a "4.5s", desplazamiento <=12px, rotación <=8°).
${extraHint ? `- CORRECCIÓN OBLIGATORIA RESPECTO AL INTENTO ANTERIOR: ${extraHint}` : ""}

LAS 4 CAPAS POR CADA ESCENA (todas con viewBox="${viewBox}"):
1. "sceneBackgroundSvg" (Capa 1 - Fondo lejano atmosférico, 10-18 primitivas): cielo/paredes/luz con gradientes cubriendo el viewBox.
2. "midgroundSvg" (Capa 2 - Ambiente de "spokenScriptSlice", 14-26 primitivas, >=800 chars, FONDO TRANSPARENTE).
3. "svgMarkup" (Capa 3 - Sujetos y acción literal, 20-42 primitivas, >=1400 chars + >=2 <animate>/<animateTransform>, FONDO TRANSPARENTE, centrada en área focal).
4. "foregroundSvg" (Capa 4 - Primer plano 2.5D opcional, 4-8 primitivas, FONDO TRANSPARENTE).

Devuelve JSON con EXACTAMENTE ${batchScenes.length} elementos en "illustrations" (uno por cada sceneId en [${sceneIdsCsv}]):
{ "illustrations": [{ "sceneId": "...", "sceneBackgroundSvg": "<svg ...>", "midgroundSvg": "<svg ...>", "svgMarkup": "<svg ...>", "foregroundSvg": "..." }] }`,
      userPrompt: JSON.stringify(
        batchScenes.length === 1 ? briefs[0]!.brief : { scenes: briefs.map((b) => b.brief) },
      ),
      schema: MultiLayerSvgBatchSchema,
      timeoutMs: batchScenes.length > 1 ? 115_000 : 85_000,
      maxOutputTokens: batchScenes.length > 1 ? 32768 : 16384,
      temperature: 0.42,
    });

    for (let bi = 0; bi < batchScenes.length; bi++) {
      const targetSc = batchScenes[bi]!;
      const item =
        data.illustrations.find((it) => it.sceneId === targetSc.id) ??
        (batchScenes.length === 1 ? data.illustrations[0] : data.illustrations[bi]);
      if (!item) continue;

      mergeLayers(targetSc.id, {
        bg: sanitizeVectorSvg(item.sceneBackgroundSvg, {
          defaultViewBox: viewBox,
          preserveAspectRatio: "xMidYMid slice",
          stripUiTextNoise: true,
        }) ?? undefined,
        mid: sanitizeVectorSvg(item.midgroundSvg, {
          defaultViewBox: viewBox,
          preserveAspectRatio: "xMidYMid slice",
          stripUiTextNoise: true,
          stripLayerBackdrop: true,
        }) ?? undefined,
        subject: sanitizeVectorSvg(item.svgMarkup, {
          defaultViewBox: viewBox,
          preserveAspectRatio: "xMidYMid meet",
          stripUiTextNoise: true,
          stripLayerBackdrop: true,
        }) ?? undefined,
        fg: sanitizeVectorSvg(item.foregroundSvg, {
          defaultViewBox: viewBox,
          preserveAspectRatio: "xMidYMid slice",
          stripUiTextNoise: true,
          stripLayerBackdrop: true,
        }) ?? undefined,
      });
    }
  };

  const requestSplitFallback = async (s: ScenesStageOutput["scenes"][number]) => {
    const { styleDirective, brief } = buildBriefForScene(s);
    const [envRes, subRes] = await Promise.all([
      generateStructuredJson({
        model: svgModel,
        preferQuality: true,
        systemPrompt: `Eres Director de Escenarios SVG (viewBox="${viewBox}"). ${creatorBriefLine}
Genera ÚNICAMENTE las 3 capas de ambiente (sceneBackgroundSvg 10-18 primitivas, midgroundSvg 14-26 primitivas >=800 chars transparente, foregroundSvg 4-8 primitivas transparente) fieles a "${brief.spokenScriptSlice}" y ${serializedBible}. Estilo: ${styleDirective}.`,
        userPrompt: JSON.stringify(brief),
        schema: SplitEnvironmentLayersSchema,
        timeoutMs: 65_000,
        maxOutputTokens: 10240,
        temperature: 0.4,
      }),
      generateStructuredJson({
        model: svgModel,
        preferQuality: true,
        systemPrompt: `Eres Ilustrador Principal SVG Senior (viewBox="${viewBox}", fondo TRANSPARENTE). ${creatorBriefLine}
Dibuja "svgMarkup" (22-42 primitivas detalladas, >=1400 chars + >=2 <animateTransform>/<animate> suaves de dur="2.2s..4.2s") fiel a "${brief.spokenScriptSlice}".
BIBLIA VISUAL OBLIGATORIA (mantén personajes/colores idénticos): ${serializedBible}
${visualAnchorHint ? `ANCLA VISUAL DE ESCENA 1: ${visualAnchorHint}` : ""}
PROHIBIDO simplificar personas/animales/objetos en 1 triángulo, óvalo o rectángulo: dibuja anatomía completa, detalles internos y acción literal en el foco central. ${layoutGuide} ${brief.svgCueReveals.length > 0 ? `Usa <g id="cue-1"> para elementos ligados a "${brief.svgCueReveals[0]?.phrase}".` : ""}`,
        userPrompt: JSON.stringify(brief),
        schema: SplitSubjectLayerSchema,
        timeoutMs: 65_000,
        maxOutputTokens: 10240,
        temperature: 0.4,
      }),
    ]);

    mergeLayers(s.id, {
      bg: envRes?.data
        ? sanitizeVectorSvg(envRes.data.sceneBackgroundSvg, {
            defaultViewBox: viewBox,
            preserveAspectRatio: "xMidYMid slice",
            stripUiTextNoise: true,
          }) ?? undefined
        : undefined,
      mid: envRes?.data
        ? sanitizeVectorSvg(envRes.data.midgroundSvg, {
            defaultViewBox: viewBox,
            preserveAspectRatio: "xMidYMid slice",
            stripUiTextNoise: true,
            stripLayerBackdrop: true,
          }) ?? undefined
        : undefined,
      fg: envRes?.data
        ? sanitizeVectorSvg(envRes.data.foregroundSvg, {
            defaultViewBox: viewBox,
            preserveAspectRatio: "xMidYMid slice",
            stripUiTextNoise: true,
            stripLayerBackdrop: true,
          }) ?? undefined
        : undefined,
      subject: subRes?.data
        ? sanitizeVectorSvg(subRes.data.svgMarkup, {
            defaultViewBox: viewBox,
            preserveAspectRatio: "xMidYMid meet",
            stripUiTextNoise: true,
            stripLayerBackdrop: true,
          }) ?? undefined
        : undefined,
    });
  };

  let lastGenerationError: unknown = null;

  const repairWeakScene = async (sc: ScenesStageOutput["scenes"][number]) => {
    const cur = svgMap.get(sc.id);
    const quality = evaluateMultiLayerSvgQuality(cur, aspectRatio);
    if (quality.ok) return;

    try {
      await new Promise((r) => setTimeout(r, 450));
      await requestSvgBatch(
        [sc],
        `La escena ${sc.id} falló por: ${quality.reasons.join(", ")}. Dibuja figuras completas reconocibles centradas en la escena fieles a "${resolveSceneIllustratorPromptText(script, sc)}" con >=20 primitivas en svgMarkup (>=1400 chars), >=14 en midgroundSvg (>=800 chars), >=10 en sceneBackgroundSvg y >=2 <animate>/<animateTransform> suaves.`,
      );
      const afterSingle = evaluateMultiLayerSvgQuality(svgMap.get(sc.id), aspectRatio);
      if (afterSingle.ok) return;
    } catch (err) {
      lastGenerationError = err;
    }

    try {
      await new Promise((r) => setTimeout(r, 450));
      await requestSplitFallback(sc);
    } catch (err) {
      lastGenerationError = err;
      console.warn(
        `[multiLayerSvg] Reintento dividido fallido para ${sc.id}:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  };

  // 1. Illustrate scene 1 first to extract color & group anchor and fail fast if quota is dead
  if (targets[0]) {
    try {
      await requestSvgBatch([targets[0]]);
    } catch (err) {
      lastGenerationError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/Gemini quota exhausted across all available models/i.test(msg)) {
        throw new Error(
          `No se pudieron generar las ilustraciones SVG porque se agotó la cuota de todos tus modelos Gemini. Cambia tu Gemini API Key en Configuración o espera el reinicio de cuota. (${msg.slice(0, 160)})`,
        );
      }
      console.warn(
        `[multiLayerSvg] Error en escena ancla ${targets[0].id}:`,
        msg,
      );
    }
    await repairWeakScene(targets[0]);
    const anchorLayers = svgMap.get(targets[0].id);
    const anchor = extractVisualAnchorFromSvg(anchorLayers?.subject);
    if (anchor.colors.length > 0 || anchor.groups.length > 0) {
      visualAnchorHint = `paleta=${anchor.colors.join(", ")}${anchor.groups.length > 0 ? ` | grupos=<${anchor.groups.join(", ")}>` : ""}`;
    }
  }

  // 2. Illustrate remaining scenes 1 scene per JSON call in waves of 3 (scales cleanly to 50-100 scenes without truncation)
  const remainingWaves = chunkScenesForSvgBatch(targets.slice(1), 3);
  for (const wave of remainingWaves) {
    await new Promise((r) => setTimeout(r, 300));
    await Promise.all(
      wave.map(async (sc) => {
        try {
          await requestSvgBatch([sc]);
        } catch (err) {
          lastGenerationError = err;
          console.warn(
            `[multiLayerSvg] Error en escena ${sc.id}:`,
            err instanceof Error ? err.message : String(err),
          );
        }
        if (!evaluateMultiLayerSvgQuality(svgMap.get(sc.id), aspectRatio).ok) {
          await repairWeakScene(sc);
        }
      }),
    );
  }

  // Never silently render empty 0/0/0 placeholder stickmen when ZERO SVG scenes were generated
  const validGeneratedScenes = targets.filter((t) => {
    const layers = svgMap.get(t.id);
    return Boolean(layers?.subject && (layers.bg || layers.mid));
  });
  if (targets.length > 0 && validGeneratedScenes.length === 0) {
    const rawMsg = lastGenerationError instanceof Error ? lastGenerationError.message : String(lastGenerationError ?? "");
    const isQuota = /quota|429|RESOURCE_EXHAUSTED|exhausted/i.test(rawMsg);
    throw new Error(
      isQuota
        ? `No se pudieron generar las ilustraciones SVG porque se agotó la cuota de tus modelos Gemini. Cambia tu Gemini API Key en Configuración o espera el reinicio de cuota. (${rawMsg.slice(0, 180)})`
        : `No se pudieron generar las ilustraciones SVG para las escenas del video (${rawMsg.slice(0, 200) || "sin respuesta del modelo"}).`,
    );
  }

  return scenes.map((s) => {
    const layers = svgMap.get(s.id);
    if (!s.animation) return s;
    const proc =
      !layers?.bg || !layers?.mid ? buildProceduralSceneBackdropSvg(s, aspectRatio) : null;
    const mergedBg = layers?.bg ?? s.animation.sceneBackgroundSvg ?? proc?.bg;
    const mergedMid = layers?.mid ?? s.animation.midgroundSvg ?? proc?.mid;
    const mergedSub = layers?.subject ?? s.animation.svgMarkup;
    const mergedFg = layers?.fg ?? s.animation.foregroundSvg;
    if (!mergedBg && !mergedMid && !mergedSub) return s;
    return {
      ...s,
      animation: {
        ...s.animation,
        sceneBackgroundSvg: mergedBg,
        midgroundSvg: mergedMid,
        svgMarkup: mergedSub,
        foregroundSvg: mergedFg,
      },
    };
  });
}

const PALETTES: Array<[string, string]> = [
  ["#0f172a", "#312e81"],
  ["#111827", "#065f46"],
  ["#1e1b4b", "#701a75"],
  ["#090d16", "#1d4ed8"],
];

/**
 * Pure animated-SVG backdrop descriptor used so Remotion renders multi-layer
 * AI-generated SVG compositions without raster stock photos or AI image calls.
 */
export function buildPureSvgSceneAsset(sceneId: string, index: number): ResolvedSceneAsset {
  return {
    sceneId,
    assetType: "gradient",
    url: `gradient://${index}`,
    source: "fallback",
    fallbackColors: PALETTES[index % PALETTES.length],
  };
}

const StickmanStageSvgBatchSchema = z.object({
  stages: z.array(
    z.object({
      sceneId: z.union([z.string(), z.number()]).transform(String),
      backdropSvg: z.string().default(""),
      stagePropSvg: z.string().default(""),
    }),
  ),
});

/**
 * Generates clean semantic stage environments and script-specific objects in SVG
 * (`backdropSvg` + `stagePropSvg`) aligned to Stickman Studio aspect dimensions,
 * strictly excluding embedded characters so v2 modular Stickman actors own foreground acting.
 */
export async function enrichStickmanScenesWithStageSvg(params: {
  scenes: ScenesStageOutput["scenes"];
  script: ScriptStageOutput;
  aspectRatio: VideoAspectRatio;
  cast: StickmanCastMember[];
  customVisualStyle?: string;
  onProgress?: (done: number, total: number) => Promise<void>;
}): Promise<Map<string, { sceneBackgroundSvg?: string; svgMarkup?: string }>> {
  const result = new Map<string, { sceneBackgroundSvg?: string; svgMarkup?: string }>();
  if (params.scenes.length === 0) return result;

  const activeKeys = getActiveUserKeys();
  if (!activeKeys.geminiApiKey) {
    return result;
  }

  const stageDims = resolveStickmanStageDimensions(params.aspectRatio);
  const svgModel = selectSvgArtModel(activeKeys);
  const batches = chunkScenesForSvgBatch(params.scenes, 4);
  let completed = 0;

  for (const batch of batches) {
    const briefs = batch.map((s) => ({
      sceneId: s.id,
      spokenText: resolveSceneIllustratorPromptText(params.script, s),
      imagePrompt: s.imagePrompt,
      narrativeIntent: s.animation?.narrativeIntent,
      entities: (s.animation?.entities ?? []).map((e) => `${e.kind}:${e.label}`),
    }));

    try {
      const { data } = await generateStructuredJson({
        model: svgModel,
        preferQuality: true,
        maxOutputTokens: 16384,
        timeoutMs: 65_000,
        systemPrompt: `Eres Director de Escenografía SVG para Stickman Studio (${params.script.title}).
Lienzo exacto: viewBox="${stageDims.viewBox}", línea del suelo en y=${stageDims.groundY}.
Para cada escena entrega:
1. "backdropSvg": arquitectura ambiental, horizonte, cielo, cámara, pilares, nubes, ciudad, templo o iluminación de fondo usando gradientes y formas limpias (<svg viewBox="${stageDims.viewBox}">...</svg>), SIN un <rect> opaco que tape todo el cuadro.
2. "stagePropSvg": los OBJETOS ESCENOGRÁFICOS LITERALES mencionados en spokenText (ej. trono de oro sobre el planeta, corona caída, cadenas rotas, balanza judicial, portal de luz descendente, escritorio, libro, etc.) apoyados sobre y=${stageDims.groundY} (<svg viewBox="${stageDims.viewBox}">...</svg>).
REGLA CRÍTICA: PROHIBIDO dibujar muñecos, stickman, humanos ni siluetas de personas dentro del SVG; tampoco pongas <text>, carteles tipo "ESCENA X" ni <script>. Los personajes Stickman articulados actuarán encima en primer plano.`,
        userPrompt: `Elenco del guion: ${JSON.stringify(params.cast.map((c) => `${c.name} (${c.castId})`))}${params.customVisualStyle ? `\nEstilo adicional: ${params.customVisualStyle}` : ""}\nEscenas:\n${JSON.stringify(briefs, null, 2)}`,
        schema: StickmanStageSvgBatchSchema,
      });

      for (let i = 0; i < data.stages.length; i++) {
        const st = data.stages[i]!;
        const targetId = st.sceneId || batch[i]?.id;
        if (!targetId) continue;
        const cleanBg = st.backdropSvg
          ? sanitizeVectorSvg(st.backdropSvg, {
              defaultViewBox: stageDims.viewBox,
              preserveAspectRatio: "xMidYMid slice",
              idPrefix: `${targetId}-bg`,
              stripUiTextNoise: true,
              stripLayerBackdrop: true,
            })
          : null;
        const cleanProp = st.stagePropSvg
          ? sanitizeVectorSvg(st.stagePropSvg, {
              defaultViewBox: stageDims.viewBox,
              preserveAspectRatio: "xMidYMid meet",
              idPrefix: `${targetId}-prop`,
              stripUiTextNoise: true,
              stripLayerBackdrop: true,
            })
          : null;
        if (cleanBg || cleanProp) {
          result.set(targetId, {
            sceneBackgroundSvg: cleanBg ?? undefined,
            svgMarkup: cleanProp ?? undefined,
          });
        }
      }
    } catch (err) {
      console.warn(
        `[stickmanStageSvg] Batch fallback:`,
        err instanceof Error ? err.message : String(err),
      );
    }
    completed += batch.length;
    if (params.onProgress) {
      await params.onProgress(completed, params.scenes.length);
    }
  }

  return result;
}

export async function assetDirectorAgent(params: {
  userId: string;
  projectId: string;
  scenesPlan: ScenesStageOutput;
  config?: ProjectConfig;
  script?: ScriptStageOutput;
  enableSvgFallback?: boolean;
}): Promise<AssetsStageOutput & { updatedScenesPlan?: ScenesStageOutput }> {
  const supabase = getSupabaseAdmin();
  const aspectRatio = params.config?.aspectRatio || "9:16";
  const musicEnabled = params.config?.musicEnabled ?? true;

  const { data: userAssets } = await supabase
    .from("assets")
    .select("*")
    .eq("user_id", params.userId)
    .order("created_at", { ascending: false })
    .limit(50);

  const library = (userAssets ?? []) as Array<{
    id: string;
    kind: string;
    public_url: string;
    tags: string[];
    name: string;
  }>;

  const musicMatch = library.find((a) => a.kind === "music");
  const loopMatch = library.find((a) => a.kind === "gameplay" || a.kind === "pixel_loop");
  const backgroundLoopUrl = loopMatch?.public_url;

  const sceneAssets: ResolvedSceneAsset[] = params.scenesPlan.scenes.map((scene, i) =>
    buildPureSvgSceneAsset(scene.id, i),
  );

  let updatedScenesPlan: ScenesStageOutput | undefined;
  const shouldGenerateStageSvg =
    params.enableSvgFallback !== false && Boolean(params.script);

  if (shouldGenerateStageSvg && params.script) {
    const missingScenes = params.scenesPlan.scenes.filter(
      (sc) => !sc.animation?.sceneBackgroundSvg || !sc.animation?.svgMarkup,
    );
    if (missingScenes.length > 0) {
      const svgMap = await enrichStickmanScenesWithStageSvg({
        scenes: missingScenes,
        script: params.script,
        aspectRatio,
        cast: params.scenesPlan.visualBible?.cast ?? [],
        customVisualStyle: params.config?.customVisualStyle,
      });
      if (svgMap.size > 0) {
        const nextScenes = params.scenesPlan.scenes.map((sc) => {
          const pair = svgMap.get(sc.id);
          if (!pair || !sc.animation) return sc;
          return {
            ...sc,
            animation: {
              ...sc.animation,
              sceneBackgroundSvg: pair.sceneBackgroundSvg ?? sc.animation.sceneBackgroundSvg,
              svgMarkup: pair.svgMarkup ?? sc.animation.svgMarkup,
            },
          };
        });
        updatedScenesPlan = {
          ...params.scenesPlan,
          scenes: nextScenes,
        };
      }
    }
  }

  const resolvedMusic = musicEnabled
    ? await resolveBackgroundMusicUrl({
      userId: params.userId,
      projectId: params.projectId,
      mood: params.scenesPlan.musicMood || "dramatic",
      existingLibraryMusicUrl: musicMatch?.public_url,
    })
    : { url: undefined };

  return {
    backgroundLoopUrl,
    musicUrl: resolvedMusic.url,
    sceneAssets,
    ...(updatedScenesPlan ? { updatedScenesPlan } : {}),
  };
}

export async function copywriterQaAgent(params: {
  script: ScriptStageOutput;
  targetPlatforms: SocialPlatform[];
  durationSec: number;
  language: string;
  aspectRatio?: string;
  preferredHashtags?: string[];
  mediaQaWarnings?: string[];
  feedbackPrompt?: string;
}): Promise<CopyQaStageOutput> {
  const isLongFormYoutube = params.aspectRatio === "16:9" || params.durationSec > 65;
  // QA checklist rules derived from MIT-licensed `SamurAIGPT/open-ai-video-agent` (`references/video-qa.md`)
  const { data } = await generateStructuredJson({
    systemPrompt: `Eres el Agente 5 (Social Copywriter & QA Critic).
Redacta títulos, descripciones/captions y hashtags optimizados para cada plataforma solicitada (${params.targetPlatforms.join(", ")}), en idioma ${params.language}. ${isLongFormYoutube ? "Este video es un video estándar de YouTube de formato largo (NO es un Short); optimiza título SEO, descripción detallada y capítulos/resumen sin usar #Shorts." : ""}
Evalúa calidad QA siguiendo estas reglas:
- Claridad de gancho en los primeros 3 segundos sin promesas falsas ni afirmaciones médicas/financieras inventadas.
- Título conciso (< 80 caracteres recomendados, máximo 100 para YouTube) y descripción con llamado a la acción limpio.
- Marca advertencias claras en qaWarnings si el guion suena incompleto o ambiguo.
Devuelve JSON con: platforms (array de objetos con platform, title, caption, hashtags, qaWarnings, isCompliant).`,
    userPrompt: `Título del video: ${params.script.title}
Guion: ${summarizeLongTextForPrompt(params.script.fullNarration, 4500)}
Duración real renderizada: ${params.durationSec.toFixed(1)} segundos
Formato: ${params.aspectRatio || "9:16"} (${isLongFormYoutube ? "Video largo YouTube" : "Short vertical"})
Plataformas objetivo: ${params.targetPlatforms.join(", ")}
${params.preferredHashtags?.length ? `Hashtags preferidos por el creador (inclúyelos): ${params.preferredHashtags.join(" ")}` : ""}
${params.mediaQaWarnings?.length ? `Advertencias técnicas medidas en MP4: ${params.mediaQaWarnings.join(" | ")}` : ""}
${params.feedbackPrompt ? `Feedback adicional: ${params.feedbackPrompt}` : ""}`,
    schema: CopyQaStageOutputSchema,
  });

  // Deterministic QA validation on top of Gemini copy & measured FFmpeg inspection
  const validated = data.platforms.map((item) => {
    const warnings = [...item.qaWarnings, ...(params.mediaQaWarnings ?? [])];
    if (!isLongFormYoutube && item.platform === "youtube" && params.durationSec > 60) {
      warnings.push("Duración supera 60s: YouTube podría clasificarlo como video normal en vez de Short.");
    }
    if (item.platform === "youtube" && item.title.length > 100) {
      warnings.push("Título de YouTube excede 100 caracteres.");
    }
    const baseTags = isLongFormYoutube ? [] : ["#Shorts"];
    const mergedTags = Array.from(
      new Set([...baseTags, ...(params.preferredHashtags ?? []), ...item.hashtags]),
    ).slice(0, 10);
    return {
      ...item,
      hashtags: mergedTags,
      qaWarnings: Array.from(new Set(warnings)),
      isCompliant: warnings.length === 0,
    };
  });

  return { platforms: validated };
} 
