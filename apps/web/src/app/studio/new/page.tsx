"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Eye,
  Film,
  Layers,
  Loader2,
  Sparkles,
  UploadCloud,
  Zap,
} from "lucide-react";
import { formatDurationLabel, type TextLengthAnalysis } from "@video-gen/shared";
import { Navbar } from "@/components/Navbar";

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
    label: "Con mi guion",
    text: "Usa este guion exacto: ¿Sabías que los pulpos tienen tres corazones? Dos bombean sangre a las branquias y uno al resto del cuerpo. Pero cuando nadan, ese corazón se detiene. ¡Suscríbete para más datos así!",
  },
  {
    label: "Desde un link",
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

  async function submitCreation(decision?: ExecutionDecision, chosenCount?: number) {
    if (prompt.trim().length < 3) {
      setError("Escribe un tema, pega un guion o comparte un enlace.");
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
      <main className="mx-auto flex max-w-3xl flex-col justify-center px-4 py-12 sm:px-6">
        <div className="inline-flex w-fit items-center gap-2 rounded-full border border-red-500/30 bg-red-500/10 px-3 py-1 text-xs font-medium text-red-300">
          <span className="h-2 w-2 rounded-full bg-red-500" />
          YouTube Shorts · Dirección Semántica Automática
        </div>

        <h1 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-4xl">
          ¿Qué video quieres crear hoy?
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          Solo escribe tu idea, pide varios videos, pega tu propio guion o comparte un link de
          referencia. La IA elige el título, descripción, hashtags, la mejor voz y las escenas
          animadas automáticamente.
        </p>

        {pendingAnalysis ? (
          <section className="mt-8 space-y-5 rounded-2xl border border-slate-800/80 bg-[#0D121D] p-6 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-300">
                <Clock className="h-3.5 w-3.5" />
                Texto largo detectado: {pendingAnalysis.wordCount.toLocaleString()} palabras · ~
                {pendingAnalysis.formattedDuration} en total
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setPendingAnalysis(null);
                  setError(null);
                }}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white disabled:opacity-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Volver y editar texto
              </button>
            </div>

            <div>
              <h2 className="text-lg font-bold text-white">
                ¿Cómo prefieres convertir este guion?
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Con todo tu texto salen hasta{" "}
                <span className="font-semibold text-amber-300">
                  ~{pendingAnalysis.maxShortsPossible} Shorts de ~50 s
                </span>
                . Elige una opción simple para continuar:
              </p>
            </div>

            {/* Opción A: Serie continua */}
            <div className="rounded-xl border border-amber-400/50 bg-amber-400/5 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 rounded-lg bg-amber-400/20 p-2 text-amber-300">
                    <Layers className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-white">
                        Serie continua por partes (Parte 1, 2, 3...)
                      </h3>
                      <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-bold text-slate-950">
                        Recomendado
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-300">
                      Divide toda tu historia de principio a fin en varios videos seguidos sin
                      perder el hilo.
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-300">¿Cuántas partes?</span>
                {availableSeriesOptions.map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={submitting}
                    onClick={() => setSeriesCount(n)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      seriesCount === n
                        ? "border-amber-400 bg-amber-400 text-slate-950"
                        : "border-slate-700 bg-[#080B12] text-slate-300 hover:border-amber-400/50"
                    }`}
                  >
                    {n} videos
                  </button>
                ))}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#06080D] px-3.5 py-2.5 text-xs">
                <span className="text-slate-300">
                  Duración estimada por video:{" "}
                  <strong className="text-white">~{formatDurationLabel(perPartSeconds)}</strong>
                </span>
                <span className={perPartSeconds <= 65 ? "text-emerald-400" : "text-amber-300"}>
                  {perPartSeconds <= 65
                    ? "Ideal para YouTube Shorts"
                    : "Tip: más partes = videos más cortos"}
                </span>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitCreation("series", seriesCount)}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 py-3 text-sm font-bold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Layers className="h-4 w-4" />
                )}
                Crear serie continua ({seriesCount} videos de ~{formatDurationLabel(perPartSeconds)})
              </button>
            </div>

            {/* Opción B y C lado a lado */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#080B12] p-4">
                <div>
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Zap className="h-4 w-4 text-sky-400" />
                    1 Short resumen (~50 s)
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    Condensa las ideas más impactantes de tu texto en un solo Short rápido y directo.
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

              <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#080B12] p-4">
                <div>
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Film className="h-4 w-4 text-purple-400" />
                    Video completo (~{pendingAnalysis.formattedDuration})
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    Narra todo tu texto íntegro en un solo video.{" "}
                    {pendingAnalysis.estimatedSeconds > 180
                      ? "Nota: el renderizado tomará más tiempo y YouTube lo subirá como video completo."
                      : ""}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitCreation("full_video")}
                  className="mt-4 w-full rounded-xl border border-slate-700 bg-slate-800/80 py-2.5 text-xs font-semibold text-zinc-100 transition hover:bg-slate-700 disabled:opacity-50"
                >
                  Crear completo (~{pendingAnalysis.formattedDuration})
                </button>
              </div>
            </div>

            {error && (
              <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                {error}
              </p>
            )}
          </section>
        ) : (
          <form
            onSubmit={handleFormSubmit}
            className="mt-8 space-y-6 rounded-2xl border border-slate-800/80 bg-[#0D121D] p-6 shadow-2xl"
          >
            <div>
              <textarea
                required
                rows={6}
                maxLength={50000}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ejemplo: Creame un video sobre 3 misterios de Minecraft, o pega aquí tu guion completo o un enlace de YouTube..."
                className="w-full rounded-xl border border-slate-700/80 bg-[#06080D] px-4 py-3.5 text-sm leading-relaxed text-white placeholder-slate-500 outline-none focus:border-amber-400"
              />
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                <span>Acepta ideas, lotes (2-5), guiones completos o enlaces.</span>
                <span>{prompt.length.toLocaleString()} / 50,000 caracteres</span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium text-slate-500">Ejemplos rápidos:</span>
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex.label}
                    type="button"
                    onClick={() => setPrompt(ex.text)}
                    className="rounded-lg border border-slate-800 bg-[#080B12] px-2.5 py-1 text-xs text-slate-300 transition hover:border-amber-400/50 hover:text-amber-300"
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2.5 text-xs font-semibold text-slate-300">
                Al terminar de generar el video:
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setPublishMode("review_first")}
                  className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                    publishMode === "review_first"
                      ? "border-amber-400 bg-amber-400/10"
                      : "border-slate-800 bg-[#080B12] hover:border-slate-700"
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
                      Te muestro cómo quedó el video y tú decides cuándo subirlo.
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
                      : "border-slate-800 bg-[#080B12] hover:border-slate-700"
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
                      Se renderiza y se sube directo a tu canal de YouTube conectado.
                    </p>
                  </div>
                  {publishMode === "auto_publish" && (
                    <CheckCircle2 className="ml-auto h-4 w-4 shrink-0 text-amber-400" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 py-3.5 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-300 disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {submitting ? "Analizando instrucción y arrancando producción..." : "Crear Video con IA"}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
