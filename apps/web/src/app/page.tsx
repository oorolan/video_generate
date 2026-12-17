import Link from "next/link";
import { redirect } from "next/navigation";
import {
  CheckCircle2,
  Clapperboard,
  Mic,
  Play,
  Sparkles,
  Volume2,
  Youtube,
} from "lucide-react";
import { createSupabaseServerClient, getSupabasePublicEnv } from "@/lib/supabase/server";

const PIPELINE_STEPS = [
  {
    step: "01",
    title: "Investigación y ángulo",
    detail: "Detecta ganchos virales y datos clave del tema.",
  },
  {
    step: "02",
    title: "Guion para retención",
    detail: "Estructura hook, desarrollo y cierre o respeta tu texto literal.",
  },
  {
    step: "03",
    title: "Escenas y ritmo visual",
    detail: "Compone personajes animados, fondos y transiciones en 9:16.",
  },
  {
    step: "04",
    title: "Locución y subtítulos",
    detail: "Voz neural sincronizada palabra por palabra con audio a -14 LUFS.",
  },
  {
    step: "05",
    title: "Publicación en Shorts",
    detail: "Título SEO, hashtags, programación o subida directa vía OAuth.",
  },
];

export default async function HomePage() {
  const hasSupabaseEnv = Boolean(getSupabasePublicEnv());
  if (hasSupabaseEnv) {
    let isAuthenticated = false;
    try {
      const supabase = await createSupabaseServerClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      isAuthenticated = Boolean(user);
    } catch {
      // Render public landing cleanly if session lookup fails
    }
    if (isAuthenticated) {
      redirect("/studio");
    }
  }

  return (
    <div className="min-h-screen studio-grid-bg">
      <header className="border-b border-slate-800/70 bg-vf-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-vf-tally text-slate-950">
              <Clapperboard className="h-4 w-4 stroke-[2.25]" />
            </div>
            <span className="font-display text-base font-bold text-white">VideoForge AI</span>
          </div>
          <Link
            href="/login"
            className="rounded-lg border border-slate-700/80 bg-vf-panel px-4 py-2 text-xs font-semibold text-slate-100 transition hover:border-amber-400/60 hover:text-amber-300"
          >
            Iniciar sesión
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-12 lg:py-16">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          {/* Columna editorial izquierda */}
          <div className="vf-enter lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-medium text-amber-300">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              Estudio vertical 9:16 con Gemini, Remotion y FFmpeg
            </div>

            <h1 className="mt-5 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-white sm:text-5xl lg:text-6xl">
              De una idea o guion a YouTube Shorts listos para publicar
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
              Describe un tema, genera lotes de 3 a 5 ideas o pega un guion completo. Cada etapa del
              pipeline produce, sincroniza voz y subtítulos, renderiza en 1080×1920 y te deja
              revisar antes de subir.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-xl bg-vf-tally px-6 py-3.5 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-300"
              >
                <Sparkles className="h-4 w-4" />
                Entrar al Studio
              </Link>
              <a
                href="#pipeline"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-vf-panel px-5 py-3.5 text-sm font-medium text-slate-200 transition hover:border-slate-600 hover:bg-vf-elevated"
              >
                Cómo funciona el pipeline
              </a>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-800/80 pt-6 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                Regeneración por etapa
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                Series continuas automáticas
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                Modo simulación Dry-Run incluido
              </span>
            </div>
          </div>

          {/* Monitor vertical 9:16 derecha */}
          <div className="vf-enter lg:col-span-5">
            <div className="mx-auto max-w-[320px] rounded-[24px] border border-slate-700/70 bg-vf-panel p-3 shadow-2xl shadow-black/70">
              <div className="mb-2.5 flex items-center justify-between px-1 font-mono text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  PREVIEW 9:16
                </span>
                <span>1080×1920 · 30 FPS</span>
              </div>

              <div className="relative flex aspect-[9/16] flex-col justify-between overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-b from-[#131c31] via-[#0c111c] to-[#05070b] p-4">
                <div className="flex items-center justify-between">
                  <span className="rounded-md bg-black/55 px-2 py-1 font-mono text-[10px] text-amber-300 backdrop-blur">
                    ESCENA 02 / 06
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-black/55 px-2 py-1 font-mono text-[10px] text-slate-200 backdrop-blur">
                    <Volume2 className="h-3 w-3 text-sky-400" />
                    -14 LUFS
                  </span>
                </div>

                {/* Composición visual simulada */}
                <div className="my-auto flex flex-col items-center text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full border border-amber-400/40 bg-amber-400/15 text-amber-300 shadow-lg shadow-amber-500/10">
                    <Play className="ml-0.5 h-6 w-6 fill-current" />
                  </div>
                  <p className="mt-4 font-display text-lg font-bold leading-snug text-white">
                    ¿Por qué los pulpos tienen tres corazones?
                  </p>
                  <div className="mt-4 rounded-xl border border-white/10 bg-black/65 px-3.5 py-2 backdrop-blur">
                    <p className="font-display text-sm font-extrabold tracking-wide text-white">
                      CUANDO <span className="text-amber-300">NADAN</span> UNO SE DETIENE
                    </p>
                  </div>
                </div>

                {/* Barra de telemetría inferior */}
                <div className="space-y-2 rounded-xl border border-white/10 bg-black/65 p-2.5 backdrop-blur">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="inline-flex items-center gap-1.5 text-slate-200">
                      <Mic className="h-3 w-3 text-amber-400" />
                      Dalia Neural · es-MX
                    </span>
                    <span className="font-mono text-slate-400">00:48</span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800">
                    <div className="h-full w-3/4 rounded-full bg-amber-400" />
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between rounded-xl bg-vf-inset px-3 py-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Youtube className="h-3.5 w-3.5 text-red-500" />
                  Shorts Copy QA listo
                </span>
                <span className="font-mono text-[11px] text-emerald-400">APROBADO</span>
              </div>
            </div>
          </div>
        </div>

        {/* Pipeline secuencial */}
        <section id="pipeline" className="mt-16 border-t border-slate-800/80 pt-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                Cinco etapas con control total
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-slate-400">
                Cada paso guarda su propia versión. Si un guion o copy no te convence, puedes
                ajustarlo o regenerar esa etapa sin empezar de cero.
              </p>
            </div>
            <p className="text-xs text-slate-500">
              El contenido visual y textual se genera con IA; revísalo antes de publicar.
            </p>
          </div>

          <ol className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {PIPELINE_STEPS.map((item) => (
              <li
                key={item.step}
                className="flex flex-col justify-between rounded-2xl border border-slate-800/80 bg-vf-panel p-4"
              >
                <div>
                  <span className="font-mono text-xs font-semibold text-amber-400">
                    {item.step}
                  </span>
                  <h3 className="mt-2 font-display text-sm font-bold text-white">{item.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{item.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}
