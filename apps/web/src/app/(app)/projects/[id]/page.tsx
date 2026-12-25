"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { isRealExternalPostUrl } from "@/lib/publishUrls";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  Film,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import {
  STAGE_DEFINITIONS,
  STAGE_ORDER,
  formatDurationLabel,
  type RemotionVideoProps,
  type ScenesStageOutput,
  type StageName,
} from "@video-gen/shared";
import { StoryboardPanel } from "@/components/StoryboardPanel";
import { getClientCache, setClientCache } from "@/lib/desktopClientCache";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const LazyHyperframesPreview = dynamic(
  () => import("@/components/HyperframesPreview").then((m) => m.HyperframesPreview),
  {
    ssr: false,
    loading: () => (
      <div className="flex aspect-[9/16] w-full items-center justify-center rounded-2xl border border-gray-200 bg-zinc-950 text-xs text-gray-300">
        Cargando HyperFrames GSAP...
      </div>
    ),
  },
);

interface ProjectDetail {
  id: string;
  title: string;
  topic: string;
  user_instruction: string;
  template_id: string;
  status: string;
  current_stage: string;
  publish_mode: string;
  final_video_url: string | null;
  duration_seconds: number | null;
  config?: { productionMode?: string } | null;
  remotion_props: RemotionVideoProps | null;
  error_message: string | null;
}

interface StageRow {
  id: string;
  stage_name: StageName;
  version: number;
  status: string;
  output: Record<string, unknown>;
  user_edits?: Record<string, unknown> | null;
}

interface JobRow {
  id: string;
  job_type: string;
  status: string;
  progress: number;
  progress_message: string | null;
}

interface PublishJobRow {
  id: string;
  platform: "youtube";
  status: string;
  dry_run: boolean;
  title: string | null;
  caption: string;
  hashtags: string[];
  scheduled_for: string | null;
  external_post_url: string | null;
  error_message: string | null;
}

const OTHER_STAGES: StageName[] = [
  "research",
  "scenes",
  "assets",
  "voice_subtitles",
  "render",
  "copy_qa",
];

const PUBLISH_STATUS_LABEL: Record<string, string> = {
  pending: "Listo para subir",
  scheduled: "Programado",
  uploading: "Subiendo",
  published: "Publicado",
  failed: "Error",
};

export default function ProjectDetailPage() {
  const params = useParams<{ id: string }>();
  const projectId = params.id;

  const cachedDetail = getClientCache<{
    project: ProjectDetail;
    stages: StageRow[];
    publishJobs: PublishJobRow[];
    jobs: JobRow[];
  }>(`project:${projectId}`);
  const cachedStudioList = getClientCache<{
    projects: Array<{
      id: string;
      title: string;
      topic: string;
      template_id: string;
      status: string;
      current_stage: string;
      publish_mode: string;
      final_video_url: string | null;
      duration_seconds: number | null;
      error_message: string | null;
    }>;
  }>("studio:projects");
  const optimisticFromList = cachedStudioList?.projects?.find((p) => p.id === projectId);

  const [project, setProject] = useState<ProjectDetail | null>(
    () =>
      cachedDetail?.project ??
      (optimisticFromList
        ? {
            ...optimisticFromList,
            user_instruction: "",
            remotion_props: null,
          }
        : null),
  );
  const [stages, setStages] = useState<StageRow[]>(() => cachedDetail?.stages ?? []);
  const [jobs, setJobs] = useState<JobRow[]>(() => cachedDetail?.jobs ?? []);
  const [publishJobs, setPublishJobs] = useState<PublishJobRow[]>(
    () => cachedDetail?.publishJobs ?? [],
  );
  const [privacyStatus, setPrivacyStatus] = useState<"private" | "unlisted" | "public">("private");
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduledFor, setScheduledFor] = useState("");
  const [newTag, setNewTag] = useState("");
  const [scriptFeedback, setScriptFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [livePreview, setLivePreview] = useState<{ label: string; props: RemotionVideoProps } | null>(
    null,
  );
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadProject = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}`);
    if (!res.ok) return;
    const json = (await res.json()) as {
      project: ProjectDetail;
      stages: StageRow[];
      publishJobs: PublishJobRow[];
      jobs: JobRow[];
    };
    setProject(json.project);
    setStages(json.stages);
    setPublishJobs(json.publishJobs);
    setJobs(json.jobs);
    setClientCache(`project:${projectId}`, json);
  }, [projectId]);

  useEffect(() => {
    void loadProject();
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel(`project-${projectId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "projects", filter: `id=eq.${projectId}` },
        () => void loadProject(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "jobs", filter: `project_id=eq.${projectId}` },
        () => void loadProject(),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "publish_jobs",
          filter: `project_id=eq.${projectId}`,
        },
        () => void loadProject(),
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [projectId, loadProject]);

  const stageMap = useMemo(() => {
    const map = new Map<StageName, StageRow>();
    for (const s of stages) map.set(s.stage_name, s);
    return map;
  }, [stages]);

  const scriptStage = stageMap.get("script");
  const scriptNarration =
    typeof scriptStage?.output?.fullNarration === "string"
      ? scriptStage.output.fullNarration
      : null;

  const scenesStage = stageMap.get("scenes");
  const scenesPlan = useMemo(() => {
    if (!scenesStage) return null;
    const base = (scenesStage.output || {}) as Record<string, unknown>;
    const edits = (scenesStage.user_edits || null) as Record<string, unknown> | null;
    const merged = edits ? { ...base, ...edits } : base;
    return Array.isArray(merged.scenes) ? (merged as ScenesStageOutput) : null;
  }, [scenesStage]);

  const renderStage = stageMap.get("render");
  const renderQa = (renderStage?.output?.mediaQa as {
    resolution?: string | null;
    motion?: { meanFrameDiff: number; nearFrozenPct: number };
    warnings?: string[];
  }) || null;

  async function handlePublishNow(pj: PublishJobRow) {
    if (scheduleEnabled && !scheduledFor) {
      setToast({ type: "err", text: "Selecciona fecha y hora para programar la subida." });
      return;
    }
    setBusy(true);
    setToast(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          publishJobId: pj.id,
          dryRun: pj.dry_run,
          privacyStatus,
          scheduledFor:
            scheduleEnabled && scheduledFor ? new Date(scheduledFor).toISOString() : null,
          title: pj.title,
          caption: pj.caption,
          hashtags: pj.hashtags,
        }),
      });
      if (!res.ok) throw new Error("No se pudo iniciar la subida a YouTube");
      setToast({
        type: "ok",
        text: scheduleEnabled
          ? "Publicación programada en YouTube."
          : "Subiendo tu Short a YouTube...",
      });
      await loadProject();
    } catch (err) {
      setToast({ type: "err", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function handleRegenerate(stageName: StageName, feedback?: string) {
    setBusy(true);
    setToast(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/stages/${stageName}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          feedbackPrompt: feedback?.trim() || undefined,
        }),
      });
      if (!res.ok) throw new Error("No se pudo encolar la regeneración");
      setToast({
        type: "ok",
        text: `Regenerando ${STAGE_DEFINITIONS[stageName].label}...`,
      });
      if (stageName === "script") setScriptFeedback("");
      await loadProject();
    } catch (err) {
      setToast({ type: "err", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function addHashtag(pjId: string) {
    const raw = newTag.trim().replace(/\s+/g, "");
    if (!raw) return;
    const formatted = raw.startsWith("#") ? raw : `#${raw}`;
    setPublishJobs((prev) =>
      prev.map((x) =>
        x.id === pjId && !x.hashtags.includes(formatted)
          ? { ...x, hashtags: [...x.hashtags, formatted] }
          : x,
      ),
    );
    setNewTag("");
  }

  function removeHashtag(pjId: string, tag: string) {
    setPublishJobs((prev) =>
      prev.map((x) =>
        x.id === pjId ? { ...x, hashtags: x.hashtags.filter((t) => t !== tag) } : x,
      ),
    );
  }

  if (!project) {
    return (
      <main className="w-full max-w-[1400px] px-4 py-6 sm:px-7">
        <div className="h-4 w-32 animate-pulse rounded bg-gray-200" />
        <div className="mt-4 h-8 w-80 animate-pulse rounded-lg bg-gray-200" />
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <div className="mx-auto aspect-[9/16] max-w-[290px] animate-pulse rounded-2xl bg-white shadow-sm" />
          </div>
          <div className="space-y-4 lg:col-span-8">
            <div className="h-48 animate-pulse rounded-2xl bg-white shadow-sm" />
            <div className="h-48 animate-pulse rounded-2xl bg-white shadow-sm" />
          </div>
        </div>
      </main>
    );
  }

  const latestJob = jobs[0];
  const isWorking =
    latestJob?.status === "running" ||
    latestJob?.status === "queued" ||
    !["awaiting_approval", "approved", "published", "failed", "cancelled"].includes(project.status);
  const ytJob = publishJobs[0];
  const stageIdx = Math.max(0, STAGE_ORDER.indexOf(project.current_stage as StageName));
  const stageDef = STAGE_DEFINITIONS[project.current_stage as StageName];
  const pct = Math.max(5, Math.min(100, latestJob?.progress ?? 10));

  return (
    <div className="pb-12">
      <main className="w-full max-w-[1400px] px-4 py-5 sm:px-7 sm:py-6">
        {/* Cabecera */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/studio"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 transition hover:text-gray-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al Studio
          </Link>

          <button
            type="button"
            onClick={() => void loadProject()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Actualizar
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-baseline justify-between gap-3 sm:gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="break-words font-display text-2xl font-bold tracking-tight text-gray-900 sm:text-3xl">
              {project.title}
            </h1>
            <p className="mt-1 max-w-2xl break-words text-sm text-gray-600">{project.topic}</p>
          </div>

          {project.duration_seconds && (
            <span className="font-mono text-xs font-semibold text-gray-600">
              {formatDurationLabel(project.duration_seconds)}
            </span>
          )}
        </div>

        {/* Barra única de progreso cuando está produciendo */}
        {isWorking && (
          <div className="mt-5 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-2 font-semibold text-gray-900">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                Paso {stageIdx + 1} de {STAGE_ORDER.length}:{" "}
                {stageDef?.label || project.current_stage}
                {latestJob?.progress_message && (
                  <span className="font-normal text-gray-500">
                    — {latestJob.progress_message}
                  </span>
                )}
              </span>
              <span className="font-mono font-bold text-gray-900">{pct}%</span>
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
              <div
                className="h-full rounded-full bg-blue-600 transition-all duration-500"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}

        {project.error_message && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <div>
              <p className="font-semibold">Error en producción</p>
              <p className="mt-0.5">{project.error_message}</p>
            </div>
          </div>
        )}

        {toast && (
          <div
            role="status"
            className={`mt-5 flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
              toast.type === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Cerrar mensaje"
              className="rounded p-1 opacity-75 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Video o Preview en vivo a la izquierda | YouTube + Guion + Storyboard a la derecha */}
        <div className="mt-6 grid gap-6 sm:mt-7 sm:gap-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-4">
            <div className="mx-auto w-full lg:sticky lg:top-6">
              {livePreview && project.config?.productionMode !== "custom_media" ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-900">
                    <span className="truncate">Preview: {livePreview.label}</span>
                    <button
                      type="button"
                      onClick={() => setLivePreview(null)}
                      className="shrink-0 text-blue-700 hover:text-blue-950"
                    >
                      Volver al MP4
                    </button>
                  </div>
                  <LazyHyperframesPreview props={livePreview.props} />
                </div>
              ) : project.final_video_url ? (
                <>
                  <video
                    src={project.final_video_url}
                    controls
                    className={`w-full rounded-2xl bg-zinc-950 shadow-lg ${
                      (project.remotion_props?.width ?? 1080) > (project.remotion_props?.height ?? 1920)
                        ? "aspect-video"
                        : (project.remotion_props?.width ?? 1080) === (project.remotion_props?.height ?? 1920)
                          ? "mx-auto max-w-[340px] aspect-square"
                          : "mx-auto max-w-[290px] aspect-[9/16]"
                    }`}
                  />
                  <a
                    href={project.final_video_url}
                    download
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white py-2.5 text-xs font-semibold text-gray-800 shadow-sm transition hover:bg-gray-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Descargar MP4
                  </a>
                </>
              ) : (
                <div
                  className={`flex w-full flex-col items-center justify-center rounded-2xl border border-gray-200 bg-white p-6 text-center shadow-sm ${
                    (project.remotion_props?.width ?? 1080) > (project.remotion_props?.height ?? 1920)
                      ? "aspect-video"
                      : "mx-auto max-w-[290px] aspect-[9/16]"
                  }`}
                >
                  {isWorking ? (
                    <>
                      <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                      <p className="mt-3 text-sm font-semibold text-gray-900">
                        Generando el video
                      </p>
                      <p className="mt-1 text-xs text-gray-500">
                        Aparecerá aquí al terminar el renderizado.
                      </p>
                    </>
                  ) : (
                    <>
                      <Film className="h-6 w-6 text-gray-500" />
                      <p className="mt-2 text-xs text-gray-500">Sin video renderizado todavía.</p>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="min-w-0 space-y-5 sm:space-y-6 lg:col-span-8">
            {/* Tarjeta 1: Publicar en YouTube */}
            {project.final_video_url && (
              <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6">
                <div className="flex items-center justify-between gap-2 border-b border-gray-100 pb-3">
                  <h2 className="font-display text-base font-bold text-gray-900">
                    Publicar en YouTube
                  </h2>
                  {ytJob && (
                    <span className="text-xs font-semibold text-gray-600">
                      {PUBLISH_STATUS_LABEL[ytJob.status] || ytJob.status}
                    </span>
                  )}
                </div>

                {ytJob ? (
                  isRealExternalPostUrl(ytJob.external_post_url, ytJob.dry_run) ? (
                    <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                      <p className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        Video publicado en YouTube
                      </p>
                      <a
                        href={ytJob.external_post_url}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-900 underline"
                      >
                        Abrir en YouTube Shorts <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  ) : (
                    <div className="mt-4 space-y-4">
                      {ytJob.dry_run && ytJob.external_post_url && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                          Simulación completada (Dry-Run): este video no se subió a YouTube. Conecta tu canal en Social y desmarca Dry-Run abajo para publicarlo de verdad.
                        </div>
                      )}
                      <div>
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="yt-title"
                            className="block text-xs font-semibold text-gray-800"
                          >
                            Título
                          </label>
                          <span className="font-mono text-[11px] text-gray-500">
                            {(ytJob.title || "").length}/100
                          </span>
                        </div>
                        <input
                          id="yt-title"
                          type="text"
                          maxLength={100}
                          value={ytJob.title || ""}
                          onChange={(e) =>
                            setPublishJobs((prev) =>
                              prev.map((x) =>
                                x.id === ytJob.id ? { ...x, title: e.target.value } : x,
                              ),
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="yt-caption"
                          className="block text-xs font-semibold text-gray-800"
                        >
                          Descripción
                        </label>
                        <textarea
                          id="yt-caption"
                          rows={3}
                          value={ytJob.caption}
                          onChange={(e) =>
                            setPublishJobs((prev) =>
                              prev.map((x) =>
                                x.id === ytJob.id ? { ...x, caption: e.target.value } : x,
                              ),
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs leading-relaxed text-gray-800 focus:border-blue-600"
                        />
                      </div>

                      <div>
                        <span className="block text-xs font-semibold text-gray-800">Hashtags</span>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {ytJob.hashtags.map((tag) => (
                            <span
                              key={tag}
                              className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5 font-mono text-[11px] text-gray-800"
                            >
                              {tag}
                              <button
                                type="button"
                                onClick={() => removeHashtag(ytJob.id, tag)}
                                aria-label={`Quitar ${tag}`}
                                className="text-gray-400 hover:text-gray-900"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                        <div className="mt-2 flex gap-2">
                          <input
                            type="text"
                            value={newTag}
                            onChange={(e) => setNewTag(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addHashtag(ytJob.id);
                              }
                            }}
                            placeholder="Añadir hashtag"
                            className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-900 placeholder-gray-400 focus:border-blue-600"
                          />
                          <button
                            type="button"
                            onClick={() => addHashtag(ytJob.id)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-50"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Añadir
                          </button>
                        </div>
                      </div>

                      {ytJob.error_message && (
                        <p className="text-xs font-medium text-rose-600">{ytJob.error_message}</p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4">
                        <div className="flex flex-wrap items-center gap-3">
                          <select
                            aria-label="Visibilidad en YouTube"
                            value={privacyStatus}
                            onChange={(e) =>
                              setPrivacyStatus(
                                e.target.value as "private" | "unlisted" | "public",
                              )
                            }
                            className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-900 focus:border-blue-600"
                          >
                            <option value="private">Privado</option>
                            <option value="unlisted">Oculto</option>
                            <option value="public">Público</option>
                          </select>

                          <button
                            type="button"
                            onClick={() => setScheduleEnabled((v) => !v)}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                              scheduleEnabled
                                ? "border-blue-300 bg-blue-50 text-blue-700"
                                : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                            }`}
                          >
                            <Calendar className="h-3.5 w-3.5" />
                            Programar
                          </button>

                          {scheduleEnabled && (
                            <input
                              type="datetime-local"
                              value={scheduledFor}
                              onChange={(e) => setScheduledFor(e.target.value)}
                              aria-label="Fecha y hora programada"
                              className="w-full max-w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900 focus:border-blue-600 sm:w-auto"
                            />
                          )}

                          <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-gray-700">
                            <input
                              type="checkbox"
                              checked={ytJob.dry_run}
                              onChange={(e) =>
                                setPublishJobs((prev) =>
                                  prev.map((x) =>
                                    x.id === ytJob.id ? { ...x, dry_run: e.target.checked } : x,
                                  ),
                                )
                              }
                              className="accent-zinc-900"
                            />
                            Simular (Dry-Run)
                          </label>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handlePublishNow(ytJob)}
                          disabled={busy}
                          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-50 sm:w-auto"
                        >
                          {busy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Send className="h-3.5 w-3.5" />
                          )}
                          {scheduleEnabled ? "Programar subida" : "Subir a YouTube"}
                        </button>
                      </div>
                    </div>
                  )
                ) : (
                  <p className="mt-4 text-sm text-gray-600">
                    Video listo.{" "}
                    <button
                      type="button"
                      onClick={() => void handleRegenerate("copy_qa")}
                      className="font-semibold text-blue-600 underline"
                    >
                      Generar título y descripción para YouTube
                    </button>
                  </p>
                )}
              </section>
            )}

            {/* Tarjeta 2: Guion narrado (directo, sin pestañas redundantes) */}
            <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6">
              <div className="flex items-center justify-between gap-2 border-b border-gray-100 pb-3">
                <h2 className="font-display text-base font-bold text-gray-900">Guion narrado</h2>
                {scriptStage && (
                  <span className="font-mono text-xs text-gray-500">v{scriptStage.version}</span>
                )}
              </div>

              {scriptNarration ? (
                <p className="mt-4 max-h-60 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-gray-800">
                  {scriptNarration}
                </p>
              ) : (
                <p className="mt-4 text-sm text-gray-500">
                  El guion aparecerá aquí en cuanto la IA termine de redactarlo.
                </p>
              )}

              <div className="mt-4 flex flex-col gap-2 border-t border-gray-100 pt-4 sm:flex-row">
                <input
                  type="text"
                  value={scriptFeedback}
                  onChange={(e) => setScriptFeedback(e.target.value)}
                  placeholder="Pedir un cambio al guion (ej. haz el inicio más directo)"
                  className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900 placeholder-gray-400 focus:border-blue-600"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRegenerate("script", scriptFeedback)}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Regenerar guion
                </button>
              </div>
            </section>

            {/* Tarjeta 3: Storyboard interactivo o resumen Video Personalizado */}
            {project.config?.productionMode === "custom_media" ? (
              <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-gray-900">
                    Composición directa con FFmpeg
                  </h2>
                  <span className="rounded-full bg-zinc-900 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                    Video personalizado
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-gray-600">
                  Este proyecto ensambla directamente tus imágenes y clips cargados mediante FFmpeg con subtítulos y audio sincronizados, sin escenas SVG.
                </p>
              </section>
            ) : (
              <StoryboardPanel
                projectId={project.id}
                projectTitle={project.title}
                templateId={project.template_id}
                baseProps={project.remotion_props}
                scenesPlan={scenesPlan}
                renderQa={renderQa}
                busy={busy || isWorking}
                onRefresh={loadProject}
                onNotify={setToast}
                onPreviewChange={setLivePreview}
              />
            )}

            {/* Enlace discreto para regenerar otras etapas técnicas */}
            <details className="px-1 text-xs text-gray-600">
              <summary className="inline-flex cursor-pointer list-none items-center gap-1 font-medium hover:text-gray-900">
                <ChevronDown className="h-3.5 w-3.5" />
                Regenerar otra etapa (investigación, escenas, voz, render o copy)
              </summary>
              <div className="mt-3 flex flex-wrap gap-2">
                {OTHER_STAGES.map((st) => {
                  const row = stageMap.get(st);
                  return (
                    <button
                      key={st}
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRegenerate(st)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {STAGE_DEFINITIONS[st].label}
                      {row ? ` (v${row.version})` : ""}
                    </button>
                  );
                })}
              </div>
            </details>
          </div>
        </div>
      </main>
    </div>
  );
}
