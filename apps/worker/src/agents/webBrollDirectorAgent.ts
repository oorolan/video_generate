import {
  SceneAnimationSpecSchema,
  buildSpokenSentenceWindows,
  sanitizeVectorSvg,
  type AssetsStageOutput,
  type ProjectConfig,
  type ResolvedSceneAsset,
  type ScenePlanItem,
  type ScenesStageOutput,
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
        chapterTitle: z.string().max(80).optional(),
        action: z.enum(["keep_as_is", "web_image", "web_video", "animated_svg"]),
        searchQuery: z.string().max(120).default(""),
        preferEditorial: z.boolean().default(false),
        cardTitle: z.string().max(60).optional(),
        cardCaption: z.string().max(90).optional(),
        svgMarkup: z.string().optional(),
      }),
    )
    .default([]),
});

export interface ChapterMarker {
  startSec: number;
  title: string;
}

function collectSpokenSlice(words: WordTiming[], startSec: number, endSec: number): string {
  const startMs = startSec * 1000;
  const endMs = endSec * 1000;
  const slice = words
    .filter((w) => w.endMs >= startMs && w.startMs <= endMs)
    .map((w) => w.word)
    .join(" ")
    .trim();
  return slice;
}

function buildFallbackSvgCard(title: string, caption: string, accent = "#38bdf8"): string {
  const escTitle = title.replace(/[<>&"]/g, "").slice(0, 34) || "Concepto clave";
  const escCap = caption.replace(/[<>&"]/g, "").slice(0, 48);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" width="640" height="420">
  <defs>
    <linearGradient id="bgCard" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
    <linearGradient id="barGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${accent}"/>
      <stop offset="100%" stop-color="#facc15"/>
    </linearGradient>
  </defs>
  <rect width="640" height="420" rx="28" fill="url(#bgCard)"/>
  <circle cx="540" cy="80" r="110" fill="${accent}" opacity="0.12">
    <animate attributeName="r" values="95;120;95" dur="4s" repeatCount="indefinite"/>
  </circle>
  <rect x="44" y="48" width="96" height="8" rx="4" fill="url(#barGrad)"/>
  <g transform="translate(320 210)">
    <circle cx="0" cy="-18" r="68" fill="none" stroke="${accent}" stroke-width="5" stroke-dasharray="14 8">
      <animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="14s" repeatCount="indefinite"/>
    </circle>
    <polygon points="-14,-36 28,-18 -14,0" fill="#facc15">
      <animateTransform attributeName="transform" type="scale" values="1;1.1;1" dur="2.2s" repeatCount="indefinite"/>
    </polygon>
  </g>
  <text x="44" y="330" fill="#ffffff" font-family="Inter, sans-serif" font-size="30" font-weight="700">${escTitle}</text>
  <text x="44" y="370" fill="#cbd5e1" font-family="Inter, sans-serif" font-size="20" font-weight="500">${escCap}</text>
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
  const targetCount = Math.max(4, Math.min(20, Math.round(params.durationSec / 14)));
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
    searchQuery: w.spokenText.slice(0, 80),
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
 * Semantic Web & SVG B-Roll Director:
 * - Reads spoken transcript + blog sections (`referenceContext`).
 * - Fetches real images/videos from Wikipedia/Wikimedia, Openverse, Pexels & Pixabay
 *   (strictly NO AI raster image generation).
 * - Creates animated SVG diagrams where data/steps belong.
 * - Attaches either full cutaway scenes (`smart_mix`) or floating PiP cards (`pip_overlay`)
 *   plus clean chapter lower-thirds.
 */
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

  // Pick up to 16 evenly spaced target indices across scenes to keep long 30m renders fast
  const total = params.scenes.length;
  const step = Math.max(1, Math.floor(total / 16));
  const candidateIndices: number[] = [];
  for (let i = 0; i < total && candidateIndices.length < 16; i += step) {
    candidateIndices.push(i);
  }

  const slotBriefs = candidateIndices.map((scIdx, slotIdx) => {
    const sc = params.scenes[scIdx]!;
    const spoken =
      sc.spokenText ||
      collectSpokenSlice(params.words, sc.startSec, sc.endSec) ||
      sc.searchQuery ||
      params.topic;
    return {
      slotIndex: slotIdx,
      sceneIndex: scIdx,
      startSec: Number(sc.startSec.toFixed(1)),
      endSec: Number(sc.endSec.toFixed(1)),
      spokenSlice: spoken.slice(0, 260),
    };
  });

  let decisions = new Map<
    number,
    z.infer<typeof BrollSlotDecisionSchema>["slots"][number]
  >();

  if (geminiKey && slotBriefs.length > 0) {
    try {
      const targetPreference =
        mode === "pip_overlay"
          ? `Usa tarjetas flotantes sobre el video ("web_image" o "animated_svg") en ~70% de los slots para ilustrar lo que se dice sin quitar al hablante.`
          : params.hasUserVisuals
            ? `Alterna "keep_as_is" con insertos "web_image", "web_video" y "animated_svg" según lo que explica cada tramo.`
            : `No hay video del usuario: asigna "web_image", "web_video" o "animated_svg" a TODOS los slots.`;

      const { data } = await generateStructuredJson({
        systemPrompt: `Eres el Director Editorial de B-Roll Web y Diagramas SVG para videos largos de YouTube y blogs.
REGLA CRÍTICA: Las imágenes fotográficas se buscan en INTERNET REAL (Wikipedia/Wikimedia Commons, Openverse, Pexels, Pixabay). NO inventes URLs ni pidas generación de imágenes con IA.
${targetPreference}
Reglas por campo:
- searchQuery: consulta corta y precisa en inglés para buscar foto/video real en internet (ej. "Nikola Tesla historical portrait", "modern coffee desk coding laptop", "global cargo ship ocean aerial").
- preferEditorial: true si se refiere a un personaje real/histórico, ciudad, monumento, obra de arte, empresa o hecho histórico (prioriza Wikipedia/Wikimedia Commons). false para escenas cotidianas/B-Roll general.
- action:
  * "web_image": foto real de internet relacionada con la frase.
  * "web_video": clip B-Roll real de Pexels/Pixabay si encaja acción/ambiente.
  * "animated_svg": gráfico explicativo/pasos/comparación/esquema cuando se explican cifras, conceptos abstractos o listas. Si eliges "animated_svg", incluye "svgMarkup" con un <svg viewBox="0 0 640 420" width="640" height="420"> limpio, moderno, fondo oscuro #0f172a, formas claras y >=1 <animate> o <animateTransform>.
  * "keep_as_is": solo si es mejor dejar el clip del usuario tal cual.
- chapterTitle: título breve de sección (máx 40 chars) SOLO en los momentos clave donde cambia de tema o sección del blog (${params.config.generateChapters ? "ACTIVADO" : "desactivado: déjalo vacío"}).
- cardTitle / cardCaption: etiqueta corta visible en tarjeta flotante (solo si aplica).`,
        userPrompt: `Tema: ${params.topic}
Instrucción del creador: ${params.config.narratorInstructions || ""}
${params.config.referenceContext ? `Contexto/Blog extraído:\n${params.config.referenceContext.slice(0, 4500)}` : ""}
Tramos del video:
${JSON.stringify(slotBriefs)}`,
        schema: BrollSlotDecisionSchema,
        timeoutMs: 45_000,
      });

      for (const s of data.slots) {
        decisions.set(s.slotIndex, s);
      }
    } catch (err) {
      console.warn(
        "[webBrollDirector] Fallback determinista sin Gemini:",
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  // Deterministic fallback decisions when Gemini key is absent or skipped a slot
  for (const brief of slotBriefs) {
    if (!decisions.has(brief.slotIndex)) {
      decisions.set(brief.slotIndex, {
        slotIndex: brief.slotIndex,
        chapterTitle:
          params.config.generateChapters && brief.slotIndex === 0
            ? params.topic.slice(0, 40)
            : undefined,
        action: brief.slotIndex % 3 === 2 ? "animated_svg" : "web_image",
        searchQuery: brief.spokenSlice.split(/\s+/).slice(0, 5).join(" ") || params.topic,
        preferEditorial: false,
        cardTitle: brief.spokenSlice.split(/\s+/).slice(0, 4).join(" "),
        cardCaption: undefined,
      });
    }
  }

  const usedExternalUrls = new Set<string>();
  const resolvedEnrichmentBySceneIdx = new Map<
    number,
    {
      chapterTitle?: string;
      action: "keep_as_is" | "web_image" | "web_video" | "animated_svg";
      downloadedUri?: string;
      downloadedType?: "image" | "video";
      source?: "pexels" | "pixabay" | "openverse" | "wikimedia";
      svgMarkup?: string;
      cardTitle?: string;
      cardCaption?: string;
    }
  >();

  // Resolve real internet searches & local caching in bounded batches (concurrency 3)
  const CONCURRENCY = 3;
  for (let start = 0; start < slotBriefs.length; start += CONCURRENCY) {
    const batch = slotBriefs.slice(start, start + CONCURRENCY);
    await Promise.all(
      batch.map(async (brief) => {
        const dec = decisions.get(brief.slotIndex);
        if (!dec || dec.action === "keep_as_is") {
          if (dec?.chapterTitle) {
            resolvedEnrichmentBySceneIdx.set(brief.sceneIndex, {
              chapterTitle: dec.chapterTitle,
              action: "keep_as_is",
            });
          }
          return;
        }

        if (dec.action === "animated_svg") {
          const rawSvg =
            dec.svgMarkup ||
            buildFallbackSvgCard(
              dec.cardTitle || brief.spokenSlice.slice(0, 32),
              dec.cardCaption || dec.searchQuery,
            );
          const cleanSvg =
            sanitizeVectorSvg(rawSvg, {
              defaultViewBox: "0 0 640 420",
              idPrefix: `pip-${brief.sceneIndex}`,
            }) ??
            buildFallbackSvgCard(
              dec.cardTitle || "Resumen visual",
              dec.cardCaption || brief.spokenSlice.slice(0, 36),
            );
          resolvedEnrichmentBySceneIdx.set(brief.sceneIndex, {
            chapterTitle: dec.chapterTitle,
            action: "animated_svg",
            svgMarkup: cleanSvg,
            cardTitle: dec.cardTitle,
            cardCaption: dec.cardCaption,
          });
          return;
        }

        const found = await searchInternetMediaForCue({
          query: dec.searchQuery || params.topic,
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
            resolvedEnrichmentBySceneIdx.set(brief.sceneIndex, {
              chapterTitle: dec.chapterTitle,
              action: found.assetType === "video" ? "web_video" : "web_image",
              downloadedUri: localUri,
              downloadedType: found.assetType,
              source: found.source,
              cardTitle: dec.cardTitle || dec.searchQuery,
              cardCaption: dec.cardCaption,
            });
            return;
          }
        }

        // Clean SVG fallback if no external media matched or download failed
        const fallbackSvg = buildFallbackSvgCard(
          dec.cardTitle || dec.searchQuery || params.topic,
          dec.cardCaption || brief.spokenSlice.slice(0, 44),
        );
        resolvedEnrichmentBySceneIdx.set(brief.sceneIndex, {
          chapterTitle: dec.chapterTitle,
          action: "animated_svg",
          svgMarkup: fallbackSvg,
          cardTitle: dec.cardTitle || dec.searchQuery,
          cardCaption: dec.cardCaption,
        });
      }),
    );
  }

  // Merge back into scenes + assets
  const nextScenes: ScenePlanItem[] = [];
  const nextAssets: ResolvedSceneAsset[] = [];
  const chapters: ChapterMarker[] = [];

  for (let i = 0; i < params.scenes.length; i++) {
    const sc = params.scenes[i]!;
    const asset = params.sceneAssets.find((a) => a.sceneId === sc.id);
    const enr = resolvedEnrichmentBySceneIdx.get(i);

    if (enr?.chapterTitle && params.config.generateChapters) {
      chapters.push({ startSec: sc.startSec, title: enr.chapterTitle });
    }

    if (!enr || enr.action === "keep_as_is") {
      nextScenes.push({
        ...sc,
        chapterTitle: params.config.generateChapters ? enr?.chapterTitle ?? sc.chapterTitle : undefined,
      });
      if (asset) nextAssets.push(asset);
      continue;
    }

    const pos = i % 2 === 0 ? ("right" as const) : ("left" as const);
    const pipCard =
      enr.action === "animated_svg"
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

    // Case 1: PiP overlay mode (or no user visuals replaced): keep user video playing beneath floating PiP card
    if (mode === "pip_overlay" && params.hasUserVisuals && asset) {
      nextScenes.push({
        ...sc,
        chapterTitle: params.config.generateChapters ? enr.chapterTitle : undefined,
        pipCard,
      });
      nextAssets.push(asset);
      continue;
    }

    // Case 2: No user visuals (pure blog/audio video): full-frame internet media or SVG scene
    if (!params.hasUserVisuals) {
      const updatedId = sc.id;
      if (enr.action === "animated_svg") {
        nextScenes.push({
          ...sc,
          chapterTitle: params.config.generateChapters ? enr.chapterTitle : undefined,
          visualType: "ai_image",
          animation: SceneAnimationSpecSchema.parse({
            ...(sc.animation ?? {}),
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
          ...sc,
          chapterTitle: params.config.generateChapters ? enr.chapterTitle : undefined,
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

    // Case 3: smart_mix WITH user visuals -> inject non-drifting mid-scene cutaway (4-6s) when user clip is >= 10s,
    // or insert B-Roll cleanly while keeping video trim offsets synced to master audio!
    const sceneDur = sc.endSec - sc.startSec;
    if (asset && sceneDur >= 10) {
      const cutStart = Number((sc.startSec + sceneDur * 0.28).toFixed(3));
      const cutDur = Math.min(6, Number((sceneDur * 0.42).toFixed(3)));
      const cutEnd = Number((cutStart + cutDur).toFixed(3));
      const baseTrim = asset.trimStartSec ?? 0;

      // Part A: user clip leading into B-Roll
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

      // Part B: internet B-Roll or animated SVG cutaway
      const idB = `${sc.id}-broll`;
      nextScenes.push({
        ...sc,
        id: idB,
        startSec: cutStart,
        endSec: cutEnd,
        visualType: enr.action === "animated_svg" || enr.downloadedType !== "video" ? "ai_image" : "stock_video",
        transition: "fade",
        animation:
          enr.action === "animated_svg"
            ? SceneAnimationSpecSchema.parse({
                ...(sc.animation ?? {}),
                visualStyle: "flat_vector",
                sceneBackgroundSvg: `<svg viewBox="0 0 ${aspectRatio === "16:9" ? "1920 1080" : "1080 1920"}"><rect width="100%" height="100%" fill="#0b1120"/></svg>`,
                svgMarkup: enr.svgMarkup,
              })
            : sc.animation,
      });
      nextAssets.push(
        enr.action === "animated_svg"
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

      // Part C: user clip resumes at exact lip-sync timestamp `baseTrim + (cutEnd - sc.startSec)`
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
    } else if (asset && i > 0) {
      // Short clip or image -> show floating PiP card so user's visual + internet B-Roll coexist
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
      if (asset) nextAssets.push(asset);
    }
  }

  return { scenes: nextScenes, sceneAssets: nextAssets, chapters };
}
