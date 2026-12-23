import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  type AssetsStageOutput,
  type CopyQaStageOutput,
  type ProjectConfig,
  type PublishMode,
  type RemotionVideoProps,
  type ResolvedSceneAsset,
  type ScenesStageOutput,
  type ScriptStageOutput,
  type SocialPlatform,
  type TemplateId,
  type UploadedMediaItem,
  type VoiceSubtitlesStageOutput,
  type WordTiming,
} from "@video-gen/shared";
import { resolveLocalAssetFsPath } from "@video-gen/shared/localMediaNode";
import {
  copywriterQaAgent,
  scriptwriterAgent,
} from "./agents/specializedAgents.js";
import {
  buildTimelineFromNarrationOnly,
  enrichCustomMediaScenes,
  pickCandidateSceneIndices,
  type ChapterMarker,
} from "./agents/webBrollDirectorAgent.js";
import {
  buildCleanedTrimmedMedia,
  buildMasterAudioFromClips,
  detectSpokenSegmentsWithFfmpeg,
  detectVisualSceneCuts,
  extractAudioChunksForStt,
  extractVisualKeyframesBase64,
  probeMediaFileWithFfmpeg,
  transcribeAudioChunksToWords,
} from "./media/localMediaProcessor.js";
import { resolveBackgroundMusicUrl } from "./media/musicFinder.js";
import type { MediaQaInspection } from "./media/qaValidator.js";
import { synthesizeVoice } from "./media/tts.js";
import { alignAudioSubtitles, measureAudioDurationSec } from "./media/whisper.js";
import {
  JobCancelledError,
  getSupabaseAdmin,
  isJobCancelled,
  logJob,
  saveRenderAssetLocally,
  throwIfJobCancelled,
  upsertStage,
  type JobRow,
} from "./supabase.js";

export interface CustomMediaProjectRow {
  id: string;
  user_id: string;
  title: string;
  topic: string;
  user_instruction: string;
  template_id: TemplateId;
  publish_mode: PublishMode;
  scheduled_for: string | null;
  target_platforms: SocialPlatform[];
  config: Record<string, unknown>;
}

interface ProbedVisualItem {
  item: UploadedMediaItem;
  absPath: string;
  durationSec: number;
  hasAudio: boolean;
  wasSilenceTrimmed?: boolean;
  width?: number;
  height?: number;
}

interface ProbedAudioItem {
  item: UploadedMediaItem;
  absPath: string;
  durationSec: number;
}

const PALETTES: Array<[string, string]> = [
  ["#0f172a", "#312e81"],
  ["#111827", "#065f46"],
  ["#1e1b4b", "#1d4ed8"],
];

/** Resolves adaptive output resolution: avoids upscaling 360p/480p/720p footage to 1080p unless explicitly requested. */
export function resolveAdaptiveCustomResolution(params: {
  rawConfig: Record<string, unknown> | undefined;
  configuredResolution: ProjectConfig["resolution"];
  visuals: Array<{ width?: number; height?: number }>;
}): ProjectConfig["resolution"] {
  const explicitResolution =
    typeof params.rawConfig?.resolution === "string" &&
    params.rawConfig.resolution.trim().length > 0;
  if (explicitResolution || params.visuals.length === 0) {
    return params.configuredResolution;
  }
  const knownDims = params.visuals.filter(
    (v) => (v.width ?? 0) > 0 && (v.height ?? 0) > 0,
  );
  if (knownDims.length === 0) {
    return params.configuredResolution;
  }
  const allHd720OrSmaller = knownDims.every(
    (v) => Math.max(v.width ?? 0, v.height ?? 0) <= 1280,
  );
  return allHd720OrSmaller ? "720p" : params.configuredResolution;
}

function pickNaturalSegmentDuration(params: {
  localOffset: number;
  remainingDur: number;
  windowStartGlobalSec: number;
  sceneCuts: number[];
  words?: WordTiming[];
  minSec?: number;
  targetSec?: number;
  maxSec?: number;
}): number {
  const minSec = params.minSec ?? 14;
  const targetSec = params.targetSec ?? 22;
  const maxSec = params.maxSec ?? 32;
  if (params.remainingDur <= maxSec) {
    return params.remainingDur;
  }
  const lo = params.localOffset + minSec;
  const hi = Math.min(params.localOffset + maxSec, params.localOffset + params.remainingDur - 6);
  if (hi <= lo) {
    return Math.min(targetSec, params.remainingDur);
  }
  const ideal = params.localOffset + targetSec;

  // 1. Prefer an actual visual camera cut near our ideal beat duration
  const cutCandidates = params.sceneCuts.filter((t) => t >= lo && t <= hi);
  if (cutCandidates.length > 0) {
    const bestCut = cutCandidates.reduce((best, cur) =>
      Math.abs(cur - ideal) < Math.abs(best - ideal) ? cur : best,
    );
    return Number((bestCut - params.localOffset).toFixed(3));
  }

  // 2. Otherwise align cut to sentence ending punctuation or largest speech pause
  if (params.words && params.words.length > 1) {
    const globalLo = params.windowStartGlobalSec + minSec;
    const globalHi = params.windowStartGlobalSec + (hi - params.localOffset);
    let bestBoundaryGlobal: number | undefined;
    let bestScore = -Infinity;

    for (let wIdx = 0; wIdx < params.words.length - 1; wIdx++) {
      const w = params.words[wIdx]!;
      const next = params.words[wIdx + 1]!;
      const wEndSec = w.endMs / 1000;
      const nextStartSec = next.startMs / 1000;
      const boundary = (wEndSec + nextStartSec) / 2;
      if (boundary < globalLo || boundary > globalHi) continue;
      const endsSentence = /[.!?…]$/.test(w.word.trim());
      const gap = Math.max(0, nextStartSec - wEndSec);
      const distPenalty = Math.abs(boundary - (params.windowStartGlobalSec + targetSec)) * 0.08;
      const score = (endsSentence ? 5 : 0) + gap * 4 - distPenalty;
      if (score > bestScore) {
        bestScore = score;
        bestBoundaryGlobal = boundary;
      }
    }

    if (bestBoundaryGlobal !== undefined) {
      return Number(
        Math.max(minSec, Math.min(maxSec, bestBoundaryGlobal - params.windowStartGlobalSec)).toFixed(3),
      );
    }
  }

  return targetSec;
}

export function buildVisualTimelineFromMedia(params: {
  visuals: ProbedVisualItem[];
  totalDurationSec: number;
  strictVideoLengths: boolean;
  templateId: TemplateId;
  words?: WordTiming[];
  sceneCutTimesByVisual?: Map<number, number[]>;
}): {
  scenes: ScenesStageOutput["scenes"];
  sceneAssets: ResolvedSceneAsset[];
} {
  const scenes: ScenesStageOutput["scenes"] = [];
  const sceneAssets: ResolvedSceneAsset[] = [];

  if (params.visuals.length === 0) {
    return { scenes, sceneAssets };
  }

  let cursorSec = 0;
  let sceneIdx = 0;

  if (params.strictVideoLengths) {
    // Keep exact sequence & clip lengths when preserving original video speech sync
    for (let vIdx = 0; vIdx < params.visuals.length; vIdx++) {
      const v = params.visuals[vIdx]!;
      const totalClipDur = v.item.kind === "image" ? Math.max(4, v.durationSec || 6) : Math.max(0.5, v.durationSec);
      const sceneCuts = params.sceneCutTimesByVisual?.get(vIdx) ?? [];
      let localOffset = 0;
      while (localOffset < totalClipDur - 0.05) {
        const remainingDur = totalClipDur - localOffset;
        const segDur =
          v.item.kind === "video"
            ? Math.min(
                remainingDur,
                pickNaturalSegmentDuration({
                  localOffset,
                  remainingDur,
                  windowStartGlobalSec: cursorSec,
                  sceneCuts,
                  words: params.words,
                }),
              )
            : Math.min(45, remainingDur);
        const id = `media-${++sceneIdx}`;
        const startSec = Number(cursorSec.toFixed(3));
        const endSec = Number((cursorSec + segDur).toFixed(3));
        scenes.push({
          id,
          beatId: id,
          startSec,
          endSec,
          visualType: v.item.kind === "video" ? "stock_video" : "ai_image",
          searchQuery: v.item.name,
          imagePrompt: v.item.name,
          transition: "cut",
          pixelEffect: false,
        });
        sceneAssets.push({
          sceneId: id,
          assetType: v.item.kind === "video" ? "video" : "image",
          url: v.item.localUri,
          source: "library",
          assetId: v.item.id,
          trimStartSec: v.item.kind === "video" ? Number(localOffset.toFixed(3)) : undefined,
          trimEndSec:
            v.item.kind === "video" ? Number((localOffset + segDur).toFixed(3)) : undefined,
          preserveVideoAudio: false,
          jumpCutZoom: v.wasSilenceTrimmed && sceneIdx % 2 === 1 ? 1.05 : undefined,
          fallbackColors: PALETTES[sceneIdx % PALETTES.length]!,
        });
        cursorSec = endSec;
        localOffset += segDur;
      }
    }
    return { scenes, sceneAssets };
  }

  // Spread/cycle visuals seamlessly to match external uploaded audio or AI TTS duration
  const targetTotal = Math.max(4, params.totalDurationSec);
  const naturalSum = params.visuals.reduce(
    (sum, v) => sum + (v.item.kind === "image" ? 6 : Math.max(1, v.durationSec)),
    0,
  );
  const needsExtend = naturalSum < targetTotal;

  let safety = 0;
  while (cursorSec < targetTotal - 0.08 && safety < 240) {
    for (const v of params.visuals) {
      safety++;
      if (cursorSec >= targetTotal - 0.08 || safety >= 240) break;
      const baseClipDur =
        v.item.kind === "image"
          ? Math.max(5, Math.min(14, targetTotal / Math.max(1, params.visuals.length)))
          : Math.max(1, v.durationSec);
      const remaining = targetTotal - cursorSec;
      const usedDur = needsExtend ? Math.min(baseClipDur, remaining) : Math.min(baseClipDur, remaining);
      if (usedDur <= 0.1) break;

      const chunkMaxSec = 45;
      let localOffset = 0;
      while (localOffset < usedDur - 0.05) {
        const segDur = Math.min(chunkMaxSec, usedDur - localOffset);
        const id = `media-${++sceneIdx}`;
        const startSec = Number(cursorSec.toFixed(3));
        const endSec = Number((cursorSec + segDur).toFixed(3));
        scenes.push({
          id,
          beatId: id,
          startSec,
          endSec,
          visualType: v.item.kind === "video" ? "stock_video" : "ai_image",
          searchQuery: v.item.name,
          imagePrompt: v.item.name,
          transition: v.item.kind === "video" ? "cut" : "fade",
          pixelEffect: false,
        });
        sceneAssets.push({
          sceneId: id,
          assetType: v.item.kind === "video" ? "video" : "image",
          url: v.item.localUri,
          source: "library",
          assetId: v.item.id,
          trimStartSec: v.item.kind === "video" ? Number(localOffset.toFixed(3)) : undefined,
          trimEndSec:
            v.item.kind === "video" ? Number((localOffset + segDur).toFixed(3)) : undefined,
          preserveVideoAudio: false,
          jumpCutZoom: v.wasSilenceTrimmed && sceneIdx % 2 === 1 ? 1.05 : undefined,
          fallbackColors: PALETTES[sceneIdx % PALETTES.length]!,
        });
        cursorSec = endSec;
        localOffset += segDur;
      }
    }
  }

  return { scenes, sceneAssets };
}

export async function runCustomMediaPipeline(params: {
  project: CustomMediaProjectRow;
  config: ProjectConfig;
  job: JobRow;
  dryRunDefault: boolean;
  buildProps: (args: {
    title: string;
    templateId: TemplateId;
    config: ProjectConfig;
    scenesPlan: ScenesStageOutput;
    assets: AssetsStageOutput;
    voice: VoiceSubtitlesStageOutput;
  }) => RemotionVideoProps;
  runRender: (args: {
    project: CustomMediaProjectRow;
    props: RemotionVideoProps;
    musicDb?: number;
    jobId?: string;
  }) => Promise<{
    finalVideoUrl: string;
    finalVideoPath: string;
    thumbnailUrl: string;
    mediaQa: MediaQaInspection;
  }>;
  syncPublish: (args: {
    project: CustomMediaProjectRow;
    copyQa: CopyQaStageOutput;
    dryRunDefault: boolean;
  }) => Promise<string[]>;
}): Promise<void> {
  const { project, config, job } = params;
  const supabase = getSupabaseAdmin();
  const workDir = await mkdtemp(path.join(os.tmpdir(), "vf-custom-"));

  try {
    await throwIfJobCancelled(job.id);
    await supabase
      .from("projects")
      .update({ status: "researching", current_stage: "research", error_message: null })
      .eq("id", project.id);
    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "research",
      status: "running",
      agentName: "Media Ingest Analyzer",
    });
    await logJob(job.id, 8, "Analizando materiales locales subidos (videos, imágenes y audio)...");

    const probedVisuals: ProbedVisualItem[] = [];
    const probedAudios: ProbedAudioItem[] = [];

    for (const item of config.uploadedMedia) {
      if (item.kind === "logo") continue;
      const absPath = resolveLocalAssetFsPath(item.localUri);
      if (!absPath) continue;
      const info = await probeMediaFileWithFfmpeg(absPath);
      if (item.kind === "audio") {
        probedAudios.push({
          item,
          absPath,
          durationSec: Math.max(1, info.durationSec),
        });
      } else {
        probedVisuals.push({
          item,
          absPath,
          durationSec: item.kind === "image" ? item.durationSec || 6 : info.durationSec,
          hasAudio: info.hasAudio,
          width: info.width ?? item.width,
          height: info.height ?? item.height,
        });
      }
    }

    let effectiveAudioMode = config.audioSourceMode;
    if (effectiveAudioMode === "auto") {
      if (probedAudios.length > 0) {
        effectiveAudioMode = "uploaded_audio";
      } else if (probedVisuals.some((v) => v.item.kind === "video" && v.hasAudio)) {
        effectiveAudioMode = "original_video_audio";
      } else {
        effectiveAudioMode = "ai_tts";
      }
    } else if (effectiveAudioMode === "uploaded_audio" && probedAudios.length === 0) {
      effectiveAudioMode = probedVisuals.some((v) => v.item.kind === "video" && v.hasAudio)
        ? "original_video_audio"
        : "ai_tts";
    } else if (
      effectiveAudioMode === "original_video_audio" &&
      !probedVisuals.some((v) => v.item.kind === "video" && v.hasAudio)
    ) {
      effectiveAudioMode = probedAudios.length > 0 ? "uploaded_audio" : "ai_tts";
    }

    // Silence cutting, audio noise cleanup (highpass + afftdn), and >1080p proxy optimization
    let totalSavedSilenceSec = 0;
    const targetMaxDim = config.resolution === "720p" ? 1280 : 1920;

    if (
      config.silenceTrimMode !== "off" ||
      config.denoiseAudio ||
      config.optimizeHeavyClips
    ) {
      for (let idx = 0; idx < probedVisuals.length; idx++) {
        await throwIfJobCancelled(job.id);
        const v = probedVisuals[idx]!;
        if (v.item.kind !== "video") continue;
        const canTrimThisClip =
          config.silenceTrimMode !== "off" &&
          v.hasAudio &&
          effectiveAudioMode === "original_video_audio";

        const sil = canTrimThisClip
          ? await detectSpokenSegmentsWithFfmpeg({
              absPath: v.absPath,
              durationSec: v.durationSec,
              mode: config.silenceTrimMode,
            })
          : {
              keepSegments: [{ startSec: 0, endSec: v.durationSec }],
              originalSec: v.durationSec,
              keptSec: v.durationSec,
              savedSec: 0,
            };

        const outClipPath = path.join(workDir, `clean-vid-${idx}.mp4`);
        const cleaned = await buildCleanedTrimmedMedia({
          absPath: v.absPath,
          durationSec: v.durationSec,
          width: v.width,
          height: v.height,
          hasAudio: v.hasAudio,
          hasVideo: true,
          keepSegments: sil.keepSegments,
          targetMaxDim,
          denoiseAudio: config.denoiseAudio && v.hasAudio,
          optimizeHeavyClips: config.optimizeHeavyClips,
          workDir,
          outPath: outClipPath,
          shouldCancel: () => isJobCancelled(job.id),
        });

        if (cleaned.modified) {
          const savedLocal = await saveRenderAssetLocally({
            userId: project.user_id,
            projectId: project.id,
            filename: `optimized-${idx}.mp4`,
            srcPath: cleaned.outPath,
          });
          v.absPath = cleaned.outPath;
          v.item = { ...v.item, localUri: savedLocal.localUri };
          v.durationSec = cleaned.finalDurationSec;
          if (sil.savedSec > 0.35) {
            v.wasSilenceTrimmed = true;
            totalSavedSilenceSec += sil.savedSec;
          }
        }
      }

      if (effectiveAudioMode === "uploaded_audio") {
        for (let idx = 0; idx < probedAudios.length; idx++) {
          const a = probedAudios[idx]!;
          const sil =
            config.silenceTrimMode !== "off"
              ? await detectSpokenSegmentsWithFfmpeg({
                  absPath: a.absPath,
                  durationSec: a.durationSec,
                  mode: config.silenceTrimMode,
                })
              : {
                  keepSegments: [{ startSec: 0, endSec: a.durationSec }],
                  originalSec: a.durationSec,
                  keptSec: a.durationSec,
                  savedSec: 0,
                };
          const outAudPath = path.join(workDir, `clean-aud-${idx}.mp3`);
          const cleaned = await buildCleanedTrimmedMedia({
            absPath: a.absPath,
            durationSec: a.durationSec,
            hasAudio: true,
            hasVideo: false,
            keepSegments: sil.keepSegments,
            denoiseAudio: config.denoiseAudio,
            optimizeHeavyClips: false,
            workDir,
            outPath: outAudPath,
            shouldCancel: () => isJobCancelled(job.id),
          });
          if (cleaned.modified) {
            a.absPath = cleaned.outPath;
            a.durationSec = cleaned.finalDurationSec;
            if (sil.savedSec > 0.35) totalSavedSilenceSec += sil.savedSec;
          }
        }
      }

      if (totalSavedSilenceSec > 0.4) {
        await logJob(
          job.id,
          15,
          `Silencios recortados: ${totalSavedSilenceSec.toFixed(1)}s de pausas eliminadas automáticamente.`,
        );
      }
    }

    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "research",
      status: "completed",
      agentName: "Media Ingest Analyzer",
      output: {
        visualCount: probedVisuals.length,
        audioCount: probedAudios.length,
        hasLogo: Boolean(config.brandLogo),
        effectiveAudioMode,
        savedSilenceSec: Number(totalSavedSilenceSec.toFixed(1)),
      },
    });

    await throwIfJobCancelled(job.id);
    await supabase
      .from("projects")
      .update({ status: "generating_audio", current_stage: "voice_subtitles" })
      .eq("id", project.id);
    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "voice_subtitles",
      status: "running",
      agentName: "Audio & Subtitle Transcriber",
    });

    let scriptOut: ScriptStageOutput;
    let voiceOut: VoiceSubtitlesStageOutput;

    if (effectiveAudioMode === "uploaded_audio" || effectiveAudioMode === "original_video_audio") {
      const masterPath = path.join(workDir, "master-audio.mp3");
      if (effectiveAudioMode === "uploaded_audio") {
        await logJob(job.id, 18, "Preparando pista de audio subida por el usuario...");
        await buildMasterAudioFromClips({
          clips: probedAudios.map((a) => ({
            absPath: a.absPath,
            durationSec: a.durationSec,
            hasAudio: true,
          })),
          outPath: masterPath,
          workDir,
        });
      } else {
        await logJob(job.id, 18, "Extrayendo audio original de los videos subidos...");
        await buildMasterAudioFromClips({
          clips: probedVisuals.map((v) => ({
            absPath: v.absPath,
            durationSec: Math.max(1, v.item.kind === "image" ? v.durationSec : v.durationSec),
            hasAudio: v.item.kind === "video" && v.hasAudio,
          })),
          outPath: masterPath,
          workDir,
        });
      }

      const masterDurationSec = await measureAudioDurationSec(masterPath);
      const savedAudio = await saveRenderAssetLocally({
        userId: project.user_id,
        projectId: project.id,
        filename: "master-audio.mp3",
        srcPath: masterPath,
      });

      let transcriptText = "";
      let words: VoiceSubtitlesStageOutput["words"] = [];
      let method: VoiceSubtitlesStageOutput["alignmentMethod"] = "estimated";

      if (config.subtitlesEnabled) {
        await logJob(
          job.id,
          28,
          `Transcribiendo audio (${Math.round(masterDurationSec)}s) para subtítulos sincronizados...`,
        );
        const sttChunks = await extractAudioChunksForStt({
          inputPath: masterPath,
          outDir: path.join(workDir, "stt"),
        });
        const stt = await transcribeAudioChunksToWords({
          chunks: sttChunks,
          language: config.language,
          shouldCancel: () => isJobCancelled(job.id),
        });
        transcriptText = stt.text;
        words = stt.words;
        method = stt.method;
      }

      const cleanNarration =
        transcriptText ||
        project.user_instruction ||
        `Video producido a partir de ${probedVisuals.length} material(es) locales.`;

      scriptOut = {
        title: project.title,
        hook: cleanNarration.slice(0, 140),
        beats: [
          {
            id: "beat-1",
            label: "body",
            text: cleanNarration.slice(0, 1500),
            durationSec: masterDurationSec,
            visualCue: probedVisuals.map((v) => v.item.name).join(", ") || project.topic,
          },
        ],
        fullNarration: cleanNarration.length >= 10 ? cleanNarration : `${project.topic} — ${cleanNarration}`,
        estimatedDurationSec: Math.min(3600, Math.max(5, Math.round(masterDurationSec))),
        cta: "",
      };

      voiceOut = {
        audioUrl: savedAudio.localUri,
        audioStoragePath: savedAudio.storagePath,
        audioDurationSec: masterDurationSec,
        ttsProvider: config.ttsProvider,
        voiceId: effectiveAudioMode,
        alignmentMethod: method,
        words,
      };
    } else {
      // AI TTS mode over uploaded clips/images
      await supabase
        .from("projects")
        .update({ status: "scripting", current_stage: "script" })
        .eq("id", project.id);
      await upsertStage({
        projectId: project.id,
        userId: project.user_id,
        stageName: "script",
        status: "running",
        agentName: "Scriptwriter Agent",
      });
      await logJob(job.id, 20, "Redactando guion adaptado a tus materiales locales...");
      const mediaManifest = probedVisuals
        .map((v, i) => `${i + 1}. [${v.item.kind}] ${v.item.name} (~${Math.round(v.durationSec)}s)`)
        .join("\n");

      scriptOut = await scriptwriterAgent({
        topic: project.topic,
        userInstruction: `${project.user_instruction}\n\nMateriales visuales proporcionados por el creador:\n${mediaManifest || "(sin clips visuales; ilustrar con escenas animadas)"}`,
        research: null,
        config,
      });
      await supabase.from("projects").update({ title: scriptOut.title }).eq("id", project.id);

      const ttsDir = path.join(workDir, "tts");
      const ttsRes = await synthesizeVoice({
        text: scriptOut.fullNarration,
        provider: config.ttsProvider,
        voiceId: config.voiceId,
        outDir: ttsDir,
        options: {
          speed: config.voiceSpeed,
          stability: config.voiceStability,
          style: config.voiceStyle,
        },
      });
      const ttsDur = await measureAudioDurationSec(ttsRes.audioPath);
      const aligned = config.subtitlesEnabled
        ? await alignAudioSubtitles({
            audioPath: ttsRes.audioPath,
            text: scriptOut.fullNarration,
            durationSec: ttsDur,
            wordBoundaries: ttsRes.wordBoundaries,
          })
        : { alignmentMethod: "estimated" as const, words: [] };

      const savedTts = await saveRenderAssetLocally({
        userId: project.user_id,
        projectId: project.id,
        filename: "tts-voice.mp3",
        srcPath: ttsRes.audioPath,
      });

      voiceOut = {
        audioUrl: savedTts.localUri,
        audioStoragePath: savedTts.storagePath,
        audioDurationSec: ttsDur,
        ttsProvider: config.ttsProvider,
        voiceId: config.voiceId,
        alignmentMethod: aligned.alignmentMethod,
        words: aligned.words,
      };
    }

    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "script",
      status: "completed",
      agentName: "Scriptwriter / Transcript",
      output: scriptOut as unknown as Record<string, unknown>,
    });
    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "voice_subtitles",
      status: "completed",
      agentName: "Audio & Subtitle Transcriber",
      output: voiceOut as unknown as Record<string, unknown>,
    });

    // Plan scenes & assets
    await throwIfJobCancelled(job.id);
    await supabase
      .from("projects")
      .update({ status: "planning_scenes", current_stage: "scenes" })
      .eq("id", project.id);
    await logJob(job.id, 46, "Armando línea de tiempo con tus materiales...");

    let scenesOut: ScenesStageOutput;
    let assetsOut: AssetsStageOutput;
    let chapters: ChapterMarker[] = [];

    const sceneCutTimesByVisual = new Map<number, number[]>();
    if (probedVisuals.length > 0 && effectiveAudioMode === "original_video_audio") {
      const cutDetections = await Promise.all(
        probedVisuals.map(async (v, idx) => {
          if (v.item.kind !== "video" || v.durationSec < 20) {
            return { idx, cuts: [] as number[] };
          }
          const cuts = await detectVisualSceneCuts({
            absPath: v.absPath,
            durationSec: v.durationSec,
          }).catch(() => [] as number[]);
          return { idx, cuts };
        }),
      );
      for (const { idx, cuts } of cutDetections) {
        if (cuts.length > 0) {
          sceneCutTimesByVisual.set(idx, cuts);
        }
      }
    }

    if (probedVisuals.length > 0) {
      const timeline = buildVisualTimelineFromMedia({
        visuals: probedVisuals,
        totalDurationSec: voiceOut.audioDurationSec,
        strictVideoLengths: effectiveAudioMode === "original_video_audio",
        templateId: project.template_id,
        words: voiceOut.words,
        sceneCutTimesByVisual,
      });
      scenesOut = {
        templateId: project.template_id,
        dominantStyle: "flat_vector",
        musicMood: "documentary",
        pixelIntensity: 0,
        crtEffect: false,
        scenes: timeline.scenes,
      };
      assetsOut = {
        musicUrl: undefined,
        sceneAssets: timeline.sceneAssets,
      };
    } else {
      await logJob(
        job.id,
        48,
        "Sin clips visuales subidos: preparando línea de tiempo para imágenes de internet y SVGs...",
      );
      const baseNarration = buildTimelineFromNarrationOnly({
        templateId: project.template_id,
        words: voiceOut.words,
        durationSec: voiceOut.audioDurationSec,
        narrationText: scriptOut.fullNarration,
      });
      scenesOut = {
        templateId: project.template_id,
        dominantStyle: "flat_vector",
        musicMood: "documentary",
        pixelIntensity: 0,
        crtEffect: false,
        scenes: baseNarration.scenes,
      };
      assetsOut = {
        musicUrl: undefined,
        sceneAssets: baseNarration.sceneAssets,
      };
    }

    let keyframesBySceneIdx: Map<number, string> | undefined;
    if (probedVisuals.length > 0 && config.visualEnrichmentMode !== "none") {
      const visualByUri = new Map(probedVisuals.map((v) => [v.item.localUri, v] as const));
      const candidateSlots = pickCandidateSceneIndices(scenesOut.scenes.length, 16)
        .map((sceneIdx) => {
          const sc = scenesOut.scenes[sceneIdx];
          const asset = sc ? assetsOut.sceneAssets.find((a) => a.sceneId === sc.id) : undefined;
          const v = asset ? visualByUri.get(asset.url) : undefined;
          if (!sc || !asset || !v || (v.item.kind !== "video" && v.item.kind !== "image")) return null;
          const visualKind: "video" | "image" = v.item.kind === "video" ? "video" : "image";
          const t0 = asset.trimStartSec ?? 0;
          const t1 = asset.trimEndSec ?? Math.max(t0 + 1, sc.endSec - sc.startSec);
          const atSec = visualKind === "video" ? Number(((t0 + t1) / 2).toFixed(2)) : 0;
          return {
            slotIndex: sceneIdx,
            absPath: v.absPath,
            kind: visualKind,
            atSec,
          };
        })
        .filter((s): s is NonNullable<typeof s> => Boolean(s));

      if (candidateSlots.length > 0) {
        await logJob(
          job.id,
          50,
          `Analizando ${candidateSlots.length} fotogramas reales del video para edición inteligente...`,
        );
        keyframesBySceneIdx = await extractVisualKeyframesBase64({
          slots: candidateSlots,
          outDir: path.join(workDir, "keyframes"),
        }).catch(() => undefined);
      }
    }

    if (probedVisuals.length === 0 || config.visualEnrichmentMode !== "none") {
      await logJob(
        job.id,
        52,
        `Director multimodal evaluando fotogramas, cámara y apoyos (${config.visualEnrichmentMode})...`,
      );
      const enriched = await enrichCustomMediaScenes({
        userId: project.user_id,
        projectId: project.id,
        topic: scriptOut.title || project.topic,
        narrationText: scriptOut.fullNarration,
        words: voiceOut.words,
        durationSec: voiceOut.audioDurationSec,
        config,
        scenes: scenesOut.scenes,
        sceneAssets: assetsOut.sceneAssets,
        hasUserVisuals: probedVisuals.length > 0,
        keyframesBySceneIdx,
        shouldCancel: () => isJobCancelled(job.id),
      });
      scenesOut = { ...scenesOut, scenes: enriched.scenes };
      assetsOut = { ...assetsOut, sceneAssets: enriched.sceneAssets };
      chapters = enriched.chapters;
    }

    if (config.includeBackgroundMusic && config.musicEnabled) {
      const musicRes = await resolveBackgroundMusicUrl({
        userId: project.user_id,
        projectId: project.id,
        mood: scenesOut.musicMood || "documentary",
      }).catch(() => ({ url: undefined }));
      if (musicRes.url) {
        assetsOut = { ...assetsOut, musicUrl: musicRes.url };
      }
    }

    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "scenes",
      status: "completed",
      agentName: "Timeline Assembler",
      output: scenesOut as unknown as Record<string, unknown>,
    });
    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "assets",
      status: "completed",
      agentName: "Local Media Director",
      output: assetsOut as unknown as Record<string, unknown>,
    });

    await throwIfJobCancelled(job.id);
    const adaptiveResolution = resolveAdaptiveCustomResolution({
      rawConfig: project.config,
      configuredResolution: config.resolution,
      visuals: probedVisuals,
    });
    const renderConfig =
      adaptiveResolution === config.resolution
        ? config
        : { ...config, resolution: adaptiveResolution };
    if (adaptiveResolution !== config.resolution) {
      await logJob(
        job.id,
        58,
        `Resolución adaptativa ajustada a ${adaptiveResolution} según tus clips subidos para renderizar sin pérdida y mucho más rápido.`,
      );
    }

    const remotionProps = params.buildProps({
      title: scriptOut.title || project.title,
      templateId: project.template_id,
      config: renderConfig,
      scenesPlan: scenesOut,
      assets: assetsOut,
      voice: voiceOut,
    });

    await supabase
      .from("projects")
      .update({
        remotion_props: remotionProps,
        duration_seconds: voiceOut.audioDurationSec,
        status: "rendering",
        current_stage: "render",
      })
      .eq("id", project.id);
    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "render",
      status: "running",
      agentName: "Remotion & FFmpeg Renderer",
    });
    await logJob(
      job.id,
      62,
      `Renderizando video local ${config.aspectRatio} (${remotionProps.width}x${remotionProps.height})...`,
    );

    const renderOut = await params.runRender({
      project,
      props: remotionProps,
      musicDb: config.musicDb,
      jobId: job.id,
    });

    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "render",
      status: "completed",
      agentName: "Remotion & FFmpeg Renderer",
      output: renderOut,
    });

    await supabase
      .from("projects")
      .update({
        final_video_url: renderOut.finalVideoUrl,
        final_video_path: renderOut.finalVideoPath,
        thumbnail_url: renderOut.thumbnailUrl,
        status: "preparing_copy",
        current_stage: "copy_qa",
      })
      .eq("id", project.id);

    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "copy_qa",
      status: "running",
      agentName: "Social Copywriter & QA",
    });
    await logJob(job.id, 90, "Generando título, descripción SEO y QA final...");

    let copyOut: CopyQaStageOutput;
    try {
      copyOut = await copywriterQaAgent({
        script: scriptOut,
        targetPlatforms: project.target_platforms,
        durationSec: voiceOut.audioDurationSec,
        language: config.language,
        aspectRatio: config.aspectRatio,
        preferredHashtags: config.hashtags,
        mediaQaWarnings: renderOut.mediaQa.warnings,
      });
    } catch (err) {
      await logJob(
        job.id,
        92,
        `Copy SEO omitido (${(err as Error).message}); usando título y descripción base.`,
        "warn",
      );
      copyOut = {
        platforms: project.target_platforms.map((platform) => ({
          platform,
          title: (scriptOut.title || project.title).slice(0, 100),
          caption: (scriptOut.fullNarration || project.user_instruction).slice(0, 500),
          hashtags: config.hashtags ?? [],
          qaWarnings: [],
          isCompliant: true,
        })),
      };
    }

    if (chapters.length >= 2) {
      const fmtStamp = (sec: number) => {
        const whole = Math.max(0, Math.floor(sec));
        const m = Math.floor(whole / 60);
        const s = whole % 60;
        return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
      };
      const chapterLines = [
        chapters[0]!.startSec > 2 ? `00:00 Introducción` : null,
        ...chapters.map((c) => `${fmtStamp(c.startSec)} ${c.title}`),
      ]
        .filter(Boolean)
        .join("\n");
      copyOut = {
        platforms: copyOut.platforms.map((p) =>
          p.platform === "youtube"
            ? { ...p, caption: `${p.caption}\n\nCapítulos:\n${chapterLines}` }
            : p,
        ),
      };
    }

    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "copy_qa",
      status: "completed",
      agentName: "Social Copywriter & QA",
      output: copyOut as unknown as Record<string, unknown>,
    });

    await params.syncPublish({
      project,
      copyQa: copyOut,
      dryRunDefault: params.dryRunDefault,
    });

    if (project.publish_mode === "auto_publish") {
      await supabase
        .from("projects")
        .update({ status: "approved", current_stage: "publish" })
        .eq("id", project.id);
      await supabase.from("jobs").insert({
        user_id: project.user_id,
        project_id: project.id,
        job_type: "publish_social",
        payload: {},
        status: "queued",
      });
    } else if (project.publish_mode === "draft_only") {
      await supabase
        .from("projects")
        .update({ status: "completed", current_stage: "copy_qa" })
        .eq("id", project.id);
    } else {
      await supabase
        .from("projects")
        .update({ status: "awaiting_approval", current_stage: "publish" })
        .eq("id", project.id);
    }
  } catch (err) {
    if (err instanceof JobCancelledError || (err as Error)?.message === "JOB_CANCELLED_BY_USER") {
      throw err instanceof JobCancelledError ? err : new JobCancelledError(job.id);
    }
    await supabase
      .from("projects")
      .update({ status: "failed", error_message: (err as Error).message })
      .eq("id", project.id);
    throw err;
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
