const FOCUS_CHECK_COOLDOWN_MS = 2 * 60 * 1000;
const BACKGROUND_CHECK_INTERVAL_MS = 5 * 60 * 1000;

function createUpdaterStateStore({ supported, currentVersion, onEmit }) {
  let lastCheckAt = 0;
  let lastProgressEmitAt = 0;

  const state = {
    supported: Boolean(supported),
    currentVersion: currentVersion || "1.0.0",
    status: supported ? "idle" : "unsupported",
    availableVersion: null,
    percent: 0,
    activeJobs: 0,
    pendingInstallOnJobsComplete: false,
    errorMessage: null,
    checkedAt: null,
  };

  function getSnapshot() {
    return { ...state };
  }

  function emit() {
    if (typeof onEmit === "function") {
      onEmit(getSnapshot());
    }
  }

  return {
    getSnapshot,
    recordCheckAttempt(now = Date.now()) {
      lastCheckAt = now;
    },
    shouldRunAutoCheck(now = Date.now()) {
      if (!state.supported) return false;
      if (state.status === "checking" || state.status === "downloading" || state.status === "downloaded") {
        return false;
      }
      return now - lastCheckAt >= FOCUS_CHECK_COOLDOWN_MS;
    },
    markChecking() {
      state.status = "checking";
      state.errorMessage = null;
      state.checkedAt = new Date().toISOString();
      emit();
    },
    markAvailable(version) {
      state.status = "available";
      state.availableVersion = version || state.availableVersion;
      state.percent = 0;
      state.errorMessage = null;
      emit();
    },
    markProgress(percent, now = Date.now()) {
      const clamped = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
      state.status = "downloading";
      state.percent = clamped;
      if (now - lastProgressEmitAt >= 400 || clamped >= 100) {
        lastProgressEmitAt = now;
        emit();
      }
    },
    markDownloaded(version) {
      state.status = "downloaded";
      state.availableVersion = version || state.availableVersion;
      state.percent = 100;
      state.errorMessage = null;
      emit();
    },
    markUpToDate() {
      state.status = "up_to_date";
      state.errorMessage = null;
      state.checkedAt = new Date().toISOString();
      emit();
    },
    markError(message) {
      state.status = "error";
      state.errorMessage = message ? String(message) : "Error buscando actualización";
      emit();
    },
    setActiveJobsCount(count) {
      const next = Math.max(0, Number(count) || 0);
      const changed = next !== state.activeJobs;
      state.activeJobs = next;
      const shouldInstallNow =
        next === 0 && state.pendingInstallOnJobsComplete && state.status === "downloaded";
      if (changed) emit();
      return shouldInstallNow;
    },
    requestInstall(opts = {}) {
      if (state.status !== "downloaded") return false;
      if (!opts.force && state.activeJobs > 0) {
        state.pendingInstallOnJobsComplete = true;
        emit();
        return false;
      }
      state.pendingInstallOnJobsComplete = false;
      return true;
    },
  };
}

module.exports = {
  FOCUS_CHECK_COOLDOWN_MS,
  BACKGROUND_CHECK_INTERVAL_MS,
  createUpdaterStateStore,
};
