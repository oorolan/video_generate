"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  Check,
  CheckSquare,
  ExternalLink,
  Layers,
  Loader2,
  PlusCircle,
  RefreshCw,
  Square,
  Trash2,
  UploadCloud,
  Video,
  XCircle,
} from "lucide-react";
import { formatDurationLabel } from "@video-gen/shared";
import { Navbar } from "@/components/Navbar";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

interface LatestJobInfo {
  id: string;
  job_type: string;
  status: string;
  progress: number;
  progress_message: string | null;
  error_message: string | null;
}

interface YoutubePublishInfo {
  id: string;
  status: string;
  dry_run: boolean;
  external_post_url: string | null;
  scheduled_for: string | null;
  privacy_status: string | null;
}

interface ProjectRow {
  id: string;
  title: string;
  topic: string;
  template_id: string;
  status: string;
  current_stage: string;
  publish_mode: string;
  target_platforms: string[];
  thumbnail_url: string | null;
  final_video_url: string | null;
  duration_seconds: number | null;
  error_message: string | null;
  created_at: string;
  latestJob: LatestJobInfo | null;
  youtubePublish: YoutubePublishInfo | null;
}

interface BatchRow {
  id: string;
  prompt: string;
  requested_count: number;
  status: string;
  created_at: string;
}

const STATUS_META: Record<string, { label: string; badge: string }> = {
  draft: { label: "En cola", badge: "bg-zinc-800 text-zinc-300" },
  researching: { label: "Investigando", badge: "bg-sky-500/20 text-sky-300 border border-sky-500/30" },
  scripting: { label: "Guion", badge: "bg-sky-500/20 text-sky-300 border border-sky-500/30" },
  planning_scenes: { label: "Escenas", badge: "bg-sky-500/20 text-sky-300 border border-sky-500/30" },
  resolving_assets: { label: "Assets", badge: "bg-sky-500/20 text-sky-300 border border-sky-500/30" },
  generating_audio: { label: "Voz TTS", badge: "bg-sky-500/20 text-sky-300 border border-sky-500/30" },
  rendering: { label: "Renderizando", badge: "bg-indigo-500/20 text-indigo-300 border border-indigo-500/30" },
  preparing_copy: { label: "Copy SEO", badge: "bg-sky-500/20 text-sky-300 border border-sky-500/30" },
  awaiting_approval: {
    label: "Listo para subir",
    badge: "bg-amber-400/20 text-amber-300 border border-amber-400/40",
  },
  approved: {
    label: "Subiendo a YouTube",
    badge: "bg-sky-500/20 text-sky-300 border border-sky-500/30",
  },
  published: {
    label: "Publicado",
    badge: "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40",
  },
  failed: {
    label: "Error",
    badge: "bg-red-500/20 text-red-300 border border-red-500/40",
  },
  cancelled: {
    label: "Cancelado",
    badge: "bg-slate-800 text-slate-400 border border-slate-700",
  },
};

const TERMINAL_STATUSES = new Set(["awaiting_approval", "published", "failed", "cancelled"]);

function isProjectRunning(p: ProjectRow): boolean {
  if (p.latestJob && (p.latestJob.status === "queued" || p.latestJob.status === "running")) {
    return true;
  }
  return !TERMINAL_STATUSES.has(p.status);
}

function isProjectReadyToUpload(p: ProjectRow): boolean {
  return Boolean(p.final_video_url) && p.status !== "published" && p.status !== "cancelled";
}

export default function StudioDashboardPage() {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [hasActiveYoutube, setHasActiveYoutube] = useState(true);
  const [youtubeAccountName, setYoutubeAccountName] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [privacyStatus, setPrivacyStatus] = useState<"private" | "unlisted" | "public">("public");
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduledFor, setScheduledFor] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadData = useCallback(async () => {
    const [pRes, bRes] = await Promise.all([fetch("/api/projects"), fetch("/api/batches")]);
    if (pRes.ok) {
      const pJson = (await pRes.json()) as {
        projects: ProjectRow[];
        hasActiveYoutube?: boolean;
        youtubeAccountName?: string | null;
      };
      setProjects(pJson.projects);
      if (typeof pJson.hasActiveYoutube === "boolean") {
        setHasActiveYoutube(pJson.hasActiveYoutube);
      }
      setYoutubeAccountName(pJson.youtubeAccountName ?? null);
    }
    if (bRes.ok) {
      const bJson = (await bRes.json()) as { batches: BatchRow[] };
      setBatches(bJson.batches);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel("studio-dashboard-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "projects" }, () => loadData())
      .on("postgres_changes", { event: "*", schema: "public", table: "jobs" }, () => loadData())
      .on("postgres_changes", { event: "*", schema: "public", table: "publish_jobs" }, () =>
        loadData(),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "project_batches" }, () =>
        loadData(),
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadData]);

  const anyRunning = useMemo(() => projects.some(isProjectRunning), [projects]);

  useEffect(() => {
    if (!anyRunning) return;
    const timer = setInterval(() => {
      void loadData();
    }, 5000);
    return () => clearInterval(timer);
  }, [anyRunning, loadData]);

  // Prune selections for deleted projects
  useEffect(() => {
    setSelectedIds((prev) => {
      const valid = new Set(projects.map((p) => p.id));
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [projects]);

  const filtered = useMemo(() => {
    return projects.filter((p) => {
      if (filter === "all") return true;
      if (filter === "running") return isProjectRunning(p);
      if (filter === "approval") return isProjectReadyToUpload(p) && !isProjectRunning(p);
      if (filter === "published") return p.status === "published";
      if (filter === "inactive") return p.status === "failed" || p.status === "cancelled";
      return true;
    });
  }, [projects, filter]);

  const readyToUploadIds = useMemo(
    () => projects.filter((p) => isProjectReadyToUpload(p) && !isProjectRunning(p)).map((p) => p.id),
    [projects],
  );

  const selectedProjects = useMemo(
    () => projects.filter((p) => selectedIds.has(p.id)),
    [projects, selectedIds],
  );
  const selectedReadyIds = useMemo(
    () => selectedProjects.filter(isProjectReadyToUpload).map((p) => p.id),
    [selectedProjects],
  );
  const selectedRunningIds = useMemo(
    () => selectedProjects.filter(isProjectRunning).map((p) => p.id),
    [selectedProjects],
  );

  function toggleSelect(id: string) {
    setConfirmDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function runBulkAction(
    action: "publish" | "cancel" | "delete",
    overrideIds?: string[],
  ) {
    const ids =
      overrideIds ??
      (action === "publish"
        ? selectedReadyIds
        : action === "cancel"
          ? selectedRunningIds
          : Array.from(selectedIds));
    if (ids.length === 0) return;

    if (action === "publish" && scheduleEnabled && !scheduledFor) {
      setFeedback({ type: "err", text: "Selecciona fecha y hora para programar la subida." });
      return;
    }

    setBulkBusy(true);
    setFeedback(null);
    setConfirmDelete(false);

    try {
      const res = await fetch("/api/projects/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          projectIds: ids,
          privacyStatus,
          scheduledFor:
            action === "publish" && scheduleEnabled && scheduledFor
              ? new Date(scheduledFor).toISOString()
              : null,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        count?: number;
        scheduled?: boolean;
        dryRun?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "No se pudo completar la acción");

      if (action === "publish") {
        setFeedback({
          type: "ok",
          text: json.scheduled
            ? `${json.count} video(s) programado(s) en YouTube (${privacyStatus}).`
            : `${json.count} video(s) en cola de subida a YouTube (${privacyStatus}${json.dryRun ? " · simulación" : ""}).`,
        });
      } else if (action === "cancel") {
        setFeedback({ type: "ok", text: `${json.count} proceso(s) cancelado(s).` });
      } else {
        setFeedback({ type: "ok", text: `${json.count} proyecto(s) eliminado(s).` });
      }

      setSelectedIds(new Set());
      await loadData();
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <div className="min-h-screen pb-28">
      <Navbar />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-6">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-white">Mis Videos</h1>
            <p className="mt-1 text-sm text-slate-400">
              Sigue el progreso en tiempo real, cancela procesos o selecciona varios videos para
              subirlos a YouTube juntos.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={loadData}
              className="flex items-center gap-1.5 rounded-xl border border-zinc-800 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-900"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Actualizar
            </button>
            <Link
              href="/studio/new"
              className="flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-amber-300"
            >
              <PlusCircle className="h-4 w-4" />
              Crear Video
            </Link>
          </div>
        </div>

        {feedback && (
          <div
            className={`mt-4 flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
              feedback.type === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-red-500/40 bg-red-500/10 text-red-200"
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs opacity-70 hover:opacity-100"
            >
              Cerrar
            </button>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {[
              { id: "all", label: `Todos (${projects.length})` },
              {
                id: "running",
                label: `En proceso (${projects.filter(isProjectRunning).length})`,
              },
              { id: "approval", label: `Listos para subir (${readyToUploadIds.length})` },
              {
                id: "published",
                label: `Publicados (${projects.filter((p) => p.status === "published").length})`,
              },
              { id: "inactive", label: "Cancelados / Error" },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setFilter(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  filter === tab.id
                    ? "bg-amber-400 text-zinc-950"
                    : "border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {projects.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {readyToUploadIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set(readyToUploadIds))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 font-medium text-amber-300 hover:bg-amber-400/20"
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                  Seleccionar listos ({readyToUploadIds.length})
                </button>
              )}
              {filtered.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const visibleIds = filtered.map((p) => p.id);
                    const allVisibleSelected = visibleIds.every((id) => selectedIds.has(id));
                    setSelectedIds(allVisibleSelected ? new Set() : new Set(visibleIds));
                  }}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-300 hover:text-white"
                >
                  {filtered.every((p) => selectedIds.has(p.id))
                    ? "Deseleccionar"
                    : "Seleccionar todos"}
                </button>
              )}
            </div>
          )}
        </div>

        {batches.length > 0 && (
          <section className="mt-6">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-300">
              <Layers className="h-4 w-4 text-amber-400" />
              Series y lotes recientes
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {batches.slice(0, 3).map((b) => (
                <div
                  key={b.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 text-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-amber-300">
                      {b.requested_count} videos
                    </span>
                    <span className="text-xs text-zinc-500">{b.status}</span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-zinc-200">{b.prompt}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="mt-8">
          {loading ? (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-12 text-center text-sm text-zinc-400">
              Cargando videos...
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-12 text-center">
              <Video className="mx-auto h-8 w-8 text-zinc-600" />
              <h3 className="mt-3 font-medium text-white">Aún no hay videos en esta vista</h3>
              <p className="mt-1 text-sm text-zinc-400">
                Crea tu primer Short, una serie continua o pega un enlace en segundos.
              </p>
              <Link
                href="/studio/new"
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-sm font-semibold text-zinc-950"
              >
                Crear ahora
              </Link>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((p) => {
                const selected = selectedIds.has(p.id);
                const running = isProjectRunning(p);
                const statusInfo = STATUS_META[p.status] ?? {
                  label: p.status,
                  badge: "bg-sky-500/20 text-sky-300 border border-sky-500/30",
                };
                const pct = Math.max(
                  0,
                  Math.min(100, p.latestJob?.progress ?? (p.final_video_url ? 100 : 5)),
                );
                const liveMessage =
                  p.latestJob?.progress_message ||
                  (running ? `Etapa actual: ${p.current_stage}` : null);

                return (
                  <div
                    key={p.id}
                    className={`flex flex-col justify-between rounded-2xl border bg-[#0D121D] p-5 transition ${
                      selected
                        ? "border-amber-400 ring-1 ring-amber-400/40"
                        : "border-slate-800/80 hover:border-slate-700"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleSelect(p.id)}
                            aria-label={`Seleccionar ${p.title}`}
                            className={`flex h-5 w-5 items-center justify-center rounded border transition ${
                              selected
                                ? "border-amber-400 bg-amber-400 text-slate-950"
                                : "border-slate-600 bg-[#06080D] text-transparent hover:border-amber-400"
                            }`}
                          >
                            {selected ? <Check className="h-3.5 w-3.5 stroke-[3]" /> : <Square className="h-3 w-3 opacity-0" />}
                          </button>

                          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${statusInfo.badge}`}>
                            {statusInfo.label}
                          </span>
                        </div>

                        <span className="font-mono text-xs text-slate-400">
                          {p.duration_seconds ? formatDurationLabel(p.duration_seconds) : p.current_stage}
                        </span>
                      </div>

                      <Link href={`/projects/${p.id}`} className="mt-3 block group">
                        <h3 className="line-clamp-2 font-semibold text-white group-hover:text-amber-300">
                          {p.title}
                        </h3>
                        <p className="mt-1 line-clamp-2 text-xs text-slate-400">{p.topic}</p>
                      </Link>

                      {running && (
                        <div className="mt-4 rounded-xl border border-sky-500/20 bg-sky-500/5 p-3">
                          <div className="flex items-center justify-between text-[11px] text-sky-200">
                            <span className="flex items-center gap-1.5 font-medium">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              Procesando
                            </span>
                            <span className="font-mono font-semibold">{pct}%</span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                              className="h-full rounded-full bg-amber-400 transition-all duration-500"
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                          {liveMessage && (
                            <p className="mt-1.5 line-clamp-1 text-[11px] text-slate-300">
                              {liveMessage}
                            </p>
                          )}
                        </div>
                      )}

                      {p.status === "failed" && p.error_message && (
                        <p className="mt-3 line-clamp-2 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-300">
                          {p.error_message}
                        </p>
                      )}

                      {p.youtubePublish?.status === "scheduled" && p.youtubePublish.scheduled_for && (
                        <p className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-[11px] text-indigo-200">
                          <Calendar className="h-3 w-3" />
                          Programado:{" "}
                          {new Date(p.youtubePublish.scheduled_for).toLocaleString()}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-xs">
                      <div className="flex items-center gap-2">
                        {running && (
                          <button
                            type="button"
                            disabled={bulkBusy}
                            onClick={() => void runBulkAction("cancel", [p.id])}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                          >
                            <XCircle className="h-3 w-3" />
                            Cancelar
                          </button>
                        )}
                        {p.youtubePublish?.external_post_url && (
                          <a
                            href={p.youtubePublish.external_post_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-emerald-400 hover:underline"
                          >
                            Ver en YouTube <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>

                      <Link
                        href={`/projects/${p.id}`}
                        className="ml-auto inline-flex items-center gap-1 font-semibold text-amber-400 hover:text-amber-300"
                      >
                        {p.final_video_url ? "Ver video" : "Detalle"}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Floating multi-select action bar */}
      {selectedIds.size > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-50 mx-auto max-w-4xl px-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-amber-400/50 bg-[#0D121D]/95 p-4 shadow-2xl shadow-black/70 backdrop-blur">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <span className="rounded-full bg-amber-400 px-2.5 py-0.5 text-slate-950">
                  {selectedIds.size} seleccionado(s)
                </span>
                {selectedReadyIds.length > 0 && (
                  <span className="text-emerald-300">
                    {selectedReadyIds.length} listo(s) para subir
                  </span>
                )}
                {selectedRunningIds.length > 0 && (
                  <span className="text-sky-300">{selectedRunningIds.length} en proceso</span>
                )}
              </div>

              {!hasActiveYoutube && selectedReadyIds.length > 0 && (
                <Link
                  href="/social"
                  className="text-xs font-medium text-amber-300 underline hover:text-amber-200"
                >
                  Conecta tu canal YouTube para publicación real ({youtubeAccountName || "Modo simulación"})
                </Link>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedReadyIds.length > 0 && (
                <>
                  <div className="flex items-center gap-1 rounded-xl border border-slate-700 bg-[#06080D] p-1 text-xs">
                    {(
                      [
                        { value: "public", label: "Público" },
                        { value: "unlisted", label: "No listado" },
                        { value: "private", label: "Privado" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setPrivacyStatus(opt.value)}
                        className={`rounded-lg px-2.5 py-1 font-medium transition ${
                          privacyStatus === opt.value
                            ? "bg-amber-400 text-slate-950"
                            : "text-slate-300 hover:text-white"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setScheduleEnabled((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                      scheduleEnabled
                        ? "border-indigo-400 bg-indigo-500/20 text-indigo-200"
                        : "border-slate-700 bg-[#06080D] text-slate-300 hover:text-white"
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
                      className="rounded-xl border border-slate-700 bg-[#06080D] px-3 py-1.5 text-xs text-white outline-none focus:border-amber-400"
                    />
                  )}

                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulkAction("publish")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-red-500 disabled:opacity-50"
                  >
                    {bulkBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <UploadCloud className="h-3.5 w-3.5" />
                    )}
                    {scheduleEnabled
                      ? `Programar subida (${selectedReadyIds.length})`
                      : `Subir a YouTube (${selectedReadyIds.length})`}
                  </button>
                </>
              )}

              {selectedRunningIds.length > 0 && (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void runBulkAction("cancel")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Cancelar ({selectedRunningIds.length})
                </button>
              )}

              <div className="ml-auto flex items-center gap-2">
                {confirmDelete ? (
                  <>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => void runBulkAction("delete")}
                      className="rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-500"
                    >
                      Confirmar borrar ({selectedIds.size})
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-300"
                    >
                      No
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-500/15 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Eliminar
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSelectedIds(new Set());
                    setConfirmDelete(false);
                  }}
                  className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:text-white"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
