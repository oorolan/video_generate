import Link from "next/link";
import { redirect } from "next/navigation";
import { Bot, Film, Layers, Share2, Sparkles } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function HomePage() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    redirect("/studio");
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center px-6 py-16">
      <div className="inline-flex w-fit items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-medium text-amber-300">
        <Sparkles className="h-3.5 w-3.5" />
        Arquitectura Multi-Agente · Gemini + Remotion + FFmpeg + Supabase
      </div>

      <h1 className="mt-6 text-4xl font-bold tracking-tight text-white sm:text-6xl">
        Produce y publica YouTube Shorts{" "}
        <span className="text-amber-400">en piloto asistido</span>
      </h1>
      <p className="mt-4 max-w-2xl text-lg text-zinc-400">
        Da una instrucción en lenguaje natural o genera lotes de 3–5 ideas. Cinco agentes de IA
        investigan, escriben el guion, resuelven fondos pixelados o narrativos, generan voz +
        subtítulos palabra por palabra, renderizan con Remotion + FFmpeg y publican en YouTube
        Shorts.
      </p>

      <div className="mt-8 flex flex-wrap gap-3">
        <Link
          href="/login"
          className="rounded-xl bg-amber-400 px-6 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-amber-300"
        >
          Entrar al Studio
        </Link>
      </div>

      <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            icon: Bot,
            title: "5 Agentes Gemini",
            desc: "Investigación, guion, storyboard, assets y copy SEO con regeneración granular.",
          },
          {
            icon: Layers,
            title: "2 Plantillas Remotion",
            desc: "Gameplay/Pixelado retro con CRT y Narrativa por escenas con transiciones.",
          },
          {
            icon: Film,
            title: "TTS + Whisper + FFmpeg",
            desc: "Subtítulos palabra por palabra y normalización profesional a -14 LUFS.",
          },
          {
            icon: Share2,
            title: "YouTube Shorts",
            desc: "Revisión previa, programación o auto-publicación con OAuth y modo Dry-Run local.",
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.title}
              className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5"
            >
              <Icon className="h-5 w-5 text-amber-400" />
              <h2 className="mt-3 font-semibold text-white">{card.title}</h2>
              <p className="mt-1 text-sm text-zinc-400">{card.desc}</p>
            </div>
          );
        })}
      </div>
    </main>
  );
}
