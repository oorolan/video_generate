import { NextResponse } from "next/server";
import { GoogleGenAI, Type } from "@google/genai";
import { z } from "zod";
import {
  CreateFromPromptInputSchema,
  SemanticIntentSchema,
  StudioPreferencesSchema,
  SubtitleStyleSchema,
  TemplateIdSchema,
  TtsProviderSchema,
  analyzeTextLength,
  composeToneDescription,
  detectExplicitVerbatimIntent,
  findCuratedVoice,
  getVoicesForProvider,
  parseStructuredJsonResponse,
  resolveVisualPresetMapping,
  sanitizeSourceTextForPrompt,
  splitScriptIntoContinuousParts,
  type PublishMode,
} from "@video-gen/shared";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getUserResolvedKeys } from "@/lib/userApiKeys";
import { extractReferenceContextFromPrompt } from "@/lib/urlContext";

const SemanticPlanZodSchema = z.object({
  intent: SemanticIntentSchema,
  requestedCount: z.number().int().min(1).max(12),
  preserveVerbatimScript: z.boolean(),
  language: z.string().default("es"),
  tone: z.string().default("dinámico y envolvente"),
  recommendedVoiceId: z.string(),
  recommendedTemplate: TemplateIdSchema.default("animated_story"),
  adaptationNote: z.string().optional(),
  summary: z.string(),
  items: z
    .array(
      z.object({
        topic: z.string().min(2),
        title: z.string().min(2),
        instruction: z.string().min(3),
        hashtags: z.array(z.string()).default(["#Shorts"]),
        providedScript: z.string().optional(),
      }),
    )
    .min(1)
    .max(12),
});

const SEMANTIC_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    intent: {
      type: Type.STRING,
      enum: ["single_topic", "batch_topics", "provided_script", "reference_url"],
    },
    requestedCount: { type: Type.INTEGER, minimum: 1, maximum: 12 },
    preserveVerbatimScript: { type: Type.BOOLEAN },
    language: { type: Type.STRING },
    tone: { type: Type.STRING },
    recommendedVoiceId: { type: Type.STRING },
    recommendedTemplate: {
      type: Type.STRING,
      enum: ["animated_story", "narrative_scenes", "gameplay_pixelated", "hyperframes_motion"],
    },
    adaptationNote: { type: Type.STRING },
    summary: { type: Type.STRING },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          topic: { type: Type.STRING },
          title: { type: Type.STRING },
          instruction: { type: Type.STRING },
          hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
          providedScript: { type: Type.STRING },
        },
        required: ["topic", "title", "instruction", "hashtags"],
      },
    },
  },
  required: [
    "intent",
    "requestedCount",
    "preserveVerbatimScript",
    "language",
    "tone",
    "recommendedVoiceId",
    "recommendedTemplate",
    "summary",
    "items",
  ],
};

const SeriesMetaZodSchema = z.object({
  language: z.string().default("es"),
  tone: z.string().default("dinámico y envolvente"),
  recommendedVoiceId: z.string(),
  recommendedTemplate: TemplateIdSchema.default("animated_story"),
  summary: z.string(),
  hashtags: z.array(z.string()).default(["#Shorts"]),
  episodes: z
    .array(
      z.object({
        title: z.string().min(2),
        topic: z.string().min(2),
        instruction: z.string().min(3),
      }),
    )
    .min(1)
    .max(12),
});

const SERIES_META_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    language: { type: Type.STRING },
    tone: { type: Type.STRING },
    recommendedVoiceId: { type: Type.STRING },
    recommendedTemplate: {
      type: Type.STRING,
      enum: ["animated_story", "narrative_scenes", "gameplay_pixelated", "hyperframes_motion"],
    },
    summary: { type: Type.STRING },
    hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
    episodes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          topic: { type: Type.STRING },
          instruction: { type: Type.STRING },
        },
        required: ["title", "topic", "instruction"],
      },
    },
  },
  required: [
    "language",
    "tone",
    "recommendedVoiceId",
    "recommendedTemplate",
    "summary",
    "hashtags",
    "episodes",
  ],
};

export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const parsed = CreateFromPromptInputSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const message =
      firstIssue?.code === "too_big"
        ? "El texto supera el máximo permitido (50,000 caracteres). Divide el guion o resúmelo."
        : "Describe tu idea, pega un guion o un enlace (mínimo 3 caracteres).";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const {
    prompt,
    publishMode: requestedPublishMode,
    useSavedPublishMode,
    decision,
    seriesCount,
    templateId: requestedTemplateId,
    hyperframesTheme: requestedHyperframesTheme,
  } = parsed.data;
  const cleanedSource = sanitizeSourceTextForPrompt(prompt) || prompt.trim();
  const explicitVerbatim = detectExplicitVerbatimIntent(prompt);
  const textAnalysis = analyzeTextLength(cleanedSource);

  if (!decision && textAnalysis.isLongText) {
    return NextResponse.json({
      mode: "needs_confirmation",
      analysis: textAnalysis,
    });
  }

  const plannedVideoCount =
    decision === "series" ? (seriesCount ?? textAnalysis.recommendedSeriesCount) : 1;

  const dailyLimit = Math.max(1, Number(process.env.MAX_DAILY_VIDEOS_PER_USER || 25));
  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count: recentCount } = await supabase
    .from("projects")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("created_at", sinceIso);
  if ((recentCount ?? 0) + plannedVideoCount > dailyLimit) {
    return NextResponse.json(
      {
        error: `Alcanzaste el límite diario de ${dailyLimit} videos en 24h. Intenta nuevamente más tarde o reduce la cantidad de partes.`,
      },
      { status: 429 },
    );
  }

  const [userKeys, prefsRes, ytRes] = await Promise.all([
    getUserResolvedKeys(supabase, user.id),
    supabase.from("user_preferences").select("*").eq("user_id", user.id).maybeSingle(),
    supabase
      .from("social_accounts")
      .select("id")
      .eq("user_id", user.id)
      .eq("platform", "youtube")
      .eq("is_active", true)
      .limit(1)
      .maybeSingle(),
  ]);

  const geminiKey = userKeys.geminiApiKey;
  if (!geminiKey) {
    return NextResponse.json(
      {
        error:
          "Falta tu Gemini API Key. Configúrala en Configuración (/settings) o define GEMINI_API_KEY en el servidor.",
      },
      { status: 400 },
    );
  }

  const prefs = prefsRes.data;
  const hasActiveYoutube = Boolean(ytRes.data?.id);
  const studio = StudioPreferencesSchema.parse(prefs?.studio_settings ?? {});
  const subtitleStyle = SubtitleStyleSchema.parse({
    ...(prefs?.default_subtitle_style ?? {}),
    position: "top",
    wordsPerLine: 3,
    uppercase: false,
    backgroundColor: "rgba(4, 6, 12, 0.24)",
  });
  const defaultLanguage = prefs?.default_language || "es";
  const defaultTone =
    prefs?.default_tone || composeToneDescription(studio.primaryTone, studio.secondaryTones);
  const presetMap = resolveVisualPresetMapping(studio.visualPreset);

  let effectiveProvider = TtsProviderSchema.catch("edge_tts").parse(
    prefs?.default_tts_provider || "edge_tts",
  );
  if (effectiveProvider === "openai" && !userKeys.openaiApiKey) {
    effectiveProvider = "edge_tts";
  } else if (effectiveProvider === "elevenlabs" && !userKeys.elevenlabsApiKey) {
    effectiveProvider = "edge_tts";
  }

  const defaultVoice = findCuratedVoice(prefs?.default_voice_id || "", effectiveProvider);
  const providerVoices = getVoicesForProvider(effectiveProvider);
  const voiceCatalogStr = providerVoices
    .map((v) => `${v.id} (${v.name}, ${v.languageLabel}, ${v.accentLabel}, ${v.styleTag})`)
    .join("\n");

  let effectivePublishMode: PublishMode =
    useSavedPublishMode && prefs?.default_publish_mode
      ? (prefs.default_publish_mode as PublishMode)
      : requestedPublishMode;
  if (
    (effectivePublishMode === "auto_publish" || effectivePublishMode === "scheduled") &&
    !hasActiveYoutube
  ) {
    effectivePublishMode = "review_first";
  }

  const preferencesContextBlock = `PREFERENCIAS GUARDADAS DEL CREADOR (modo: ${studio.preferenceMode === "strict" ? "ESTRICTO" : "INTELIGENTE"}):
- Idioma predeterminado: ${defaultLanguage}
- Identidad visual preferida: ${studio.visualPreset} (plantilla="${presetMap.templateId}", estilo="${presetMap.dominantStyle}"${studio.customVisualStyle ? `, estilo personalizado="${studio.customVisualStyle}"` : ""})
- Tono narrativo preferido: ${defaultTone}${studio.narratorInstructions ? ` | Indicaciones al narrador: "${studio.narratorInstructions}"` : ""}
- Voz preferida (${effectiveProvider}): ${defaultVoice.id} (${defaultVoice.name}, ${defaultVoice.languageLabel})
- Formato y duración objetivo: ${studio.aspectRatio} (${studio.resolution}), ~${studio.targetDurationSec}s, ritmo ${studio.editingPace}
${
  studio.preferenceMode === "strict"
    ? "REGLA ESTRICTA: Respeta idioma, plantilla, tono y voz predeterminados salvo contradicción explícita literal del prompt."
    : "REGLA INTELIGENTE: Usa estas preferencias como base automática (por ejemplo idioma, estilo, tono, voz y formato), PERO puedes proponer ajustes en `recommendedTemplate`, `tone` o `recommendedVoiceId` si el tema claramente se beneficia (explícalo brevemente en `adaptationNote`)."
}`;

  const ai = new GoogleGenAI({ apiKey: geminiKey });
  const models = Array.from(
    new Set([
      userKeys.geminiModel || "gemini-2.5-flash",
      "gemini-2.5-flash",
      "gemini-2.5-flash-lite",
      "gemini-3.1-flash-lite",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite-preview",
      "gemini-flash-lite-latest",
      "gemini-3-flash-preview",
      "gemini-flash-latest",
    ]),
  );

  // ---------------------------------------------------------------------------
  // Branch 1: Explicit "series" — structured research + editorial scripting per part
  // ---------------------------------------------------------------------------
  if (decision === "series") {
    const parts = splitScriptIntoContinuousParts(
      cleanedSource,
      seriesCount ?? textAnalysis.recommendedSeriesCount,
    );
    const partsDigest = parts
      .map(
        (p) =>
          `Bloque ${p.index}/${p.total} (${p.wordCount} palabras): "${p.text.slice(0, 380)}..."`,
      )
      .join("\n");

    let meta: z.infer<typeof SeriesMetaZodSchema> | null = null;
    for (const model of models) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: `Planifica una serie documental/narrativa de ${parts.length} episodios independientes pero conectados a partir de estos bloques de material:\n${partsDigest}`,
          config: {
            abortSignal: AbortSignal.timeout(35_000),
            systemInstruction: `Eres el Director Editorial de VideoForge AI.
Recibes ${parts.length} bloques de material temático para producir una serie de videos completos con guion propio (Intro/Gancho -> Contexto -> Desarrollo -> Clímax -> Cierre).
${preferencesContextBlock}
Elige la mejor voz del catálogo (${effectiveProvider}):
${voiceCatalogStr}
Devuelve JSON con:
- language, tone, recommendedVoiceId, recommendedTemplate, summary, hashtags (5-7 tags)
- episodes: exactamente ${parts.length} objetos con:
  * title: atractivo tipo "Parte X/${parts.length}: ..."
  * topic: tema específico que aborda ese episodio
  * instruction: instrucción clara para que el Agente Investigador y el Guionista desarrollen esa parte poniendo al espectador en contexto, explicando las citas/hechos de su bloque asignado sin cortar frases a la mitad, con introducción, cuerpo y cierre completo.`,
            responseMimeType: "application/json",
            responseSchema: SERIES_META_SCHEMA,
            temperature: 0.3,
          },
        });
        meta = parseStructuredJsonResponse(res.text || "{}", (obj) =>
          SeriesMetaZodSchema.parse(obj),
        );
        break;
      } catch {
        // Rotate model or fall back cleanly below
      }
    }

    const validVoice =
      studio.preferenceMode === "strict"
        ? defaultVoice.id
        : meta && providerVoices.some((v) => v.id === meta.recommendedVoiceId)
          ? meta.recommendedVoiceId
          : defaultVoice.id;
    const language =
      studio.preferenceMode === "strict" ? defaultLanguage : meta?.language || defaultLanguage;
    const tone = studio.preferenceMode === "strict" ? defaultTone : meta?.tone || defaultTone;
    const templateId = requestedTemplateId || presetMap.templateId;
    const hashtags = meta?.hashtags?.length ? meta.hashtags : ["#Shorts", "#Historia"];

    const { data: batch, error: batchErr } = await supabase
      .from("project_batches")
      .insert({
        user_id: user.id,
        prompt: cleanedSource.slice(0, 2000),
        requested_count: parts.length,
        enable_research: true,
        status: "dispatched",
      })
      .select("id")
      .single();
    if (batchErr || !batch) {
      return NextResponse.json({ error: batchErr?.message || "Error creando serie" }, { status: 500 });
    }

    const globalDigest = cleanedSource.slice(0, 1800);
    const createdProjectIds: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const ep = meta?.episodes?.[i];
      const title = (ep?.title || `Parte ${part.index}/${part.total}`).slice(0, 100);
      const topic = (ep?.topic || `Parte ${part.index} de ${part.total}: desarrollo temático`).slice(0, 240);
      const instruction =
        ep?.instruction ||
        `Investiga el contexto de la parte ${part.index} de ${part.total} y redacta un guion completo (gancho, puesta en contexto, desarrollo hablado natural, giro y cierre completo) usando el tono ${tone}.`;
      const episodeReferenceContext = [
        `SERIE EPISODIO ${part.index} DE ${part.total}.`,
        `MATERIAL ESPECÍFICO DE ESTE EPISODIO:\n${part.text}`,
        parts.length > 1 ? `CONTEXTO GENERAL DEL MATERIAL DE ORIGEN:\n${globalDigest}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      const { data: proj, error: projErr } = await supabase
        .from("projects")
        .insert({
          user_id: user.id,
          batch_id: batch.id,
          title,
          topic,
          user_instruction: instruction,
          template_id: templateId,
          publish_mode: effectivePublishMode,
          target_platforms: ["youtube"],
          config: {
            language,
            tone,
            narratorInstructions: studio.narratorInstructions,
            ttsProvider: effectiveProvider,
            voiceId: validVoice,
            voiceSpeed: studio.voiceSpeed,
            voiceStability: studio.voiceStability,
            voiceStyle: studio.voiceStyle,
            targetDurationSec: Math.min(120, Math.max(studio.targetDurationSec, Math.min(75, part.estimatedSeconds))),
            aspectRatio: studio.aspectRatio,
            resolution: studio.resolution,
            editingPace: studio.editingPace,
            animationLevel: studio.animationLevel,
            dominantStyle: presetMap.dominantStyle,
          hyperframesTheme: requestedHyperframesTheme || studio.hyperframesTheme,
            customVisualStyle: studio.customVisualStyle,
            pixelIntensity:
              templateId === "gameplay_pixelated"
                ? (prefs?.default_pixel_intensity || presetMap.pixelIntensity)
                : 0,
            crtEffect: templateId === "gameplay_pixelated" ? studio.crtEffect : false,
            enableResearch: true,
            musicEnabled: studio.musicEnabled,
            musicDb: studio.musicDb,
            sfxVolume: studio.sfxVolume,
            preferenceMode: studio.preferenceMode,
            hashtags,
            preserveVerbatimScript: false,
            referenceContext: episodeReferenceContext,
            subtitleStyle,
          },
          status: "draft",
          current_stage: "research",
        })
        .select("id")
        .single();

      if (projErr || !proj) {
        return NextResponse.json(
          { error: projErr?.message || "Error creando episodio de serie" },
          { status: 500 },
        );
      }

      createdProjectIds.push(proj.id);
      await supabase.from("jobs").insert({
        user_id: user.id,
        project_id: proj.id,
        batch_id: batch.id,
        job_type: "run_full_pipeline",
        payload: {},
        status: "queued",
      });
    }

    return NextResponse.json(
      {
        mode: "batch",
        batchId: batch.id,
        projectId: createdProjectIds[0] ?? null,
        count: createdProjectIds.length,
        inferredIntent: "batch_topics",
        voiceId: validVoice,
        summary:
          meta?.summary ||
          `Serie continua creada con ${parts.length} partes (~${parts[0]?.formattedDuration} c/u).`,
        appliedPreferences: {
          preferenceMode: studio.preferenceMode,
          visualPreset: studio.visualPreset,
          aspectRatio: studio.aspectRatio,
          ttsProvider: effectiveProvider,
        },
      },
      { status: 201 },
    );
  }

  // ---------------------------------------------------------------------------
  // Branch 2: Standard / "single_summary" / "full_video" / "verbatim_script"
  // ---------------------------------------------------------------------------
  const { urls, referenceContext } = await extractReferenceContextFromPrompt(prompt, user.id);

  const decisionInstructionHint =
    decision === "single_summary"
      ? `MODO FORZADO: El usuario pegó un texto largo y eligió RESUMIRLO EN 1 SOLO VIDEO DE ~${studio.targetDurationSec} SEGUNDOS con investigación y guion estructurado.
Pon intent="single_topic", requestedCount=1, preserveVerbatimScript=false, items con 1 elemento cuyo instruction pida investigar contexto y resumir las ideas más impactantes con gancho, contexto, cuerpo y cierre.`
      : decision === "verbatim_script"
        ? `MODO FORZADO: El usuario eligió narrar SU GUION FINAL palabra por palabra.
Pon intent="provided_script", requestedCount=1, preserveVerbatimScript=true y coloca "__USER_PROMPT__" en item.providedScript.`
        : decision === "full_video"
          ? `MODO FORZADO: El usuario pegó apuntes o material largo y quiere 1 VIDEO COMPLETO BIEN GUIONIZADO cubriendo toda la profundidad del tema (con intro, contexto, desarrollo estructurado, reflexión y cierre).
Pon intent="single_topic", requestedCount=1, preserveVerbatimScript=false, y redacta topic e instruction claros para que el Investigador y el Guionista desarrollen todo el material.`
          : `1. "intent":
   - "provided_script": ÚNICAMENTE si el usuario pidió explícitamente narrar un guion literal (ej. "usa este guion exacto", "narra esto literalmente"). Si dice "genera video de este tema" o pega apuntes/citas/estudios sin pedir lectura literal, NO uses "provided_script": usa "single_topic" o "batch_topics" con preserveVerbatimScript=false!
   - "batch_topics": el usuario pide varios videos (ej. "creame 3 videos", "hazme una serie", "varios shorts de..."). Pon requestedCount entre 2 y 5 y genera ese número exacto en "items" asegurando que cada episodio tenga ángulo distinto y preserveVerbatimScript=false.
   - "reference_url": el prompt incluye uno o más links de referencia y quiere crear un video inspirado o resumiendo ese contenido.
   - "single_topic": pide un solo video sobre un tema o material de estudio (preserveVerbatimScript=false).`;

  const systemInstruction = `Eres el Orquestador Semántico de VideoForge AI.
Tu trabajo es entender la intención exacta del usuario a partir de una sola instrucción en lenguaje natural y aplicar inteligentemente sus preferencias guardadas:
${preferencesContextBlock}

${decisionInstructionHint}
2. Elige "recommendedVoiceId" del catálogo del proveedor activo (${effectiveProvider}):
${voiceCatalogStr}
3. Elige "recommendedTemplate": usa "animated_story" (escenas SVG multicapa con personajes y escenarios generados a medida del guion) salvo que pida explícitamente "gameplay_pixelated" (pixel art / gameplay retro).
4. Para cada objeto en "items", redacta un "title" llamativo (<70 chars), "topic", "instruction" detallada acorde al tono (${defaultTone}) y 5–7 "hashtags" relevantes.`;

  const promptForLlm =
    prompt.length > 16000
      ? `${prompt.slice(0, 12000)}\n\n[... extracto intermedio omitido para clasificación (${prompt.length} caracteres totales) ...]\n\n${prompt.slice(-3500)}`
      : prompt;

  const userPrompt = `Instrucción/Texto del usuario (${prompt.length} caracteres):
"""
${promptForLlm}
"""
${urls.length > 0 ? `\nEnlaces detectados: ${urls.join(", ")}` : ""}
${referenceContext ? `\nContexto extraído de los enlaces:\n${referenceContext}` : ""}`;

  let plan: z.infer<typeof SemanticPlanZodSchema> | null = null;
  let lastErr: unknown;

  for (let pass = 0; pass < 2 && !plan; pass++) {
    if (pass > 0) {
      await new Promise((r) => setTimeout(r, 2500));
    }
    for (const model of models) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: userPrompt,
          config: {
            abortSignal: AbortSignal.timeout(45_000),
            systemInstruction,
            responseMimeType: "application/json",
            responseSchema: SEMANTIC_RESPONSE_SCHEMA,
            temperature: 0.25,
          },
        });
        plan = parseStructuredJsonResponse(response.text || "{}", (obj) =>
          SemanticPlanZodSchema.parse(obj),
        );
        break;
      } catch (err) {
        lastErr = err;
      }
    }
  }

  if (!plan) {
    return NextResponse.json(
      { error: `No pude interpretar la instrucción: ${String(lastErr)}` },
      { status: 502 },
    );
  }

  const validVoice =
    studio.preferenceMode === "strict"
      ? defaultVoice.id
      : providerVoices.some((v) => v.id === plan.recommendedVoiceId)
        ? plan.recommendedVoiceId
        : defaultVoice.id;

  const resolvedLanguage =
    studio.preferenceMode === "strict" ? defaultLanguage : plan.language || defaultLanguage;
  const resolvedTone =
    studio.preferenceMode === "strict" ? defaultTone : plan.tone || defaultTone;
  const resolvedTemplate = requestedTemplateId || presetMap.templateId;

  const isSingleSummary = decision === "single_summary";
  const isFullVideo = decision === "full_video";
  const isVerbatimDecision = decision === "verbatim_script";
  const effectivePreserveVerbatim = isVerbatimDecision
    ? true
    : isSingleSummary || isFullVideo
      ? false
      : explicitVerbatim && plan.preserveVerbatimScript;

  const finalItems =
    isSingleSummary || isFullVideo || isVerbatimDecision
      ? plan.items.slice(0, 1)
      : plan.items.slice(0, 5);
  const isBatch = finalItems.length > 1;

  let batchId: string | null = null;
  if (isBatch) {
    const { data: batch, error: batchErr } = await supabase
      .from("project_batches")
      .insert({
        user_id: user.id,
        prompt: cleanedSource.slice(0, 2000),
        requested_count: finalItems.length,
        enable_research: !effectivePreserveVerbatim,
        status: "dispatched",
      })
      .select("id")
      .single();
    if (batchErr || !batch) {
      return NextResponse.json({ error: batchErr?.message || "Error creando lote" }, { status: 500 });
    }
    batchId = batch.id;
  }

  const combinedRefContext =
    !effectivePreserveVerbatim && cleanedSource.length > 80
      ? [
          referenceContext,
          `MATERIAL DE REFERENCIA APORTADO POR EL USUARIO (úsalo junto con tu investigación para contextualizar, estructurar intro/cuerpo/cierre y redactar guion natural sin viñetas ni comandos):\n${cleanedSource.slice(0, 14000)}`,
        ]
          .filter(Boolean)
          .join("\n\n")
      : referenceContext || undefined;

  const createdProjectIds: string[] = [];

  for (const item of finalItems) {
    const resolvedProvidedScript = effectivePreserveVerbatim
      ? finalItems.length === 1 &&
        (!item.providedScript ||
          item.providedScript === "__USER_PROMPT__" ||
          item.providedScript.length < cleanedSource.length * 0.5)
        ? cleanedSource
        : sanitizeSourceTextForPrompt(item.providedScript || cleanedSource)
      : undefined;

    const resolvedDurationSec = isFullVideo
      ? Math.min(160, Math.max(studio.targetDurationSec, Math.min(120, textAnalysis.estimatedSeconds)))
      : studio.targetDurationSec;

    const { data: proj, error: projErr } = await supabase
      .from("projects")
      .insert({
        user_id: user.id,
        batch_id: batchId,
        title: item.title.slice(0, 100),
        topic: item.topic.slice(0, 240),
        user_instruction: item.instruction,
        template_id: resolvedTemplate,
        publish_mode: effectivePublishMode,
        target_platforms: ["youtube"],
        config: {
          language: resolvedLanguage,
          tone: resolvedTone,
          narratorInstructions: studio.narratorInstructions,
          ttsProvider: effectiveProvider,
          voiceId: validVoice,
          voiceSpeed: studio.voiceSpeed,
          voiceStability: studio.voiceStability,
          voiceStyle: studio.voiceStyle,
          targetDurationSec: resolvedDurationSec,
          aspectRatio: studio.aspectRatio,
          resolution: studio.resolution,
          editingPace: studio.editingPace,
          animationLevel: studio.animationLevel,
          dominantStyle: presetMap.dominantStyle,
          hyperframesTheme: requestedHyperframesTheme || studio.hyperframesTheme,
          customVisualStyle: studio.customVisualStyle,
          pixelIntensity:
            resolvedTemplate === "gameplay_pixelated"
              ? (prefs?.default_pixel_intensity || presetMap.pixelIntensity)
              : 0,
          crtEffect: resolvedTemplate === "gameplay_pixelated" ? studio.crtEffect : false,
          enableResearch: !effectivePreserveVerbatim,
          musicEnabled: studio.musicEnabled,
          musicDb: studio.musicDb,
          sfxVolume: studio.sfxVolume,
          preferenceMode: studio.preferenceMode,
          hashtags: item.hashtags,
          providedScript: resolvedProvidedScript,
          preserveVerbatimScript: effectivePreserveVerbatim,
          referenceContext: combinedRefContext,
          subtitleStyle,
        },
        status: "draft",
        current_stage: effectivePreserveVerbatim ? "script" : "research",
      })
      .select("id")
      .single();

    if (projErr || !proj) {
      return NextResponse.json({ error: projErr?.message || "Error creando proyecto" }, { status: 500 });
    }

    createdProjectIds.push(proj.id);

    await supabase.from("jobs").insert({
      user_id: user.id,
      project_id: proj.id,
      batch_id: batchId,
      job_type: "run_full_pipeline",
      payload: {},
      status: "queued",
    });
  }

  return NextResponse.json(
    {
      mode: isBatch ? "batch" : "single",
      batchId,
      projectId: createdProjectIds[0] ?? null,
      count: createdProjectIds.length,
      inferredIntent: plan.intent,
      voiceId: validVoice,
      adaptationNote: plan.adaptationNote || null,
      summary: plan.summary,
      appliedPreferences: {
        preferenceMode: studio.preferenceMode,
        visualPreset: studio.visualPreset,
        aspectRatio: studio.aspectRatio,
        ttsProvider: effectiveProvider,
      },
    },
    { status: 201 },
  );
}
