"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Link2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";

interface SocialAccountRow {
  id: string;
  platform: "youtube";
  account_name: string;
  external_account_id: string;
  is_active: boolean;
  metadata?: {
    needsReauth?: boolean;
    lastRefreshError?: string;
  } | null;
}

interface PublishJobItem {
  id: string;
  platform: string;
  status: string;
  dry_run: boolean;
  title: string | null;
  error_message: string | null;
  scheduled_for: string | null;
  external_post_url: string | null;
  projects: { title: string; final_video_url?: string | null } | null;
}

const STATUS_BADGE: Record<string, string> = {
  published: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  pending: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  scheduled: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  uploading: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  failed: "bg-red-500/15 text-red-300 border-red-500/30",
};

export default function SocialConsolePage() {
  const [accounts, setAccounts] = useState<SocialAccountRow[]>([]);
  const [publishJobs, setPublishJobs] = useState<PublishJobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/social-accounts");
      if (res.ok) {
        const json = (await res.json()) as {
          accounts: SocialAccountRow[];
          publishJobs: PublishJobItem[];
        };
        setAccounts(json.accounts);
        setPublishJobs(json.publishJobs);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connected = params.get("connected");
    const oauthErr = params.get("error");

    if (connected === "youtube") {
      setBanner({
        type: "success",
        text: "Canal de YouTube vinculado correctamente. Ya puedes subir tus videos automáticamente.",
      });
    } else if (oauthErr) {
      setBanner({ type: "error", text: oauthErr });
    }

    loadData();
  }, [loadData]);

  async function handleDisconnect(id: string) {
    await fetch(`/api/social-accounts?id=${id}`, { method: "DELETE" });
    await loadData();
  }

  return (
    <div className="min-h-screen bg-[#06080D] text-zinc-100">
      <Navbar />
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">Tu Canal de YouTube</h1>
            <p className="mt-1 text-sm text-zinc-400">
              Cada usuario vincula su propia cuenta de Google para publicar Shorts directamente en su
              canal.
            </p>
          </div>
          <a
            href="/api/oauth/youtube"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-500"
          >
            <Link2 className="h-4 w-4" />
            Conectar canal de YouTube
          </a>
        </div>

        {banner && (
          <div
            className={`mt-6 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
              banner.type === "success"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-red-500/40 bg-red-500/10 text-red-200"
            }`}
          >
            {banner.type === "success" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            )}
            <span>{banner.text}</span>
          </div>
        )}

        <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-white">Canales vinculados a tu cuenta</h2>
            <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              OAuth 2.0 cifrado por usuario
            </span>
          </div>

          {loading ? (
            <p className="mt-4 text-xs text-zinc-400">Cargando canales...</p>
          ) : accounts.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-6 text-center">
              <p className="text-sm font-medium text-zinc-200">
                Aún no has conectado un canal de YouTube
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Haz clic en &ldquo;Conectar canal de YouTube&rdquo; para autorizar la subida de tus
                Shorts con Google.
              </p>
            </div>
          ) : (
            <ul className="mt-4 space-y-3">
              {accounts.map((acc) => {
                const needsReauth = !acc.is_active || acc.metadata?.needsReauth;
                return (
                  <li
                    key={acc.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/80 px-4 py-3.5 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white">{acc.account_name}</span>
                        {needsReauth ? (
                          <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                            Requiere reconectar
                          </span>
                        ) : (
                          <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                            Activo
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        YouTube Channel ID: {acc.external_account_id}
                      </p>
                      {needsReauth && acc.metadata?.lastRefreshError && (
                        <p className="mt-1 text-xs text-amber-300/90">
                          Motivo: {acc.metadata.lastRefreshError}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {needsReauth && (
                        <a
                          href="/api/oauth/youtube"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-300"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Reconectar
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDisconnect(acc.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-zinc-300 hover:border-red-500/50 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Desvincular
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
          <h2 className="text-sm font-semibold text-white">Tus Publicaciones en YouTube</h2>
          {publishJobs.length === 0 ? (
            <p className="mt-4 text-xs text-zinc-400">
              Todavía no hay publicaciones registradas en tu cuenta.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-zinc-400">
                  <tr>
                    <th className="py-2 pr-4">Video</th>
                    <th className="py-2 pr-4">Estado</th>
                    <th className="py-2 pr-4">Modo</th>
                    <th className="py-2">Enlace</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {publishJobs.map((pj) => (
                    <tr key={pj.id}>
                      <td className="py-3 pr-4 font-medium text-zinc-200">
                        {pj.projects?.title || pj.title || "Video"}
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                            STATUS_BADGE[pj.status] ||
                            "border-slate-700 bg-slate-800 text-zinc-300"
                          }`}
                        >
                          {pj.status}
                        </span>
                        {pj.error_message && (
                          <p className="mt-1 max-w-xs truncate text-[11px] text-red-300">
                            {pj.error_message}
                          </p>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-zinc-400">
                        {pj.dry_run ? "Simulación" : "YouTube Real"}
                      </td>
                      <td className="py-3">
                        {pj.external_post_url ? (
                          <a
                            href={pj.external_post_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-amber-400 hover:underline"
                          >
                            Ver en YouTube <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="text-zinc-500">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
