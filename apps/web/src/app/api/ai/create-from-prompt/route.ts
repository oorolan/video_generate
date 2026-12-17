import { NextResponse } from "next/server";
import { GoogleGenAI, Type } from "@google/genai";
import { z } from "zod";
import {
  CURATED_VOICES,
  CreateFromPromptInputSchema,
  SemanticIntentSchema,
  TemplateIdSchema,
  analyzeTextLength,
  parseStructuredJsonResponse,
  splitScriptIntoContinuousParts,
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
      enum: ["animated_story", "narrative_scenes", "gameplay_pixelated"],
    },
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
      enum: ["animated_story", "narrative_scenes", "gameplay_pixelated"],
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

  const { prompt, publishMode, decision, seriesCount } = parsed.data;
  const textAnalysis = analyzeTextLength(prompt);

  // If the user pasted a long text/script without specifying a decision yet, return an instant friendly estimate.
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

  const userKeys = await getUserResolvedKeys(supabase, user.id);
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

  const voiceCatalogStr = CURATED_VOICES.map(
    (v) => `${v.id} (${v.name}, ${v.languageLabel}, ${v.gender}, ${v.styleTag})`,
  ).join("\n");

  const ai = new GoogleGenAI({ apiKey: geminiKey });
  const models = Array.from(
    new Set([
      userKeys.geminiModel || "gemini-3.1-flash-lite",
      "gemini-flash-lite-latest",
      "gemini-3.5-flash-lite",
    ]),
  );

  // ---------------------------------------------------------------------------
  // Branch 1: Explicit "series" of continuous parts from a long script
  // ---------------------------------------------------------------------------
  if (decision === "series") {
    const parts = splitScriptIntoContinuousParts(
      prompt,
      seriesCount ?? textAnalysis.recommendedSeriesCount,
    );
    const partsDigest = parts
      .map(
        (p) =>
          `Parte ${p.index}/${p.total} (~${p.formattedDuration}, ${p.wordCount} palabras): "${p.text.slice(0, 220)}..."`,
      )
      .join("\n");

    let meta: z.infer<typeof SeriesMetaZodSchema> | null = null;
    for (const model of models) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: `Genera títulos y metadatos para esta serie continua de ${parts.length} videos:\n${partsDigest}`,
          config: {
            abortSignal: AbortSignal.timeout(35_000),
            systemInstruction: `Eres el Director Editorial de VideoForge AI.
Recibes ${parts.length} fragmentos continuos de un guion largo para producir una serie en YouTube.
Elige la mejor voz del catálogo:
${voiceCatalogStr}
Devuelve JSON con: language, tone, recommendedVoiceId, recommendedTemplate ("animated_story"), summary, hashtags (5-7 tags con #Shorts) y episodes (exactamente ${parts.length} objetos con title llamativo tipo "Parte X/${parts.length}: ...", topic e instruction breve para animar esa parte).`,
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
      meta && CURATED_VOICES.some((v) => v.id === meta.recommendedVoiceId)
        ? meta.recommendedVoiceId
        : CURATED_VOICES[0].id;
    const language = meta?.language || "es";
    const tone = meta?.tone || "dinámico y envolvente";
    const hashtags = meta?.hashtags?.length ? meta.hashtags : ["#Shorts", "#Historia"];

    const { data: batch, error: batchErr } = await supabase
      .from("project_batches")
      .insert({
        user_id: user.id,
        prompt: prompt.slice(0, 2000),
        requested_count: parts.length,
        enable_research: false,
        status: "dispatched",
      })
      .select("id")
      .single();
    if (batchErr || !batch) {
      return NextResponse.json({ error: batchErr?.message || "Error creando serie" }, { status: 500 });
    }

    const createdProjectIds: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const ep = meta?.episodes?.[i];
      const title = (ep?.title || `Parte ${part.index}/${part.total}`).slice(0, 100);
      const topic = (ep?.topic || `Serie continua parte ${part.index} de ${part.total}`).slice(0, 240);
      const instruction =
        ep?.instruction ||
        `Narra literalmente la parte ${part.index} de ${part.total} con escenas animadas continuas y ritmo dinámico.`;

      const { data: proj, error: projErr } = await supabase
        .from("projects")
        .insert({
          user_id: user.id,
          batch_id: batch.id,
          title,
          topic,
          user_instruction: instruction,
          template_id: "animated_story",
          publish_mode: publishMode,
          target_platforms: ["youtube"],
          config: {
            language,
            tone,
            ttsProvider: "edge_tts",
            voiceId: validVoice,
            targetDurationSec: Math.min(60, Math.max(15, part.estimatedSeconds)),
            pixelIntensity: 0,
            crtEffect: false,
            enableResearch: false,
            hashtags,
            providedScript: part.text,
            preserveVerbatimScript: true,
            subtitleStyle: { position: "bottom" },
          },
          status: "draft",
          current_stage: "script",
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
      },
      { status: 201 },
    );
  }

  // ---------------------------------------------------------------------------
  // Branch 2: Standard / "single_summary" / "full_video"
  // ---------------------------------------------------------------------------
  const { urls, referenceContext } = await extractReferenceContextFromPrompt(prompt, user.id);

  const decisionInstructionHint =
    decision === "single_summary"
      ? `MODO FORZADO: El usuario pegó un texto largo y eligió RESUMIRLO EN 1 SOLO SHORT DE ~50 SEGUNDOS.
Pon intent="single_topic", requestedCount=1, preserveVerbatimScript=false, items con 1 elemento cuyo instruction pida resumir las ideas más impactantes del texto en ~50 segundos.`
      : decision === "full_video"
        ? `MODO FORZADO: El usuario eligió generar el VIDEO COMPLETO narrando TODO su texto literalmente.
Pon intent="provided_script", requestedCount=1, preserveVerbatimScript=true y coloca "__USER_PROMPT__" en item.providedScript.`
        : `1. "intent":
   - "provided_script": el usuario pegó un guion/texto narrado listo para locutar (o dijo "usa este guion", "narra esto"). Pon preserveVerbatimScript=true; si el texto supera ~2500 caracteres, coloca exactamente "__USER_PROMPT__" en item.providedScript.
   - "batch_topics": el usuario pide varios videos (ej. "creame 4 videos", "hazme una serie", "varios shorts de..."). Pon requestedCount entre 2 y 5 (3 si dijo plural sin número) y genera ese número exacto de objetos en "items".
   - "reference_url": el prompt incluye uno o más links de referencia y quiere crear un Short inspirado o resumiendo ese contenido.
   - "single_topic": pide un solo video sobre un tema o idea.`;

  const systemInstruction = `Eres el Orquestador Semántico de VideoForge AI para YouTube Shorts.
Tu trabajo es entender la intención exacta del usuario a partir de una sola instrucción en lenguaje natural y decidir TODO automáticamente sin formularios:
${decisionInstructionHint}
2. Elige el mejor "recommendedVoiceId" del catálogo:
${voiceCatalogStr}
3. Elige "recommendedTemplate": usa "animated_story" por defecto (personajes animados actuando la historia sin narrador estático, ideal para retención); usa "narrative_scenes" solo si el tema requiere estética documental realista.
4. Para cada objeto en "items", redacta un "title" llamativo para YouTube Shorts (<70 chars), "topic", "instruction" detallada para los agentes de producción, y 5–7 "hashtags" incluyendo "#Shorts".`;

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

  if (!plan) {
    return NextResponse.json(
      { error: `No pude interpretar la instrucción: ${String(lastErr)}` },
      { status: 502 },
    );
  }

  const validVoice = CURATED_VOICES.some((v) => v.id === plan.recommendedVoiceId)
    ? plan.recommendedVoiceId
    : CURATED_VOICES[0].id;

  const isSingleSummary = decision === "single_summary";
  const isFullVideo = decision === "full_video";
  const effectivePreserveVerbatim = isSingleSummary
    ? false
    : isFullVideo
      ? true
      : plan.preserveVerbatimScript;

  const finalItems = isSingleSummary || isFullVideo ? plan.items.slice(0, 1) : plan.items.slice(0, 5);
  const isBatch = finalItems.length > 1;

  let batchId: string | null = null;
  if (isBatch) {
    const { data: batch, error: batchErr } = await supabase
      .from("project_batches")
      .insert({
        user_id: user.id,
        prompt: prompt.slice(0, 2000),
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

  const combinedRefContext = isSingleSummary
    ? [referenceContext, `TEXTO FUENTE DEL USUARIO A RESUMIR EN ~50 SEGUNDOS:\n${prompt.slice(0, 14000)}`]
        .filter(Boolean)
        .join("\n\n")
    : referenceContext || undefined;

  const createdProjectIds: string[] = [];

  for (const item of finalItems) {
    const resolvedProvidedScript = effectivePreserveVerbatim
      ? finalItems.length === 1 &&
        (!item.providedScript ||
          item.providedScript === "__USER_PROMPT__" ||
          item.providedScript.length < prompt.length * 0.5)
        ? prompt
        : item.providedScript
      : undefined;

    const { data: proj, error: projErr } = await supabase
      .from("projects")
      .insert({
        user_id: user.id,
        batch_id: batchId,
        title: item.title.slice(0, 100),
        topic: item.topic.slice(0, 240),
        user_instruction: item.instruction,
        template_id:
          plan.recommendedTemplate === "gameplay_pixelated" ? "animated_story" : plan.recommendedTemplate,
        publish_mode: publishMode,
        target_platforms: ["youtube"],
        config: {
          language: plan.language,
          tone: plan.tone,
          ttsProvider: "edge_tts",
          voiceId: validVoice,
          targetDurationSec: isSingleSummary ? 50 : 45,
          pixelIntensity: 0,
          crtEffect: false,
          enableResearch: isSingleSummary ? false : !effectivePreserveVerbatim,
          hashtags: item.hashtags,
          providedScript: resolvedProvidedScript,
          preserveVerbatimScript: effectivePreserveVerbatim,
          referenceContext: combinedRefContext,
          subtitleStyle: { position: "bottom" },
        },
        status: "draft",
        current_stage: effectivePreserveVerbatim || isSingleSummary ? "script" : "research",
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
      summary: plan.summary,
    },
    { status: 201 },
  );
}
