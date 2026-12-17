"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  Film,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import {
  STAGE_DEFINITIONS,
  STAGE_ORDER,
  formatDurationLabel,
  type StageName,
} from "@video-gen/shared";
import { Navbar } from "@/components/Navbar";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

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
  error_message: string | null;
}

interface StageRow {
  id: string;
  stage_name: StageName;
  version: number;
  status: string;
  output: Record<string, unknown>;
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

const INSPECTABLE_STAGES: StageName[] = [
  "research",
  "script",
  "scenes",
  "assets",
  "voice_subtitles",
  "copy_qa",
];

const STAGE_STATUS_BADGE: Record<string, string> = {
  completed: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  running: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  needs_review: "border-amber-400/40 bg-amber-400/15 text-amber-300",
  failed: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  pending: "border-slate-700 bg-slate-800 text-slate-400",
};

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

  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [stages, setStages] = useState<StageRow[]>([]);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [publishJobs, setPublishJobs] = useState<PublishJobRow[]>([]);
  const [privacyStatus, setPrivacyStatus] = useState<"private" | "unlisted" | "public">("private");
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduledFor, setScheduledFor] = useState("");
  const [newTag, setNewTag] = useState("");
  const [activeStageTab, setActiveStageTab] = useState<StageName>("script");
  const [feedbackPrompt, setFeedbackPrompt] = useState("");
  const [busy, setBusy] = useState(false);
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
  }, [projectId]);

  useEffect(() => {
    loadProject();
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel(`project-${projectId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "projects", filter: `id=eq.${projectId}` },
        () => loadProject(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "jobs", filter: `project_id=eq.${projectId}` },
        () => loadProject(),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "publish_jobs",
          filter: `project_id=eq.${projectId}`,
        },
        () => loadProject(),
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

  async function handleRegenerate(stageName: StageName, customFeedback?: string) {
    setBusy(true);
    setToast(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/stages/${stageName}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          feedbackPrompt: customFeedback?.trim() || undefined,
        }),
      });
      if (!res.ok) throw new Error("No se pudo encolar la regeneración");
      setToast({
        type: "ok",
        text: `Regenerando "${STAGE_DEFINITIONS[stageName].label}"...`,
      });
      setFeedbackPrompt("");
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
      <div className="min-h-screen">
        <Navbar />
        <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <div className="h-64 animate-pulse rounded-2xl border border-slate-800 bg-vf-panel" />
        </main>
      </div>
    );
  }

  const latestJob = jobs[0];
  const isWorking =
    latestJob?.status === "running" ||
    latestJob?.status === "queued" ||
    !["awaiting_approval", "approved", "published", "failed", "cancelled"].includes(project.status);
  const ytJob = publishJobs[0];
  const currentStageIdx = STAGE_ORDER.indexOf(project.current_stage as StageName);
  const inspectedStage = stageMap.get(activeStageTab);

  return (
    <div className="min-h-screen pb-16">
      <Navbar />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {/* Navegación superior */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link
            href="/studio"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver a Mis Videos
          </Link>
          <button
            type="button"
            onClick={loadProject}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-vf-panel px-3 py-1.5 text-xs text-slate-300 transition hover:border-slate-700 hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Actualizar
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
              {project.title}
            </h1>
            <p className="mt-1 max-w-3xl text-xs text-slate-400">{project.topic}</p>
          </div>
          {project.duration_seconds && (
            <span className="rounded-lg border border-slate-800 bg-vf-panel px-3 py-1.5 font-mono text-xs text-amber-300">
              {formatDurationLabel(project.duration_seconds)} · 9:16
            </span>
          )}
        </div>

        {/* Stepper visual de las 8 etapas */}
        <section
          aria-label="Progreso del pipeline"
          className="mt-6 rounded-2xl border border-slate-800/80 bg-vf-panel p-4"
        >
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {STAGE_ORDER.map((st, idx) => {
              const row = stageMap.get(st);
              const done =
                row?.status === "completed" ||
                project.status === "published" ||
                (project.final_video_url && idx < 6) ||
                (!isWorking && currentStageIdx > idx);
              const active = isWorking && project.current_stage === st;
              const failed = row?.status === "failed" || (project.status === "failed" && active);

              return (
                <li
                  key={st}
                  className={`flex flex-col justify-between rounded-xl border px-2.5 py-2 text-[11px] transition ${
                    failed
                      ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
                      : active
                        ? "border-amber-400/60 bg-amber-400/10 text-amber-200"
                        : done
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                          : "border-slate-800 bg-vf-inset text-slate-500"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 font-mono text-[10px]">
                    <span>0{idx + 1}</span>
                    {active ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : done ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : failed ? (
                      <AlertCircle className="h-3 w-3" />
                    ) : null}
                  </div>
                  <span className="mt-1 truncate font-medium">
                    {STAGE_DEFINITIONS[st].label}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>

        {isWorking && (
          <div className="mt-4 rounded-2xl border border-amber-400/35 bg-vf-panel p-5">
            <div className="flex items-center justify-between text-sm font-semibold text-amber-300">
              <span className="flex items-center gap-2.5">
                <Loader2 className="h-4 w-4 animate-spin" />
                {latestJob?.progress_message || "Produciendo tu YouTube Short con IA..."}
              </span>
              <span className="font-mono">{latestJob?.progress ?? 10}%</span>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-vf-inset">
              <div
                className="h-full rounded-full bg-vf-tally transition-all duration-500"
                style={{ width: `${Math.max(8, latestJob?.progress ?? 10)}%` }}
              />
            </div>
          </div>
        )}

        {project.error_message && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div>
              <p className="font-semibold">Error en producción</p>
              <p className="mt-0.5 text-xs text-rose-200/90">{project.error_message}</p>
            </div>
          </div>
        )}

        {toast && (
          <div
            role="status"
            className={`mt-5 flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
              toast.type === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/40 bg-rose-500/10 text-rose-200"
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

        {/* Área principal: Sala de proyección 9:16 + Consola de publicación e inspector */}
        <div className="mt-7 grid gap-8 lg:grid-cols-12">
          {/* Izquierda: Sala de proyección 9:16 */}
          <div className="lg:col-span-5">
            <div className="sticky top-20 rounded-2xl border border-slate-800/80 bg-vf-panel p-4">
              <div className="mb-3 flex items-center justify-between font-mono text-[11px] text-slate-400">
                <span>MONITOR 9:16</span>
                <span>1080×1920 MP4</span>
              </div>

              {project.final_video_url ? (
                <>
                  <video
                    src={project.final_video_url}
                    controls
                    className="mx-auto aspect-[9/16] w-full max-w-[310px] rounded-xl border border-slate-800 bg-black shadow-2xl"
                  />
                  <a
                    href={project.final_video_url}
                    download
                    target="_blank"
                    rel="noreferrer"
                    className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700/80 bg-vf-inset py-2.5 text-xs font-semibold text-slate-100 transition hover:border-amber-400/50 hover:text-amber-300"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Descargar MP4 {project.duration_seconds ? `(${project.duration_seconds}s)` : ""}
                  </a>
                </>
              ) : (
                <div className="mx-auto flex aspect-[9/16] w-full max-w-[310px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-vf-inset p-6 text-center">
                  {isWorking ? (
                    <>
                      <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
                      <p className="mt-4 font-display text-sm font-semibold text-white">
                        Render en preparación
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        Cuando termine la etapa de renderizado verás el video vertical aquí.
                      </p>
                    </>
                  ) : (
                    <>
                      <Film className="h-8 w-8 text-slate-600" />
                      <p className="mt-3 text-xs text-slate-400">
                        Aún no hay un archivo MP4 final generado para este proyecto.
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Derecha: Publicación + Inspector de Etapas */}
          <div className="space-y-6 lg:col-span-7">
            {project.final_video_url && (
              <>
                {ytJob ? (
                  <section className="space-y-4 rounded-2xl border border-slate-800/80 bg-vf-panel p-6">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                      <span className="font-display text-sm font-bold text-white">
                        Publicación en YouTube Shorts
                      </span>
                      <span className="rounded-full border border-slate-700 bg-vf-inset px-2.5 py-0.5 text-xs font-medium text-slate-300">
                        {PUBLISH_STATUS_LABEL[ytJob.status] || ytJob.status}
                      </span>
                    </div>

                    {ytJob.external_post_url ? (
                      <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
                        <p className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                          <CheckCircle2 className="h-4 w-4" />
                          Video publicado en YouTube
                        </p>
                        <a
                          href={ytJob.external_post_url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-white underline"
                        >
                          Abrir en YouTube Shorts <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    ) : (
                      <>
                        <div className="space-y-4">
                          <div>
                            <div className="flex items-center justify-between">
                              <label
                                htmlFor="yt-title"
                                className="block text-xs font-medium text-slate-300"
                              >
                                Título en YouTube
                              </label>
                              <span className="font-mono text-[11px] text-slate-400">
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
                              className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-vf-inset px-3.5 py-2 text-sm text-white focus:border-amber-400"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="yt-caption"
                              className="block text-xs font-medium text-slate-300"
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
                              className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-vf-inset px-3.5 py-2 text-xs leading-relaxed text-slate-200 focus:border-amber-400"
                            />
                          </div>

                          <div>
                            <span className="block text-xs font-medium text-slate-300">
                              Hashtags
                            </span>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {ytJob.hashtags.map((tag) => (
                                <span
                                  key={tag}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-700/70 bg-vf-inset px-2 py-0.5 font-mono text-[11px] text-amber-300"
                                >
                                  {tag}
                                  <button
                                    type="button"
                                    onClick={() => removeHashtag(ytJob.id, tag)}
                                    aria-label={`Quitar ${tag}`}
                                    className="text-slate-400 hover:text-white"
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
                                placeholder="Añadir hashtag (ej. #Ciencia)"
                                className="flex-1 rounded-lg border border-slate-800 bg-vf-inset px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-amber-400"
                              />
                              <button
                                type="button"
                                onClick={() => addHashtag(ytJob.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-vf-elevated px-3 py-1.5 text-xs text-slate-200 hover:border-amber-400/50"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Añadir
                              </button>
                            </div>
                          </div>
                        </div>

                        {ytJob.error_message && (
                          <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                            {ytJob.error_message}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-4">
                          <div className="flex flex-wrap items-center gap-3">
                            <select
                              aria-label="Visibilidad en YouTube"
                              value={privacyStatus}
                              onChange={(e) =>
                                setPrivacyStatus(
                                  e.target.value as "private" | "unlisted" | "public",
                                )
                              }
                              className="rounded-xl border border-slate-700/80 bg-vf-inset px-3 py-2 text-xs text-white focus:border-amber-400"
                            >
                              <option value="private">Privado</option>
                              <option value="unlisted">Oculto (Unlisted)</option>
                              <option value="public">Público</option>
                            </select>

                            <button
                              type="button"
                              onClick={() => setScheduleEnabled((v) => !v)}
                              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                                scheduleEnabled
                                  ? "border-indigo-400 bg-indigo-500/20 text-indigo-200"
                                  : "border-slate-700/80 bg-vf-inset text-slate-300 hover:text-white"
                              }`}
                            >
                              <Calendar className="h-3.5 w-3.5" />
                              {scheduleEnabled ? "Programado" : "Programar"}
                            </button>

                            {scheduleEnabled && (
                              <input
                                type="datetime-local"
                                value={scheduledFor}
                                onChange={(e) => setScheduledFor(e.target.value)}
                                aria-label="Fecha y hora programada"
                                className="rounded-xl border border-slate-700/80 bg-vf-inset px-3 py-1.5 text-xs text-white focus:border-amber-400"
                              />
                            )}

                            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
                              <input
                                type="checkbox"
                                checked={ytJob.dry_run}
                                onChange={(e) =>
                                  setPublishJobs((prev) =>
                                    prev.map((x) =>
                                      x.id === ytJob.id
                                        ? { ...x, dry_run: e.target.checked }
                                        : x,
                                    ),
                                  )
                                }
                                className="accent-amber-400"
                              />
                              Simular (Dry-Run)
                            </label>
                          </div>

                          <button
                            type="button"
                            onClick={() => void handlePublishNow(ytJob)}
                            disabled={busy}
                            className="inline-flex items-center gap-2 rounded-xl bg-vf-youtube px-5 py-2.5 text-xs font-bold text-white transition hover:bg-red-500 disabled:opacity-50"
                          >
                            {busy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Send className="h-3.5 w-3.5" />
                            )}
                            {scheduleEnabled ? "Programar subida" : "Subir a YouTube"}
                          </button>
                        </div>
                      </>
                    )}
                  </section>
                ) : (
                  <div className="rounded-2xl border border-slate-800/80 bg-vf-panel p-6 text-sm text-slate-300">
                    Tu video está listo. Si quieres generar título y etiquetas para YouTube, usa{" "}
                    <button
                      type="button"
                      onClick={() => void handleRegenerate("copy_qa")}
                      className="font-semibold text-amber-300 underline hover:text-amber-200"
                    >
                      generar copy de YouTube
                    </button>
                    .
                  </div>
                )}
              </>
            )}

            {/* Inspector interactivo de etapas y regeneración guiada */}
            <section className="rounded-2xl border border-slate-800/80 bg-vf-panel p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                <div>
                  <h2 className="font-display text-sm font-bold text-white">
                    Inspector de etapas con IA
                  </h2>
                  <p className="text-xs text-slate-400">
                    Revisa lo que generó cada agente o pide regenerar con una indicación puntual.
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Etapas">
                {INSPECTABLE_STAGES.map((stageName) => {
                  const row = stageMap.get(stageName);
                  const active = activeStageTab === stageName;
                  return (
                    <button
                      key={stageName}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveStageTab(stageName)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                        active
                          ? "border-amber-400 bg-vf-tally text-slate-950"
                          : "border-slate-800 bg-vf-inset text-slate-300 hover:border-slate-700 hover:text-white"
                      }`}
                    >
                      <span>{STAGE_DEFINITIONS[stageName].label}</span>
                      {row && <span className="font-mono text-[10px] opacity-80">v{row.version}</span>}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 rounded-xl border border-slate-800 bg-vf-inset p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-white">
                      {STAGE_DEFINITIONS[activeStageTab].label}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {STAGE_DEFINITIONS[activeStageTab].description}
                    </p>
                  </div>
                  {inspectedStage && (
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                        STAGE_STATUS_BADGE[inspectedStage.status] || STAGE_STATUS_BADGE.pending
                      }`}
                    >
                      {inspectedStage.status}
                    </span>
                  )}
                </div>

                {inspectedStage?.output && Object.keys(inspectedStage.output).length > 0 ? (
                  <StageOutputSummary
                    stageName={activeStageTab}
                    output={inspectedStage.output}
                  />
                ) : (
                  <p className="mt-4 text-xs text-slate-500">
                    Esta etapa aún no tiene salida registrada.
                  </p>
                )}

                <div className="mt-4 flex flex-col gap-2 border-t border-slate-800/80 pt-3 sm:flex-row">
                  <input
                    type="text"
                    value={feedbackPrompt}
                    onChange={(e) => setFeedbackPrompt(e.target.value)}
                    placeholder="Instrucción opcional para mejorar esta etapa (ej. haz el hook más directo)"
                    className="flex-1 rounded-xl border border-slate-700/80 bg-vf-panel px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRegenerate(activeStageTab, feedbackPrompt)}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-400/15 px-3.5 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-400/25 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Regenerar etapa
                  </button>
                </div>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}

function StageOutputSummary({
  stageName,
  output,
}: {
  stageName: StageName;
  output: Record<string, unknown>;
}) {
  if (stageName === "script") {
    const hook = typeof output.hook === "string" ? output.hook : null;
    const narration = typeof output.fullNarration === "string" ? output.fullNarration : null;
    return (
      <div className="mt-3 space-y-2.5 text-xs">
        {hook && (
          <div>
            <span className="font-mono text-[10px] text-amber-300">HOOK</span>
            <p className="mt-0.5 text-slate-200">{hook}</p>
          </div>
        )}
        {narration && (
          <div>
            <span className="font-mono text-[10px] text-slate-400">LOCUCIÓN COMPLETA</span>
            <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-800/80 bg-vf-panel p-3 leading-relaxed text-slate-300">
              {narration}
            </p>
          </div>
        )}
      </div>
    );
  }

  if (stageName === "research") {
    const niche = typeof output.niche === "string" ? output.niche : null;
    const angle = typeof output.angle === "string" ? output.angle : null;
    const hooks = Array.isArray(output.trendingHooks) ? output.trendingHooks : [];
    return (
      <div className="mt-3 space-y-2 text-xs text-slate-300">
        {niche && (
          <p>
            <strong className="text-slate-100">Nicho:</strong> {niche}
          </p>
        )}
        {angle && (
          <p>
            <strong className="text-slate-100">Ángulo:</strong> {angle}
          </p>
        )}
        {hooks.length > 0 && (
          <ul className="list-disc space-y-1 pl-4 text-slate-400">
            {hooks.slice(0, 4).map((h, i) => (
              <li key={i}>{String(h)}</li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  if (stageName === "scenes") {
    const scenes = Array.isArray(output.scenes) ? output.scenes : [];
    const style = typeof output.dominantStyle === "string" ? output.dominantStyle : null;
    return (
      <div className="mt-3 space-y-2 text-xs text-slate-300">
        <p className="flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          <span>
            {scenes.length} escena(s) planificadas{style ? ` · estilo ${style}` : ""}
          </span>
        </p>
        {scenes.length > 0 && (
          <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
            {scenes.slice(0, 6).map((sc, idx) => {
              const item = sc as { startSec?: number; endSec?: number; visualType?: string };
              return (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-lg border border-slate-800/70 bg-vf-panel px-2.5 py-1.5 text-[11px]"
                >
                  <span className="font-mono text-slate-400">
                    Escena {idx + 1} ({item.startSec ?? 0}s–{item.endSec ?? 0}s)
                  </span>
                  <span className="text-slate-200">{item.visualType || "escena"}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (stageName === "voice_subtitles") {
    const provider = typeof output.ttsProvider === "string" ? output.ttsProvider : null;
    const voiceId = typeof output.voiceId === "string" ? output.voiceId : null;
    const dur = typeof output.audioDurationSec === "number" ? output.audioDurationSec : null;
    const words = Array.isArray(output.words) ? output.words : [];
    return (
      <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
        <div className="rounded-lg border border-slate-800/80 bg-vf-panel p-2.5">
          <span className="block text-[10px] text-slate-400">Proveedor</span>
          <span className="font-mono text-slate-100">{provider || "edge_tts"}</span>
        </div>
        <div className="rounded-lg border border-slate-800/80 bg-vf-panel p-2.5">
          <span className="block text-[10px] text-slate-400">Voz</span>
          <span className="truncate font-mono text-slate-100">{voiceId || "—"}</span>
        </div>
        <div className="rounded-lg border border-slate-800/80 bg-vf-panel p-2.5">
          <span className="block text-[10px] text-slate-400">Duración / Palabras</span>
          <span className="font-mono text-slate-100">
            {dur ? `${dur.toFixed(1)}s` : "—"} · {words.length}
          </span>
        </div>
      </div>
    );
  }

  return (
    <pre className="mt-3 max-h-40 overflow-auto rounded-lg border border-slate-800/80 bg-vf-panel p-3 font-mono text-[11px] text-slate-300">
      {JSON.stringify(output, null, 2)}
    </pre>
  );
}
