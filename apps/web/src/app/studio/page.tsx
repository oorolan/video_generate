"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  Check,
  CheckSquare,
  ExternalLink,
  Film,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
  Video,
  X,
  XCircle,
} from "lucide-react";
import { STAGE_ORDER, formatDurationLabel } from "@video-gen/shared";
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
  draft: { label: "En cola", badge: "border-slate-700 bg-slate-800/80 text-slate-300" },
  researching: { label: "Investigando", badge: "border-sky-500/30 bg-sky-500/15 text-sky-300" },
  scripting: { label: "Guion", badge: "border-sky-500/30 bg-sky-500/15 text-sky-300" },
  planning_scenes: { label: "Escenas", badge: "border-sky-500/30 bg-sky-500/15 text-sky-300" },
  resolving_assets: { label: "Assets", badge: "border-sky-500/30 bg-sky-500/15 text-sky-300" },
  generating_audio: { label: "Voz TTS", badge: "border-sky-500/30 bg-sky-500/15 text-sky-300" },
  rendering: { label: "Renderizando", badge: "border-indigo-500/30 bg-indigo-500/15 text-indigo-300" },
  preparing_copy: { label: "Copy SEO", badge: "border-sky-500/30 bg-sky-500/15 text-sky-300" },
  awaiting_approval: {
    label: "Listo para subir",
    badge: "border-amber-400/40 bg-amber-400/15 text-amber-300",
  },
  approved: {
    label: "Subiendo a YouTube",
    badge: "border-sky-500/30 bg-sky-500/15 text-sky-300",
  },
  published: {
    label: "Publicado",
    badge: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  },
  failed: {
    label: "Error",
    badge: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  },
  cancelled: {
    label: "Cancelado",
    badge: "border-slate-700 bg-slate-800 text-slate-400",
  },
};

const BATCH_STATUS_LABEL: Record<string, string> = {
  queued: "En cola",
  dispatched: "En marcha",
  completed: "Completado",
  failed: "Con errores",
};

const TEMPLATE_LABELS: Record<string, string> = {
  animated_story: "Historia animada",
  narrative_scenes: "Escenas narrativas",
  gameplay_pixelated: "Gameplay retro",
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
  const [searchQuery, setSearchQuery] = useState("");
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

  useEffect(() => {
    setSelectedIds((prev) => {
      const valid = new Set(projects.map((p) => p.id));
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [projects]);

  const runningCount = useMemo(() => projects.filter(isProjectRunning).length, [projects]);
  const readyToUploadIds = useMemo(
    () => projects.filter((p) => isProjectReadyToUpload(p) && !isProjectRunning(p)).map((p) => p.id),
    [projects],
  );
  const publishedCount = useMemo(
    () => projects.filter((p) => p.status === "published").length,
    [projects],
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (q && !p.title.toLowerCase().includes(q) && !p.topic.toLowerCase().includes(q)) {
        return false;
      }
      if (filter === "all") return true;
      if (filter === "running") return isProjectRunning(p);
      if (filter === "approval") return isProjectReadyToUpload(p) && !isProjectRunning(p);
      if (filter === "published") return p.status === "published";
      if (filter === "inactive") return p.status === "failed" || p.status === "cancelled";
      return true;
    });
  }, [projects, filter, searchQuery]);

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
    <div className="min-h-screen pb-32">
      <Navbar />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {/* Cabecera operativa */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-6">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white">
              Mis Videos
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Controla la producción en vivo, revisa el render 9:16 o publica varios Shorts en lote.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-vf-panel px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-slate-700 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Actualizar
            </button>
            <Link
              href="/studio/new"
              className="inline-flex items-center gap-1.5 rounded-xl bg-vf-tally px-4 py-2 text-sm font-bold text-slate-950 shadow-sm shadow-amber-500/20 transition hover:bg-amber-300"
            >
              <Plus className="h-4 w-4 stroke-[2.5]" />
              Crear video
            </Link>
          </div>
        </div>

        {/* Estado de canal y métricas rápidas */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-vf-panel px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-slate-300">
              En proceso:{" "}
              <strong className="font-mono text-sky-300">{runningCount}</strong>
            </span>
            <span className="text-slate-300">
              Listos para subir:{" "}
              <strong className="font-mono text-amber-300">{readyToUploadIds.length}</strong>
            </span>
            <span className="text-slate-300">
              Publicados:{" "}
              <strong className="font-mono text-emerald-300">{publishedCount}</strong>
            </span>
          </div>

          <Link
            href="/social"
            className="inline-flex items-center gap-2 text-xs text-slate-300 transition hover:text-white"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                hasActiveYoutube ? "bg-emerald-400" : "bg-amber-400"
              }`}
            />
            {hasActiveYoutube
              ? `Canal conectado: ${youtubeAccountName || "YouTube"}`
              : "Canal YouTube sin conectar (modo simulación)"}
          </Link>
        </div>

        {feedback && (
          <div
            role="status"
            className={`mt-4 flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
              feedback.type === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/40 bg-rose-500/10 text-rose-200"
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Cerrar aviso"
              className="rounded p-1 opacity-75 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Buscador y filtros */}
        <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "all", label: `Todos (${projects.length})` },
              { id: "running", label: `En proceso (${runningCount})` },
              { id: "approval", label: `Listos para subir (${readyToUploadIds.length})` },
              { id: "published", label: `Publicados (${publishedCount})` },
              { id: "inactive", label: "Cancelados / Error" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  filter === tab.id
                    ? "bg-vf-tally font-semibold text-slate-950"
                    : "border border-slate-800 bg-vf-panel text-slate-300 hover:border-slate-700 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {projects.length > 0 && (
              <div className="relative flex-1 sm:w-60 sm:flex-initial">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar título o tema..."
                  aria-label="Buscar proyectos"
                  className="w-full rounded-lg border border-slate-800 bg-vf-panel py-1.5 pl-8 pr-3 text-xs text-white placeholder-slate-500 focus:border-amber-400"
                />
              </div>
            )}

            {readyToUploadIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set(readyToUploadIds))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 text-xs font-medium text-amber-300 transition hover:bg-amber-400/20"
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
                className="rounded-lg border border-slate-800 bg-vf-panel px-3 py-1.5 text-xs text-slate-300 transition hover:border-slate-700 hover:text-white"
              >
                {filtered.every((p) => selectedIds.has(p.id))
                  ? "Deseleccionar"
                  : "Seleccionar todos"}
              </button>
            )}
          </div>
        </div>

        {/* Series y lotes recientes */}
        {batches.length > 0 && (
          <section className="mt-6">
            <h2 className="mb-3 flex items-center gap-2 font-display text-sm font-semibold text-slate-200">
              <Layers className="h-4 w-4 text-amber-400" />
              Series y lotes recientes
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {batches.slice(0, 3).map((b) => (
                <div
                  key={b.id}
                  className="rounded-xl border border-slate-800/80 bg-vf-panel p-4 text-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-md bg-vf-elevated px-2 py-0.5 font-mono text-xs text-amber-300">
                      {b.requested_count} videos
                    </span>
                    <span className="text-xs text-slate-400">
                      {BATCH_STATUS_LABEL[b.status] ?? b.status}
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-200">
                    {b.prompt}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Rejilla de proyectos */}
        <section className="mt-7" aria-live="polite">
          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="h-52 animate-pulse rounded-2xl border border-slate-800/80 bg-vf-panel"
                />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-vf-panel/60 p-12 text-center">
              <Video className="mx-auto h-8 w-8 text-slate-500" />
              <h3 className="mt-3 font-display text-lg font-semibold text-white">
                {searchQuery
                  ? "No hay videos que coincidan con tu búsqueda"
                  : "No hay videos en esta vista"}
              </h3>
              <p className="mt-1 text-sm text-slate-400">
                {searchQuery
                  ? "Prueba con otro término o limpia el filtro."
                  : "Crea tu primer Short, una serie continua o pega un enlace para empezar."}
              </p>
              {!searchQuery && (
                <Link
                  href="/studio/new"
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-vf-tally px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-amber-300"
                >
                  <Plus className="h-4 w-4" />
                  Crear ahora
                </Link>
              )}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filtered.map((p) => {
                const selected = selectedIds.has(p.id);
                const running = isProjectRunning(p);
                const statusInfo = STATUS_META[p.status] ?? {
                  label: p.status,
                  badge: "border-sky-500/30 bg-sky-500/15 text-sky-300",
                };
                const pct = Math.max(
                  0,
                  Math.min(100, p.latestJob?.progress ?? (p.final_video_url ? 100 : 5)),
                );
                const liveMessage =
                  p.latestJob?.progress_message ||
                  (running ? `Etapa actual: ${p.current_stage}` : null);
                const stageIdx = STAGE_ORDER.indexOf(
                  p.current_stage as (typeof STAGE_ORDER)[number],
                );

                return (
                  <article
                    key={p.id}
                    className={`flex flex-col justify-between rounded-2xl border bg-vf-panel p-4 transition ${
                      selected
                        ? "border-amber-400 ring-1 ring-amber-400/40"
                        : "border-slate-800/80 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex gap-3.5">
                      {/* Mini visor vertical 9:16 */}
                      <Link
                        href={`/projects/${p.id}`}
                        className="relative flex aspect-[9/16] w-20 shrink-0 flex-col items-center justify-between overflow-hidden rounded-xl border border-slate-800 bg-vf-inset p-2"
                        aria-label={`Abrir ${p.title}`}
                      >
                        {p.thumbnail_url ? (
                          <img
                            src={p.thumbnail_url}
                            alt=""
                            className="absolute inset-0 h-full w-full object-cover opacity-80 transition hover:opacity-100"
                          />
                        ) : (
                          <>
                            <span className="font-mono text-[9px] text-slate-500">9:16</span>
                            {running ? (
                              <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
                            ) : p.final_video_url ? (
                              <Film className="h-5 w-5 text-amber-400" />
                            ) : (
                              <Video className="h-5 w-5 text-slate-600" />
                            )}
                            <span className="font-mono text-[10px] text-slate-300">
                              {p.duration_seconds ? formatDurationLabel(p.duration_seconds) : "--"}
                            </span>
                          </>
                        )}
                      </Link>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => toggleSelect(p.id)}
                              aria-label={`Seleccionar ${p.title}`}
                              aria-pressed={selected}
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition ${
                                selected
                                  ? "border-amber-400 bg-vf-tally text-slate-950"
                                  : "border-slate-600 bg-vf-inset text-transparent hover:border-amber-400"
                              }`}
                            >
                              {selected && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                            </button>

                            <span
                              className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusInfo.badge}`}
                            >
                              {statusInfo.label}
                            </span>
                          </div>

                          <span className="truncate font-mono text-[11px] text-slate-400">
                            {p.duration_seconds
                              ? formatDurationLabel(p.duration_seconds)
                              : TEMPLATE_LABELS[p.template_id] || p.template_id}
                          </span>
                        </div>

                        <Link href={`/projects/${p.id}`} className="group mt-2.5 block">
                          <h3 className="line-clamp-2 font-display text-base font-bold leading-snug text-white transition group-hover:text-amber-300">
                            {p.title}
                          </h3>
                          <p className="mt-1 line-clamp-2 text-xs text-slate-400">{p.topic}</p>
                        </Link>
                      </div>
                    </div>

                    {running && (
                      <div className="mt-3.5 rounded-xl border border-sky-500/20 bg-sky-500/[0.06] p-3">
                        <div className="flex items-center justify-between text-[11px] text-sky-200">
                          <span className="font-medium">Produciendo</span>
                          <span className="font-mono font-semibold">{pct}%</span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full rounded-full bg-vf-tally transition-all duration-500"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                        <div className="mt-2 flex items-center gap-1" aria-hidden="true">
                          {STAGE_ORDER.slice(0, 7).map((st, idx) => (
                            <span
                              key={st}
                              className={`h-1 flex-1 rounded-full ${
                                stageIdx > idx
                                  ? "bg-emerald-400"
                                  : stageIdx === idx
                                    ? "bg-amber-400"
                                    : "bg-slate-800"
                              }`}
                            />
                          ))}
                        </div>
                        {liveMessage && (
                          <p className="mt-1.5 line-clamp-1 text-[11px] text-slate-300">
                            {liveMessage}
                          </p>
                        )}
                      </div>
                    )}

                    {p.status === "failed" && p.error_message && (
                      <p className="mt-3 line-clamp-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
                        {p.error_message}
                      </p>
                    )}

                    {p.youtubePublish?.status === "scheduled" && p.youtubePublish.scheduled_for && (
                      <p className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-[11px] text-indigo-200">
                        <Calendar className="h-3 w-3" />
                        Programado: {new Date(p.youtubePublish.scheduled_for).toLocaleString()}
                      </p>
                    )}

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-xs">
                      <div className="flex items-center gap-2">
                        {running && (
                          <button
                            type="button"
                            disabled={bulkBusy}
                            onClick={() => void runBulkAction("cancel", [p.id])}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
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
                        className="ml-auto inline-flex items-center gap-1 font-semibold text-amber-300 transition hover:text-amber-200"
                      >
                        {p.final_video_url ? "Abrir estudio" : "Ver detalle"}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Dock flotante de acciones en lote */}
      {selectedIds.size > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-50 mx-auto max-w-4xl px-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-amber-400/50 bg-vf-panel/95 p-4 shadow-2xl shadow-black/80 backdrop-blur-md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-white">
                <span className="rounded-full bg-vf-tally px-2.5 py-0.5 text-slate-950">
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
                  <div className="flex items-center gap-1 rounded-xl border border-slate-700 bg-vf-inset p-1 text-xs">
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
                            ? "bg-vf-tally text-slate-950"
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
                        : "border-slate-700 bg-vf-inset text-slate-300 hover:text-white"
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
                      aria-label="Fecha y hora de publicación"
                      className="rounded-xl border border-slate-700 bg-vf-inset px-3 py-1.5 text-xs text-white focus:border-amber-400"
                    />
                  )}

                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulkAction("publish")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-vf-youtube px-4 py-2 text-xs font-bold text-white transition hover:bg-red-500 disabled:opacity-50"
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
                      className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-500"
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
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/15 disabled:opacity-50"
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
