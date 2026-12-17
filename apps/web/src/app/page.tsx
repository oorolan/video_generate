import Link from "next/link";
import { redirect } from "next/navigation";
import { Clapperboard, Play } from "lucide-react";
import { createSupabaseServerClient, getSupabasePublicEnv } from "@/lib/supabase/server";

const PIPELINE_STEPS = [
  {
    step: "01",
    title: "Guion e idea",
    detail: "Redacta el gancho y desarrollo a partir de un tema, enlace o tu propio texto.",
  },
  {
    step: "02",
    title: "Escenas animadas",
    detail: "Compone ritmo visual vertical, personajes y transiciones en 1080×1920.",
  },
  {
    step: "03",
    title: "Voz y subtítulos",
    detail: "Sincroniza locución neural palabra por palabra con audio normalizado.",
  },
  {
    step: "04",
    title: "YouTube Shorts",
    detail: "Revisa, ajusta título o hashtags y publica directo en tu canal.",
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
    <div className="min-h-screen bg-[#F3F4F6]">
      <header className="border-b border-gray-200 bg-white pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-white">
              <Clapperboard className="h-3.5 w-3.5 stroke-[2.2]" />
            </div>
            <span className="font-display text-sm font-bold text-gray-900">VideoForge</span>
          </div>
          <Link
            href="/login"
            className="text-xs font-semibold text-gray-700 hover:text-gray-900 sm:text-sm"
          >
            Iniciar sesión
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14 lg:py-20">
        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="min-w-0 lg:col-span-7">
            <h1 className="font-display text-3xl font-bold leading-[1.1] tracking-tight text-gray-900 sm:text-5xl">
              De una idea o guion a YouTube Shorts listos para publicar
            </h1>

            <p className="mt-4 max-w-xl text-sm leading-relaxed text-gray-600 sm:text-base">
              Escribe un tema, genera varios episodios seguidos o pega tu guion. Cada etapa
              produce las escenas, la locución con subtítulos sincronizados y el MP4 vertical para
              que revises antes de subir.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-4">
              <Link
                href="/login"
                className="rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-zinc-800"
              >
                Entrar al Studio
              </Link>
              <a
                href="#como-funciona"
                className="text-sm font-medium text-gray-700 hover:text-gray-900"
              >
                Cómo funciona
              </a>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="mx-auto flex aspect-[9/16] max-w-[270px] flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-b from-zinc-800 to-zinc-950 p-5 text-white shadow-xl">
              <span className="font-mono text-[11px] text-zinc-400">1080×1920</span>

              <div className="my-auto text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white/15">
                  <Play className="ml-0.5 h-5 w-5 fill-current" />
                </div>
                <p className="mt-4 font-display text-base font-bold leading-snug">
                  ¿Por qué los pulpos tienen tres corazones?
                </p>
                <p className="mt-3 text-xs font-semibold text-amber-300">
                  Cuando nadan, uno se detiene
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between font-mono text-[10px] text-zinc-400">
                  <span>Voz neural</span>
                  <span>00:48</span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
                  <div className="h-full w-3/4 rounded-full bg-amber-400" />
                </div>
              </div>
            </div>
          </div>
        </div>

        <section id="como-funciona" className="mt-20 border-t border-gray-200 pt-10">
          <h2 className="font-display text-lg font-bold text-gray-900">Flujo de producción</h2>
          <ol className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {PIPELINE_STEPS.map((item) => (
              <li
                key={item.step}
                className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm"
              >
                <span className="font-mono text-xs font-semibold text-blue-600">{item.step}</span>
                <h3 className="mt-1.5 font-display text-sm font-bold text-gray-900">
                  {item.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-gray-600">{item.detail}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}
