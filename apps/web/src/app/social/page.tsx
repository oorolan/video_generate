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
  Youtube,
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

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  published: {
    label: "Publicado",
    cls: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
  },
  pending: {
    label: "En cola",
    cls: "border-amber-500/35 bg-amber-500/15 text-amber-300",
  },
  scheduled: {
    label: "Programado",
    cls: "border-indigo-500/35 bg-indigo-500/15 text-indigo-300",
  },
  uploading: {
    label: "Subiendo",
    cls: "border-sky-500/35 bg-sky-500/15 text-sky-300",
  },
  failed: {
    label: "Error",
    cls: "border-rose-500/35 bg-rose-500/15 text-rose-300",
  },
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
        text: "Canal de YouTube vinculado correctamente. Ya puedes publicar Shorts automáticamente.",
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
    <div className="min-h-screen">
      <Navbar />
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-800/80 pb-6 sm:flex-row sm:items-center">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white">
              Canal de YouTube
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Vincula tu cuenta de Google para subir y programar Shorts directamente desde el estudio.
            </p>
          </div>
          <a
            href="/api/oauth/youtube"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-vf-youtube px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-red-600/20 transition hover:bg-red-500"
          >
            <Link2 className="h-4 w-4" />
            Conectar canal de YouTube
          </a>
        </div>

        {banner && (
          <div
            role="status"
            className={`mt-6 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
              banner.type === "success"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/40 bg-rose-500/10 text-rose-200"
            }`}
          >
            {banner.type === "success" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            )}
            <span>{banner.text}</span>
          </div>
        )}

        <section className="mt-8 rounded-2xl border border-slate-800/80 bg-vf-panel p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-base font-bold text-white">
              Canales vinculados a tu cuenta
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              OAuth 2.0 cifrado por usuario
            </span>
          </div>

          {loading ? (
            <div className="mt-4 h-20 animate-pulse rounded-xl bg-vf-inset" />
          ) : accounts.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-slate-700/80 bg-vf-inset p-8 text-center">
              <Youtube className="mx-auto h-7 w-7 text-slate-500" />
              <p className="mt-2.5 text-sm font-semibold text-slate-100">
                Aún no has conectado un canal de YouTube
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Usa &ldquo;Conectar canal de YouTube&rdquo; para autorizar la subida con Google o
                prueba primero en modo simulación (Dry-Run).
              </p>
            </div>
          ) : (
            <ul className="mt-4 space-y-3">
              {accounts.map((acc) => {
                const needsReauth = !acc.is_active || acc.metadata?.needsReauth;
                return (
                  <li
                    key={acc.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800 bg-vf-inset px-4 py-3.5 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold text-white">
                          {acc.account_name}
                        </span>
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
                      <p className="mt-0.5 font-mono text-xs text-slate-400">
                        Canal ID: {acc.external_account_id}
                      </p>
                      {needsReauth && acc.metadata?.lastRefreshError && (
                        <p className="mt-1 text-xs text-amber-300">
                          Motivo: {acc.metadata.lastRefreshError}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {needsReauth && (
                        <a
                          href="/api/oauth/youtube"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-vf-tally px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-300"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Reconectar
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDisconnect(acc.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 transition hover:border-rose-500/50 hover:text-rose-300"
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

        <section className="mt-8 rounded-2xl border border-slate-800/80 bg-vf-panel p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-white">
              Historial de publicaciones
            </h2>
            <span className="font-mono text-xs text-slate-400">
              {publishJobs.length} registro(s)
            </span>
          </div>

          {publishJobs.length === 0 ? (
            <p className="mt-4 text-xs text-slate-400">
              Todavía no hay publicaciones registradas en tu cuenta.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">Video</th>
                    <th className="py-2.5 pr-4 font-medium">Estado</th>
                    <th className="py-2.5 pr-4 font-medium">Modo</th>
                    <th className="py-2.5 font-medium">Enlace</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {publishJobs.map((pj) => {
                    const statusMeta = STATUS_BADGE[pj.status] ?? {
                      label: pj.status,
                      cls: "border-slate-700 bg-slate-800 text-slate-300",
                    };
                    return (
                      <tr key={pj.id}>
                        <td className="py-3 pr-4 font-medium text-slate-100">
                          {pj.projects?.title || pj.title || "Video"}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusMeta.cls}`}
                          >
                            {statusMeta.label}
                          </span>
                          {pj.error_message && (
                            <p className="mt-1 max-w-xs truncate text-[11px] text-rose-300">
                              {pj.error_message}
                            </p>
                          )}
                        </td>
                        <td className="py-3 pr-4 text-slate-400">
                          {pj.dry_run ? "Simulación" : "YouTube real"}
                        </td>
                        <td className="py-3">
                          {pj.external_post_url ? (
                            <a
                              href={pj.external_post_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-amber-300 hover:underline"
                            >
                              Ver en YouTube <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
