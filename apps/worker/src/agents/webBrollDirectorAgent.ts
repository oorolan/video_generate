import {
  SceneAnimationSpecSchema,
  buildSpokenSentenceWindows,
  sanitizeVectorSvg,
  type ProjectConfig,
  type ResolvedSceneAsset,
  type ScenePlanItem,
  type TemplateId,
  type VisualEnrichmentMode,
  type WordTiming,
} from "@video-gen/shared";
import { z } from "zod";
import { getActiveUserKeys } from "../userKeysContext.js";
import { generateStructuredJson } from "./geminiClient.js";
import {
  downloadInternetMediaLocally,
  searchInternetMediaForCue,
  type ImageAspectRatio,
} from "./imageProviders.js";

const BrollSlotDecisionSchema = z.object({
  slots: z
    .array(
      z.object({
        slotIndex: z.number().int().min(0),
        chapterTitle: z.string().max(60).optional(),
        action: z.enum(["keep_as_is", "web_image", "web_video", "topic_card", "stat_card"]),
        displayMode: z.enum(["pip", "cutaway"]).default("pip"),
        subjectSide: z.enum(["left", "center", "right"]).default("center"),
        cameraEffect: z.enum(["none", "punch_in", "slow_zoom_in", "slow_zoom_out"]).default("none"),
        sfxCue: z.enum(["none", "whoosh", "uiSwitch", "ding"]).default("none"),
        searchQuery: z.string().max(120).default(""),
        preferEditorial: z.boolean().default(false),
        cardBadge: z.string().max(26).optional(),
        cardTitle: z.string().max(64).optional(),
        cardPoints: z.array(z.string().max(48)).max(3).default([]),
      }),
    )
    .default([]),
});

function pickOppositePipPosition(
  subjectSide: "left" | "center" | "right" | undefined,
  slotIdx: number,
): "left" | "right" {
  if (subjectSide === "left") return "right";
  if (subjectSide === "right") return "left";
  return slotIdx % 2 === 0 ? "right" : "left";
}

function withEditorialEffects(
  sc: ScenePlanItem,
  opts: {
    chapterTitle?: string;
    cameraEffect?: "none" | "punch_in" | "slow_zoom_in" | "slow_zoom_out";
    sfxCue?: "none" | "whoosh" | "uiSwitch" | "ding";
  },
): ScenePlanItem {
  const sfx = opts.sfxCue && opts.sfxCue !== "none" ? opts.sfxCue : undefined;
  const nextAnimation =
    sfx || sc.animation
      ? SceneAnimationSpecSchema.parse({
          ...(sc.animation ?? {}),
          sfxCue: sfx ?? sc.animation?.sfxCue,
        })
      : undefined;
  return {
    ...sc,
    chapterTitle: opts.chapterTitle,
    videoCameraEffect:
      opts.cameraEffect && opts.cameraEffect !== "none" ? opts.cameraEffect : sc.videoCameraEffect,
    animation: nextAnimation,
  };
}

type SlotDecision = z.infer<typeof BrollSlotDecisionSchema>["slots"][number];

export interface ChapterMarker {
  startSec: number;
  title: string;
}

function collectSpokenSlice(words: WordTiming[], startSec: number, endSec: number): string {
  const startMs = startSec * 1000;
  const endMs = endSec * 1000;
  return words
    .filter((w) => w.endMs >= startMs && w.startMs <= endMs)
    .map((w) => w.word)
    .join(" ")
    .trim();
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Generates clean, high-craft animated SVG editorial/stat cards from structured
 * director fields (zero chopped transcript fragments and zero raw SVG hallucinations).
 */
export function buildEditorialVectorCard(params: {
  kind: "topic_card" | "stat_card";
  badge?: string;
  title: string;
  points?: string[];
  accent?: string;
}): string {
  const accent = params.accent || "#38bdf8";
  const badge = escapeXml((params.badge || (params.kind === "stat_card" ? "DATO CLAVE" : "TEMA")).toUpperCase().slice(0, 22));
  const titleWords = (params.title || "Idea clave").trim().split(/\s+/);
  let line1 = "";
  let line2 = "";
  for (const w of titleWords) {
    if ((line1 + " " + w).trim().length <= 24) {
      line1 = (line1 + " " + w).trim();
    } else if ((line2 + " " + w).trim().length <= 26) {
      line2 = (line2 + " " + w).trim();
    }
  }

  const pts = (params.points ?? []).slice(0, 3).map((p) => escapeXml(p.trim().slice(0, 40)));
  const isBars = params.kind === "stat_card" && pts.length === 0;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" width="640" height="420">
  <defs>
    <linearGradient id="edBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b1120"/>
      <stop offset="100%" stop-color="#172554"/>
    </linearGradient>
    <linearGradient id="edAcc" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${accent}"/>
      <stop offset="100%" stop-color="#facc15"/>
    </linearGradient>
  </defs>
  <rect width="640" height="420" rx="26" fill="url(#edBg)"/>
  <circle cx="565" cy="65" r="95" fill="${accent}" opacity="0.12">
    <animate attributeName="r" values="82;104;82" dur="4s" repeatCount="indefinite"/>
  </circle>
  <rect x="40" y="38" width="${Math.max(120, Math.min(260, badge.length * 14 + 34))}" height="34" rx="17" fill="${accent}" fill-opacity="0.18" stroke="${accent}" stroke-width="1.5"/>
  <text x="58" y="61" fill="#facc15" font-family="Inter, sans-serif" font-size="16" font-weight="800" letter-spacing="1">${badge}</text>
  <rect x="40" y="88" width="90" height="5" rx="2.5" fill="url(#edAcc)"/>
  <text x="40" y="138" fill="#ffffff" font-family="Inter, sans-serif" font-size="33" font-weight="800">${escapeXml(line1)}</text>
  ${line2 ? `<text x="40" y="178" fill="#e2e8f0" font-family="Inter, sans-serif" font-size="31" font-weight="700">${escapeXml(line2)}</text>` : ""}
  ${
    isBars
      ? `<g transform="translate(40 218)">
      <rect x="0" y="110" width="96" height="52" rx="10" fill="#38bdf8"><animate attributeName="height" values="18;52;52" dur="1.2s" fill="freeze"/><animate attributeName="y" values="144;110;110" dur="1.2s" fill="freeze"/></rect>
      <rect x="132" y="72" width="96" height="90" rx="10" fill="#818cf8"><animate attributeName="height" values="20;90;90" dur="1.4s" fill="freeze"/><animate attributeName="y" values="142;72;72" dur="1.4s" fill="freeze"/></rect>
      <rect x="264" y="24" width="96" height="138" rx="10" fill="#facc15"><animate attributeName="height" values="20;138;138" dur="1.6s" fill="freeze"/><animate attributeName="y" values="142;24;24" dur="1.6s" fill="freeze"/></rect>
    </g>`
      : pts
          .map(
            (pt, idx) => `<g transform="translate(40 ${214 + idx * 58})">
        <rect x="0" y="0" width="560" height="44" rx="12" fill="#0f172a" fill-opacity="0.72" stroke="#334155" stroke-width="1"/>
        <circle cx="24" cy="22" r="10" fill="${idx === 0 ? "#facc15" : accent}"/>
        <text x="24" y="27" text-anchor="middle" fill="#0f172a" font-family="Inter, sans-serif" font-size="13" font-weight="800">${idx + 1}</text>
        <text x="46" y="28" fill="#f8fafc" font-family="Inter, sans-serif" font-size="19" font-weight="600">${pt}</text>
      </g>`,
          )
          .join("\n")
  }
</svg>`;
}

/**
 * Generates baseline timeline slots when the creator provides a blog/topic
 * (or only an audio track) with zero visual files uploaded.
 */
export function buildTimelineFromNarrationOnly(params: {
  templateId: TemplateId;
  words: WordTiming[];
  durationSec: number;
  narrationText: string;
}): {
  scenes: ScenePlanItem[];
  sceneAssets: ResolvedSceneAsset[];
} {
  const targetCount = Math.max(4, Math.min(100, Math.round(params.durationSec / 14)));
  const windows =
    params.words.length >= 6
      ? buildSpokenSentenceWindows(params.words, targetCount, params.durationSec)
      : Array.from({ length: targetCount }, (_, i) => {
          const span = params.durationSec / targetCount;
          return {
            startSec: Number((i * span).toFixed(3)),
            endSec: Number(Math.min(params.durationSec, (i + 1) * span).toFixed(3)),
            spokenText: params.narrationText.slice(0, 120),
          };
        });

  const scenes: ScenePlanItem[] = windows.map((w, idx) => ({
    id: `blog-${idx + 1}`,
    beatId: `beat-${idx + 1}`,
    startSec: w.startSec,
    endSec: Math.max(w.startSec + 1, w.endSec),
    spokenText: w.spokenText,
    visualType: "ai_image",
    searchQuery: "",
    imagePrompt: w.spokenText.slice(0, 120),
    transition: "fade",
    pixelEffect: false,
  }));

  const sceneAssets: ResolvedSceneAsset[] = scenes.map((sc, idx) => ({
    sceneId: sc.id,
    assetType: "gradient",
    url: `gradient://${idx}`,
    source: "fallback",
    fallbackColors: idx % 2 === 0 ? ["#0f172a", "#1e3a8a"] : ["#111827", "#312e81"],
  }));

  return { scenes, sceneAssets };
}

/**
 * Semantic Web & Editorial Card Director:
 * - Only searches real internet photos/videos for CONCRETE nouns, entities, gear,
 *   places, or clear blog topics (never random conversational Spanish phrases).
 * - Uses structured topic/Q&A/stat cards rendered cleanly in SVG without raw LLM markup.
 * - For user camera/vlog videos, prefers non-intrusive floating PiP cards unless an
 *   explicit cinematic B-Roll cutaway is justified.
 */
export function pickCandidateSceneIndices(total: number, maxSlots = 18): number[] {
  const limit = Math.min(maxSlots, Math.max(0, total));
  const step = Math.max(1, Math.floor(total / Math.max(1, limit)));
  const out: number[] = [];
  for (let i = 0; i < total && out.length < limit; i += step) {
    out.push(i);
  }
  return out;
}

/**
 * Splits custom_media B-roll candidate slots into chunks of at most `maxPerChunk`
 * so long-form 30-100 scene videos never hit output truncation during Gemini planning.
 */
export function chunkBrollSlots<T>(items: T[], maxPerChunk = 18): T[][] {
  const size = Math.max(1, Math.floor(maxPerChunk));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export async function enrichCustomMediaScenes(params: {
  userId: string;
  projectId: string;
  topic: string;
  narrationText: string;
  words: WordTiming[];
  durationSec: number;
  config: ProjectConfig;
  scenes: ScenePlanItem[];
  sceneAssets: ResolvedSceneAsset[];
  hasUserVisuals: boolean;
  keyframesBySceneIdx?: Map<number, string>;
  shouldCancel?: () => Promise<boolean>;
}): Promise<{
  scenes: ScenePlanItem[];
  sceneAssets: ResolvedSceneAsset[];
  chapters: ChapterMarker[];
}> {
  const mode: VisualEnrichmentMode = params.config.visualEnrichmentMode;
  if (mode === "none" && params.hasUserVisuals) {
    return { scenes: params.scenes, sceneAssets: params.sceneAssets, chapters: [] };
  }

  const aspectRatio: ImageAspectRatio = params.config.aspectRatio;
  const geminiKey = getActiveUserKeys().geminiApiKey;

  const candidateIndices = pickCandidateSceneIndices(params.scenes.length, 100);

  const slotBriefs = candidateIndices.map((scIdx, slotIdx) => {
    const sc = params.scenes[scIdx]!;
    const spoken =
      sc.spokenText ||
      collectSpokenSlice(params.words, sc.startSec, sc.endSec) ||
      params.topic;
    return {
      slotIndex: slotIdx,
      sceneIndex: scIdx,
      startSec: Number(sc.startSec.toFixed(1)),
      endSec: Number(sc.endSec.toFixed(1)),
      spokenSlice: spoken.slice(0, 340),
    };
  });

  const decisions = new Map<number, SlotDecision>();

  const slotChunks = chunkBrollSlots(slotBriefs, 18);
  if (geminiKey && slotBriefs.length > 0) {
    const targetGuidance =
      mode === "pip_overlay"
        ? `El usuario aparece en cámara/clips. Pon displayMode="pip" en todos los apoyos relevantes para mostrar tarjetas o fotos flotantes a un lado SIN cortar al hablante.`
        : params.hasUserVisuals
          ? `El usuario aparece en cámara/clips. Sé MUY SELECTIVO:
- Usa "keep_as_is" cuando solo es charla general, saludo o relleno conversacional. ¡NO inventes fotos para frases genéricas!
- Usa "web_image" (con displayMode="pip") o "web_video" (solo si hay video stock obvio) ÚNICAMENTE cuando el tramo mencione un sustantivo visual concreto: una persona famosa, cámara/marca concreta, app, ciudad, comida, objeto o tema específico (ej. "Casey Neistat", "Canon G5X camera", "Adobe Premiere Pro", "Leonardo DiCaprio", "Mexico City subway").
- Usa "topic_card" o "stat_card" (preferiblemente displayMode="pip") cuando haya una PREGUNTA nueva (Q&A), cambio de tema, lista de cosas o dato interesante.`
          : `No hay video del usuario (es un video narrado / blog): asigna "web_image", "web_video", "topic_card" o "stat_card" a cada tramo según lo que se explica.`;

    for (let start = 0; start < slotChunks.length; start += 2) {
      if (params.shouldCancel && (await params.shouldCancel())) {
        throw new Error("JOB_CANCELLED_BY_USER");
      }
      const wave = slotChunks.slice(start, start + 2);
      await Promise.all(
        wave.map(async (chunkBriefs, offset) => {
          const chunkIdx = start + offset;
          try {
            const inlineParts: Array<{ mimeType: string; data: string; label?: string }> = [];
            const visualSlotOrder: number[] = [];
            for (const brief of chunkBriefs) {
              const b64 = params.keyframesBySceneIdx?.get(brief.sceneIndex);
              if (b64 && inlineParts.length < 12) {
                inlineParts.push({
                  mimeType: "image/jpeg",
                  data: b64,
                  label: `Fotograma slotIndex=${brief.sceneIndex} (${brief.startSec}s)`,
                });
                visualSlotOrder.push(brief.sceneIndex);
              }
            }

            const visualNote =
              visualSlotOrder.length > 0
                ? `
Se adjuntan ${visualSlotOrder.length} fotogramas reales del video en orden exacto para los slotIndex: [${visualSlotOrder.join(", ")}].
Analiza cada fotograma:
- subjectSide: "left", "center" o "right" según dónde esté el hablante/sujeto principal (para colocar PiP al lado OPUESTO sin tapar su rostro).
- Si la toma ya muestra texto/gráfico en pantalla o plano muy cerrado, sé más conservador con tarjetas encima.
- cameraEffect: usa "punch_in" para enfatizar frases clave/remates, "slow_zoom_in" para explicaciones o momentos íntimos, "slow_zoom_out" para cierres/transiciones, o "none". No pongas zoom en todos; alterna con criterio de editor profesional (~40-60% de los tramos).
- sfxCue: usa "uiSwitch" al sacar "topic_card"/"stat_card", "whoosh" en cutaways o "punch_in" importantes, "ding" en datos/estadísticas, o "none".`
                : "";

            const { data } = await generateStructuredJson({
              systemPrompt: `Eres el Director Editorial y Editor Jefe de VideoForge AI para YouTube largo y Vlogs.
PROHIBIDO buscar fotos absurdas usando palabras sueltas del habla coloquial (nunca busques "hola amigos", "poquito raro", "pero por hoy").
${targetGuidance}
${visualNote}
Reglas estrictas por campo:
- searchQuery: consulta limpia y específica en inglés o nombre propio exacto (ej. "Canon G5X camera", "Leonardo DiCaprio", "Mexico City Metro train"). Si action es "keep_as_is", "topic_card" o "stat_card", déjalo vacío "".
- preferEditorial: true SOLO si es un nombre propio real, personaje famoso, marca/producto específico o lugar real (Wikipedia). false para B-Roll genérico (Pexels/Pixabay/Openverse).
- cardBadge / cardTitle / cardPoints: para "topic_card", "stat_card" o "pip", redacta un título editorial LIMPIO y completo en español (ej. badge="PREGUNTA #1", cardTitle="Lo más raro grabando en la calle", cardPoints=["Entrevista sorpresa", "Momento de tensión"]), NUNCA cortes frases literales a la mitad.
- chapterTitle: título breve de capítulo (máx 42 chars) SOLO cuando arranca un tema nuevo (${params.config.generateChapters ? "ACTIVADO" : "desactivado"}).`,
              userPrompt: `Tema: ${params.topic}
Bloque B-Roll ${chunkIdx + 1} de ${slotChunks.length}
Instrucción del creador: ${params.config.narratorInstructions || ""}
${params.config.referenceContext ? `Contexto/Blog extraído:\n${params.config.referenceContext.slice(0, 4500)}` : ""}
${visualSlotOrder.length > 0 ? `Fotogramas reales adjuntos para slotIndex: [${visualSlotOrder.join(", ")}]\n` : ""}Tramos del video:
${JSON.stringify(chunkBriefs)}`,
              schema: BrollSlotDecisionSchema,
              inlineParts: inlineParts.length > 0 ? inlineParts : undefined,
              timeoutMs: 75_000,
              maxOutputTokens: 8192,
            });

            for (const s of data.slots) {
              decisions.set(s.slotIndex, s);
            }
          } catch (err) {
            console.warn(
              `[webBrollDirector] Gemini falló en bloque ${chunkIdx + 1}/${slotChunks.length}; manteniendo clips originales:`,
              err instanceof Error ? err.message : String(err),
            );
          }
        }),
      );
    }
  }

  // SAFE FALLBACK:
  // - If user provided clips/video (`hasUserVisuals`), NEVER invent random web photos or cut transcript text! Keep their footage cleanly (`keep_as_is`).
  // - Only if NO user visuals exist (pure blog/audio video), create crisp topic cards cleanly derived from `topic` / section text.
  for (const brief of slotBriefs) {
    if (!decisions.has(brief.slotIndex)) {
      decisions.set(brief.slotIndex, {
        slotIndex: brief.slotIndex,
        chapterTitle:
          params.config.generateChapters && brief.slotIndex === 0
            ? params.topic.slice(0, 42)
            : undefined,
        action: params.hasUserVisuals ? "keep_as_is" : "topic_card",
        displayMode: params.hasUserVisuals ? "pip" : "cutaway",
        subjectSide: "center",
        cameraEffect: "none",
        sfxCue: "none",
        searchQuery: "",
        preferEditorial: false,
        cardBadge: params.hasUserVisuals ? undefined : `BLOQUE ${brief.slotIndex + 1}`,
        cardTitle: params.hasUserVisuals ? undefined : params.topic.slice(0, 42),
        cardPoints: [],
      });
    }
  }

  const usedExternalUrls = new Set<string>();
  const resolvedBySceneIdx = new Map<
    number,
    {
      chapterTitle?: string;
      action: SlotDecision["action"];
      displayMode: "pip" | "cutaway";
      subjectSide?: "left" | "center" | "right";
      cameraEffect?: "none" | "punch_in" | "slow_zoom_in" | "slow_zoom_out";
      sfxCue?: "none" | "whoosh" | "uiSwitch" | "ding";
      downloadedUri?: string;
      downloadedType?: "image" | "video";
      source?: "pexels" | "pixabay" | "openverse" | "wikimedia";
      svgMarkup?: string;
      cardTitle?: string;
      cardCaption?: string;
    }
  >();

  const CONCURRENCY = 3;
  for (let start = 0; start < slotBriefs.length; start += CONCURRENCY) {
    if (params.shouldCancel && (await params.shouldCancel())) {
      throw new Error("JOB_CANCELLED_BY_USER");
    }
    const batch = slotBriefs.slice(start, start + CONCURRENCY);
    await Promise.all(
      batch.map(async (brief) => {
        const dec = decisions.get(brief.slotIndex);
        if (!dec || dec.action === "keep_as_is") {
          if (dec && (dec.chapterTitle || dec.cameraEffect !== "none" || dec.sfxCue !== "none")) {
            resolvedBySceneIdx.set(brief.sceneIndex, {
              chapterTitle: dec.chapterTitle,
              action: "keep_as_is",
              displayMode: "pip",
              subjectSide: dec.subjectSide,
              cameraEffect: dec.cameraEffect,
              sfxCue: dec.sfxCue,
            });
          }
          return;
        }

        if (dec.action === "topic_card" || dec.action === "stat_card") {
          const cleanTitle = (dec.cardTitle || dec.chapterTitle || params.topic).trim();
          const rawSvg = buildEditorialVectorCard({
            kind: dec.action,
            badge: dec.cardBadge,
            title: cleanTitle,
            points: dec.cardPoints,
          });
          const scopedSvg =
            sanitizeVectorSvg(rawSvg, {
              defaultViewBox: "0 0 640 420",
              idPrefix: `ed-${brief.sceneIndex}`,
            }) ?? rawSvg;

          resolvedBySceneIdx.set(brief.sceneIndex, {
            chapterTitle: dec.chapterTitle,
            action: dec.action,
            displayMode: params.hasUserVisuals ? "pip" : dec.displayMode,
            subjectSide: dec.subjectSide,
            cameraEffect: dec.cameraEffect,
            sfxCue: dec.sfxCue !== "none" ? dec.sfxCue : "uiSwitch",
            svgMarkup: scopedSvg,
            cardTitle: dec.cardBadge || cleanTitle,
            cardCaption: dec.cardPoints[0] || undefined,
          });
          return;
        }

        const q = dec.searchQuery.trim();
        if (q.length >= 3) {
          const found = await searchInternetMediaForCue({
            query: q,
            preferVideo: dec.action === "web_video",
            preferEditorial: dec.preferEditorial,
            aspectRatio,
            excludeUrls: usedExternalUrls,
          });

          if (found) {
            usedExternalUrls.add(found.url);
            const localUri = await downloadInternetMediaLocally({
              url: found.url,
              userId: params.userId,
              projectId: params.projectId,
              assetType: found.assetType,
              slug: `sc${brief.sceneIndex}`,
            });
            if (localUri) {
              resolvedBySceneIdx.set(brief.sceneIndex, {
                chapterTitle: dec.chapterTitle,
                action: found.assetType === "video" ? "web_video" : "web_image",
                displayMode: params.hasUserVisuals && found.assetType === "image" ? "pip" : dec.displayMode,
                subjectSide: dec.subjectSide,
                cameraEffect: dec.cameraEffect,
                sfxCue: dec.sfxCue !== "none" ? dec.sfxCue : "whoosh",
                downloadedUri: localUri,
                downloadedType: found.assetType,
                source: found.source,
                cardTitle: dec.cardTitle || q,
                cardCaption: dec.cardBadge || (found.source === "wikimedia" ? "Referencia" : undefined),
              });
              return;
            }
          }
        }

        // If web search didn't find a verified relevant asset:
        // - If user has clips, render an editorial topic card ONLY if Gemini provided an explicit cardTitle; otherwise keep the user's clip untouched!
        if (params.hasUserVisuals) {
          if (dec.cardTitle && dec.cardTitle.trim().length >= 4) {
            const cleanSvg = buildEditorialVectorCard({
              kind: "topic_card",
              badge: dec.cardBadge,
              title: dec.cardTitle,
              points: dec.cardPoints,
            });
            resolvedBySceneIdx.set(brief.sceneIndex, {
              chapterTitle: dec.chapterTitle,
              action: "topic_card",
              displayMode: "pip",
              subjectSide: dec.subjectSide,
              cameraEffect: dec.cameraEffect,
              sfxCue: dec.sfxCue !== "none" ? dec.sfxCue : "uiSwitch",
              svgMarkup: cleanSvg,
              cardTitle: dec.cardTitle,
            });
          } else if (dec.chapterTitle || dec.cameraEffect !== "none" || dec.sfxCue !== "none") {
            resolvedBySceneIdx.set(brief.sceneIndex, {
              chapterTitle: dec.chapterTitle,
              action: "keep_as_is",
              displayMode: "pip",
              subjectSide: dec.subjectSide,
              cameraEffect: dec.cameraEffect,
              sfxCue: dec.sfxCue,
            });
          }
          return;
        }

        const fallbackSvg = buildEditorialVectorCard({
          kind: "topic_card",
          badge: dec.cardBadge || `PUNTO ${brief.slotIndex + 1}`,
          title: dec.cardTitle || dec.chapterTitle || params.topic,
          points: dec.cardPoints,
        });
        resolvedBySceneIdx.set(brief.sceneIndex, {
          chapterTitle: dec.chapterTitle,
          action: "topic_card",
          displayMode: "cutaway",
          subjectSide: dec.subjectSide,
          cameraEffect: dec.cameraEffect,
          sfxCue: dec.sfxCue !== "none" ? dec.sfxCue : "uiSwitch",
          svgMarkup: fallbackSvg,
          cardTitle: dec.cardTitle || params.topic,
          cardCaption: dec.cardPoints[0] || undefined,
        });
      }),
    );
  }

  const nextScenes: ScenePlanItem[] = [];
  const nextAssets: ResolvedSceneAsset[] = [];
  const chapters: ChapterMarker[] = [];

  for (let i = 0; i < params.scenes.length; i++) {
    const sc = params.scenes[i]!;
    const asset = params.sceneAssets.find((a) => a.sceneId === sc.id);
    const enr = resolvedBySceneIdx.get(i);

    if (enr?.chapterTitle && params.config.generateChapters) {
      chapters.push({ startSec: sc.startSec, title: enr.chapterTitle });
    }

    if (!enr || enr.action === "keep_as_is") {
      nextScenes.push(
        withEditorialEffects(sc, {
          chapterTitle: params.config.generateChapters ? enr?.chapterTitle ?? sc.chapterTitle : undefined,
          cameraEffect: enr?.cameraEffect,
          sfxCue: enr?.sfxCue,
        }),
      );
      if (asset) nextAssets.push(asset);
      continue;
    }

    const pos = pickOppositePipPosition(enr.subjectSide, i);
    const isCardAction = enr.action === "topic_card" || enr.action === "stat_card";
    const pipCard = isCardAction
      ? {
          kind: "svg" as const,
          svgMarkup: enr.svgMarkup,
          title: enr.cardTitle,
          caption: enr.cardCaption,
          position: pos,
        }
      : {
          kind: enr.downloadedType === "video" ? ("video" as const) : ("image" as const),
          mediaUrl: enr.downloadedUri,
          title: enr.cardTitle,
          caption: enr.cardCaption,
          position: pos,
        };

    // Keep speaker/user clip visible + overlay sleek PiP card when mode is pip_overlay or decision prefers pip
    if ((mode === "pip_overlay" || enr.displayMode === "pip") && params.hasUserVisuals && asset) {
      nextScenes.push({
        ...withEditorialEffects(sc, {
          chapterTitle: params.config.generateChapters ? enr.chapterTitle : undefined,
          cameraEffect: enr.cameraEffect,
          sfxCue: enr.sfxCue,
        }),
        pipCard,
      });
      nextAssets.push(asset);
      continue;
    }

    // Pure narration/blog (no user footage): full-frame visual or SVG editorial scene
    if (!params.hasUserVisuals) {
      const updatedId = sc.id;
      const baseNarrationScene = withEditorialEffects(sc, {
        chapterTitle: params.config.generateChapters ? enr.chapterTitle : undefined,
        cameraEffect: enr.cameraEffect,
        sfxCue: enr.sfxCue,
      });
      if (isCardAction) {
        nextScenes.push({
          ...baseNarrationScene,
          visualType: "ai_image",
          pipCard,
          animation: SceneAnimationSpecSchema.parse({
            ...(baseNarrationScene.animation ?? {}),
            visualStyle: "flat_vector",
            sceneBackgroundSvg: `<svg viewBox="0 0 ${aspectRatio === "16:9" ? "1920 1080" : "1080 1920"}"><rect width="100%" height="100%" fill="#0b1120"/></svg>`,
            svgMarkup: enr.svgMarkup,
          }),
        });
        nextAssets.push({
          sceneId: updatedId,
          assetType: "gradient",
          url: `gradient://${i}`,
          source: "fallback",
          fallbackColors: ["#0b1120", "#1e3a8a"],
        });
      } else {
        nextScenes.push({
          ...baseNarrationScene,
          visualType: enr.downloadedType === "video" ? "stock_video" : "ai_image",
        });
        nextAssets.push({
          sceneId: updatedId,
          assetType: enr.downloadedType === "video" ? "video" : "image",
          url: enr.downloadedUri!,
          source: enr.source ?? "openverse",
          trimStartSec: enr.downloadedType === "video" ? 0 : undefined,
          trimEndSec: enr.downloadedType === "video" ? Math.max(2, sc.endSec - sc.startSec) : undefined,
          preserveVideoAudio: false,
          fallbackColors: ["#0f172a", "#1e293b"],
        });
      }
      continue;
    }

    // Full cutaway (explicit B-Roll stock video or intentional full cutaway) inside user clip >= 12s
    const sceneDur = sc.endSec - sc.startSec;
    if (asset && sceneDur >= 12) {
      const cutStart = Number((sc.startSec + sceneDur * 0.3).toFixed(3));
      const cutDur = Math.min(5, Number((sceneDur * 0.35).toFixed(3)));
      const cutEnd = Number((cutStart + cutDur).toFixed(3));
      const baseTrim = asset.trimStartSec ?? 0;

      const idA = `${sc.id}-a`;
      nextScenes.push({
        ...sc,
        id: idA,
        endSec: cutStart,
        chapterTitle: params.config.generateChapters ? enr.chapterTitle : undefined,
      });
      nextAssets.push({
        ...asset,
        sceneId: idA,
        trimStartSec: asset.assetType === "video" ? baseTrim : undefined,
        trimEndSec:
          asset.assetType === "video" ? Number((baseTrim + (cutStart - sc.startSec)).toFixed(3)) : undefined,
      });

      const idB = `${sc.id}-broll`;
      const cutawayScene = withEditorialEffects(
        {
          ...sc,
          id: idB,
          startSec: cutStart,
          endSec: cutEnd,
          visualType: isCardAction || enr.downloadedType !== "video" ? "ai_image" : "stock_video",
          transition: "fade",
        },
        {
          cameraEffect: enr.cameraEffect,
          sfxCue: enr.sfxCue,
        },
      );
      nextScenes.push({
        ...cutawayScene,
        animation: isCardAction
          ? SceneAnimationSpecSchema.parse({
              ...(cutawayScene.animation ?? {}),
              visualStyle: "flat_vector",
              sceneBackgroundSvg: `<svg viewBox="0 0 ${aspectRatio === "16:9" ? "1920 1080" : "1080 1920"}"><rect width="100%" height="100%" fill="#0b1120"/></svg>`,
              svgMarkup: enr.svgMarkup,
            })
          : cutawayScene.animation,
      });
      nextAssets.push(
        isCardAction
          ? {
              sceneId: idB,
              assetType: "gradient",
              url: `gradient://${i}`,
              source: "fallback",
              fallbackColors: ["#0b1120", "#1e3a8a"],
            }
          : {
              sceneId: idB,
              assetType: enr.downloadedType === "video" ? "video" : "image",
              url: enr.downloadedUri!,
              source: enr.source ?? "openverse",
              trimStartSec: enr.downloadedType === "video" ? 0 : undefined,
              trimEndSec: enr.downloadedType === "video" ? cutDur : undefined,
              preserveVideoAudio: false,
              fallbackColors: ["#0f172a", "#1e293b"],
            },
      );

      const idC = `${sc.id}-c`;
      nextScenes.push({
        ...sc,
        id: idC,
        startSec: cutEnd,
        endSec: sc.endSec,
        transition: "cut",
      });
      nextAssets.push({
        ...asset,
        sceneId: idC,
        trimStartSec:
          asset.assetType === "video" ? Number((baseTrim + (cutEnd - sc.startSec)).toFixed(3)) : undefined,
        trimEndSec:
          asset.assetType === "video" ? Number((baseTrim + (sc.endSec - sc.startSec)).toFixed(3)) : undefined,
      });
    } else if (asset) {
      nextScenes.push({
        ...sc,
        chapterTitle: params.config.generateChapters ? enr.chapterTitle : undefined,
        pipCard,
      });
      nextAssets.push(asset);
    } else {
      nextScenes.push({
        ...sc,
        chapterTitle: params.config.generateChapters ? enr.chapterTitle : undefined,
      });
    }
  }

  return { scenes: nextScenes, sceneAssets: nextAssets, chapters };
}
