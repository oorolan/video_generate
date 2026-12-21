import { z } from "zod";
import {
  CopyQaStageOutputSchema,
  ResearchStageOutputSchema,
  SceneAnimationSpecSchema,
  ScenePlanItemSchema,
  ScenesStageOutputSchema,
  ScriptStageOutputSchema,
  TemplateIdSchema,
  buildSpokenSentenceWindows,
  extractAnchorPhraseFromText,
  regionToXPercent,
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
  type TemplateId,
  type VideoAspectRatio,
  type VisualBible,
  type VoiceSubtitlesStageOutput,
} from "@video-gen/shared";
import { resolveBackgroundMusicUrl } from "../media/musicFinder.js";
import { getSupabaseAdmin } from "../supabase.js";
import { evaluateSlideshowRisk } from "./antiSlideshowGate.js";
import { generateStructuredJson } from "./geminiClient.js";
import { searchStockMediaFallback } from "./imageProviders.js";

/**
 * Deterministic scene-count guard ported from MIT-licensed
 * `06pratyush/ai-video-pipeline` (`app/backend/pipeline/gemma_client.py:fit_to_scenes`).
 */
export function clampScenePlanCount(
  scenes: ScenesStageOutput["scenes"],
  maxScenes = 14,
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
Responde SIEMPRE en JSON válido con las claves: researchSummary (string) e ideas (array de ${params.count} objetos con topic, title, instruction, recommendedTemplate: "animated_story" | "narrative_scenes" | "gameplay_pixelated").`,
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
5. "recommendedTemplate": "animated_story" | "narrative_scenes" | "gameplay_pixelated".
6. "sources": fuentes reales encontradas o referenciadas.`,
    userPrompt: `Tema: ${params.topic}
Instrucción editorial: ${params.userInstruction}
Idioma: ${params.language}
${params.referenceContext ? `\nMaterial fuente / contexto aportado por el usuario (úsalos como base, verifícalos y amplía su contexto histórico/temático):\n${params.referenceContext.slice(0, 8000)}` : ""}
${params.feedbackPrompt ? `Ajuste solicitado por el usuario: ${params.feedbackPrompt}` : ""}`,
    schema: ResearchStageOutputSchema,
    useSearchGrounding: params.enableResearch,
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

  const { data } = await generateStructuredJson({
    systemPrompt: `Eres el Agente 2 (Guionista Principal de Documentales y Narrativas Cortas).
Redacta un guion ORIGINAL, completo, claro y autónomo pensado para ser escuchado en voz alta de principio a fin.
REGLAS ESTRICTAS DE CALIDAD:
- Idioma: ${params.config.language}.
- Tono narrativo: ${params.config.tone}.
${params.config.narratorInstructions ? `- Instrucciones de estilo de voz/narrador del usuario: ${params.config.narratorInstructions}` : ""}
- Duración objetivo: ~${params.config.targetDurationSec} segundos (aprox ${Math.round(params.config.targetDurationSec * 2.4)} palabras en fullNarration).
- PROHIBIDO copiar texto crudo con viñetas (), anotaciones entre corchetes [como estas], comandos del prompt ("genera video de este tema...") ni iniciar o terminar frases cortadas. Reescribe TODO en prosa natural, fluida y didáctica.
- Estructura narrativa OBLIGATORIA en 5 beats (la suma de durationSec ~ ${params.config.targetDurationSec}s):
  1. "hook": Apertura magnética VISUAL e impactante diseñada para retener en los primeros 1.5s–2.0s con un contraste inmediato, paradoja o pregunta visual potente sin decir "Hola chicos" ni rodeos lentos.
  2. "context": Puesta en contexto obligatoria (presenta quién, cuándo, qué obra/pasaje o fenómeno se analiza para que cualquier persona entienda la base desde cero).
  3. "body": Desarrollo profundo y bien conectado de los puntos clave (explica citas o datos con lenguaje claro, mostrando progresión lógica).
  4. "twist": Clímax, contraste revelador o implicación práctica/histórica del tema.
  5. "cta": Conclusión completa que cierre la idea de forma memorable y haga un llamado limpio a seguir/comentar.
- En cada beat incluye un "visualCue" concreto y descriptivo estilo caricatura/ilustración animada (ej. "personaje mirando un televisor retro con estática", "cerebro cartoon con autopistas brillantes") de qué objetos exactos y acciones de personajes deben verse en pantalla. PROHIBIDO inventar porcentajes, estadísticas o cifras si no provienen de la investigación.
- "fullNarration" debe unir exactamente los 5 beats en texto continuo natural listo para TTS sin emojis ni etiquetas de sección.
Devuelve JSON con: title, hook, beats (id, label, text, durationSec, visualCue), fullNarration, estimatedDurationSec, cta.`,
    userPrompt: `Tema principal: ${params.topic}
Instrucción editorial: ${params.userInstruction}
${params.config.referenceContext ? `\nMaterial fuente de referencia (extrae sus ideas y citas, contextualízalas con tu investigación y NO lo copies literalmente):\n${params.config.referenceContext.slice(0, 8000)}` : ""}
${params.research ? `Investigación del Agente 1:\n- Nicho/Ángulo: ${params.research.niche} — ${params.research.angle}\n- Hechos y contexto investigado:\n  * ${params.research.keyFacts.join("\n  * ")}\n- Hooks sugeridos: ${params.research.trendingHooks.join(" | ")}` : ""}
${params.previousScript ? `Guion anterior a mejorar: ${summarizeLongTextForPrompt(params.previousScript.fullNarration, 3000)}` : ""}
${params.feedbackPrompt ? `Feedback del usuario para regenerar: ${params.feedbackPrompt}` : ""}`,
    schema: ScriptStageOutputSchema,
  });

  return data;
}

export async function scenePlannerAgent(params: {
  templateId: TemplateId;
  script: ScriptStageOutput;
  config: ProjectConfig;
  voice?: VoiceSubtitlesStageOutput | null;
  feedbackPrompt?: string;
}): Promise<ScenesStageOutput> {
  const isSvgStory =
    params.templateId === "animated_story" || params.templateId === "narrative_scenes";
  const isPixel = params.templateId === "gameplay_pixelated";

  const actualDurationSec = params.voice?.audioDurationSec ?? params.script.estimatedDurationSec;
  const desiredWindowCount =
    params.config.editingPace === "dynamic"
      ? Math.max(6, Math.min(14, Math.round(actualDurationSec / 2.8)))
      : params.config.editingPace === "slow"
        ? Math.max(4, Math.min(10, Math.round(actualDurationSec / 5.5)))
        : Math.max(5, Math.min(12, Math.round(actualDurationSec / 3.8)));
  const spokenWindows = params.voice?.words?.length
    ? buildSpokenSentenceWindows(params.voice.words, desiredWindowCount, actualDurationSec)
    : [];

  const paceGuide =
    spokenWindows.length > 0
      ? `EXACTAMENTE ${spokenWindows.length} escenas sincronizadas a las ventanas reales de audio adjuntas (total ${actualDurationSec.toFixed(2)}s)`
      : params.config.editingPace === "dynamic"
        ? "10 a 14 escenas ágiles (~2.0s a 3.5s c/u)"
        : params.config.editingPace === "slow"
          ? "6 a 9 escenas pausadas (~4.5s a 7.0s c/u)"
          : "8 a 12 escenas equilibradas (~3.0s a 5.0s c/u)";
  const customStyleRule = params.config.customVisualStyle
    ? `- INDICACIÓN VISUAL PERSONALIZADA DEL USUARIO (OBLIGATORIA): "${params.config.customVisualStyle}". Aplícala en visualBible.artStyle y en cada imagePrompt.`
    : "";
  const aspectNote =
    params.config.aspectRatio && params.config.aspectRatio !== "9:16"
      ? `- Relación de aspecto objetivo: ${params.config.aspectRatio}.`
      : "";
  const dominantStyleHint = params.config.dominantStyle
    ? `- Estilo dominante preferido por el usuario: "${params.config.dominantStyle}".`
    : "";

  const runPlannerCall = async (extraFeedback?: string) => {
    const combinedFeedback = [params.feedbackPrompt, extraFeedback].filter(Boolean).join(" | ");
    const { data } = await generateStructuredJson({
      systemPrompt: `Eres el Agente 3 (Director de Planificación Semántica, Objetos Interactivos y Cámara 2.5D Cinematográfica).
PROHIBIDO usar "alex" o un personaje guía fijo. El usuario NO quiere ver un presentador ni muñecos anime repetidos: cada escena debe mostrar LOS OBJETOS, SÍMBOLOS, MÁQUINAS, ELEMENTOS DE LA NATURALEZA E INTERACCIONES concretas de lo que habla el guion, dentro de escenarios multicapa 2.5D (BiomeStage) con gráficos nativos (MotionGraphicsOverlay).
Si el guion habla específicamente de personas actuando o dialogando, puedes incluir siluetas editoriales geométricas limpias (EditorialSilhouette, SIN rostro anime ni Alex); en escenas centradas en objetos, conceptos, cosmos o historia de inventos, deja "actors": [] y "character": "none".

PLANTILLA ACTIVA: ${params.templateId}.
${dominantStyleHint}
${customStyleRule}
${aspectNote}

ESCENARIOS LIMPIOS 2.5D DISPONIBLES ("atmosphere"):
- "studio_minimal" (DEFAULT para ciencia, educación, finanzas, ideas: fondo editorial con luz de estudio, CERO cerros, CERO sol ni nubes),
- "cyber_grid" (tecnología, IA, energía, ingeniería, software: cuadrícula 3D y nodos geométricos limpios),
- "space_cosmos" (universo, astronomía, satélites, futuro: cosmos limpio con estrellas sin cerros ni pasto),
- "city_modern" (economía, urbe, sociedad moderna: siluetas urbanas sin cerros ni campo),
- "sacred_light" (historia profunda, filosofía: haces suaves de luz sobre degradado limpio),
- "ancient_gate" (historia antigua/clásica: columnas sin pasto verde),
- "nature_horizon" / "night_camp" (ÚSALAS EXCLUSIVAMENTE si el guion trata literalmente de campo, montañas o naturaleza al aire libre).

REGLAS ESTRICTAS DEL PLAN SEMÁNTICO:
1. "visualBible": define "artStyle", "palette" (4-5 hex armonizados) y "characters" (solo si hay figuras humanas reales en el guion; si son objetos/ideas, deja []).
2. Idioma obligatorio en pantalla ("calloutBadge", "infographicTitle", "infographicData[].label", "propText", "motionGraphic.title"): "${params.config.language}".
3. Divide el guion completo en ${paceGuide}, cubriendo de principio a fin los ${actualDurationSec.toFixed(1)}s. Si recibes "Ventanas reales medidas de la locución", respeta exactamente (startSec, endSec) y copia en cada escena su "spokenText".
4. En cada escena escribe "imagePrompt" (inglés, 20-40 palabras) y "searchQuery" (2-4 palabras).
5. En CADA escena define "animation":
   - "narrativeIntent": 1 frase explicando qué idea o interacción física ocurre en pantalla.
   - "hookImpact": true en escena 1 para arranque claro dentro de los primeros 1.5s.
   - "atmosphere": elige el escenario limpio acorde al tema ("studio_minimal" o "cyber_grid" por defecto).
   - "entities" (1 a 4 elementos): usa PRIORITARIAMENTE { id, kind: "object" | "graphic", label, role: "hero" | "prop" | "graphic", region: "left" | "center" | "right" | "upper_left" | "upper_right" }. Cuando haya interacción entre dos objetos, pon 2 o 3 entities "object" en regiones distintas ("left" y "right") y define "propInteraction".
   - "propInteraction": verbo físico entre los objetos ("none" | "collide" | "orbit" | "transfer_beam" | "repel" | "converge" | "stack_rise").
   - "actors": [] cuando la escena sea de objetos/conceptos. SOLO pon 1 o 2 siluetas limpias (archetype: "scientist" | "astronaut" | "knight" | "sage" | "explorer" | "robot" | "guardian" | "villain" | "angel" | "narrator" — NUNCA "alex") si la frase describe explícitamente personas interactuando.
   - "character": "none" (o el arquetipo no-alex si hay silueta humana explícita).
   - "cameraBeats" (2 pasos suaves y amplios por escena para movimiento firme sin sacudidas):
     * Array de 2 ventanas [{ startRatio: 0, endRatio: 0.5, move, targetRegion, strength: 0.8 }, { startRatio: 0.5, endRatio: 1, move, targetRegion, strength: 0.85 }]
     * Alterna movimientos suaves y claros: "pan_left", "pan_right", "tilt_up", "tilt_down", "dolly_forward", "pull_back", "punch_in".
     * PROHIBIDO usar "shake_impact", quakeIntensity > 0, "lightning" ni lluvia/tormentas salvo que el guion mencione literalmente un terremoto o tormenta; usa weather: "clear" por defecto.
   - "cameraIntent": movimiento principal resumen para compatibilidad.
   - "semanticTransition": alterna ("cut" | "fade" | "zoom_in" | "zoom_out" | "slide" | "whip_pan" | "zoom_through" | "impact_flash").
   - "triggerPhrase": 1 a 3 palabras EXACTAS literales de "spokenText".
   - "audioEvents" (1 a 3): { type: "whoosh" | "whip" | "riser" | "boom" | "ding" | "chime" | "footsteps" | "gasp", cause, triggerPhrase (literal), atRatio }.
   - "motionGraphic" (opcional, para datos/fórmulas/planetas/mapas): { kind: "none" | "planet_rotation" | "bar_chart" | "comparison" | "formula_card" | "timeline_arc" | "map_route", title?, subtitle?, formula?, items? }.
   - "visualStyle", "shotType", "cameraMove", "weather", "windIntensity", "quakeIntensity", "timeMood", "mood", "accentColor", "calloutBadge", "sfxCue", "visualFx", "svgMotion".
   - Deja vacíos sceneBackgroundSvg, midgroundSvg y foregroundSvg.
- Si es "gameplay_pixelated": visualType = "gameplay_loop" o "pixel_art", pixelEffect = true.
Devuelve JSON con: templateId, dominantStyle, musicMood, visualBible, pixelIntensity, crtEffect, scenes (ScenePlanItem[]).`,
      userPrompt: `Título: ${params.script.title}
Guion completo: ${summarizeLongTextForPrompt(params.script.fullNarration, 11000)}
${spokenWindows.length > 0 ? `Ventanas reales medidas de la locución (${spokenWindows.length} escenas, ${actualDurationSec.toFixed(2)}s reales — respeta 1 escena por ventana):\n${JSON.stringify(spokenWindows.map((w) => ({ sceneIndex: w.index + 1, startSec: w.startSec, endSec: w.endSec, spokenText: w.spokenText })), null, 2)}` : ""}
Beats:
${JSON.stringify(params.script.beats, null, 2)}
${combinedFeedback ? `Ajuste visual solicitado: ${combinedFeedback}` : ""}`,
      schema: ScenesStageOutputSchema,
    });
    return {
      ...data,
      scenes: clampScenePlanCount(data.scenes, 14),
    };
  };

  let data = await runPlannerCall();
  const initialRisk = evaluateSlideshowRisk({
    ...data,
    templateId: params.templateId,
  });
  const minRecommendedScenes =
    isSvgStory && params.script.estimatedDurationSec >= 35 && params.config.editingPace !== "slow"
      ? 8
      : 0;
  const needsMoreScenes = minRecommendedScenes > 0 && data.scenes.length < minRecommendedScenes;

  if ((initialRisk.verdict === "revise" || needsMoreScenes) && !params.feedbackPrompt) {
    const extraReason = needsMoreScenes
      ? `Divide el video de ${Math.round(params.script.estimatedDurationSec)}s en al menos ${minRecommendedScenes} escenas (ideal 8 a 12) para cubrir todo el guion.`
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
            svgProps: s.animation?.svgProps,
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
            svgMotion: s.animation?.svgMotion && s.animation.svgMotion !== "none" ? s.animation.svgMotion : "float",
            svgMarkup: existingSvg ?? undefined,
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

  const withObjectProps = isSvgStory
    ? await enrichScenesWithSimpleObjectProps(
      validated.plan.scenes,
      params.script,
      validated.plan.visualBible,
    )
    : validated.plan.scenes;

  return {
    ...validated.plan,
    scenes: withObjectProps,
  };
}

/**
 * Regenerates a single scene within an existing storyboard while preserving timing and regenerating optional simple object prop art.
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
    systemPrompt: `Eres el Director Semántico de VideoForge AI (motor 2.5D BiomeStage + Objetos SVG Interactivos + MotionGraphicsOverlay).
Tu tarea es REDISEÑAR ÚNICAMENTE LA ESCENA "${target.id}" manteniendo exactamente id="${target.id}", beatId="${target.beatId}", startSec=${target.startSec} y endSec=${target.endSec}.
PROHIBIDO usar "alex". Prioriza objetos vectoriales (entities kind="object"), propInteraction ("collide", "orbit", "transfer_beam", "converge", "repel", "stack_rise"), cameraBeats amplios (dolly_forward, pan_left, pan_right, tilt_up, tilt_down), audioEvents con triggerPhrase literal y motionGraphic si aplica. Usa actors con siluetas editoriales solo si el guion describe personas.
Devuelve el objeto JSON completo de esa única escena (ScenePlanItem).`,
    userPrompt: `Título del video: ${params.script.title}
Biblia visual del video: ${JSON.stringify(params.existingPlan.visualBible ?? {})}
Frase narrada (${target.startSec}s–${target.endSec}s): ${target.spokenText ?? beat?.text ?? target.imagePrompt}
Escena actual: ${JSON.stringify({ ...target, animation: { ...target.animation, svgMarkup: undefined, sceneBackgroundSvg: undefined, midgroundSvg: undefined, foregroundSvg: undefined } })}
Indicaciones del usuario para mejorar esta escena: ${params.feedbackPrompt || "Hazla más expresiva, coherente con la narración y con mejor composición y transición."}`,
    schema: ScenePlanItemSchema,
  });

  const cleanTarget: ScenesStageOutput["scenes"][number] = {
    ...data,
    id: target.id,
    beatId: target.beatId,
    startSec: target.startSec,
    endSec: target.endSec,
    spokenText: data.spokenText?.trim() || target.spokenText,
    pixelEffect: params.templateId === "gameplay_pixelated" ? data.pixelEffect : false,
    overlayText: undefined,
    animation: data.animation
      ? {
        ...data.animation,
        triggerPhrase: data.animation.triggerPhrase ?? target.animation?.triggerPhrase,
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

  const [regeneratedScene] = await enrichScenesWithSimpleObjectProps(
    singleValidated.plan.scenes,
    params.script,
    params.existingPlan.visualBible,
  );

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

function countSvgShapes(svg: string | undefined): number {
  if (!svg) return 0;
  return (svg.match(/<(path|circle|ellipse|rect|polygon|polyline|line)\b/gi) ?? []).length;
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
        if (clean && countSvgShapes(clean) >= 4) {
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

export async function enrichScenesWithMultiLayerSvgArt(
  scenes: ScenesStageOutput["scenes"],
  script: ScriptStageOutput,
  visualBible?: VisualBible,
  aspectRatio: VideoAspectRatio = "9:16",
  customVisualStyle?: string,
): Promise<ScenesStageOutput["scenes"]> {
  const targets = scenes.filter(
    (s) =>
      s.animation &&
      !(s.animation.visualStyle === "infographics" && (s.animation.infographicData?.length ?? 0) > 0) &&
      (!s.animation.sceneBackgroundSvg || !s.animation.svgMarkup),
  );
  if (targets.length === 0) return scenes;

  const viewBox = resolveAspectViewBox(aspectRatio);
  const svgMap = new Map<
    string,
    { bg?: string; mid?: string; subject?: string; fg?: string }
  >();

  const requestSvgSingle = async (
    s: ScenesStageOutput["scenes"][number],
    extraHint?: string,
  ) => {
    const visualStyle = s.animation?.visualStyle ?? "flat_vector";
    const styleDirective = buildSvgStyleDirective(visualStyle, customVisualStyle);
    const brief = {
      sceneId: s.id,
      spokenScriptSlice: resolveSceneIllustratorPromptText(script, s),
      description: s.imagePrompt,
      visualStyle,
      shotType: s.animation?.shotType ?? "medium_shot",
      mood: s.animation?.mood ?? "dramatic",
      weather: s.animation?.weather ?? "clear",
      accentColor: s.animation?.accentColor ?? "#FACC15",
    };

    const { data } = await generateStructuredJson({
      systemPrompt: `Eres un Ilustrador Editorial y Director de Arte Vectorial SVG Senior.
Debes ilustrar LA ESCENA "${s.id}" del video "${script.title}" en 4 CAPAS SVG coordinadas usando exactamente viewBox="${viewBox}" (SIN imágenes externas, SIN <script>, SIN <text> largo).

ESTILO VISUAL OBLIGATORIO PARA ESTA ESCENA:
${styleDirective}

BIBLIA VISUAL OBLIGATORIA (mantén el mismo estilo, paleta y rasgos exactos de los personajes):
${JSON.stringify(visualBible ?? { artStyle: "rich layered editorial 2D vector illustration matching visualStyle", palette: ["#0f172a", "#38bdf8", "#facc15", "#f8fafc"], characters: [] })}

REQUISITOS DE CALIDAD Y DETALLE ARTÍSTICO (CRÍTICO):
- PROHIBIDO dibujar muñecos de palitos, círculos vacíos o figuras de 3 formas simples.
- Cada personaje u objeto principal en "svgMarkup" debe tener anatomía/diseño editorial rico (20 a 36 primitivas vectoriales): silueta del cuerpo con pliegues de ropa, rostro expresivo (ojos, cejas, cabello/sombrero), manos y props acordes a "spokenScriptSlice" y a "${visualStyle}", aplicando contornos limpios y luces/sombras con <linearGradient> o <radialGradient>.
- Evita deformaciones: mantén proporciones coherentes (cabeza ~1/6 a 1/7 del cuerpo, extremidades alineadas, ojos a la misma altura); si la anatomía es compleja, simplifica a formas limpias pero correctas en lugar de dibujar detalles imposibles.
- Deja libre el 18% superior del lienzo para subtítulos y encuadra al protagonista entre el 24% y el 86% vertical.
- Ilustra TODOS los elementos concretos mencionados en "spokenScriptSlice" (personajes, objetos, escenario, acción); no omitas ninguno y no dibujes contenido genérico no mencionado.
- Añade movimiento interno en "svgMarkup": incluye al menos 2 elementos con <animate> o <animateTransform> (glow pulsante, alas, ojos, aura, partículas) para que no todo se mueva como bloque rígido.
${extraHint ? `- CORRECCIÓN SOLICITADA: ${extraHint}` : ""}

LAS 4 CAPAS (todas viewBox="${viewBox}"):
1. "sceneBackgroundSvg" (Capa 1 - Fondo lejano, 10-18 primitivas): <defs> con gradientes ricos acordes a "${visualStyle}" cubriendo todo el viewBox.
2. "midgroundSvg" (Capa 2 - Escenario concreto de "spokenScriptSlice", 12-20 primitivas, FONDO TRANSPARENTE): arquitectura, paisaje u objetos concretos del guion. NO pongas rectángulos opacos cubriendo el fondo.
3. "svgMarkup" (Capa 3 - Sujetos y acción exacta de "spokenScriptSlice", 20-36 primitivas, FONDO TRANSPARENTE): personajes u objetos ejecutando la acción exacta sin recuadro ni marco.
4. "foregroundSvg" (Capa 4 - Primer plano, 4-10 primitivas, FONDO TRANSPARENTE): detalles en bordes inferiores para dar profundidad 2.5D (puede ser "" si no aporta).

Devuelve JSON con: "illustrations": [{ "sceneId": "${s.id}", "sceneBackgroundSvg": "<svg viewBox=\\"${viewBox}\\">...</svg>", "midgroundSvg": "<svg viewBox=\\"${viewBox}\\">...</svg>", "svgMarkup": "<svg viewBox=\\"${viewBox}\\">...</svg>", "foregroundSvg": "..." }].`,
      userPrompt: JSON.stringify(brief),
      schema: MultiLayerSvgBatchSchema,
      timeoutMs: 65_000,
      maxOutputTokens: 12288,
      temperature: 0.5,
    });

    const item = data.illustrations.find((it) => it.sceneId === s.id) ?? data.illustrations[0];
    if (!item) return;

    const bg = sanitizeVectorSvg(item.sceneBackgroundSvg, {
      defaultViewBox: viewBox,
      preserveAspectRatio: "xMidYMid slice",
    });
    const mid = sanitizeVectorSvg(item.midgroundSvg, {
      defaultViewBox: viewBox,
      preserveAspectRatio: "xMidYMid slice",
    });
    const subject = sanitizeVectorSvg(item.svgMarkup, {
      defaultViewBox: viewBox,
      preserveAspectRatio: "xMidYMid meet",
    });
    const fg = sanitizeVectorSvg(item.foregroundSvg, {
      defaultViewBox: viewBox,
      preserveAspectRatio: "xMidYMid slice",
    });

    const prev = svgMap.get(s.id);
    svgMap.set(s.id, {
      bg: bg ?? prev?.bg,
      mid: mid ?? prev?.mid,
      subject:
        subject && (!prev?.subject || countSvgShapes(subject) >= countSvgShapes(prev.subject))
          ? subject
          : prev?.subject,
      fg: fg ?? prev?.fg,
    });
  };

  const CONCURRENCY = 2;
  for (let start = 0; start < targets.length; start += CONCURRENCY) {
    if (start > 0) {
      await new Promise((r) => setTimeout(r, 250));
    }
    const batch = targets.slice(start, start + CONCURRENCY);
    await Promise.all(
      batch.map(async (sc) => {
        try {
          await requestSvgSingle(sc);
          const got = svgMap.get(sc.id);
          if (
            !got?.bg ||
            !got?.mid ||
            !got?.subject ||
            countSvgShapes(got.subject) < 15 ||
            countSvgShapes(got.bg) < 8 ||
            countSvgShapes(got.mid) < 8
          ) {
            await new Promise((r) => setTimeout(r, 300));
            await requestSvgSingle(
              sc,
              "Tu SVG anterior quedó incompleto o deformado. Genera las 4 capas completas con suficientes formas: fondo 10-18 primitivas, medio 12-20 (escenario concreto del guion, sin rectángulos opacos), sujeto 20-36 con proporciones correctas (cabeza 1/6-1/7, extremidades alineadas, ojos a misma altura), primer plano 4-10. Incluye al menos 2 <animate>/<animateTransform> en svgMarkup. Respetando visualStyle y spokenScriptSlice."
            );
          }
        } catch (err) {
          console.warn(
            `[multiLayerSvg] Error en escena ${sc.id}:`,
            err instanceof Error ? err.message : String(err),
          );
        }
      }),
    );
  }

  return scenes.map((s) => {
    const layers = svgMap.get(s.id);
    if (!layers || !s.animation) return s;
    return {
      ...s,
      animation: {
        ...s.animation,
        sceneBackgroundSvg: layers.bg ?? s.animation.sceneBackgroundSvg,
        midgroundSvg: layers.mid ?? s.animation.midgroundSvg,
        svgMarkup: layers.subject ?? s.animation.svgMarkup,
        foregroundSvg: layers.fg ?? s.animation.foregroundSvg,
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

export async function assetDirectorAgent(params: {
  userId: string;
  projectId: string;
  scenesPlan: ScenesStageOutput;
  config?: ProjectConfig;
}): Promise<AssetsStageOutput> {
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
  const loopMatch = library.find(
    (a) => a.kind === "gameplay" || a.kind === "pixel_loop",
  );

  let backgroundLoopUrl = loopMatch?.public_url;
  if (!backgroundLoopUrl && params.scenesPlan.templateId === "gameplay_pixelated") {
    const query = params.scenesPlan.scenes[0]?.searchQuery || "neon arcade retro loop";
    const stockLoop = await searchStockMediaFallback(query, true, aspectRatio);
    if (stockLoop) backgroundLoopUrl = stockLoop.url;
  }

  const sceneAssets = params.scenesPlan.scenes.map((scene, i) => {
    const palette = PALETTES[i % PALETTES.length];
    if (params.scenesPlan.templateId === "gameplay_pixelated" && backgroundLoopUrl) {
      return {
        sceneId: scene.id,
        assetType: "video" as const,
        url: backgroundLoopUrl,
        source: (loopMatch ? "library" : "pexels") as "library" | "pexels",
        assetId: loopMatch?.id,
        fallbackColors: palette,
      };
    }
    return buildPureSvgSceneAsset(scene.id, i);
  });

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
  };
}

export async function copywriterQaAgent(params: {
  script: ScriptStageOutput;
  targetPlatforms: SocialPlatform[];
  durationSec: number;
  language: string;
  preferredHashtags?: string[];
  mediaQaWarnings?: string[];
  feedbackPrompt?: string;
}): Promise<CopyQaStageOutput> {
  // QA checklist rules derived from MIT-licensed `SamurAIGPT/open-ai-video-agent` (`references/video-qa.md`)
  const { data } = await generateStructuredJson({
    systemPrompt: `Eres el Agente 5 (Social Copywriter & QA Critic).
Redacta títulos, descripciones/captions y hashtags optimizados para cada plataforma solicitada (${params.targetPlatforms.join(", ")}), en idioma ${params.language}.
Evalúa calidad QA siguiendo estas reglas:
- Claridad de gancho en los primeros 3 segundos sin promesas falsas ni afirmaciones médicas/financieras inventadas.
- Título conciso (< 80 caracteres recomendados, máximo 100 para YouTube) y descripción con llamado a la acción limpio.
- Marca advertencias claras en qaWarnings si el guion suena incompleto o ambiguo.
Devuelve JSON con: platforms (array de objetos con platform, title, caption, hashtags, qaWarnings, isCompliant).`,
    userPrompt: `Título del video: ${params.script.title}
Guion: ${summarizeLongTextForPrompt(params.script.fullNarration, 4500)}
Duración real renderizada: ${params.durationSec.toFixed(1)} segundos
Plataformas objetivo: ${params.targetPlatforms.join(", ")}
${params.preferredHashtags?.length ? `Hashtags preferidos por el creador (inclúyelos): ${params.preferredHashtags.join(" ")}` : ""}
${params.mediaQaWarnings?.length ? `Advertencias técnicas medidas en MP4: ${params.mediaQaWarnings.join(" | ")}` : ""}
${params.feedbackPrompt ? `Feedback adicional: ${params.feedbackPrompt}` : ""}`,
    schema: CopyQaStageOutputSchema,
  });

  // Deterministic QA validation on top of Gemini copy & measured FFmpeg inspection
  const validated = data.platforms.map((item) => {
    const warnings = [...item.qaWarnings, ...(params.mediaQaWarnings ?? [])];
    if (item.platform === "youtube" && params.durationSec > 60) {
      warnings.push("Duración supera 60s: YouTube podría clasificarlo como video normal en vez de Short.");
    }
    if (item.platform === "youtube" && item.title.length > 100) {
      warnings.push("Título de YouTube excede 100 caracteres.");
    }
    const mergedTags = Array.from(
      new Set(["#Shorts", ...(params.preferredHashtags ?? []), ...item.hashtags]),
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
