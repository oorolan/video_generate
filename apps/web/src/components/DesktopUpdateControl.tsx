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
  installUpdate: () => Promise<DesktopUpdateState>;
  onStateChange: (cb: (state: DesktopUpdateState) => void) => () => void;
}

declare global {
  interface Window {
    desktopUpdater?: DesktopUpdaterBridge;
  }
}

export function DesktopUpdateControl() {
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

  if (!state.supported || state.status === "unsupported") {
    return (
      <span className="hidden items-center rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-[11px] font-medium text-gray-500 sm:inline-flex">
        Desktop v{state.currentVersion}
      </span>
    );
  }

  if (state.status === "downloaded") {
    if (state.pendingInstallOnJobsComplete && (state.activeJobs ?? 0) > 0) {
      return (
        <span
          title="Esperando a que finalice el video en curso para reiniciar e instalar la actualización"
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800"
        >
          <RotateCw className="h-3.5 w-3.5 animate-spin" />
          <span className="hidden sm:inline">
            Actualizará al terminar ({state.activeJobs})
          </span>
        </span>
      );
    }

    return (
      <button
        type="button"
        onClick={() => void bridge.installUpdate()}
        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700"
        title={
          (state.activeJobs ?? 0) > 0
            ? `Hay ${state.activeJobs} render(s) en curso; se instalará al terminar`
            : `Reiniciar y actualizar a v${state.availableVersion || ""}`
        }
      >
        <Download className="h-3.5 w-3.5" />
        <span>Actualizar v{state.availableVersion}</span>
      </button>
    );
  }

  if (state.status === "available" || state.status === "downloading") {
    const pct = Math.max(0, Math.min(100, state.percent ?? 0));
    return (
      <div
        className="inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800"
        title={`Descargando versión ${state.availableVersion || ""}`}
      >
        <RefreshCw className="h-3.5 w-3.5 animate-spin text-sky-600" />
        <span className="whitespace-nowrap">
          v{state.availableVersion} · {pct}%
        </span>
      </div>
    );
  }

  if (state.status === "checking") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-600">
        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
        <span className="hidden sm:inline">Buscando...</span>
      </span>
    );
  }

  if (state.status === "error") {
    return (
      <button
        type="button"
        onClick={() => void bridge.checkForUpdates()}
        title={state.errorMessage || "No se pudo verificar actualizaciones. Clic para reintentar."}
        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800 transition hover:bg-amber-100"
      >
        <AlertTriangle className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Reintentar update</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void bridge.checkForUpdates()}
      title="Buscar nuevas versiones en GitHub sin cerrar la app"
      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs font-medium text-gray-600 transition hover:bg-gray-50 hover:text-gray-900"
    >
      {state.status === "up_to_date" ? (
        <Check className="h-3.5 w-3.5 text-emerald-600" />
      ) : (
        <RefreshCw className="h-3.5 w-3.5" />
      )}
      <span className="hidden sm:inline">
        {state.status === "up_to_date" ? `Al día v${state.currentVersion}` : `v${state.currentVersion}`}
      </span>
    </button>
  );
}
