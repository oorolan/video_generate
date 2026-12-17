"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Eye,
  Film,
  Layers,
  Link2,
  Loader2,
  Sparkles,
  Type as TypeIcon,
  UploadCloud,
  Zap,
} from "lucide-react";
import {
  analyzeTextLength,
  formatDurationLabel,
  type TextLengthAnalysis,
} from "@video-gen/shared";
import { Navbar } from "@/components/Navbar";

const EXAMPLES = [
  {
    label: "1 tema",
    hint: "Short único",
    icon: Sparkles,
    text: "Creame un video sobre 3 secretos ocultos de los océanos profundos",
  },
  {
    label: "Lote de 3",
    hint: "Serie de ideas",
    icon: Layers,
    text: "Creame 3 videos sobre historias reales de inventos accidentales que cambiaron el mundo",
  },
  {
    label: "Con mi guion",
    hint: "Locución literal",
    icon: TypeIcon,
    text: "Usa este guion exacto: ¿Sabías que los pulpos tienen tres corazones? Dos bombean sangre a las branquias y uno al resto del cuerpo. Pero cuando nadan, ese corazón se detiene. ¡Suscríbete para más datos así!",
  },
  {
    label: "Desde un link",
    hint: "Resumen de URL",
    icon: Link2,
    text: "Crea un Short atractivo explicando las ideas clave de este video: https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  },
];

type ExecutionDecision = "series" | "single_summary" | "full_video";

export default function NewStudioProjectPage() {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [publishMode, setPublishMode] = useState<"review_first" | "auto_publish">("review_first");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingAnalysis, setPendingAnalysis] = useState<TextLengthAnalysis | null>(null);
  const [seriesCount, setSeriesCount] = useState<number>(5);

  const liveAnalysis = useMemo(() => {
    if (prompt.trim().length === 0) return null;
    return analyzeTextLength(prompt);
  }, [prompt]);

  async function submitCreation(decision?: ExecutionDecision, chosenCount?: number) {
    if (prompt.trim().length < 3) {
      setError("Escribe un tema, pega un guion o comparte un enlace para continuar.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/ai/create-from-prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: prompt.trim(),
          publishMode,
          decision,
          seriesCount: decision === "series" ? chosenCount : undefined,
        }),
      });
      const json = (await res.json()) as {
        mode?: "single" | "batch" | "needs_confirmation";
        projectId?: string;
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
      } else {
        router.push("/studio");
      }
    } catch (err) {
      setError((err as Error).message);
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

  return (
    <div className="min-h-screen">
      <Navbar />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <div className="vf-enter">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-medium text-amber-300">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            Mesa de dirección semántica 9:16
          </div>

          <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
            ¿Qué Short quieres producir hoy?
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-300">
            Describe una idea, pide varios temas a la vez, pega un guion completo o comparte un
            enlace. La IA define título, escenas animadas, voz neural y etiquetas automáticamente.
          </p>
        </div>

        {pendingAnalysis ? (
          <section className="vf-enter mt-8 space-y-6 rounded-2xl border border-slate-800/80 bg-vf-panel p-6 shadow-2xl shadow-black/60 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-300">
                <Clock className="h-3.5 w-3.5" />
                Guion extenso: {pendingAnalysis.wordCount.toLocaleString()} palabras · ~
                {pendingAnalysis.formattedDuration} estimados
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setPendingAnalysis(null);
                  setError(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-vf-inset px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-700 hover:text-white disabled:opacity-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Editar texto
              </button>
            </div>

            <div>
              <h2 className="font-display text-xl font-bold text-white">
                Elige cómo convertir este guion
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Con el texto completo salen hasta{" "}
                <span className="font-semibold text-amber-300">
                  ~{pendingAnalysis.maxShortsPossible} Shorts de ~50 s
                </span>
                .
              </p>
            </div>

            {/* Opción A: Serie continua */}
            <div className="rounded-2xl border border-amber-400/50 bg-amber-400/[0.06] p-5">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 rounded-xl bg-amber-400/20 p-2.5 text-amber-300">
                  <Layers className="h-4 w-4" />
                </div>
                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-base font-bold text-white">
                      Serie continua por partes (Parte 1, 2, 3...)
                    </h3>
                    <span className="rounded-full bg-vf-tally px-2.5 py-0.5 text-[11px] font-bold text-slate-950">
                      Recomendado
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    Divide la historia en episodios seguidos respetando el orden narrativo sin
                    cortar frases a la mitad.
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-300">Cantidad de partes:</span>
                {availableSeriesOptions.map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={submitting}
                    onClick={() => setSeriesCount(n)}
                    className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition ${
                      seriesCount === n
                        ? "border-amber-400 bg-vf-tally text-slate-950"
                        : "border-slate-700/80 bg-vf-inset text-slate-300 hover:border-amber-400/50"
                    }`}
                  >
                    {n} videos
                  </button>
                ))}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-vf-inset px-3.5 py-2.5 text-xs">
                <span className="text-slate-300">
                  Duración estimada por episodio:{" "}
                  <strong className="font-mono text-white">
                    ~{formatDurationLabel(perPartSeconds)}
                  </strong>
                </span>
                <span className={perPartSeconds <= 65 ? "text-emerald-400" : "text-amber-300"}>
                  {perPartSeconds <= 65
                    ? "Ritmo ideal para YouTube Shorts"
                    : "Añade más partes para episodios más breves"}
                </span>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitCreation("series", seriesCount)}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-vf-tally py-3 text-sm font-bold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Layers className="h-4 w-4" />
                )}
                Crear serie continua ({seriesCount} videos de ~{formatDurationLabel(perPartSeconds)})
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-vf-inset p-4">
                <div>
                  <div className="flex items-center gap-2 font-display text-sm font-bold text-white">
                    <Zap className="h-4 w-4 text-sky-400" />1 Short resumen (~50 s)
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    Condensa las ideas clave de tu texto en un único Short directo.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitCreation("single_summary")}
                  className="mt-4 w-full rounded-xl border border-sky-400/40 bg-sky-500/15 py-2.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-50"
                >
                  Crear 1 Short (~50 s)
                </button>
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-vf-inset p-4">
                <div>
                  <div className="flex items-center gap-2 font-display text-sm font-bold text-white">
                    <Film className="h-4 w-4 text-indigo-400" />
                    Video completo (~{pendingAnalysis.formattedDuration})
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    Narra todo el texto íntegro en un solo video.{" "}
                    {pendingAnalysis.estimatedSeconds > 180
                      ? "YouTube lo clasificará como video largo según su duración."
                      : ""}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitCreation("full_video")}
                  className="mt-4 w-full rounded-xl border border-slate-700 bg-vf-elevated py-2.5 text-xs font-semibold text-slate-100 transition hover:bg-slate-700 disabled:opacity-50"
                >
                  Crear completo (~{pendingAnalysis.formattedDuration})
                </button>
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
              >
                {error}
              </p>
            )}
          </section>
        ) : (
          <form
            onSubmit={handleFormSubmit}
            className="vf-enter mt-8 space-y-6 rounded-2xl border border-slate-800/80 bg-vf-panel p-6 shadow-2xl shadow-black/60 sm:p-7"
          >
            <div>
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="studio-prompt" className="text-xs font-semibold text-slate-200">
                  Instrucción, guion o enlace de referencia
                </label>
                {liveAnalysis && (
                  <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
                    <span>{liveAnalysis.wordCount} palabras</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-300">~{liveAnalysis.formattedDuration}</span>
                    {liveAnalysis.isLongText && (
                      <span className="rounded bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                        Guion largo (ofrecerá serie)
                      </span>
                    )}
                  </div>
                )}
              </div>

              <textarea
                id="studio-prompt"
                required
                rows={6}
                maxLength={50000}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ejemplo: Creame un video sobre 3 misterios de Minecraft, pide 3 videos sobre un tema o pega aquí tu guion completo..."
                className="w-full rounded-xl border border-slate-700/80 bg-vf-inset px-4 py-3.5 text-sm leading-relaxed text-white placeholder-slate-500 transition focus:border-amber-400"
              />

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>Acepta temas individuales, lotes de 2 a 5 videos, guiones largos o enlaces.</span>
                <span className="font-mono">{prompt.length.toLocaleString()} / 50,000</span>
              </div>

              <div className="mt-4 grid gap-2 sm:grid-cols-4">
                {EXAMPLES.map((ex) => {
                  const Icon = ex.icon;
                  return (
                    <button
                      key={ex.label}
                      type="button"
                      onClick={() => setPrompt(ex.text)}
                      className="flex flex-col items-start rounded-xl border border-slate-800 bg-vf-inset p-3 text-left transition hover:border-amber-400/50 hover:bg-vf-elevated"
                    >
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                        <Icon className="h-3.5 w-3.5 text-amber-400" />
                        {ex.label}
                      </span>
                      <span className="mt-0.5 text-[11px] text-slate-400">{ex.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-slate-800/80 pt-5">
              <p className="mb-3 text-xs font-semibold text-slate-200">
                Cuando termine la producción del video
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setPublishMode("review_first")}
                  className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                    publishMode === "review_first"
                      ? "border-amber-400 bg-amber-400/10"
                      : "border-slate-800 bg-vf-inset hover:border-slate-700"
                  }`}
                >
                  <Eye
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      publishMode === "review_first" ? "text-amber-400" : "text-slate-400"
                    }`}
                  />
                  <div>
                    <p className="text-sm font-semibold text-white">Revisar primero</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Ves el MP4 final, ajustas el título o hashtags y decides cuándo subirlo.
                    </p>
                  </div>
                  {publishMode === "review_first" && (
                    <CheckCircle2 className="ml-auto h-4 w-4 shrink-0 text-amber-400" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setPublishMode("auto_publish")}
                  className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                    publishMode === "auto_publish"
                      ? "border-amber-400 bg-amber-400/10"
                      : "border-slate-800 bg-vf-inset hover:border-slate-700"
                  }`}
                >
                  <UploadCloud
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      publishMode === "auto_publish" ? "text-amber-400" : "text-slate-400"
                    }`}
                  />
                  <div>
                    <p className="text-sm font-semibold text-white">Subir al terminar</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Al completar el render se envía automáticamente a tu canal conectado.
                    </p>
                  </div>
                  {publishMode === "auto_publish" && (
                    <CheckCircle2 className="ml-auto h-4 w-4 shrink-0 text-amber-400" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
              >
                {error}
              </div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[11px] text-slate-400">
                Generado con IA: podrás inspeccionar y regenerar guion, escenas y copy antes de
                publicar.
              </p>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-vf-tally px-6 py-3.5 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-300 disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {submitting ? "Analizando y arrancando..." : "Crear video con IA"}
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
