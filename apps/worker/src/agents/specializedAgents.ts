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
  sanitizeVectorSvg,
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
  1. "hook": Apertura magnética en 1-2 frases que plantea la idea central o pregunta clave sin decir "Hola chicos".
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
      systemPrompt: `Eres el Agente 3 (Director de Arte SVG Multi-Capa y Coreografía Cinematográfica).
Tu trabajo es planificar escenas 100% ilustradas en SVG multicapa (4 capas de profundidad: cielo/fondo, entorno medio, personajes/acción del guion, primer plano) + efectos atmosféricos y cámara en Remotion.
PROHIBIDO inventar un presentador genérico o personaje fijo ajeno al guion (NO uses "alex", NO pongas muñecos genéricos ni presentadores mirando a cámara).
Dibuja ÚNICAMENTE los personajes reales, criaturas, objetos, épocas y escenarios concretos que narra el guion.
Plantilla activa: ${params.templateId}.
${dominantStyleHint}
${customStyleRule}
${aspectNote}

ESTILOS SVG DISPONIBLES (elige el más adecuado al tema del guion para "dominantStyle"):
- "flat_vector": ilustración editorial rica en capas, estilo Kurzgesagt / documental animado moderno.
- "isometric": ciudades, edificios, tecnología, redes o sistemas en perspectiva isométrica.
- "line_art": trazo luminoso dramático sobre fondo oscuro para intros filosóficas o misterio.
- "whiteboard": bocetos de cómic o pizarra editorial sobre papel cálido para tutoriales o explicaciones didácticas.
- "infographics": SOLO para escenas individuales donde el guion cite porcentajes, cifras o rankings reales.

Reglas ESTRICTAS:
1. Define "visualBible" a nivel raíz para dar COHERENCIA VISUAL a todo el video:
   - "artStyle": descripción breve del estilo SVG (ej. "stylized editorial 2D vector illustration with deep cel-shading, dark crisp outlines and atmospheric lighting" o acorde al tema).
   - "palette": 4 a 5 colores hex armonizados.
   - "characters": lista de TODOS los personajes/seres recurrentes mencionados en el guion con su apariencia fija (ropa, edad, cabello, rasgos, colores) para que luzcan iguales en todas las escenas. Si no hay personajes humanos, deja [].
2. Idioma obligatorio de textos en pantalla ("calloutBadge", "infographicTitle", "infographicData[].label", "propText"): "${params.config.language}".
3. Divide el guion completo en ${paceGuide}, cubriendo de principio a fin los ${actualDurationSec.toFixed(1)}s sin saltarte personajes ni escenarios de la parte media. Si recibes "Ventanas reales medidas de la locución", respeta exactamente sus tiempos (startSec, endSec) y copia en cada escena su "spokenText".
4. En cada escena escribe "imagePrompt" (EN INGLÉS, 28-48 palabras) describiendo explícitamente las capas a ilustrar en SVG correspondientes EXACTAMENTE a su "spokenText":
   - Fondo lejano/cielo/luz, escenario medio concreto del guion, personajes exactos con su apariencia de visualBible y acción exacta de esa frase, y detalle frontal si aporta profundidad.
5. "searchQuery": 2–4 palabras en inglés describiendo la escena.
6. En CADA escena incluye "animation":
   - visualStyle: "flat_vector" | "isometric" | "line_art" | "whiteboard" | "infographics" (usa "infographics" ÚNICAMENTE si esa frase tiene cifras reales en infographicData)
   - triggerPhrase: 1 a 3 palabras EXACTAS sacadas literalmente de "spokenText" de esa escena (una cifra, sustantivo o verbo clave) donde debe dispararse el gráfico, badge o acento visual en pantalla.
   - actors: [] (siempre vacío; los personajes se ilustran en las capas SVG propias del guion)
   - narratorVisible: false
   - character: "none"
   - svgMotion: animación del sujeto SVG principal ("hero_entrance" | "float" | "walk_bob" | "pulse" | "shake" | "none")
   - shotType: alterna planos ("establishing_wide" | "medium_shot" | "two_shot" | "over_shoulder" | "low_angle_hero" | "close_up" | "dynamic_action")
   - cameraMove: alterna movimientos ("punch_in" | "pan_left" | "pan_right" | "shake_impact" | "parallax_float" | "zoom_out")
   - weather: clima/partículas acordes ("clear" | "windy" | "leaves" | "rain" | "snow" | "embers" | "sparks")
   - windIntensity: 0..1.2, quakeIntensity: 0..1, timeMood: 0..1
   - sceneProp: "quote_scroll" (SOLO si citas literalmente un libro/versículo/frase y pon la cita en propText) o "none"
   - motionGraphic (opcional): úsalo SOLO si la frase explica cifras/fórmulas/rutas reales ({ kind: "none" | "planet_rotation" | "bar_chart" | "comparison" | "formula_card" | "timeline_arc" | "map_route", title?, formula?, items? })
   - mood: "celestial" | "mystery" | "energy" | "tech" | "nature" | "dramatic"
   - accentColor: hex vibrante acorde a visualBible
   - calloutBadge: opcional, máx 2-3 palabras en "${params.config.language}" solo en hitos clave ("" en la mayoría)
   - sfxCue: "whoosh" | "whip" | "ding" | "vineBoom" | "uiSwitch" | "none"
   - visualFx: "light_burst" | "speed_lines" | "floating_embers" | "shockwave_ring" | "lightning" | "none"
- Si es "gameplay_pixelated": visualType = "gameplay_loop" o "pixel_art", pixelEffect = true.
Devuelve JSON con: templateId, dominantStyle, musicMood, visualBible, pixelIntensity, crtEffect, scenes (id como string ej. "scene-1", beatId como string exacto del beat, startSec, endSec, spokenText, visualType estrictamente "ai_image" | "stock_video" | "pixel_art" | "gameplay_loop" —usa "ai_image" para escenas SVG—, searchQuery, imagePrompt, transition estrictamente "cut" | "fade" | "zoom_in" | "zoom_out" | "slide", pixelEffect, animation).`,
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

  const enrichedScenes = speechAlignedScenes.map((s) => {
    const existingSvg = s.animation?.svgMarkup ? sanitizeVectorSvg(s.animation.svgMarkup) : null;
    const existingBgSvg = s.animation?.sceneBackgroundSvg
      ? sanitizeVectorSvg(s.animation.sceneBackgroundSvg)
      : null;
    const existingMidSvg = s.animation?.midgroundSvg
      ? sanitizeVectorSvg(s.animation.midgroundSvg)
      : null;
    const existingFgSvg = s.animation?.foregroundSvg
      ? sanitizeVectorSvg(s.animation.foregroundSvg)
      : null;

    const rawStyle = s.animation?.visualStyle ?? data.dominantStyle ?? "flat_vector";
    const hasRealInfographicData = (s.animation?.infographicData?.length ?? 0) > 0;
    const safeVisualStyle =
      rawStyle === "infographics" && !hasRealInfographicData
        ? "flat_vector"
        : rawStyle === "vector_characters"
          ? "flat_vector"
          : rawStyle;

    return {
      ...s,
      pixelEffect: isPixel ? s.pixelEffect : false,
      overlayText: undefined,
      animation:
        isSvgStory
          ? {
            narratorVisible: false,
            character: "none" as const,
            characterPose: "explaining" as const,
            emotion: s.animation?.emotion ?? "calm",
            actors: [],
            visualStyle: safeVisualStyle,
            atmosphere: s.animation?.atmosphere,
            celestialBody: s.animation?.celestialBody ?? "none",
            sceneProp: s.animation?.sceneProp ?? "none",
            propText: s.animation?.propText?.trim() || undefined,
            crowdCount: 0,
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
            sceneBackgroundSvg: existingBgSvg ?? undefined,
            midgroundSvg: existingMidSvg ?? undefined,
            foregroundSvg: existingFgSvg ?? undefined,
          }
          : s.animation,
    };
  });

  const withMultiLayerSvg = isSvgStory
    ? await enrichScenesWithMultiLayerSvgArt(
      enrichedScenes,
      params.script,
      data.visualBible,
      params.config.aspectRatio,
      params.config.customVisualStyle,
    )
    : enrichedScenes;

  return {
    ...data,
    templateId: params.templateId,
    dominantStyle:
      data.dominantStyle === "vector_characters" ? "flat_vector" : (data.dominantStyle ?? "flat_vector"),
    pixelIntensity: isPixel ? params.config.pixelIntensity : 0,
    crtEffect: isPixel ? params.config.crtEffect : false,
    scenes: withMultiLayerSvg,
  };
}

/**
 * Regenerates a single scene within an existing storyboard while preserving timing and regenerating its multi-layer SVG art.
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
    systemPrompt: `Eres el Director de Arte SVG Multi-Capa de VideoForge AI.
Tu tarea es REDISEÑAR ÚNICAMENTE LA ESCENA "${target.id}" manteniendo exactamente id="${target.id}", beatId="${target.beatId}", startSec=${target.startSec} y endSec=${target.endSec}.
NO uses "alex" ni personajes genéricos: describe en "imagePrompt" (en inglés, 28-48 palabras) los personajes exactos, vestimenta, escenario, iluminación y acción que corresponden a esa frase del guion, respetando la ficha visual (visualBible).
Deja actors=[], character="none", define svgMotion, cameraMove, weather, visualFx y sfxCue.
Devuelve el objeto JSON completo de esa única escena (ScenePlanItem).`,
    userPrompt: `Título del video: ${params.script.title}
Biblia visual del video: ${JSON.stringify(params.existingPlan.visualBible ?? {})}
Frase narrada (${target.startSec}s–${target.endSec}s): ${target.spokenText ?? beat?.text ?? target.imagePrompt}
Escena actual (sin SVGs): ${JSON.stringify({ ...target, animation: { ...target.animation, svgMarkup: undefined, sceneBackgroundSvg: undefined, midgroundSvg: undefined, foregroundSvg: undefined } })}
Indicaciones del usuario para mejorar esta escena: ${params.feedbackPrompt || "Hazla más fiel al guion, con personajes y escenario detallados."}`,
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
        narratorVisible: false,
        character: "none",
        actors: [],
        triggerPhrase: data.animation.triggerPhrase ?? target.animation?.triggerPhrase,
        svgMarkup: undefined,
        sceneBackgroundSvg: undefined,
        midgroundSvg: undefined,
        foregroundSvg: undefined,
      }
      : target.animation,
  };

  const [regeneratedWithSvg] = await enrichScenesWithMultiLayerSvgArt(
    [cleanTarget],
    params.script,
    params.existingPlan.visualBible,
    params.config.aspectRatio,
    params.config.customVisualStyle,
  );

  return {
    ...params.existingPlan,
    scenes: params.existingPlan.scenes.map((s) => (s.id === target.id ? regeneratedWithSvg : s)),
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
