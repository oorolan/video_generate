"use client";

import { useCallback, useEffect, useState } from "react";
import { isRealExternalPostUrl } from "@/lib/publishUrls";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Link2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/desktopClientCache";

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

const STATUS_META: Record<string, { label: string; cls: string }> = {
  published: { label: "Publicado", cls: "text-emerald-700" },
  pending: { label: "En cola", cls: "text-amber-700" },
  scheduled: { label: "Programado", cls: "text-indigo-700" },
  uploading: { label: "Subiendo", cls: "text-blue-700" },
  failed: { label: "Error", cls: "text-rose-600" },
};

export default function SocialConsolePage() {
  const cachedSocial = getClientCache<{
    accounts: SocialAccountRow[];
    publishJobs: PublishJobItem[];
  }>("social:accounts");

  const [accounts, setAccounts] = useState<SocialAccountRow[]>(() => cachedSocial?.accounts ?? []);
  const [publishJobs, setPublishJobs] = useState<PublishJobItem[]>(
    () => cachedSocial?.publishJobs ?? [],
  );
  const [loading, setLoading] = useState(() => !cachedSocial);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const res = await fetch("/api/social-accounts");
      if (res.ok) {
        const json = (await res.json()) as {
          accounts: SocialAccountRow[];
          publishJobs: PublishJobItem[];
        };
        setAccounts(json.accounts);
        setPublishJobs(json.publishJobs);
        setClientCache("social:accounts", {
          accounts: json.accounts,
          publishJobs: json.publishJobs,
        });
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
        text: "Canal de YouTube vinculado correctamente.",
      });
    } else if (oauthErr) {
      setBanner({ type: "error", text: oauthErr });
    }

    void loadData();
  }, [loadData]);

  async function handleDisconnect(id: string) {
    await fetch(`/api/social-accounts?id=${id}`, { method: "DELETE" });
    await loadData();
  }

  return (
    <div className="pb-12">
      <main className="w-full max-w-[1400px] px-4 py-5 sm:px-7 sm:py-6">
        <div className="flex flex-col items-start justify-between gap-3 pb-5 sm:flex-row sm:items-end sm:gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold tracking-tight text-gray-900">
              Canal de YouTube
            </h1>
            <p className="mt-1 text-sm text-gray-600">
              Vincula tu canal con OAuth 2.0 para publicar Shorts directamente.
            </p>
          </div>
          <a
            href="/api/oauth/youtube"
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-red-700 sm:w-auto sm:py-2 sm:text-sm"
          >
            <Link2 className="h-4 w-4" />
            Conectar canal
          </a>
        </div>

        {banner && (
          <div
            role="status"
            className={`mb-5 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              banner.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            {banner.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span>{banner.text}</span>
          </div>
        )}

        <div className="divide-y divide-gray-200 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6">
          <section className="pb-6">
            <h2 className="font-display text-sm font-bold text-gray-900">Canales vinculados</h2>

            {loading ? (
              <div className="mt-4 h-14 animate-pulse rounded-lg bg-gray-100" />
            ) : accounts.length === 0 ? (
              <p className="mt-3 text-sm text-gray-500">
                Aún no has conectado un canal de YouTube.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-gray-100">
                {accounts.map((acc) => {
                  const needsReauth = !acc.is_active || acc.metadata?.needsReauth;
                  return (
                    <li
                      key={acc.id}
                      className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="break-words text-sm font-semibold text-gray-900">
                            {acc.account_name}
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              needsReauth ? "text-amber-700" : "text-emerald-700"
                            }`}
                          >
                            {needsReauth ? "Requiere reconectar" : "Activo"}
                          </span>
                        </div>
                        <p className="mt-0.5 break-all font-mono text-xs text-gray-500">
                          {acc.external_account_id}
                        </p>
                        {needsReauth && acc.metadata?.lastRefreshError && (
                          <p className="mt-1 text-xs text-amber-700">
                            {acc.metadata.lastRefreshError}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        {needsReauth && (
                          <a
                            href="/api/oauth/youtube"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Reconectar
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDisconnect(acc.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-rose-600"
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

          <section className="pt-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-gray-900">
                Historial de publicaciones
              </h2>
              <span className="font-mono text-xs text-gray-500">{publishJobs.length}</span>
            </div>

            {loading ? (
              <div className="mt-4 space-y-2.5">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="h-10 animate-pulse rounded-lg bg-gray-100" />
                ))}
              </div>
            ) : publishJobs.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-gray-200 bg-gray-50/60 px-4 py-6 text-center text-xs text-gray-600">
                Todavía no hay publicaciones registradas. Cuando envíes un Short a YouTube aparecerá aquí.
              </div>
            ) : (
              <>
                {/* Vista móvil en tarjetas limpias (sin desborde ni scroll lateral) */}
                <ul className="mt-4 divide-y divide-gray-100 sm:hidden">
                  {publishJobs.map((pj) => {
                    const meta = STATUS_META[pj.status] ?? {
                      label: pj.status,
                      cls: "text-gray-700",
                    };
                    return (
                      <li key={pj.id} className="space-y-1.5 py-3 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <span className="min-w-0 flex-1 break-words font-semibold text-gray-900">
                            {pj.projects?.title || pj.title || "Video"}
                          </span>
                          <span className={`shrink-0 font-semibold ${meta.cls}`}>
                            {meta.label}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-gray-600">
                          <span>Modo: {pj.dry_run ? "Simulación" : "Real"}</span>
                          {isRealExternalPostUrl(pj.external_post_url, pj.dry_run) ? (
                            <a
                              href={pj.external_post_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
                            >
                              Ver <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-gray-500">
                              {pj.dry_run && pj.external_post_url ? "Simulado" : "Sin enlace"}
                            </span>
                          )}
                        </div>
                        {pj.error_message && (
                          <p className="break-words text-[11px] text-rose-600">
                            {pj.error_message}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>

                {/* Vista tabla en escritorio */}
                <div className="mt-4 hidden overflow-x-auto sm:block">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-gray-200 text-gray-500">
                      <tr>
                        <th className="py-2 pr-4 font-semibold">Video</th>
                        <th className="py-2 pr-4 font-semibold">Estado</th>
                        <th className="py-2 pr-4 font-semibold">Modo</th>
                        <th className="py-2 font-semibold">Enlace</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {publishJobs.map((pj) => {
                        const meta = STATUS_META[pj.status] ?? {
                          label: pj.status,
                          cls: "text-gray-700",
                        };
                        return (
                          <tr key={pj.id}>
                            <td className="py-3 pr-4 font-semibold text-gray-900">
                              {pj.projects?.title || pj.title || "Video"}
                            </td>
                            <td className="py-3 pr-4">
                              <span className={`font-semibold ${meta.cls}`}>{meta.label}</span>
                              {pj.error_message && (
                                <p className="mt-0.5 max-w-xs truncate text-[11px] text-rose-600">
                                  {pj.error_message}
                                </p>
                              )}
                            </td>
                            <td className="py-3 pr-4 text-gray-600">
                              {pj.dry_run ? "Simulación" : "Real"}
                            </td>
                            <td className="py-3">
                              {isRealExternalPostUrl(pj.external_post_url, pj.dry_run) ? (
                                <a
                                  href={pj.external_post_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
                                >
                                  Ver <ExternalLink className="h-3 w-3" />
                                </a>
                              ) : (
                                <span className="text-gray-500">
                                  {pj.dry_run && pj.external_post_url ? "Simulado" : "—"}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
