"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { isRealExternalPostUrl } from "@/lib/publishUrls";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  ExternalLink,
  Film,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  Video,
  X,
  XCircle,
} from "lucide-react";
import {
  analyzeTextLength,
  formatDurationLabel,
  type HyperframesThemeId,
  type TextLengthAnalysis,
} from "@video-gen/shared";
import { getClientCache, setClientCache } from "@/lib/desktopClientCache";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { CustomVideoComposer } from "@/components/CustomVideoComposer";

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

type ExecutionDecision = "series" | "single_summary" | "full_video" | "verbatim_script";

const EXAMPLES = [
  {
    label: "1 tema",
    text: "Creame un video sobre 3 secretos ocultos de los océanos profundos",
  },
  {
    label: "Lote de 3",
    text: "Creame 3 videos sobre historias reales de inventos accidentales que cambiaron el mundo",
  },
  {
    label: "Guion propio",
    text: "Usa este guion exacto: ¿Sabías que los pulpos tienen tres corazones? Dos bombean sangre a las branquias y uno al resto del cuerpo. Pero cuando nadan, ese corazón se detiene. ¡Suscríbete para más datos así!",
  },
  {
    label: "Desde un link",
    text: "Crea un Short atractivo explicando las ideas clave de este video: https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  },
];

const STATUS_META: Record<string, { label: string; dot: string; text: string }> = {
  draft: { label: "En cola", dot: "bg-gray-400", text: "text-gray-700" },
  researching: { label: "Investigando", dot: "bg-blue-600", text: "text-blue-700" },
  scripting: { label: "Guion", dot: "bg-blue-600", text: "text-blue-700" },
  planning_scenes: { label: "Escenas", dot: "bg-blue-600", text: "text-blue-700" },
  resolving_assets: { label: "Assets", dot: "bg-blue-600", text: "text-blue-700" },
  generating_audio: { label: "Voz TTS", dot: "bg-blue-600", text: "text-blue-700" },
  rendering: { label: "Renderizando", dot: "bg-blue-600", text: "text-blue-700" },
  preparing_copy: { label: "Copy SEO", dot: "bg-blue-600", text: "text-blue-700" },
  awaiting_approval: { label: "Listo para subir", dot: "bg-amber-500", text: "text-amber-700" },
  completed: { label: "Borrador listo", dot: "bg-emerald-600", text: "text-emerald-700" },
  approved: { label: "Subiendo", dot: "bg-blue-600", text: "text-blue-700" },
  published: { label: "Publicado", dot: "bg-emerald-600", text: "text-emerald-700" },
  failed: { label: "Error", dot: "bg-rose-600", text: "text-rose-700" },
  cancelled: { label: "Cancelado", dot: "bg-gray-400", text: "text-gray-600" },
};

const TERMINAL_STATUSES = new Set([
  "awaiting_approval",
  "completed",
  "published",
  "failed",
  "cancelled",
]);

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
  const router = useRouter();

  // Create composer state
  const [studioTab, setStudioTab] = useState<"short" | "custom">("short");
  const [prompt, setPrompt] = useState("");
  const [engineMode, setEngineMode] = useState<"auto" | "hyperframes_motion">("auto");
  const [hyperframesTheme, setHyperframesTheme] = useState<HyperframesThemeId>("editorial_glass");
  const [publishMode, setPublishMode] = useState<"review_first" | "auto_publish">("review_first");
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [pendingAnalysis, setPendingAnalysis] = useState<TextLengthAnalysis | null>(null);
  const [seriesCount, setSeriesCount] = useState<number>(5);

  // Video library state (hydrated immediately from in-memory tab cache)
  const cachedStudio = getClientCache<{
    projects: ProjectRow[];
    hasActiveYoutube: boolean;
    hasGeminiKey: boolean;
    youtubeAccountName: string | null;
    dryRunPublish: boolean;
  }>("studio:projects");
  const [projects, setProjects] = useState<ProjectRow[]>(() => cachedStudio?.projects ?? []);
  const [hasActiveYoutube, setHasActiveYoutube] = useState(
    () => cachedStudio?.hasActiveYoutube ?? true,
  );
  const [hasGeminiKey, setHasGeminiKey] = useState(() => cachedStudio?.hasGeminiKey ?? true);
  const [youtubeAccountName, setYoutubeAccountName] = useState<string | null>(
    () => cachedStudio?.youtubeAccountName ?? null,
  );
  const [dryRunPublish, setDryRunPublish] = useState(() => cachedStudio?.dryRunPublish ?? false);
  const [filter, setFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(() => !cachedStudio);

  // Bulk selection state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [privacyStatus, setPrivacyStatus] = useState<"private" | "unlisted" | "public">("public");
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduledFor, setScheduledFor] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const liveAnalysis = useMemo(() => {
    if (prompt.trim().length === 0) return null;
    return analyzeTextLength(prompt);
  }, [prompt]);

  const loadData = useCallback(async () => {
    const res = await fetch("/api/projects");
    if (res.ok) {
      const json = (await res.json()) as {
        projects: ProjectRow[];
        hasActiveYoutube?: boolean;
        hasGeminiKey?: boolean;
        youtubeAccountName?: string | null;
        dryRunPublish?: boolean;
      };
      const nextHasYt = typeof json.hasActiveYoutube === "boolean" ? json.hasActiveYoutube : true;
      const nextHasGemini = typeof json.hasGeminiKey === "boolean" ? json.hasGeminiKey : true;
      const nextYtName = json.youtubeAccountName ?? null;
      const nextDryRun = typeof json.dryRunPublish === "boolean" ? json.dryRunPublish : false;

      setProjects(json.projects);
      setHasActiveYoutube(nextHasYt);
      setHasGeminiKey(nextHasGemini);
      setYoutubeAccountName(nextYtName);
      setDryRunPublish(nextDryRun);
      setClientCache("studio:projects", {
        projects: json.projects,
        hasActiveYoutube: nextHasYt,
        hasGeminiKey: nextHasGemini,
        youtubeAccountName: nextYtName,
        dryRunPublish: nextDryRun,
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
    void fetch("/api/preferences")
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          json: {
            preferences?: {
              default_template?: string;
              studio_settings?: { visualPreset?: string; hyperframesTheme?: HyperframesThemeId };
            };
          } | null,
        ) => {
          const studioSettings = json?.preferences?.studio_settings;
          if (!studioSettings) return;
          if (studioSettings.hyperframesTheme) {
            setHyperframesTheme(studioSettings.hyperframesTheme);
          }
          if (
            studioSettings.visualPreset === "hyperframes_editorial" ||
            json?.preferences?.default_template === "hyperframes_motion"
          ) {
            setEngineMode("hyperframes_motion");
          }
        },
      )
      .catch(() => undefined);
    const supabase = createSupabaseBrowserClient();
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void loadData();
      }, 400);
    };

    const channel = supabase
      .channel("studio-dashboard-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "projects" }, scheduleRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "jobs" }, scheduleRefresh)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "publish_jobs" },
        scheduleRefresh,
      )
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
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

  async function submitCreation(decision?: ExecutionDecision, chosenCount?: number) {
    if (prompt.trim().length < 3) {
      setCreateError("Escribe un tema, pega un guion o comparte un enlace.");
      return;
    }

    setSubmitting(true);
    setCreateError(null);

    try {
      const res = await fetch("/api/ai/create-from-prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: prompt.trim(),
          publishMode,
          decision,
          seriesCount: decision === "series" ? chosenCount : undefined,
          templateId: engineMode === "hyperframes_motion" ? "hyperframes_motion" : undefined,
          hyperframesTheme: engineMode === "hyperframes_motion" ? hyperframesTheme : undefined,
        }),
      });
      const json = (await res.json()) as {
        mode?: "single" | "batch" | "needs_confirmation";
        projectId?: string;
        count?: number;
        analysis?: TextLengthAnalysis;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "No se pudo iniciar la creación");

      if (json.mode === "needs_confirmation" && json.analysis) {
        setPendingAnalysis(json.analysis);
        setSeriesCount(json.analysis.recommendedSeriesCount);
        setSubmitting(false);
        return;
      }

      if (json.mode === "single" && json.projectId) {
        router.push(`/projects/${json.projectId}`);
        return;
      }

      setPrompt("");
      setPendingAnalysis(null);
      setSubmitting(false);
      setFeedback({
        type: "ok",
        text: `${json.count || "Varios"} videos puestos en producción.`,
      });
      await loadData();
    } catch (err) {
      setCreateError((err as Error).message);
      setSubmitting(false);
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitCreation();
  }

  const availableSeriesOptions = pendingAnalysis
    ? Array.from(
        new Set(
          [2, 3, 5, 8, 12].filter((n) => n <= Math.max(2, pendingAnalysis.maxShortsPossible)),
        ),
      )
    : [3, 5];

  const perPartSeconds = pendingAnalysis
    ? Math.max(15, Math.round(pendingAnalysis.estimatedSeconds / Math.max(1, seriesCount)))
    : 50;

  const runningCount = useMemo(() => projects.filter(isProjectRunning).length, [projects]);
  const anyActivelyRunningJob = useMemo(
    () => projects.some((p) => p.latestJob?.status === "running"),
    [projects],
  );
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
        cancelledJobs?: number;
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
            : `${json.count} video(s) en cola de subida (${privacyStatus}${json.dryRun ? ", simulación" : ""}).`,
        });
      } else if (action === "cancel") {
        setFeedback({ type: "ok", text: `${json.count} proceso(s) cancelado(s).` });
      } else {
        setFeedback({
          type: "ok",
          text:
            (json.cancelledJobs ?? 0) > 0
              ? `${json.cancelledJobs} proceso(s) en curso cancelado(s) y ${json.count} proyecto(s) eliminado(s).`
              : `${json.count} proyecto(s) eliminado(s).`,
        });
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
    <div className={selectedIds.size > 0 ? "pb-36" : "pb-10"}>
      <main className="w-full max-w-[1400px] px-4 py-5 sm:px-7 sm:py-6">
        {/* Bloque 1: Compositor compacto arriba */}
        <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-gray-100 pb-3">
            <button
              type="button"
              onClick={() => {
                setStudioTab("short");
                setCreateError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                studioTab === "short"
                  ? "bg-zinc-900 text-white shadow-sm"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              ¿Qué Short quieres crear hoy?
            </button>
            <button
              type="button"
              onClick={() => {
                setStudioTab("custom");
                setCreateError(null);
                setPendingAnalysis(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                studioTab === "custom"
                  ? "bg-zinc-900 text-white shadow-sm"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900"
              }`}
            >
              <Film className="h-3.5 w-3.5" />
              ¿Qué video quieres producir hoy?
            </button>
          </div>

          {studioTab === "custom" ? (
            <CustomVideoComposer
              hasGeminiKey={hasGeminiKey}
              publishMode={publishMode}
              onPublishModeChange={setPublishMode}
            />
          ) : pendingAnalysis ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h1 className="font-display text-lg font-bold text-gray-900">
                    Guion extenso detectado ({pendingAnalysis.wordCount.toLocaleString()} palabras, ~
                    {pendingAnalysis.formattedDuration})
                  </h1>
                  <p className="text-xs text-gray-600">
                    Elige si quieres dividirlo en serie continua, resumirlo o narrarlo completo.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setPendingAnalysis(null);
                    setCreateError(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600 hover:text-gray-900"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Editar texto
                </button>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4">
                  <p className="text-xs font-bold text-blue-700">Recomendado</p>
                  <h2 className="mt-0.5 text-sm font-bold text-gray-900">
                    Serie investigada y guionizada
                  </h2>
                  <p className="mt-1 text-xs text-gray-600">
                    Cada episodio se investiga, contextualiza y redacta con intro, cuerpo y cierre.
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {availableSeriesOptions.map((n) => (
                      <button
                        key={n}
                        type="button"
                        disabled={submitting}
                        onClick={() => setSeriesCount(n)}
                        className={`rounded-md border px-2 py-0.5 font-mono text-xs font-semibold ${
                          seriesCount === n
                            ? "border-zinc-900 bg-zinc-900 text-white"
                            : "border-gray-300 bg-white text-gray-700"
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                    <span className="text-[11px] text-gray-600">
                      ~{formatDurationLabel(perPartSeconds)} c/u
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitCreation("series", seriesCount)}
                    className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-zinc-900 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Layers className="h-3.5 w-3.5" />
                    )}
                    Crear {seriesCount} episodios
                  </button>
                </div>

                <div className="flex flex-col justify-between rounded-xl border border-gray-200 bg-gray-50 p-4">
                  <div>
                    <h2 className="text-sm font-bold text-gray-900">1 Video resumen (~50 s)</h2>
                    <p className="mt-1 text-xs text-gray-600">
                      Investiga el tema y condensa las ideas clave en un guion completo.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitCreation("single_summary")}
                    className="mt-3 w-full rounded-lg border border-gray-300 bg-white py-2 text-xs font-semibold text-gray-900 hover:bg-gray-100 disabled:opacity-50"
                  >
                    Crear resumen
                  </button>
                </div>

                <div className="flex flex-col justify-between rounded-xl border border-gray-200 bg-gray-50 p-4">
                  <div>
                    <h2 className="text-sm font-bold text-gray-900">
                      Video desarrollado (~{Math.min(120, Math.max(45, pendingAnalysis.estimatedSeconds))} s)
                    </h2>
                    <p className="mt-1 text-xs text-gray-600">
                      Investiga y guioniza todo tu material con intro, contexto, desarrollo y cierre.
                    </p>
                  </div>
                  <div className="mt-3 space-y-1.5">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void submitCreation("full_video")}
                      className="w-full rounded-lg border border-gray-300 bg-white py-2 text-xs font-semibold text-gray-900 hover:bg-gray-100 disabled:opacity-50"
                    >
                      Desarrollar video completo
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void submitCreation("verbatim_script")}
                      className="w-full text-center text-[11px] font-medium text-gray-500 underline hover:text-gray-800 disabled:opacity-50"
                    >
                      ¿Ya es tu guion final? Narrar palabra por palabra
                    </button>
                  </div>
                </div>
              </div>

              {createError && (
                <p role="alert" className="text-xs font-medium text-rose-600">
                  {createError}
                </p>
              )}
            </div>
          ) : (
            <form onSubmit={handleFormSubmit} className="space-y-3">
              {!loading && !hasGeminiKey && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                  <span>
                    Para generar guiones y escenas con tu cuenta, primero agrega tu{" "}
                    <strong>Gemini API Key</strong> en Configuración (toma 1 minuto, paso a paso).
                  </span>
                  <Link
                    href="/settings"
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-zinc-900 px-3 py-1.5 font-semibold text-white hover:bg-zinc-800"
                  >
                    Configurar mis claves <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="studio-prompt"
                  className="font-display text-base font-bold text-gray-900"
                >
                  ¿Qué Short quieres crear hoy?
                </label>
                {liveAnalysis && (
                  <span className="font-mono text-xs text-gray-500">
                    {liveAnalysis.wordCount} palabras (~{liveAnalysis.formattedDuration})
                  </span>
                )}
              </div>

              <textarea
                id="studio-prompt"
                required
                rows={prompt.length > 180 ? 5 : 2}
                maxLength={50000}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Escribe una idea, pide varios videos (ej. 3 videos sobre...), pega tu guion o un enlace de YouTube..."
                className="w-full rounded-xl border border-gray-300 bg-gray-50/60 px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-500 transition focus:border-blue-600 focus:bg-white"
              />

              {createError && (
                <p role="alert" className="text-xs font-medium text-rose-600">
                  {createError}
                </p>
              )}

              <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-gray-600 sm:gap-x-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-gray-500">Ejemplos:</span>
                    {EXAMPLES.map((ex) => (
                      <button
                        key={ex.label}
                        type="button"
                        onClick={() => setPrompt(ex.text)}
                        className="font-medium text-blue-600 hover:underline"
                      >
                        {ex.label}
                      </button>
                    ))}
                  </div>

                  <span className="hidden text-gray-300 sm:inline">|</span>

                  <div className="inline-flex items-center rounded-lg border border-gray-200 bg-gray-100 p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setEngineMode("auto")}
                      className={`rounded-md px-2 py-1 transition ${
                        engineMode === "auto"
                          ? "bg-white text-gray-900 shadow-sm"
                          : "text-gray-600 hover:text-gray-900"
                      }`}
                    >
                      SVG / Predet.
                    </button>
                    <button
                      type="button"
                      onClick={() => setEngineMode("hyperframes_motion")}
                      className={`rounded-md px-2 py-1 transition ${
                        engineMode === "hyperframes_motion"
                          ? "bg-zinc-900 text-amber-300 shadow-sm"
                          : "text-gray-600 hover:text-gray-900"
                      }`}
                    >
                      HyperFrames GSAP
                    </button>
                  </div>

                  {engineMode === "hyperframes_motion" && (
                    <select
                      aria-label="Estilo visual HyperFrames"
                      value={hyperframesTheme}
                      onChange={(e) => setHyperframesTheme(e.target.value as HyperframesThemeId)}
                      className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-800"
                    >
                      <option value="editorial_glass">Estilo: Editorial Glass</option>
                      <option value="paper_halftone">Estilo: Paper &amp; Halftone (Vox)</option>
                      <option value="blueprint_tech">Estilo: Blueprint Técnico</option>
                      <option value="documentary_board">Estilo: Board Documental (Spotlight)</option>
                      <option value="cosmos_vector">Estilo: Cosmos Vectorial</option>
                      <option value="stickman_mentality">Estilo: Stickman Mentality (Viral)</option>
                    </select>
                  )}

                  <span className="hidden text-gray-300 sm:inline">|</span>

                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={publishMode === "auto_publish"}
                      onChange={(e) =>
                        setPublishMode(e.target.checked ? "auto_publish" : "review_first")
                      }
                      className="accent-zinc-900"
                    />
                    <span className="font-medium text-gray-700">Subir a YouTube al terminar</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-zinc-800 disabled:opacity-50 sm:w-auto"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {submitting ? "Creando..." : "Crear video"}
                </button>
              </div>
            </form>
          )}
        </section>

        {feedback && (
          <div
            role="status"
            className={`mt-5 flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
              feedback.type === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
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

        {/* Bloque 2: Lista de videos */}
        <section className="mt-8" aria-live="polite">
          <div className="flex flex-col gap-3 border-b border-gray-200 pb-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex items-center gap-4 overflow-x-auto pb-1 sm:flex-wrap sm:gap-5 sm:pb-0">
              {[
                { id: "all", label: `Todos (${projects.length})` },
                { id: "running", label: `En proceso (${runningCount})` },
                { id: "approval", label: `Listos (${readyToUploadIds.length})` },
                { id: "published", label: `Publicados (${publishedCount})` },
                { id: "inactive", label: "Errores" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`whitespace-nowrap border-b-2 pb-1 text-xs font-semibold transition sm:text-sm ${
                    filter === tab.id
                      ? "border-zinc-900 text-gray-900"
                      : "border-transparent text-gray-500 hover:text-gray-900"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <Link
                href="/social"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600 hover:text-gray-900"
              >
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    hasActiveYoutube && !dryRunPublish ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                <span className="truncate max-w-[220px]">
                  {hasActiveYoutube
                    ? dryRunPublish
                      ? `${youtubeAccountName || "YouTube"} (Simulación)`
                      : youtubeAccountName || "YouTube conectado"
                    : "YouTube sin conectar (Simulación)"}
                </span>
              </Link>

              {projects.length > 2 && (
                <div className="relative w-full sm:w-44">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar..."
                    aria-label="Buscar proyectos"
                    className="w-full rounded-lg border border-gray-300 bg-white py-1.5 pl-8 pr-2.5 text-xs text-gray-900 placeholder-gray-400 focus:border-blue-600 sm:py-1"
                  />
                </div>
              )}

              {readyToUploadIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set(readyToUploadIds))}
                  className="text-xs font-semibold text-blue-600 hover:underline"
                >
                  Seleccionar listos
                </button>
              )}

              <button
                type="button"
                onClick={() => void loadData()}
                aria-label="Actualizar lista"
                className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-200/60 hover:text-gray-900"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {loading ? (
            <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="flex gap-3.5 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm"
                >
                  <div className="aspect-[9/16] w-[72px] shrink-0 animate-pulse rounded-lg bg-gray-200" />
                  <div className="flex-1 space-y-2.5 py-1">
                    <div className="h-4 w-3/4 animate-pulse rounded bg-gray-200" />
                    <div className="h-3 w-1/2 animate-pulse rounded bg-gray-100" />
                    <div className="mt-6 h-2 w-full animate-pulse rounded-full bg-gray-100" />
                  </div>
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-gray-300 bg-white py-14 text-center">
              <Video className="mx-auto h-7 w-7 text-gray-400" />
              <p className="mt-3 text-sm font-semibold text-gray-900">
                {searchQuery ? "Sin resultados para tu búsqueda" : "Todavía no hay videos aquí"}
              </p>
              <p className="mt-1 text-xs text-gray-500">
                {searchQuery
                  ? "Prueba con otro término."
                  : "Escribe arriba tu primera idea y pulsa Crear video."}
              </p>
            </div>
          ) : (
            <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filtered.map((p) => {
                const selected = selectedIds.has(p.id);
                const running = isProjectRunning(p);
                const statusInfo = STATUS_META[p.status] ?? {
                  label: p.status,
                  dot: "bg-blue-600",
                  text: "text-blue-700",
                };
                const pct = Math.max(
                  0,
                  Math.min(100, p.latestJob?.progress ?? (p.final_video_url ? 100 : 5)),
                );

                return (
                  <article
                    key={p.id}
                    className={`flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border bg-white p-3.5 shadow-sm transition sm:p-4 ${
                      selected
                        ? "border-zinc-900 ring-1 ring-zinc-900"
                        : "border-gray-200 hover:border-gray-300"
                    }`}
                  >
                    <div className="flex min-w-0 gap-3 sm:gap-3.5">
                      <Link
                        href={`/projects/${p.id}`}
                        className="relative flex aspect-[9/16] w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-900 text-white sm:w-[72px]"
                        aria-label={`Abrir ${p.title}`}
                      >
                        {p.thumbnail_url ? (
                          <img
                            src={p.thumbnail_url}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        ) : running ? (
                          <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                        ) : p.final_video_url ? (
                          <Film className="h-4 w-4 text-gray-300" />
                        ) : (
                          <Video className="h-4 w-4 text-gray-500" />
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
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                                selected
                                  ? "border-zinc-900 bg-zinc-900 text-white"
                                  : "border-gray-300 bg-white text-transparent hover:border-zinc-600"
                              }`}
                            >
                              {selected && <Check className="h-3 w-3 stroke-[3]" />}
                            </button>

                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${statusInfo.text}`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${statusInfo.dot}`} />
                              {statusInfo.label}
                            </span>
                          </div>

                          {p.duration_seconds && (
                            <span className="font-mono text-[11px] text-gray-500">
                              {formatDurationLabel(p.duration_seconds)}
                            </span>
                          )}
                        </div>

                        <Link href={`/projects/${p.id}`} className="group mt-2 block min-w-0">
                          <h3 className="line-clamp-2 break-words font-display text-sm font-bold leading-snug text-gray-900 group-hover:text-blue-600">
                            {p.title}
                          </h3>
                          <p className="mt-1 line-clamp-2 break-words text-xs text-gray-600">
                            {p.topic}
                          </p>
                        </Link>
                      </div>
                    </div>

                    {running && (
                      <div className="mt-3 pt-1">
                        <div className="flex items-center justify-between text-[11px] text-gray-600">
                          <span className="truncate">
                            {p.latestJob?.progress_message ||
                              (p.latestJob?.status === "queued" &&
                              pct === 0 &&
                              Date.now() - new Date(p.created_at).getTime() > 45_000
                                ? anyActivelyRunningJob
                                  ? "En cola (esperando turno — otro video en proceso)"
                                  : "En cola (esperando worker encendido)"
                                : p.current_stage)}
                          </span>
                          <span className="font-mono font-semibold text-gray-900">{pct}%</span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
                          <div
                            className="h-full rounded-full bg-blue-600 transition-all duration-500"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {p.status === "failed" && p.error_message && (
                      <p className="mt-2.5 line-clamp-2 text-[11px] text-rose-600">
                        {p.error_message}
                      </p>
                    )}

                    {p.youtubePublish?.status === "scheduled" && p.youtubePublish.scheduled_for && (
                      <p className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-700">
                        <Calendar className="h-3 w-3" />
                        Programado: {new Date(p.youtubePublish.scheduled_for).toLocaleString()}
                      </p>
                    )}

                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-gray-100 pt-2.5 text-xs">
                      <div className="flex items-center gap-3">
                        {running && (
                          <button
                            type="button"
                            disabled={bulkBusy}
                            onClick={() => void runBulkAction("cancel", [p.id])}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline disabled:opacity-50"
                          >
                            <XCircle className="h-3 w-3" />
                            Cancelar
                          </button>
                        )}
                        {isRealExternalPostUrl(p.youtubePublish?.external_post_url, p.youtubePublish?.dry_run) && (
                          <a
                            href={p.youtubePublish!.external_post_url!}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                          >
                            YouTube <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>

                      <Link
                        href={`/projects/${p.id}`}
                        className="ml-auto inline-flex items-center gap-1 font-semibold text-gray-900 hover:text-blue-600"
                      >
                        {p.final_video_url ? "Abrir" : "Ver"}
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

      {selectedIds.size > 0 && (
        <div className="fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 mx-auto max-w-4xl px-3 sm:px-4 md:left-[216px]">
          <div className="flex flex-col gap-3 rounded-2xl border border-gray-300 bg-white/95 p-3.5 shadow-xl backdrop-blur-md sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3 font-medium text-gray-700">
                <span className="font-bold text-gray-900">{selectedIds.size} seleccionado(s)</span>
                {selectedReadyIds.length > 0 && (
                  <span className="text-emerald-700">
                    {selectedReadyIds.length} listo(s) para subir
                  </span>
                )}
                {selectedRunningIds.length > 0 && (
                  <span className="text-blue-700">{selectedRunningIds.length} en proceso</span>
                )}
              </div>

              {!hasActiveYoutube && selectedReadyIds.length > 0 && (
                <Link href="/social" className="font-semibold text-blue-600 underline">
                  Conecta YouTube para subida real ({youtubeAccountName || "Simulación"})
                </Link>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedReadyIds.length > 0 && (
                <>
                  <select
                    aria-label="Visibilidad en YouTube"
                    value={privacyStatus}
                    onChange={(e) =>
                      setPrivacyStatus(e.target.value as "private" | "unlisted" | "public")
                    }
                    className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-900"
                  >
                    <option value="public">Público</option>
                    <option value="unlisted">No listado</option>
                    <option value="private">Privado</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => setScheduleEnabled((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                      scheduleEnabled
                        ? "border-blue-300 bg-blue-50 text-blue-700"
                        : "border-gray-300 bg-white text-gray-700"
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
                      aria-label="Fecha y hora de publicación"
                      className="w-full max-w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900 sm:w-auto sm:py-1"
                    />
                  )}

                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulkAction("publish")}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 sm:w-auto sm:py-1.5"
                  >
                    {bulkBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <UploadCloud className="h-3.5 w-3.5" />
                    )}
                    {scheduleEnabled
                      ? `Programar (${selectedReadyIds.length})`
                      : `Subir a YouTube (${selectedReadyIds.length})`}
                  </button>
                </>
              )}

              {selectedRunningIds.length > 0 && (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void runBulkAction("cancel")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50"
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
                      className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                    >
                      {selectedRunningIds.length > 0
                        ? `Cancelar y eliminar (${selectedIds.size})`
                        : `Confirmar (${selectedIds.size})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs text-gray-700"
                    >
                      No
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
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
                  className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-gray-600 hover:text-gray-900"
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
