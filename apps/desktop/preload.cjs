const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopUpdater", {
  getState: () => ipcRenderer.invoke("desktop:get-update-state"),
  checkForUpdates: () => ipcRenderer.invoke("desktop:check-updates"),
  installUpdate: (opts) => ipcRenderer.invoke("desktop:install-update", opts),
  onStateChange: (callback) => {
    if (typeof callback !== "function") return () => { };
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("desktop:update-state", listener);
    return () => {
      ipcRenderer.removeListener("desktop:update-state", listener);
    };
  },
});

contextBridge.exposeInMainWorld("desktopSession", {
  syncSession: (session) => ipcRenderer.invoke("desktop:sync-session", session),
});
