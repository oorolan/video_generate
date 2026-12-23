"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Check, Download, RefreshCw, RotateCw } from "lucide-react";

export interface DesktopUpdateState {
  supported: boolean;
  currentVersion: string;
  status:
    | "idle"
    | "checking"
    | "available"
    | "downloading"
    | "downloaded"
    | "up_to_date"
    | "error"
    | "unsupported";
  availableVersion?: string | null;
  percent?: number;
  activeJobs?: number;
  pendingInstallOnJobsComplete?: boolean;
  errorMessage?: string | null;
  checkedAt?: string | null;
}

interface DesktopUpdaterBridge {
  getState: () => Promise<DesktopUpdateState>;
  checkForUpdates: () => Promise<DesktopUpdateState>;
  installUpdate: (opts?: { force?: boolean }) => Promise<DesktopUpdateState>;
  onStateChange: (cb: (state: DesktopUpdateState) => void) => () => void;
}

declare global {
  interface Window {
    desktopUpdater?: DesktopUpdaterBridge;
  }
}

export function DesktopUpdateControl({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<DesktopUpdateState | null>(null);

  useEffect(() => {
    const bridge = typeof window !== "undefined" ? window.desktopUpdater : undefined;
    if (!bridge) return;

    let active = true;
    bridge.getState().then(
      (snap) => {
        if (active) setState(snap);
      },
      () => undefined,
    );

    const unsubscribe = bridge.onStateChange((next) => {
      if (active) setState(next);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  if (!state) return null;

  const bridge = typeof window !== "undefined" ? window.desktopUpdater : undefined;
  if (!bridge) return null;

  const fullWidthCls = compact ? "" : "w-full justify-between";

  if (!state.supported || state.status === "unsupported") {
    return (
      <div
        className={`inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-1.5 text-[11px] font-medium text-gray-600 ${fullWidthCls}`}
      >
        <span>Desktop</span>
        <span className="font-mono text-gray-500">v{state.currentVersion}</span>
      </div>
    );
  }

  if (state.status === "downloaded") {
    if (state.pendingInstallOnJobsComplete && (state.activeJobs ?? 0) > 0) {
      return (
        <button
          type="button"
          onClick={() => void bridge.installUpdate({ force: true })}
          title="Esperando a que finalice el video en curso para reiniciar e instalar la actualización. Haz clic si ya cancelaste o eliminaste tus videos para instalar ahora."
          className={`inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 transition hover:bg-amber-100 ${fullWidthCls}`}
        >
          <RotateCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span className={compact ? "hidden sm:inline" : "truncate"}>
            Actualizará al terminar ({state.activeJobs}) · Instalar ya
          </span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => void bridge.installUpdate()}
        className={`inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 ${
          compact ? "" : "w-full justify-center"
        }`}
        title={
          (state.activeJobs ?? 0) > 0
            ? `Hay ${state.activeJobs} render(s) en curso; se instalará al terminar`
            : `Reiniciar y actualizar a v${state.availableVersion || ""}`
        }
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>Actualizar v{state.availableVersion}</span>
      </button>
    );
  }

  if (state.status === "available" || state.status === "downloading") {
    const pct = Math.max(0, Math.min(100, state.percent ?? 0));
    return (
      <div
        className={`inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-800 ${fullWidthCls}`}
        title={`Descargando versión ${state.availableVersion || ""}`}
      >
        <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-600" />
        <span className="whitespace-nowrap">
          v{state.availableVersion} · {pct}%
        </span>
      </div>
    );
  }

  if (state.status === "checking") {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs font-medium text-gray-600 ${fullWidthCls}`}
      >
        <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
        <span className={compact ? "hidden sm:inline" : ""}>Buscando...</span>
      </span>
    );
  }

  if (state.status === "error") {
    return (
      <button
        type="button"
        onClick={() => void bridge.checkForUpdates()}
        title={state.errorMessage || "No se pudo verificar actualizaciones. Clic para reintentar."}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 transition hover:bg-amber-100 ${fullWidthCls}`}
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span className={compact ? "hidden sm:inline" : ""}>Reintentar update</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void bridge.checkForUpdates()}
      title="Buscar nuevas versiones en GitHub sin cerrar la app"
      className={`inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-50 hover:text-gray-900 ${fullWidthCls}`}
    >
      <span className="inline-flex items-center gap-1.5">
        {state.status === "up_to_date" ? (
          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
        ) : (
          <RefreshCw className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className={compact ? "hidden sm:inline" : ""}>
          {state.status === "up_to_date" ? "Al día" : "Actualizaciones"}
        </span>
      </span>
      <span className="font-mono text-[11px] text-gray-500">v{state.currentVersion}</span>
    </button>
  );
}
