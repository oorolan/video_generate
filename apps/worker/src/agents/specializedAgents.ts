import { z } from "zod";
import {
  CopyQaStageOutputSchema,
  ResearchStageOutputSchema,
  ScenesStageOutputSchema,
  ScriptStageOutputSchema,
  TemplateIdSchema,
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
} from "@video-gen/shared";
import { buildCachedAssetTag, computeAssetFingerprintKey } from "@video-gen/shared/cacheKey";
import { workerEnv } from "../env.js";
import { resolveBackgroundMusicUrl } from "../media/musicFinder.js";
import { getSupabaseAdmin, uploadRenderAsset } from "../supabase.js";
import { evaluateSlideshowRisk } from "./antiSlideshowGate.js";
import { generateStructuredJson } from "./geminiClient.js";
import {
  generateCinematicSceneImage,
  resolveVisualStylePromptHint,
  searchStockMediaFallback,
} from "./imageProviders.js";

const MAX_AI_IMAGES_PER_PROJECT = 14;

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
- "beats": 4 a 6 objetos { id, label ("hook"|"context"|"body"|"twist"|"cta"), text (resumen breve de 10-18 palabras de esa sección), durationSec (suma aprox ${estSeconds}), visualCue (qué escena visual animar) }
- "estimatedDurationSec": ${estSeconds}
- "cta": frase breve de cierre`,
        userPrompt: `Tema: ${params.topic}
Instrucción: ${params.userInstruction}
Guion completo (${wordCount} palabras, ~${estSeconds}s):
"""
${summarizeLongTextForPrompt(exactScript, 6500)}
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
- En cada beat incluye un "visualCue" concreto y descriptivo de qué escena visual concreta debe verse en pantalla durante ese fragmento.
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
  feedbackPrompt?: string;
}): Promise<ScenesStageOutput> {
  const isAnimated = params.templateId === "animated_story";
  const isPixel = params.templateId === "gameplay_pixelated";

  const paceGuide =
    params.config.editingPace === "dynamic"
      ? "10 a 14 escenas ágiles (~2.0s a 3.5s c/u)"
      : params.config.editingPace === "slow"
        ? "6 a 9 escenas pausadas (~4.5s a 7.0s c/u)"
        : "8 a 12 escenas equilibradas (~3.0s a 5.0s c/u)";
  const preferredStyleRule = params.config.dominantStyle
    ? `- ESTILO MAESTRO PREFERIDO DEL USUARIO: "${params.config.dominantStyle}". Úsalo como "dominantStyle" y estilo base de las escenas salvo cortes puntuales muy justificados.`
    : "";
  const customStyleRule = params.config.customVisualStyle
    ? `- INDICACIÓN VISUAL PERSONALIZADA: "${params.config.customVisualStyle}". Incorpórala en imagePrompt y paleta/motivos.`
    : "";
  const aspectNote =
    params.config.aspectRatio && params.config.aspectRatio !== "9:16"
      ? `- Relación de aspecto objetivo: ${params.config.aspectRatio}.`
      : "";

  const runPlannerCall = async (extraFeedback?: string) => {
    const combinedFeedback = [params.feedbackPrompt, extraFeedback].filter(Boolean).join(" | ");
    const { data } = await generateStructuredJson({
      systemPrompt: `Eres el Agente 3 (Director de Animación SVG Motion Graphics y Coreografía).
Tu objetivo es diseñar escenas 100% animadas en SVG vectorial con movimiento fluido a 30fps (como Kurzgesagt, Vox, Whiteboard e Infografías profesionales).
Regla de oro "Show, Don't Tell": La voz narra en off; NUNCA pongas presentadores mirando a cámara.
Plantilla activa: ${params.templateId}.
${preferredStyleRule}
${customStyleRule}
${aspectNote}

ESTILOS SVG DISPONIBLES (Elige 1 "dominantStyle" maestro coherente para todo el video — Opción A):
- "flat_vector": ilustraciones planas vibrantes, objetos editoriales y formas geométricas animadas (ideal historias, curiosidades, explicaciones dinámicas).
- "isometric": ciudades, edificios, servidores y redes 3D simuladas en perspectiva isométrica (ideal tecnología, software, arquitectura, negocios).
- "line_art": dibujos continuos de línea luminosa sobre negro que se trazan progresivamente (ideal intros dramáticas, filosofía, símbolos, frases profundas).
- "infographics": barras verticales animadas, medidores circulares, gráficas crecientes y contadores numéricos (ideal datos, rankings, dinero, porcentajes).
- "whiteboard": bocetos de cómic y viñetas trazadas a mano sobre papel crema con marcador (ideal tutoriales paso a paso, historias educativas, conceptos claros).
- "vector_characters": storytelling protagonizado por personajes vectoriales de cuerpo completo con movimiento real (caminar, correr, saltar, señalar).

Reglas ESTRICTAS de dirección de arte para "animated_story" y "narrative_scenes":
1. Define "dominantStyle" a nivel raíz según el tema${params.config.dominantStyle ? ` (prioriza "${params.config.dominantStyle}")` : ""}. Mantén ese "visualStyle" coherente en las escenas. IMPORTANTE: usa visualStyle="infographics" ÚNICAMENTE si esa frase del guion menciona cifras, porcentajes o datos numéricos reales (PROHIBIDO inventar porcentajes o comparativas falsas).
2. Idioma obligatorio de textos en pantalla: "calloutBadge", "infographicTitle", "infographicData[].label" y "whiteboardCaption" DEBEN escribirse en el idioma del guion ("${params.config.language}") — NUNCA en inglés si el guion está en español.
3. Divide en ${paceGuide}, distribuidas a lo largo de ${params.script.estimatedDurationSec}s, sincronizadas exactamente con lo que narra cada beat del guion.
4. "imagePrompt" (EN INGLÉS, 22-40 palabras): describe con precisión visual qué escena, acción, personajes, objetos históricos/científicos/espirituales y ambiente se deben representar.
5. "searchQuery": 2–4 palabras en inglés describiendo la escena literal.
6. En CADA escena incluye "animation" con el sistema modular cinematográfico v2:
   - visualStyle: "flat_vector" | "isometric" | "line_art" | "infographics" | "whiteboard" | "vector_characters"
   - atmosphere: elige el escenario real de la escena según lo que narra el guion:
     * "dawn_battle" (atardecer épico, historia antigua, batalla, desierto)
     * "night_camp" (noche con estrellas, fogata, misterio, espera)
     * "ancient_gate" (muralla, alianza, ciudad antigua, encuentro histórico)
     * "city_modern" (presente, reflexión actual, sociedad, tecnología)
     * "space_cosmos" (universo, creación, ciencia, Tierra, astronomía)
     * "sacred_light" (revelación espiritual, luz celestial, milagro)
     * "nature_horizon" (naturaleza, esperanza, paisaje amplio de día)
   - celestialBody: "sun_rays" (sol con rayos giratorios) | "moon_stars" (luna y estrellas) | "solar_eclipse" (eclipse) | "divine_beam" (haz de luz vertical) | "none"
   - sceneProp: prop animado específico cuando la frase lo amerite:
     * "quote_scroll" (pergamino desplegándose — úsalo cuando cites un versículo, libro o frase célebre y pon la cita exacta en propText!)
     * "hourglass" (reloj de arena — prisa, tiempo que se acaba, espera)
     * "energy_waves" (ondas emitidas — llamado, oración, señal, voz poderosa)
     * "falling_stones" (piedras/granizo cayendo — impacto desde el cielo)
     * "debate_bubbles" (dos globos comparando ideas opuestas)
     * "sundial_sword" (espada/eje marcando el paso de las horas)
     * "golden_scales" (balanza — valor, justicia, oro vs algo superior)
     * "broken_chains" (cadenas rompiéndose — liberación, rescate, redención)
     * "none" (cuando protagonicen solo los personajes y el escenario)
   - propText (opcional): cita breve o concepto en "${params.config.language}" cuando sceneProp="quote_scroll" (ej. "«Y no hubo día como aquel» — Josué 10:14").
   - crowdCount: 0..10 (ej. 5-8 para mostrar multitud o ejército marchando en el horizonte cuando el guion hable de ejércitos, naciones o multitudes).
   - svgMotif: "city_network" | "growth_rocket" | "brain_idea" | "time_clock" | "security_shield" | "global_world" | "team_collab" | "story_spark" | "comic_panel" | "code_terminal" | "money_wealth"
   - infographicTitle (solo si visualStyle="infographics"): título corto en "${params.config.language}".
   - infographicData (solo si visualStyle="infographics"): 2 a 4 barras con cifras reales del guion.
   - whiteboardCaption (opcional si visualStyle="whiteboard"): concepto breve en "${params.config.language}" (2-4 palabras).
   - narratorVisible: false
   - character: "none"
   - shotType: ALTERNA tomas en cada escena ("establishing_wide" | "medium_shot" | "two_shot" | "over_shoulder" | "low_angle_hero" | "close_up" | "dynamic_action")
   - actors: ¡ESTO DA VIDA REAL AL VIDEO! Mantén un protagonista coherente en la historia (por ej. "knight"/"guardian" para guerreros/líderes, "sage" para sabios/profetas, "scientist" para ciencia, "explorer" para época moderna) e incluye 1 a 5 actores en al menos 75% de las escenas (en 2+ escenas coloca varios actores juntos cuando hablen de reyes/alianzas/debates!). Cada actor lleva:
     * id: string corto único (ej. "actor-1")
     * archetype: "angel" | "sage" | "guardian" | "knight" | "astronaut" | "explorer" | "scientist" | "robot" | "villain"
     * pose: "walking" | "running" | "jumping" | "pointing" | "explaining" | "celebrating" | "thinking" | "working" | "floating"
     * handProp: "sword" | "torch" | "scroll" | "staff" | "book" | "shield" | "none" (¡usa antorchas en escenas nocturnas, espadas/escudos en acción, pergaminos/libros en citas o ciencia!)
     * accentTint (opcional): hex de túnica para diferenciar personajes (ej. "#7c3aed", "#b91c1c", "#15803d", "#b45309")
     * xPercent: 20..80, yPercent: 64..74, scale: 0.72..1.05, flipX: boolean
   - mood: "celestial" | "mystery" | "energy" | "tech" | "nature" | "dramatic"
   - accentColor: hex vibrante ("#FACC15", "#38BDF8", "#FB7185", "#34D399", "#C084FC")
   - calloutBadge: opcional, máx 2-3 palabras en "${params.config.language}" SOLO en cambios clave de capítulo (vacío "" en la mayoría).
   - cameraMove: varía en cada plano ("punch_in", "pan_left", "pan_right", "shake_impact", "parallax_float", "zoom_out")
   - sfxCue: "whoosh" | "whip" | "ding" | "vineBoom" | "uiSwitch" | "none"
   - visualFx: "light_burst" | "speed_lines" | "floating_embers" | "shockwave_ring" | "lightning" | "none"
- Si es "gameplay_pixelated": visualType = "gameplay_loop" o "pixel_art", pixelEffect = true.
Devuelve JSON con: templateId, dominantStyle, musicMood, pixelIntensity, crtEffect, scenes (id como string ej. "scene-1", beatId como string exacto del beat, startSec, endSec, visualType estrictamente "ai_image" | "stock_video" | "pixel_art" | "gameplay_loop" —usa "ai_image" en animated_story—, searchQuery, imagePrompt, transition estrictamente "cut" | "fade" | "zoom_in" | "zoom_out" | "slide", pixelEffect, animation).`,
      userPrompt: `Título: ${params.script.title}
Guion completo: ${summarizeLongTextForPrompt(params.script.fullNarration, 5500)}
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
  const actorRatio =
    data.scenes.length > 0
      ? data.scenes.filter((s) => (s.animation?.actors?.length ?? 0) > 0).length / data.scenes.length
      : 0;
  const needsActorsInPlan =
    isAnimated &&
    data.dominantStyle !== "infographics" &&
    data.dominantStyle !== "line_art" &&
    actorRatio < 0.45;

  if ((initialRisk.verdict === "revise" || needsActorsInPlan) && !params.feedbackPrompt) {
    const extraReason = needsActorsInPlan
      ? `Debes incluir personajes animados (actors) en al menos el 65% de las escenas y usar idioma "${params.config.language}" en cualquier calloutBadge.`
      : "";
    console.warn(
      `[antiSlideshow] Plan inicial con riesgo ${initialRisk.score}/5 (actors=${Math.round(actorRatio * 100)}%): ${initialRisk.reasons.join("; ")} ${extraReason}. Refinando...`,
    );
    data = await runPlannerCall(
      `CORRIGE ESTO: ${[...initialRisk.reasons, extraReason].filter(Boolean).join(" ")}`,
    );
  }

  const enrichedScenes = data.scenes.map((s) => {
    const actors = (s.animation?.actors ?? [])
      .filter((a) => a.archetype !== "narrator")
      .map((a) => ({ ...a, roleLabel: undefined }));
    const existingSvg = s.animation?.svgMarkup ? sanitizeVectorSvg(s.animation.svgMarkup) : null;
    const existingBgSvg = s.animation?.sceneBackgroundSvg
      ? sanitizeVectorSvg(s.animation.sceneBackgroundSvg)
      : null;

    return {
      ...s,
      pixelEffect: isPixel ? s.pixelEffect : false,
      overlayText: undefined,
      animation:
        isAnimated || params.templateId === "narrative_scenes"
          ? {
              narratorVisible: false,
              character:
                s.animation?.character === "narrator"
                  ? ("none" as const)
                  : (s.animation?.character ?? ("none" as const)),
              characterPose: s.animation?.characterPose ?? "explaining",
              actors,
              visualStyle: s.animation?.visualStyle ?? data.dominantStyle ?? "flat_vector",
              atmosphere: s.animation?.atmosphere,
              celestialBody: s.animation?.celestialBody ?? "none",
              sceneProp: s.animation?.sceneProp ?? "none",
              propText: s.animation?.propText?.trim() || undefined,
              crowdCount: s.animation?.crowdCount ?? 0,
              svgMotif: s.animation?.svgMotif ?? "story_spark",
              infographicTitle: s.animation?.infographicTitle,
              infographicData: s.animation?.infographicData ?? [],
              whiteboardCaption: s.animation?.whiteboardCaption,
              shotType: s.animation?.shotType ?? "medium_shot",
              mood: s.animation?.mood ?? "dramatic",
              accentColor: s.animation?.accentColor ?? "#FACC15",
              calloutBadge: s.animation?.calloutBadge?.trim() || undefined,
              cameraMove: s.animation?.cameraMove ?? "parallax_float",
              sfxCue: s.animation?.sfxCue ?? "whoosh",
              visualFx: s.animation?.visualFx ?? "none",
              svgMarkup: existingSvg ?? undefined,
              sceneBackgroundSvg: existingBgSvg ?? undefined,
            }
          : s.animation,
    };
  });

  // Only generate custom raw SVGs for scenes that do not use our v2 modular scenarios/props
  const needsFallbackSvg = isAnimated
    ? enrichedScenes.some(
        (s) =>
          s.animation &&
          (s.animation.visualStyle === "whiteboard" || s.animation.visualStyle === "line_art") &&
          !s.animation.atmosphere &&
          s.animation.sceneProp === "none" &&
          !s.animation.svgMarkup,
      )
    : false;
  const withCustomSvgArt = needsFallbackSvg
    ? await enrichScenesWithCustomSvgArt(enrichedScenes, params.script.title)
    : enrichedScenes;

  return {
    ...data,
    templateId: params.templateId,
    dominantStyle: data.dominantStyle ?? "flat_vector",
    pixelIntensity: isPixel ? params.config.pixelIntensity : 0,
    crtEffect: isPixel ? params.config.crtEffect : false,
    scenes: withCustomSvgArt,
  };
}

const SceneSvgBatchSchema = z.object({
  illustrations: z.array(
    z.object({
      sceneId: z.string(),
      svgMarkup: z.string(),
    }),
  ),
});

async function enrichScenesWithCustomSvgArt(
  scenes: ScenesStageOutput["scenes"],
  title: string,
): Promise<ScenesStageOutput["scenes"]> {
  const targets = scenes.filter(
    (s) =>
      s.animation &&
      s.animation.visualStyle !== "infographics" &&
      !s.animation.svgMarkup,
  );
  if (targets.length === 0) return scenes;

  const svgMap = new Map<string, string>();
  const batchSize = 10;

  for (let start = 0; start < targets.length; start += batchSize) {
    if (start > 0) {
      await new Promise((r) => setTimeout(r, 1500));
    }
    const chunk = targets.slice(start, start + batchSize);
    const chunkBrief = chunk.map((s) => ({
      sceneId: s.id,
      visualStyle: s.animation?.visualStyle || "flat_vector",
      accentColor: s.animation?.accentColor || "#FACC15",
      description: s.imagePrompt,
    }));

    try {
      const { data } = await generateStructuredJson({
        systemPrompt: `Eres un Ilustrador Vectorial SVG Senior estilo Kurzgesagt y Vox.
Para cada escena del video "${title}", crea un <svg viewBox="0 0 400 400"> limpio, colorido y expresivo que ilustre CONCRETAMENTE lo que describe esa escena (personas, pergaminos, corderos luminosos, monedas de oro, cadenas rompiéndose, mapas, estrellas, edificios, laboratorios, etc.).
REGLAS ESTRICTAS:
- Usa únicamente primitivas vectoriales limpias (<defs>, <linearGradient>, <radialGradient>, <stop>, <g>, <path>, <circle>, <ellipse>, <rect>, <polygon>, <line>, <polyline>).
- Cero <script>, cero eventos onclick, cero <text> largo ilegible, cero enlaces externos.
- Dibuja al menos 6-14 formas compuestas con profundidad (sombras suaves, brillos, gradientes y color acento de la escena) centradas en viewBox="0 0 400 400" con fondo transparente (no tapes todo el lienzo con un rectángulo opaco gigante).
- Devuelve JSON con "illustrations": [{ "sceneId": "...", "svgMarkup": "<svg viewBox=\\"0 0 400 400\\">...</svg>" }].`,
        userPrompt: JSON.stringify(chunkBrief),
        schema: SceneSvgBatchSchema,
      });

      for (const item of data.illustrations) {
        const clean = sanitizeVectorSvg(item.svgMarkup);
        if (clean) {
          svgMap.set(item.sceneId, clean);
        }
      }
    } catch (err) {
      console.warn(
        "[sceneSvgArt] Fallback parcial en lote SVG:",
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  return scenes.map((s) => {
    const customSvg = svgMap.get(s.id);
    if (!customSvg || !s.animation) return s;
    return {
      ...s,
      animation: {
        ...s.animation,
        svgMarkup: customSvg,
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
 * Pure animated-SVG backdrop descriptor used for `animated_story` so Remotion
 * renders crisp 30fps SVG motion styles instead of covering scenes with raster stock photos.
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

  const sceneAssets: ResolvedSceneAsset[] = new Array(params.scenesPlan.scenes.length);
  let aiImagesUsed = 0;

  const resolveSingleScene = async (i: number): Promise<ResolvedSceneAsset> => {
    const scene = params.scenesPlan.scenes[i];
    const palette = PALETTES[i % PALETTES.length];
    const isAnimatedTemplate = params.scenesPlan.templateId === "animated_story";
    const sceneVisualStyle = scene.animation?.visualStyle || params.scenesPlan.dominantStyle || "flat_vector";

    // Preserve pure interactive vector scenes ONLY when they carry genuine data charts or custom scene SVG
    const hasInteractiveInfographic =
      sceneVisualStyle === "infographics" &&
      Boolean(scene.animation?.infographicData && scene.animation.infographicData.length > 0);
    const hasCustomSceneSvg = Boolean(scene.animation?.svgMarkup && scene.animation.svgMarkup.trim().length > 20);
    const hasModularV2 =
      Boolean(scene.animation?.atmosphere) ||
      (scene.animation?.sceneProp && scene.animation.sceneProp !== "none") ||
      (scene.animation?.crowdCount ?? 0) > 0;
    if (isAnimatedTemplate && (hasInteractiveInfographic || hasCustomSceneSvg || hasModularV2)) {
      return buildPureSvgSceneAsset(scene.id, i);
    }

    if (params.scenesPlan.templateId === "gameplay_pixelated" && backgroundLoopUrl) {
      return {
        sceneId: scene.id,
        assetType: "video",
        url: backgroundLoopUrl,
        source: loopMatch ? "library" : "pexels",
        assetId: loopMatch?.id,
        fallbackColors: palette,
      };
    }

    const customSuffix = params.config?.customVisualStyle
      ? `, ${params.config.customVisualStyle}`
      : "";
    const styleHint = isAnimatedTemplate
      ? resolveVisualStylePromptHint(sceneVisualStyle)
      : undefined;
    const imagePromptText =
      (scene.visualType === "pixel_art"
        ? `16-bit retro pixel art style, ${scene.imagePrompt}`
        : scene.imagePrompt) + customSuffix;
    const cacheTag = buildCachedAssetTag(
      computeAssetFingerprintKey({
        engine: `${isAnimatedTemplate ? sceneVisualStyle : "cinematic"}-${aspectRatio}-v3`,
        prompt: imagePromptText,
        aspectRatio,
      }),
    );

    const cachedOrLibMatch = library.find(
      (a) =>
        a.kind !== "music" &&
        a.tags.includes(cacheTag),
    );
    if (cachedOrLibMatch) {
      return {
        sceneId: scene.id,
        assetType: cachedOrLibMatch.kind === "image" ? "image" : "video",
        url: cachedOrLibMatch.public_url,
        source: "library",
        assetId: cachedOrLibMatch.id,
        fallbackColors: palette,
      };
    }

    const preferVideo =
      !isAnimatedTemplate &&
      (scene.visualType === "stock_video" || scene.visualType === "gameplay_loop");

    if (!preferVideo && aiImagesUsed < MAX_AI_IMAGES_PER_PROJECT) {
      aiImagesUsed += 1;
      const generated = await generateCinematicSceneImage(
        imagePromptText,
        i + 101,
        aspectRatio,
        styleHint,
      );
      if (generated) {
        const isPng = generated.buffer.subarray(0, 4).toString("hex") === "89504e47";
        const uploaded = await uploadRenderAsset({
          userId: params.userId,
          projectId: params.projectId,
          filename: `scene-${scene.id}.${isPng ? "png" : "jpg"}`,
          filePathOrBuffer: generated.buffer,
          contentType: isPng ? "image/png" : "image/jpeg",
        });
        await supabase
          .from("assets")
          .insert({
            user_id: params.userId,
            kind: "image",
            source: generated.source,
            name: `ai-${scene.id}`,
            storage_path: uploaded.storagePath,
            public_url: uploaded.publicUrl,
            tags: [cacheTag, scene.visualType],
            metadata: { projectId: params.projectId, sceneId: scene.id },
          })
          .then(
            () => undefined,
            () => undefined,
          );
        return {
          sceneId: scene.id,
          assetType: "image",
          url: uploaded.publicUrl,
          source: generated.source,
          fallbackColors: palette,
        };
      }
    }

    const stock = await searchStockMediaFallback(
      scene.searchQuery,
      preferVideo,
      aspectRatio,
      false,
    );
    if (stock) {
      return {
        sceneId: scene.id,
        assetType: stock.assetType,
        url: stock.url,
        source: stock.source,
        fallbackColors: palette,
      };
    }

    return {
      sceneId: scene.id,
      assetType: "gradient",
      url: `gradient://${i}`,
      source: "fallback",
      fallbackColors: palette,
    };
  };

  // Resolve in small parallel batches of 3 to speed up multi-scene image generation
  for (let start = 0; start < params.scenesPlan.scenes.length; start += 3) {
    const batchIndexes = [start, start + 1, start + 2].filter(
      (idx) => idx < params.scenesPlan.scenes.length,
    );
    const results = await Promise.all(batchIndexes.map((idx) => resolveSingleScene(idx)));
    batchIndexes.forEach((idx, pos) => {
      sceneAssets[idx] = results[pos];
    });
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
