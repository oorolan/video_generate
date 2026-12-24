import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  ProjectConfigSchema,
  StudioPreferencesSchema,
  composeToneDescription,
  getDownstreamStages,
  resolveDimensionsFromFormat,
  resolveVisualPresetMapping,
  type AssetsStageOutput,
  type CopyQaStageOutput,
  type ProjectConfig,
  type PublishMode,
  type RemotionVideoProps,
  type ResearchStageOutput,
  type ScenesStageOutput,
  type ScriptStageOutput,
  type SocialPlatform,
  type StageName,
  type TemplateId,
  type VoiceSubtitlesStageOutput,
} from "@video-gen/shared";
import {
  assetDirectorAgent,
  copywriterQaAgent,
  generateBatchIdeasAgent,
  regenerateSingleSceneAgent,
  researcherAgent,
  scenePlannerAgent,
  scriptwriterAgent,
} from "./agents/specializedAgents.js";
import { renderSemaphore } from "./concurrency.js";
import { runCustomMediaPipeline } from "./customMediaPipeline.js";
import {
  inspectRenderedMedia,
  validateCompositionBeforeRender,
  type MediaQaInspection,
} from "./media/qaValidator.js";
import { enrichPropsForHyperframes } from "./hyperframes/director.js";
import { renderHyperframesVideo } from "./media/hyperframesRenderer.js";
import { renderAndPostProcessVideo } from "./media/renderer.js";
import { synthesizeVoice } from "./media/tts.js";
import { alignAudioSubtitles, measureAudioDurationSec } from "./media/whisper.js";
import { publishToPlatform } from "./publishers/socialPublishers.js";
import {
  JobCancelledError,
  getSupabaseAdmin,
  isJobCancelled,
  logJob,
  throwIfJobCancelled,
  uploadRenderAsset,
  upsertStage,
  type JobRow,
} from "./supabase.js";
import { loadUserKeysForJob, runWithUserKeys } from "./userKeysContext.js";

interface ProjectRow {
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

async function getStageOutput<T>(projectId: string, stageName: StageName): Promise<T | null> {
  const supabase = getSupabaseAdmin();
  const { data } = await supabase
    .from("project_stages")
    .select("output, user_edits")
    .eq("project_id", projectId)
    .eq("stage_name", stageName)
    .maybeSingle();

  if (!data) return null;
  const edits = data.user_edits as Record<string, unknown> | null;
  const out = (data.output as Record<string, unknown>) || {};
  return (edits ? { ...out, ...edits } : out) as T;
}

export function buildRemotionProps(params: {
  title: string;
  templateId: TemplateId;
  config: ProjectConfig;
  scenesPlan: ScenesStageOutput;
  assets: AssetsStageOutput;
  voice: VoiceSubtitlesStageOutput;
}): RemotionVideoProps {
  const fps = 30;
  const durationSec = Math.max(4, params.voice.audioDurationSec);
  const durationInFrames = Math.ceil(durationSec * fps);

  const plannedTotalSec = Math.max(
    1,
    params.scenesPlan.scenes[params.scenesPlan.scenes.length - 1]?.endSec ?? durationSec,
  );
  const scaleFactor = durationSec / plannedTotalSec;

  const totalScenes = params.scenesPlan.scenes.length;
  const minPerScene = Math.min(
    15,
    Math.max(1, Math.floor(durationInFrames / Math.max(1, totalScenes))),
  );
  let cursorFrame = 0;

  const remotionScenes = params.scenesPlan.scenes.map((scene, idx) => {
    const resolved = params.assets.sceneAssets.find((a) => a.sceneId === scene.id);
    const startFrame = idx === 0 ? 0 : cursorFrame;
    const remainingScenes = totalScenes - 1 - idx;
    const maxAllowedEnd = Math.max(startFrame + minPerScene, durationInFrames - remainingScenes * minPerScene);
    const rawEnd = Math.round(scene.endSec * scaleFactor * fps);
    const endFrame =
      idx === totalScenes - 1
        ? durationInFrames
        : Math.max(startFrame + minPerScene, Math.min(maxAllowedEnd, rawEnd));
    cursorFrame = endFrame;

    return {
      id: scene.id,
      startFrame,
      endFrame,
      assetType: resolved?.assetType ?? "gradient",
      assetUrl: resolved?.url ?? `gradient://${idx}`,
      fallbackColors: resolved?.fallbackColors ?? (["#0f172a", "#312e81"] as [string, string]),
      transition: scene.transition,
      pixelEffect: params.templateId === "gameplay_pixelated" ? scene.pixelEffect : false,
      overlayText: params.templateId === "animated_story" ? undefined : scene.overlayText,
      spokenText: scene.spokenText,
      chapterTitle: scene.chapterTitle,
      trimStartSec: resolved?.trimStartSec,
      trimEndSec: resolved?.trimEndSec,
      preserveVideoAudio: resolved?.preserveVideoAudio,
      jumpCutZoom: resolved?.jumpCutZoom,
      videoCameraEffect: resolved?.videoCameraEffect ?? scene.videoCameraEffect,
      pipCard: resolved?.pipCard ?? scene.pipCard,
      animation: scene.animation,
    };
  });

  const isPixel = params.templateId === "gameplay_pixelated";
  const subtitleStyle =
    params.templateId === "animated_story" && params.config.subtitleStyle.position === "center"
      ? { ...params.config.subtitleStyle, position: "bottom" as const }
      : params.config.subtitleStyle;

  const { width, height } = resolveDimensionsFromFormat(
    params.config.aspectRatio,
    params.config.resolution,
  );
  const musicEnabled = params.config.musicEnabled ?? true;
  const musicVolume = musicEnabled
    ? Math.max(0.02, Math.min(0.45, Math.pow(10, (params.config.musicDb ?? -16) / 20)))
    : 0;
  const sfxVolume = typeof params.config.sfxVolume === "number" ? params.config.sfxVolume : 0.28;

  return {
    templateId: params.templateId,
    animationLevel: params.config.animationLevel ?? "animated_v2",
    title: params.title,
    width,
    height,
    fps,
    durationInFrames,
    audioUrl: params.voice.audioUrl,
    musicUrl: musicEnabled ? params.assets.musicUrl : undefined,
    musicVolume,
    sfxVolume,
    backgroundLoopUrl: params.assets.backgroundLoopUrl,
    pixelIntensity: isPixel ? params.config.pixelIntensity : 0,
    crtEffect: isPixel ? params.config.crtEffect : false,
    subtitlesEnabled: params.config.subtitlesEnabled ?? true,
    subtitleStyle,
    brandLogo: params.config.brandLogo,
    words: params.voice.words,
    scenes: remotionScenes,
    hyperframesTheme: params.config.hyperframesTheme,
  };
}

async function runVoiceStage(params: {
  project: ProjectRow;
  config: ProjectConfig;
  script: ScriptStageOutput;
}): Promise<VoiceSubtitlesStageOutput> {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "vf-tts-"));
  try {
    const ttsRes = await synthesizeVoice({
      text: params.script.fullNarration,
      provider: params.config.ttsProvider,
      voiceId: params.config.voiceId,
      outDir: tmpDir,
      options: {
        speed: params.config.voiceSpeed,
        stability: params.config.voiceStability,
        style: params.config.voiceStyle,
      },
    });
    const durationSec = await measureAudioDurationSec(ttsRes.audioPath);
    const aligned = await alignAudioSubtitles({
      audioPath: ttsRes.audioPath,
      text: params.script.fullNarration,
      durationSec,
      wordBoundaries: ttsRes.wordBoundaries,
      language: params.config.language,
    });
    const uploaded = await uploadRenderAsset({
      userId: params.project.user_id,
      projectId: params.project.id,
      filename: "voiceover.mp3",
      filePathOrBuffer: ttsRes.audioPath,
      contentType: "audio/mpeg",
    });

    return {
      audioUrl: uploaded.publicUrl,
      audioStoragePath: uploaded.storagePath,
      audioDurationSec: durationSec,
      ttsProvider: params.config.ttsProvider,
      voiceId: params.config.voiceId,
      alignmentMethod: aligned.alignmentMethod,
      words: aligned.words,
    };
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

async function runRenderStage(params: {
  project: ProjectRow;
  props: RemotionVideoProps;
  config?: ProjectConfig;
  musicDb?: number;
  jobId?: string;
}): Promise<{
  finalVideoUrl: string;
  finalVideoPath: string;
  thumbnailUrl: string;
  mediaQa: MediaQaInspection;
}> {
  const activeProps =
    params.props.templateId === "hyperframes_motion" && !params.props.hyperframesPlan?.length
      ? await enrichPropsForHyperframes({
          props: params.props,
          config: params.config ?? ProjectConfigSchema.parse({}),
          scriptText: params.props.scenes.map((s) => s.spokenText || s.overlayText || "").join(" "),
        })
      : params.props;

  const preflight = await validateCompositionBeforeRender(activeProps);
  if (preflight.warnings.length > 0 && params.jobId) {
    await logJob(params.jobId, 62, `Pre-flight visual: ${preflight.warnings.join(" | ")}`, "warn");
  }
  if (!preflight.valid) {
    throw new Error(`Validación pre-render fallida: ${preflight.errors.join("; ")}`);
  }

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "vf-render-"));
  let releaseRenderSlot: (() => void) | null = null;
  try {
    try {
      releaseRenderSlot = await renderSemaphore.acquire({
        onWait: async () => {
          if (params.jobId) {
            await logJob(
              params.jobId,
              63,
              "En turno del renderizador (otro video terminando de renderizar)...",
            );
          }
        },
        shouldCancel: () => (params.jobId ? isJobCancelled(params.jobId) : Promise.resolve(false)),
      });
    } catch (err) {
      if (params.jobId && (err as Error)?.message === "JOB_CANCELLED_BY_USER") {
        throw new JobCancelledError(params.jobId);
      }
      throw err;
    }

    let lastLoggedPct = -1;
    let rendered: { finalVideoPath: string; thumbnailPath: string };
    try {
      const renderFn =
        activeProps.templateId === "hyperframes_motion"
          ? renderHyperframesVideo
          : renderAndPostProcessVideo;
      rendered = await renderFn({
        props: activeProps,
        workDir: tmpDir,
        musicDb: params.musicDb,
        voicePolish: params.config?.voicePolish ?? true,
        cinemaFinish: params.config?.cinemaFinish ?? false,
        burnSubtitles: params.config?.burnSubtitles ?? false,
        shouldCancel: () => (params.jobId ? isJobCancelled(params.jobId) : Promise.resolve(false)),
        onProgress: async (pct) => {
          const bucket = Math.floor(pct / 5) * 5;
          if (params.jobId && bucket !== lastLoggedPct) {
            lastLoggedPct = bucket;
            await logJob(
              params.jobId,
              60 + Math.round(pct * 0.25),
              `Renderizando video (${pct}%)...`,
            );
          }
        },
      });
    } catch (err) {
      if (params.jobId && (err as Error)?.message === "JOB_CANCELLED_BY_USER") {
        throw new JobCancelledError(params.jobId);
      }
      throw err;
    } finally {
      releaseRenderSlot?.();
      releaseRenderSlot = null;
    }

    const expectedSec = Math.max(1, activeProps.durationInFrames / (activeProps.fps || 30));
    const mediaQa = await inspectRenderedMedia(rendered.finalVideoPath, expectedSec);
    if (mediaQa.motion && params.jobId) {
      await logJob(
        params.jobId,
        86,
        `QA movimiento: diff=${mediaQa.motion.meanFrameDiff}, estáticos=${mediaQa.motion.nearFrozenPct}%`,
      );
    }
    if (mediaQa.warnings.length > 0 && params.jobId) {
      await logJob(params.jobId, 87, `QA FFmpeg: ${mediaQa.warnings.join(" | ")}`, "warn");
    }

    const videoUpload = await uploadRenderAsset({
      userId: params.project.user_id,
      projectId: params.project.id,
      filename: "final.mp4",
      filePathOrBuffer: rendered.finalVideoPath,
      contentType: "video/mp4",
    });

    const thumbUpload = await uploadRenderAsset({
      userId: params.project.user_id,
      projectId: params.project.id,
      filename: "thumb.jpg",
      filePathOrBuffer: rendered.thumbnailPath,
      contentType: "image/jpeg",
    });

    return {
      finalVideoUrl: videoUpload.publicUrl,
      finalVideoPath: videoUpload.storagePath,
      thumbnailUrl: thumbUpload.publicUrl,
      mediaQa,
    };
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

async function syncPublishJobs(params: {
  project: ProjectRow;
  copyQa: CopyQaStageOutput;
  dryRunDefault: boolean;
}): Promise<string[]> {
  if (params.project.publish_mode === "draft_only") {
    return [];
  }

  const supabase = getSupabaseAdmin();
  const createdIds: string[] = [];

  const { data: activeYoutube } = await supabase
    .from("social_accounts")
    .select("id")
    .eq("user_id", params.project.user_id)
    .eq("platform", "youtube")
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  // Honoring user's dryRun toggle: if dryRunDefault is ON, always simulate upload even if YouTube is connected.
  const resolvedDryRun = params.dryRunDefault || !activeYoutube;

  for (const item of params.copyQa.platforms) {
    const { data: existing } = await supabase
      .from("publish_jobs")
      .select("id")
      .eq("project_id", params.project.id)
      .eq("platform", item.platform)
      .maybeSingle();

    const status =
      params.project.publish_mode === "scheduled" && params.project.scheduled_for
        ? "scheduled"
        : "pending";

    if (existing) {
      await supabase
        .from("publish_jobs")
        .update({
          title: item.title,
          caption: item.caption,
          hashtags: item.hashtags,
          dry_run: resolvedDryRun,
          scheduled_for: params.project.scheduled_for,
          status,
        })
        .eq("id", existing.id);
      createdIds.push(existing.id);
    } else {
      const { data: inserted } = await supabase
        .from("publish_jobs")
        .insert({
          project_id: params.project.id,
          user_id: params.project.user_id,
          platform: item.platform,
          status,
          dry_run: resolvedDryRun,
          title: item.title,
          caption: item.caption,
          hashtags: item.hashtags,
          scheduled_for: params.project.scheduled_for,
        })
        .select("id")
        .single();
      if (inserted?.id) createdIds.push(inserted.id);
    }
  }

  return createdIds;
}

export async function processWorkerJob(job: JobRow): Promise<void> {
  const userKeys = await loadUserKeysForJob(job.user_id);
  return runWithUserKeys(userKeys, () => processWorkerJobInternal(job));
}

async function processWorkerJobInternal(job: JobRow): Promise<void> {
  const supabase = getSupabaseAdmin();

  if (job.job_type === "run_batch_ideation") {
    const batchId = job.batch_id;
    if (!batchId) throw new Error("Missing batch_id");
    await logJob(job.id, 15, "Investigando tendencias y generando ideas del lote...");

    const { data: batch } = await supabase
      .from("project_batches")
      .select("*")
      .eq("id", batchId)
      .single();
    if (!batch) throw new Error("Batch no encontrado");

    const { data: prefs } = await supabase
      .from("user_preferences")
      .select("*")
      .eq("user_id", job.user_id)
      .maybeSingle();

    const payload = job.payload as {
      templateId?: TemplateId;
      publishMode?: "review_first" | "auto_publish" | "scheduled";
      targetPlatforms?: SocialPlatform[];
      config?: Record<string, unknown>;
    };

    const ideation = await generateBatchIdeasAgent({
      prompt: batch.prompt,
      count: batch.requested_count,
      enableResearch: batch.enable_research,
      defaultTemplate: payload.templateId || prefs?.default_template || "animated_story",
      language: prefs?.default_language || "es",
    });

    await supabase
      .from("project_batches")
      .update({
        research_summary: {
          summary: ideation.researchSummary,
          sources: ideation.sources,
        },
        status: "running",
      })
      .eq("id", batchId);

    for (const idea of ideation.ideas) {
      const { data: proj } = await supabase
        .from("projects")
        .insert({
          user_id: job.user_id,
          batch_id: batchId,
          title: idea.title,
          topic: idea.topic,
          user_instruction: idea.instruction,
          template_id: payload.templateId || idea.recommendedTemplate,
          publish_mode: payload.publishMode || prefs?.default_publish_mode || "review_first",
          target_platforms: payload.targetPlatforms?.length ? payload.targetPlatforms : ["youtube"],
          config: payload.config || {},
          status: "draft",
        })
        .select("id")
        .single();

      if (proj?.id) {
        await supabase.from("jobs").insert({
          user_id: job.user_id,
          project_id: proj.id,
          batch_id: batchId,
          job_type: "run_full_pipeline",
          payload: {},
          status: "queued",
        });
      }
    }

    await supabase.from("project_batches").update({ status: "dispatched" }).eq("id", batchId);
    await logJob(job.id, 100, `Lote despachado: ${ideation.ideas.length} proyectos en cola.`);
    return;
  }

  if (job.job_type === "publish_social") {
    const publishJobId = (job.payload?.publishJobId as string) || null;
    const projectId = job.project_id;
    const query = supabase
      .from("publish_jobs")
      .select("*, projects(final_video_url, duration_seconds, config)");
    const { data: rows } = publishJobId
      ? await query.eq("id", publishJobId)
      : await query.eq("project_id", projectId!).in("status", ["pending", "scheduled"]);

    const list = (rows ?? []) as Array<{
      id: string;
      project_id: string;
      user_id: string;
      social_account_id: string | null;
      platform: SocialPlatform;
      dry_run: boolean;
      title: string | null;
      caption: string;
      hashtags: string[];
      response_payload: { privacyStatus?: "private" | "unlisted" | "public" } | null;
      projects: {
        final_video_url: string | null;
        duration_seconds?: number | null;
        config?: { aspectRatio?: string; productionMode?: string } | null;
      } | null;
    }>;

    const jobPrivacy = job.payload?.privacyStatus as "private" | "unlisted" | "public" | undefined;

    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const videoUrl = item.projects?.final_video_url;
      if (!videoUrl) throw new Error("El proyecto no tiene video renderizado para publicar.");

      const aspectRatio = item.projects?.config?.aspectRatio;
      const dur = Number(item.projects?.duration_seconds ?? 0);
      const isLongForm = aspectRatio === "16:9" || dur > 65;

      await supabase.from("publish_jobs").update({ status: "uploading" }).eq("id", item.id);
      await logJob(job.id, Math.round(((i + 0.5) / Math.max(1, list.length)) * 90), `Publicando en ${item.platform}...`);

      try {
        const res = await publishToPlatform({
          publishJobId: item.id,
          userId: item.user_id,
          platform: item.platform,
          dryRun: item.dry_run,
          privacyStatus: jobPrivacy || item.response_payload?.privacyStatus,
          isLongForm,
          videoUrl,
          title: item.title || "Short Video",
          caption: item.caption,
          hashtags: item.hashtags || [],
          socialAccountId: item.social_account_id,
        });
        await supabase
          .from("publish_jobs")
          .update({
            status: "published",
            published_at: new Date().toISOString(),
            external_post_id: res.externalPostId,
            external_post_url: res.externalPostUrl,
            response_payload: res.payload,
            error_message: null,
          })
          .eq("id", item.id);
      } catch (err) {
        await supabase
          .from("publish_jobs")
          .update({ status: "failed", error_message: (err as Error).message })
          .eq("id", item.id);
        throw err;
      }
    }

    if (projectId) {
      await supabase
        .from("projects")
        .update({ status: "published", current_stage: "publish" })
        .eq("id", projectId);
      await upsertStage({
        projectId,
        userId: job.user_id,
        stageName: "publish",
        status: "completed",
        agentName: "Social Publisher",
        output: { publishedCount: list.length },
      });
    }
    return;
  }

  if (!job.project_id) throw new Error("Missing project_id on job");

  const { data: projRow } = await supabase
    .from("projects")
    .select("*")
    .eq("id", job.project_id)
    .single();
  if (!projRow) throw new Error("Proyecto no encontrado");
  const project = projRow as ProjectRow;

  const { data: prefs } = await supabase
    .from("user_preferences")
    .select("*")
    .eq("user_id", project.user_id)
    .maybeSingle();

  const studio = StudioPreferencesSchema.parse({
    ...(prefs?.studio_settings ?? {}),
  });
  const presetMap = resolveVisualPresetMapping(studio.visualPreset);
  const resolvedTone =
    prefs?.default_tone ||
    composeToneDescription(studio.primaryTone, studio.secondaryTones);
  const rawSub = (prefs?.default_subtitle_style as Record<string, unknown> | undefined) ?? {};
  const defaultSubStyle = {
    ...rawSub,
    position: rawSub.position === "center" || !rawSub.position ? "top" : rawSub.position,
    uppercase: typeof rawSub.uppercase === "boolean" ? rawSub.uppercase : false,
    backgroundColor:
      typeof rawSub.backgroundColor === "string" &&
      rawSub.backgroundColor !== "rgba(0,0,0,0.45)"
        ? rawSub.backgroundColor
        : "rgba(4, 6, 12, 0.24)",
  };

  const projectCfg = (project.config || {}) as Record<string, unknown>;
  const projectSubOverride =
    projectCfg.subtitleStyle && typeof projectCfg.subtitleStyle === "object"
      ? (projectCfg.subtitleStyle as Record<string, unknown>)
      : {};

  const config = ProjectConfigSchema.parse({
    language: prefs?.default_language ?? "es",
    tone: resolvedTone,
    narratorInstructions: studio.narratorInstructions,
    ttsProvider: prefs?.default_tts_provider ?? "edge_tts",
    voiceId: prefs?.default_voice_id ?? "es-MX-DaliaNeural",
    voiceSpeed: studio.voiceSpeed,
    voiceStability: studio.voiceStability,
    voiceStyle: studio.voiceStyle,
    pixelIntensity: 0,
    crtEffect: false,
    aspectRatio: studio.aspectRatio,
    resolution: studio.resolution,
    targetDurationSec: studio.targetDurationSec,
    editingPace: studio.editingPace,
    animationLevel: studio.animationLevel,
    dominantStyle: presetMap.dominantStyle,
    hyperframesTheme: studio.hyperframesTheme,
    customVisualStyle: studio.customVisualStyle,
    musicEnabled: studio.musicEnabled,
    musicDb: studio.musicDb,
    sfxVolume: studio.sfxVolume,
    preferenceMode: studio.preferenceMode,
    ...projectCfg,
    subtitleStyle: {
      ...defaultSubStyle,
      ...projectSubOverride,
    },
  });

  if (job.job_type === "regenerate_stage" || job.job_type === "render_video") {
    const stageName: StageName =
      job.job_type === "render_video" ? "render" : (job.payload.stageName as StageName);
    const feedbackPrompt = (job.payload.feedbackPrompt as string) || undefined;
    const sceneId = (job.payload.sceneId as string) || undefined;
    await logJob(job.id, 20, `Regenerando etapa "${stageName}"...`);

    try {
      await upsertStage({
        projectId: project.id,
        userId: project.user_id,
        stageName,
        status: "running",
      });
      await supabase
        .from("projects")
        .update({ error_message: null })
        .eq("id", project.id);

      if (stageName === "research") {
        const out = await researcherAgent({
          topic: project.topic,
          userInstruction: project.user_instruction,
          language: config.language,
          enableResearch: true,
          referenceContext: config.referenceContext,
          feedbackPrompt,
        });
      await upsertStage({
        projectId: project.id,
        userId: project.user_id,
        stageName: "research",
        status: "completed",
        agentName: "Researcher & Hook Strategist",
        output: out as unknown as Record<string, unknown>,
        incrementVersion: true,
      });
    } else if (stageName === "script") {
      const research = await getStageOutput<ResearchStageOutput>(project.id, "research");
      const prev = await getStageOutput<ScriptStageOutput>(project.id, "script");
      const out = await scriptwriterAgent({
        topic: project.topic,
        userInstruction: project.user_instruction,
        research,
        config,
        feedbackPrompt,
        previousScript: prev,
      });
      await upsertStage({
        projectId: project.id,
        userId: project.user_id,
        stageName: "script",
        status: "completed",
        agentName: "Scriptwriter Agent",
        output: out as unknown as Record<string, unknown>,
        incrementVersion: true,
      });
      await supabase.from("projects").update({ title: out.title }).eq("id", project.id);
    } else if (stageName === "scenes") {
      const script = await getStageOutput<ScriptStageOutput>(project.id, "script");
      if (!script) throw new Error("Necesitas generar el guion primero");
      const voice = await getStageOutput<VoiceSubtitlesStageOutput>(project.id, "voice_subtitles");
      const existingPlan = sceneId ? await getStageOutput<ScenesStageOutput>(project.id, "scenes") : null;
      const out =
        sceneId && existingPlan
          ? await regenerateSingleSceneAgent({
              templateId: project.template_id,
              script,
              config,
              existingPlan,
              sceneId,
              feedbackPrompt,
            })
          : await scenePlannerAgent({
              templateId: project.template_id,
              script,
              config,
              voice,
              feedbackPrompt,
            });
      await upsertStage({
        projectId: project.id,
        userId: project.user_id,
        stageName: "scenes",
        status: "completed",
        agentName: "Visual & Scene Planner",
        output: out as unknown as Record<string, unknown>,
        incrementVersion: true,
      });
      await supabase
        .from("project_stages")
        .update({ user_edits: null })
        .eq("project_id", project.id)
        .eq("stage_name", "scenes");
    } else if (stageName === "assets") {
      const scenesPlan = await getStageOutput<ScenesStageOutput>(project.id, "scenes");
      if (!scenesPlan) throw new Error("Necesitas planificar escenas primero");
      const script = await getStageOutput<ScriptStageOutput>(project.id, "script");
      const assetResult = await assetDirectorAgent({
        userId: project.user_id,
        projectId: project.id,
        scenesPlan,
        config,
        script: script ?? undefined,
        enableSvgFallback: true,
      });
      const { updatedScenesPlan, ...assetsOnly } = assetResult;
      if (updatedScenesPlan) {
        await upsertStage({
          projectId: project.id,
          userId: project.user_id,
          stageName: "scenes",
          status: "completed",
          agentName: "Visual & Scene Planner",
          output: updatedScenesPlan as unknown as Record<string, unknown>,
        });
      }
      await upsertStage({
        projectId: project.id,
        userId: project.user_id,
        stageName: "assets",
        status: "completed",
        agentName: "Asset Director",
        output: assetsOnly as unknown as Record<string, unknown>,
        incrementVersion: true,
      });
    } else if (stageName === "voice_subtitles") {
      const script = await getStageOutput<ScriptStageOutput>(project.id, "script");
      if (!script) throw new Error("Necesitas el guion primero");
      const out = await runVoiceStage({ project, config, script });
      await upsertStage({
        projectId: project.id,
        userId: project.user_id,
        stageName: "voice_subtitles",
        status: "completed",
        agentName: "Voice & Alignment Engine",
        output: out as unknown as Record<string, unknown>,
        incrementVersion: true,
      });
    } else if (stageName === "copy_qa") {
      const script = await getStageOutput<ScriptStageOutput>(project.id, "script");
      const voice = await getStageOutput<VoiceSubtitlesStageOutput>(project.id, "voice_subtitles");
      if (!script) throw new Error("Necesitas el guion primero");
      const out = await copywriterQaAgent({
        script,
        targetPlatforms: project.target_platforms,
        durationSec: voice?.audioDurationSec ?? script.estimatedDurationSec,
        language: config.language,
        aspectRatio: config.aspectRatio,
        preferredHashtags: config.hashtags,
        feedbackPrompt,
      });
      await upsertStage({
        projectId: project.id,
        userId: project.user_id,
        stageName: "copy_qa",
        status: "completed",
        agentName: "Social Copywriter & QA",
        output: out as unknown as Record<string, unknown>,
        incrementVersion: true,
      });
      await syncPublishJobs({
        project,
        copyQa: out,
        dryRunDefault: prefs?.dry_run_publish ?? true,
      });
    } else if (stageName === "render") {
      const scenesPlan = await getStageOutput<ScenesStageOutput>(project.id, "scenes");
      const assets = await getStageOutput<AssetsStageOutput>(project.id, "assets");
      const voice = await getStageOutput<VoiceSubtitlesStageOutput>(project.id, "voice_subtitles");
      if (!scenesPlan || !assets || !voice) {
        throw new Error("Faltan etapas previas (escenas, assets o voz) para renderizar.");
      }
      const rawProps = buildRemotionProps({
        title: project.title,
        templateId: project.template_id,
        config,
        scenesPlan,
        assets,
        voice,
      });
      const props =
        project.template_id === "hyperframes_motion"
          ? await enrichPropsForHyperframes({
              props: rawProps,
              config,
              scriptText: rawProps.scenes.map((s) => s.spokenText || s.overlayText || "").join(" "),
            })
          : rawProps;
      const rendered = await runRenderStage({
        project,
        props,
        config,
        musicDb: config.musicDb,
        jobId: job.id,
      });
      await upsertStage({
        projectId: project.id,
        userId: project.user_id,
        stageName: "render",
        status: "completed",
        agentName:
          project.template_id === "hyperframes_motion"
            ? "HyperFrames GSAP & FFmpeg Renderer"
            : "Remotion & FFmpeg Renderer",
        output: rendered,
        incrementVersion: true,
      });
      await supabase
        .from("projects")
        .update({
          remotion_props: props,
          final_video_url: rendered.finalVideoUrl,
          final_video_path: rendered.finalVideoPath,
          thumbnail_url: rendered.thumbnailUrl,
          duration_seconds: voice.audioDurationSec,
          status: "awaiting_approval",
        })
        .eq("id", project.id);
    }

      for (const downstream of getDownstreamStages(stageName)) {
        await supabase
          .from("project_stages")
          .update({ status: "needs_review" })
          .eq("project_id", project.id)
          .eq("stage_name", downstream);
      }
      return;
    } catch (err) {
      await upsertStage({
        projectId: project.id,
        userId: project.user_id,
        stageName,
        status: "failed",
        errorMessage: (err as Error).message,
      });
      await supabase
        .from("projects")
        .update({ status: "failed", error_message: (err as Error).message })
        .eq("id", project.id);
      throw err;
    }
  }

  const stageCache = new Map<StageName, { status: string; output: unknown }>();
  const getStageFromCache = async <T>(stage: StageName): Promise<T | null> => {
    if (!stageCache.has(stage)) {
      const cached = await getStageOutput<unknown>(project.id, stage);
      stageCache.set(stage, cached ? { status: "completed", output: cached } : { status: "missing", output: null });
    }
    const entry = stageCache.get(stage)!;
    return entry.status === "completed" ? (entry.output as T) : null;
  };
  const userFeedback =
    (job.payload?.feedbackPrompt as string | undefined) ||
    (typeof config.referenceContext === "string" && config.referenceContext.trim() ? config.referenceContext : undefined) ||
    project.user_instruction ||
    undefined;
  // Custom uploaded-media / long-form YouTube pipeline branch
  if (config.productionMode === "custom_media") {
    return runCustomMediaPipeline({
      project,
      config,
      job,
      dryRunDefault: prefs?.dry_run_publish ?? true,
      buildProps: buildRemotionProps,
      runRender: runRenderStage,
      syncPublish: syncPublishJobs,
    });
  }

  // Full end-to-end production pipeline
  try {
    await throwIfJobCancelled(job.id);
    await supabase
      .from("projects")
      .update({ error_message: null })
      .eq("id", project.id);

    let researchOut: ResearchStageOutput | null = null;
    const cachedResearch = config.enableResearch && !userFeedback
      ? await getStageFromCache<ResearchStageOutput>("research")
      : null;
    if (config.enableResearch) {
      if (cachedResearch) {
        researchOut = cachedResearch;
        await logJob(job.id, 10, "Reutilizando investigacion previa (cache de etapa)...");
      } else {
        await supabase
          .from("projects")
          .update({ status: "researching", current_stage: "research", error_message: null })
          .eq("id", project.id);
        await upsertStage({
          projectId: project.id,
          userId: project.user_id,
          stageName: "research",
          status: "running",
          agentName: "Researcher & Hook Strategist",
        });
        await logJob(job.id, 10, "Agente 1 investigando tema y hooks...");
        researchOut = await researcherAgent({
          topic: project.topic,
          userInstruction: [project.user_instruction, userFeedback].filter(Boolean).join("\n\n"),
          language: config.language,
          enableResearch: true,
          referenceContext: config.referenceContext,
        });
        await upsertStage({
          projectId: project.id,
          userId: project.user_id,
          stageName: "research",
          status: "completed",
          agentName: "Researcher & Hook Strategist",
          output: researchOut as unknown as Record<string, unknown>,
        });
      }
    }

    await throwIfJobCancelled(job.id);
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
    await logJob(job.id, 22, "Agente 2 redactando guion viral...");
    const cachedScript = !userFeedback ? await getStageFromCache<ScriptStageOutput>("script") : null;
    const scriptOut = cachedScript ?? (await scriptwriterAgent({
      topic: project.topic,
      userInstruction: [project.user_instruction, userFeedback].filter(Boolean).join("\n\n"),
      research: researchOut,
      config,
    }));
    if (cachedScript) {
      await logJob(job.id, 22, "Reutilizando guion previo (cache de etapa)...");
    }
    await throwIfJobCancelled(job.id);
    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "script",
      status: "completed",
      agentName: "Scriptwriter Agent",
      output: scriptOut as unknown as Record<string, unknown>,
    });
    await supabase.from("projects").update({ title: scriptOut.title }).eq("id", project.id);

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
      agentName: "Voice & Alignment Engine",
    });
    await logJob(job.id, 32, "Agente de Voz generando locución TTS y tiempos por palabra...");
    const cachedVoice = !userFeedback ? await getStageFromCache<VoiceSubtitlesStageOutput>("voice_subtitles") : null;
    const voiceOut = cachedVoice ?? (await runVoiceStage({ project, config, script: scriptOut }));
    if (cachedVoice) {
      await logJob(job.id, 32, "Reutilizando voz y subtitulos previos (cache de etapa)...");
    }

    await throwIfJobCancelled(job.id);
    await supabase
      .from("projects")
      .update({ status: "planning_scenes", current_stage: "scenes" })
      .eq("id", project.id);
    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "scenes",
      status: "running",
      agentName: "Visual & Scene Planner",
    });
    await logJob(job.id, 44, "Agente 3 planificando escenas visuales sincronizadas a la voz...");
    const cachedScenes = !userFeedback ? await getStageFromCache<ScenesStageOutput>("scenes") : null;
    let scenesOut = cachedScenes ?? (await scenePlannerAgent({
      templateId: project.template_id,
      script: scriptOut,
      config,
      voice: voiceOut,
      feedbackPrompt: userFeedback,
      deferSvgArt: true,
    }));
    if (cachedScenes) {
      await logJob(job.id, 44, "Reutilizando plan de escenas previo (cache de etapa)...");
    }
    await throwIfJobCancelled(job.id);
    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "scenes",
      status: "completed",
      agentName: "Visual & Scene Planner",
      output: scenesOut as unknown as Record<string, unknown>,
    });

    await throwIfJobCancelled(job.id);
    await supabase
      .from("projects")
      .update({ status: "resolving_assets", current_stage: "assets" })
      .eq("id", project.id);
    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "assets",
      status: "running",
      agentName: "Asset Director",
    });
    await logJob(job.id, 56, "Agente 4 generando ilustraciones estilizadas, arte editorial y audio...");
    const assetResult = await assetDirectorAgent({
      userId: project.user_id,
      projectId: project.id,
      scenesPlan: scenesOut,
      config,
      script: scriptOut,
      enableSvgFallback: true,
    });
    const { updatedScenesPlan, ...assetsOut } = assetResult;
    if (updatedScenesPlan) {
      scenesOut = updatedScenesPlan;
      await upsertStage({
        projectId: project.id,
        userId: project.user_id,
        stageName: "scenes",
        status: "completed",
        agentName: "Visual & Scene Planner",
        output: scenesOut as unknown as Record<string, unknown>,
      });
    }
    await throwIfJobCancelled(job.id);
    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "assets",
      status: "completed",
      agentName: "Asset Director",
      output: assetsOut as unknown as Record<string, unknown>,
    });

    await throwIfJobCancelled(job.id);
    const rawRemotionProps = buildRemotionProps({
      title: scriptOut.title,
      templateId: project.template_id,
      config,
      scenesPlan: scenesOut,
      assets: assetsOut,
      voice: voiceOut,
    });
    const remotionProps =
      project.template_id === "hyperframes_motion"
        ? await enrichPropsForHyperframes({
            props: rawRemotionProps,
            config,
            scriptText: scriptOut.fullNarration,
          })
        : rawRemotionProps;
    await supabase
      .from("projects")
      .update({
        remotion_props: remotionProps,
        duration_seconds: voiceOut.audioDurationSec,
        status: "rendering",
        current_stage: "render",
      })
      .eq("id", project.id);
    const renderAgentLabel =
      project.template_id === "hyperframes_motion"
        ? "HyperFrames GSAP & FFmpeg Renderer"
        : "Remotion & FFmpeg Renderer";
    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "render",
      status: "running",
      agentName: renderAgentLabel,
    });
    await logJob(
      job.id,
      65,
      `Renderizando MP4 ${config.aspectRatio} (${remotionProps.width}x${remotionProps.height}) con ${
        project.template_id === "hyperframes_motion" ? "HyperFrames GSAP" : "Remotion"
      } + FFmpeg...`,
    );
    const renderOut = await runRenderStage({
      project,
      props: remotionProps,
      config,
      musicDb: config.musicDb,
      jobId: job.id,
    });
    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "render",
      status: "completed",
      agentName: renderAgentLabel,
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
    await logJob(job.id, 90, "Agente 5 redactando copy SEO y validando QA...");
    const copyOut = await copywriterQaAgent({
      script: scriptOut,
      targetPlatforms: project.target_platforms,
      durationSec: voiceOut.audioDurationSec,
      language: config.language,
      aspectRatio: config.aspectRatio,
      preferredHashtags: config.hashtags,
      mediaQaWarnings: renderOut.mediaQa.warnings,
    });
    await upsertStage({
      projectId: project.id,
      userId: project.user_id,
      stageName: "copy_qa",
      status: "completed",
      agentName: "Social Copywriter & QA",
      output: copyOut as unknown as Record<string, unknown>,
    });

    await syncPublishJobs({
      project,
      copyQa: copyOut,
      dryRunDefault: prefs?.dry_run_publish ?? true,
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
    if (err instanceof JobCancelledError) {
      throw err;
    }
    await supabase
      .from("projects")
      .update({ status: "failed", error_message: (err as Error).message })
      .eq("id", project.id);
    throw err;
  }
}
