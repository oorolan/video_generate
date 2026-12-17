"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Clapperboard, Eye, EyeOff, Loader2, ShieldCheck } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    const supabase = createSupabaseBrowserClient();

    if (mode === "login") {
      const { error: err } = await supabase.auth.signInWithPassword({ email, password });
      if (err) {
        setError(err.message);
      } else {
        router.push("/studio");
        router.refresh();
      }
    } else {
      const { data, error: err } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName } },
      });
      if (err) {
        setError(err.message);
      } else if (data.session) {
        router.push("/studio");
        router.refresh();
      } else {
        setMessage(
          "Cuenta creada. Revisa tu correo para confirmar o inicia sesión si la confirmación está desactivada.",
        );
      }
    }

    setLoading(false);
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10 studio-grid-bg">
      <div className="vf-enter grid w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-800/80 bg-vf-panel shadow-2xl shadow-black/70 md:grid-cols-12">
        <aside className="flex flex-col justify-between border-b border-slate-800/80 bg-vf-inset p-7 md:col-span-5 md:border-b-0 md:border-r">
          <div>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver al inicio
            </Link>

            <div className="mt-8 flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-vf-tally text-slate-950">
                <Clapperboard className="h-5 w-5 stroke-[2.2]" />
              </div>
              <div>
                <p className="font-display text-lg font-bold text-white">VideoForge AI</p>
                <p className="text-xs text-slate-400">Estudio personal de Shorts</p>
              </div>
            </div>

            <h1 className="mt-6 font-display text-2xl font-bold leading-snug text-white">
              Tu mesa de producción vertical 9:16
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-400">
              Cada proyecto conserva su historial de etapas, render MP4 y credenciales de YouTube
              aisladas por usuario.
            </p>
          </div>

          <div className="mt-8 rounded-xl border border-slate-800/80 bg-vf-panel p-3.5 text-xs text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              Acceso autenticado con Supabase
            </div>
            <p className="mt-1 text-slate-400">
              Tokens OAuth de YouTube cifrados con AES-256-GCM en el servidor.
            </p>
          </div>
        </aside>

        <section className="p-7 sm:p-9 md:col-span-7">
          <div
            role="tablist"
            aria-label="Modo de acceso"
            className="flex rounded-xl border border-slate-800 bg-vf-inset p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
                mode === "login"
                  ? "bg-vf-elevated text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signup"}
              onClick={() => {
                setMode("signup");
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
                mode === "signup"
                  ? "bg-vf-elevated text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Crear cuenta
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === "signup" && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-medium text-slate-300">
                  Nombre completo
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Tu nombre"
                  className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-vf-inset px-3.5 py-2.5 text-sm text-white placeholder-slate-500 transition focus:border-amber-400"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300">
                Correo electrónico
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@email.com"
                className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-vf-inset px-3.5 py-2.5 text-sm text-white placeholder-slate-500 transition focus:border-amber-400"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300">
                Contraseña
              </label>
              <div className="relative mt-1.5">
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full rounded-xl border border-slate-700/80 bg-vf-inset py-2.5 pl-3.5 pr-10 text-sm text-white placeholder-slate-500 transition focus:border-amber-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-white"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
              >
                No se pudo completar el acceso: {error}
              </div>
            )}
            {message && (
              <div
                role="status"
                className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200"
              >
                {message}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-vf-tally py-3 text-sm font-bold text-slate-950 shadow-md shadow-amber-500/15 transition hover:bg-amber-300 disabled:opacity-50"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {loading
                ? "Procesando..."
                : mode === "login"
                  ? "Entrar al Studio"
                  : "Crear mi cuenta"}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
