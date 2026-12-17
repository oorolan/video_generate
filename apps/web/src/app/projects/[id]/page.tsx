"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
} from "lucide-react";
import { STAGE_DEFINITIONS, STAGE_ORDER, type StageName } from "@video-gen/shared";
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
  external_post_url: string | null;
  error_message: string | null;
}

export default function ProjectDetailPage() {
  const params = useParams<{ id: string }>();
  const projectId = params.id;

  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [stages, setStages] = useState<StageRow[]>([]);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [publishJobs, setPublishJobs] = useState<PublishJobRow[]>([]);
  const [privacyStatus, setPrivacyStatus] = useState<"private" | "unlisted" | "public">("private");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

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

  async function handlePublishNow(pj: PublishJobRow) {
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
          title: pj.title,
          caption: pj.caption,
          hashtags: pj.hashtags,
        }),
      });
      if (!res.ok) throw new Error("No se pudo iniciar la subida a YouTube");
      setToast("Subiendo tu Short a YouTube...");
      await loadProject();
    } catch (err) {
      setToast(`Error: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleRegenerate(stageName: StageName) {
    setBusy(true);
    setToast(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/stages/${stageName}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("No se pudo encolar la regeneración");
      setToast(`Regenerando "${STAGE_DEFINITIONS[stageName].label}"...`);
      await loadProject();
    } catch (err) {
      setToast(`Error: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  if (!project) {
    return (
      <div className="min-h-screen">
        <Navbar />
        <main className="mx-auto max-w-5xl px-4 py-12 text-center text-sm text-slate-400">
          Cargando video...
        </main>
      </div>
    );
  }

  const latestJob = jobs[0];
  const isWorking =
    latestJob?.status === "running" ||
    latestJob?.status === "queued" ||
    !["awaiting_approval", "approved", "published", "failed"].includes(project.status);
  const ytJob = publishJobs[0];

  return (
    <div className="min-h-screen">
      <Navbar />
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link
            href="/studio"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver a Mis Videos
          </Link>
          <button
            onClick={loadProject}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-900"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Actualizar
          </button>
        </div>

        <h1 className="mt-4 text-2xl font-bold text-white sm:text-3xl">{project.title}</h1>

        {/* Active Production Progress */}
        {isWorking && (
          <div className="mt-6 rounded-2xl border border-amber-400/30 bg-[#0D121D] p-6">
            <div className="flex items-center justify-between text-sm font-semibold text-amber-300">
              <span className="flex items-center gap-2.5">
                <Loader2 className="h-4 w-4 animate-spin" />
                {latestJob?.progress_message || "Produciendo tu YouTube Short con IA..."}
              </span>
              <span className="font-mono">{latestJob?.progress ?? 10}%</span>
            </div>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-900">
              <div
                className="h-full bg-amber-400 transition-all"
                style={{ width: `${Math.max(8, latestJob?.progress ?? 10)}%` }}
              />
            </div>
            <p className="mt-3 text-xs text-slate-400">
              Etapa actual: <strong className="text-slate-200">{project.current_stage}</strong>
            </p>
          </div>
        )}

        {project.error_message && (
          <div className="mt-5 rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-300">
            Error: {project.error_message}
          </div>
        )}

        {toast && (
          <div className="mt-5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-300">
            {toast}
          </div>
        )}

        {/* Clean Final Video Showcase */}
        {project.final_video_url && (
          <div className="mt-8 grid gap-8 md:grid-cols-12">
            <div className="md:col-span-5">
              <div className="rounded-2xl border border-slate-800/80 bg-[#0D121D] p-4">
                <video
                  src={project.final_video_url}
                  controls
                  className="mx-auto aspect-[9/16] w-full max-w-[300px] rounded-xl border border-slate-800 bg-black"
                />
                <a
                  href={project.final_video_url}
                  download
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700/80 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Descargar MP4 {project.duration_seconds ? `(${project.duration_seconds}s)` : ""}
                </a>
              </div>
            </div>

            <div className="space-y-5 md:col-span-7">
              {ytJob ? (
                <div className="space-y-4 rounded-2xl border border-slate-800/80 bg-[#0D121D] p-6">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-red-400">
                      Listo para YouTube Shorts
                    </span>
                    <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs text-slate-300">
                      {ytJob.status}
                    </span>
                  </div>

                  {ytJob.external_post_url ? (
                    <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
                      <p className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                        <CheckCircle2 className="h-4 w-4" />
                        Video subido a YouTube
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
                      <div className="space-y-3">
                        <div>
                          <label className="block text-xs text-slate-400">Título en YouTube</label>
                          <input
                            type="text"
                            value={ytJob.title || ""}
                            onChange={(e) =>
                              setPublishJobs((prev) =>
                                prev.map((x) =>
                                  x.id === ytJob.id ? { ...x, title: e.target.value } : x,
                                ),
                              )
                            }
                            className="mt-1 w-full rounded-xl border border-slate-700/80 bg-[#06080D] px-3 py-2 text-sm text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-slate-400">Descripción</label>
                          <textarea
                            rows={3}
                            value={ytJob.caption}
                            onChange={(e) =>
                              setPublishJobs((prev) =>
                                prev.map((x) =>
                                  x.id === ytJob.id ? { ...x, caption: e.target.value } : x,
                                ),
                              )
                            }
                            className="mt-1 w-full rounded-xl border border-slate-700/80 bg-[#06080D] px-3 py-2 text-xs text-slate-200"
                          />
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {ytJob.hashtags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-amber-300"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      </div>

                      {ytJob.error_message && (
                        <p className="text-xs text-red-400">{ytJob.error_message}</p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
                        <div className="flex items-center gap-3">
                          <select
                            aria-label="Visibilidad en YouTube"
                            value={privacyStatus}
                            onChange={(e) =>
                              setPrivacyStatus(
                                e.target.value as "private" | "unlisted" | "public",
                              )
                            }
                            className="rounded-xl border border-slate-700/80 bg-[#06080D] px-3 py-2 text-xs text-white"
                          >
                            <option value="private">Privado</option>
                            <option value="unlisted">Oculto (Unlisted)</option>
                            <option value="public">Público</option>
                          </select>
                          <label className="flex items-center gap-1.5 text-xs text-slate-400">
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
                              className="accent-amber-400"
                            />
                            Simular (Dry-Run)
                          </label>
                        </div>

                        <button
                          onClick={() => handlePublishNow(ytJob)}
                          disabled={busy}
                          className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Subir a YouTube
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-800/80 bg-[#0D121D] p-6 text-sm text-slate-300">
                  Tu video está listo. Si quieres regenerar título y etiquetas para YouTube, usa{" "}
                  <button
                    onClick={() => handleRegenerate("copy_qa")}
                    className="font-semibold text-amber-400 underline"
                  >
                    generar copy de YouTube
                  </button>
                  .
                </div>
              )}

              {/* Optional Collapsible Advanced Stage Regenerator */}
              <details className="rounded-2xl border border-slate-800/80 bg-[#0D121D] p-4">
                <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold text-slate-400 hover:text-white">
                  <span>Opciones avanzadas (regenerar alguna etapa)</span>
                  <ChevronDown className="h-4 w-4" />
                </summary>
                <div className="mt-4 flex flex-wrap gap-2">
                  {STAGE_ORDER.filter((s) => s !== "publish").map((stageName) => {
                    const row = stages.find((s) => s.stage_name === stageName);
                    return (
                      <button
                        key={stageName}
                        type="button"
                        disabled={busy}
                        onClick={() => handleRegenerate(stageName)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-[#06080D] px-3 py-1.5 text-xs text-slate-300 hover:border-amber-400/50 hover:text-amber-300"
                      >
                        <RotateCcw className="h-3 w-3" />
                        {STAGE_DEFINITIONS[stageName].label}
                        {row ? ` (v${row.version})` : ""}
                      </button>
                    );
                  })}
                </div>
              </details>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
