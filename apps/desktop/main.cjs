const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, shell } = require("electron");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const {
  BACKGROUND_CHECK_INTERVAL_MS,
  createUpdaterStateStore,
} = require("./updater-state.cjs");

let autoUpdater = null;
try {
  ({ autoUpdater } = require("electron-updater"));
} catch {
  // Optional in unpacked dev environments
}

let mainWindow = null;
let tray = null;
let webProc = null;
let workerProc = null;
let isQuitting = false;
const activeJobs = new Set();
let logStream = null;
let activePort = 3000;

function log(line) {
  const msg = `[${new Date().toISOString()}] ${line}\n`;
  if (logStream) logStream.write(msg);
  process.stdout.write(msg);
}

function getRuntimeRoot() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "app-runtime");
  }
  return path.join(__dirname, "stage");
}

function parseEnvFile(filePath) {
  const vars = {};
  if (!fs.existsSync(filePath)) return vars;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && val && !val.includes("TU_PROYECTO")) vars[key] = val;
  }
  return vars;
}

function findFileRecursive(rootDir, targetFileName) {
  if (!fs.existsSync(rootDir)) return null;
  const stack = [rootDir];
  while (stack.length > 0) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.name.toLowerCase() === targetFileName.toLowerCase()) return full;
    }
  }
  return null;
}

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, "127.0.0.1");
  });
}

async function choosePort() {
  for (let p = 3000; p <= 3015; p++) {
    if (await isPortAvailable(p)) return p;
  }
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => resolve(typeof addr === "object" && addr ? addr.port : 3000));
    });
  });
}

function waitForHealth(url, timeoutMs = 45000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          resolve();
        } else {
          retry();
        }
      });
      req.on("error", retry);
      req.setTimeout(1500, () => {
        req.destroy();
        retry();
      });
    };
    const retry = () => {
      if (Date.now() - start > timeoutMs) {
        reject(new Error("El servidor web local tardó demasiado en responder."));
        return;
      }
      setTimeout(attempt, 350);
    };
    attempt();
  });
}

function updateTrayMenu() {
  if (!tray) return;
  const rendering = activeJobs.size > 0;
  const statusLabel = rendering
    ? `Estado: Procesando ${activeJobs.size} video(s)...`
    : "Estado: Worker activo en espera";

  tray.setToolTip(
    rendering ? `VideoForge AI — Renderizando (${activeJobs.size})` : "VideoForge AI — Listo",
  );

  const menu = Menu.buildFromTemplate([
    { label: statusLabel, enabled: false },
    { type: "separator" },
    {
      label: "Abrir VideoForge AI",
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: "Buscar actualizaciones",
      click: () => {
        void checkForDesktopUpdates(true);
      },
    },
    {
      label: "Abrir carpeta de configuración",
      click: () => {
        void shell.openPath(app.getPath("userData"));
      },
    },
    {
      label: "Ver carpeta de logs",
      click: () => {
        void shell.openPath(path.join(app.getPath("userData"), "logs"));
      },
    },
    { type: "separator" },
    {
      label: "Salir por completo",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function syncActiveJobsCount() {
  updateTrayMenu();
  if (updateStore.setActiveJobsCount(activeJobs.size)) {
    installDownloadedUpdate();
  }
}

function handleWorkerLine(line) {
  log(`[worker] ${line}`);
  const countMatch = line.match(/ACTIVE_JOBS=(\d+)/i);
  if (countMatch && Number(countMatch[1]) === 0 && activeJobs.size > 0) {
    activeJobs.clear();
    syncActiveJobsCount();
  }
  const startMatch = line.match(/Ejecutando job ([0-9a-f-]+)/i);
  if (startMatch) {
    activeJobs.add(startMatch[1]);
    syncActiveJobsCount();
  }
  const doneMatch = line.match(/Job ([0-9a-f-]+) (?:completado|cancelado)/i);
  if (doneMatch) {
    activeJobs.delete(doneMatch[1]);
    syncActiveJobsCount();
  }
  const errMatch = line.match(/Error en job ([0-9a-f-]+)/i);
  if (errMatch) {
    activeJobs.delete(errMatch[1]);
    syncActiveJobsCount();
  }
}

function attachLineReader(stream, onLine) {
  if (!stream) return;
  let buffer = "";
  stream.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const l of lines) {
      if (l.trim()) onLine(l);
    }
  });
}

function killProcessTree(proc) {
  if (!proc || !proc.pid) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      proc.kill("SIGTERM");
    }
  } catch {
    // Process already exited
  }
}

function getUserEnvPath() {
  return path.join(app.getPath("userData"), "runtime.env");
}

function loadCombinedRuntimeEnv() {
  const runtimeRoot = getRuntimeRoot();
  const baseEnv = parseEnvFile(path.join(runtimeRoot, "runtime.env"));
  const userOverrideEnv = parseEnvFile(getUserEnvPath());
  return { ...baseEnv, ...userOverrideEnv };
}

function getUserSessionPath() {
  return path.join(app.getPath("userData"), "worker-session.json");
}

function writeWorkerSessionFile(sessionPayload) {
  const sessionPath = getUserSessionPath();
  fs.mkdirSync(path.dirname(sessionPath), { recursive: true });
  if (
    !sessionPayload ||
    !sessionPayload.access_token ||
    !sessionPayload.refresh_token ||
    !sessionPayload.user_id
  ) {
    if (fs.existsSync(sessionPath)) {
      fs.writeFileSync(sessionPath, "", "utf8");
    }
    return { synced: false };
  }
  fs.writeFileSync(
    sessionPath,
    JSON.stringify({
      access_token: String(sessionPayload.access_token),
      refresh_token: String(sessionPayload.refresh_token),
      user_id: String(sessionPayload.user_id),
    }),
    "utf8",
  );
  return { synced: true, userId: String(sessionPayload.user_id) };
}

function ensureRuntimeSecretsConfigured(combinedEnv) {
  const hasUrl = Boolean(
    (combinedEnv.NEXT_PUBLIC_SUPABASE_URL || combinedEnv.SUPABASE_URL || "").trim(),
  );
  const hasAnon = Boolean(
    (
      combinedEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      combinedEnv.SUPABASE_ANON_KEY ||
      combinedEnv.SUPABASE_PUBLISHABLE_KEY ||
      ""
    ).trim(),
  );
  if (hasUrl && hasAnon) return true;

  const envFile = getUserEnvPath();
  if (!fs.existsSync(envFile)) {
    fs.mkdirSync(path.dirname(envFile), { recursive: true });
    fs.writeFileSync(
      envFile,
      [
        "# Configuración de conexión a Supabase para VideoForge AI Desktop",
        `NEXT_PUBLIC_SUPABASE_URL=${combinedEnv.NEXT_PUBLIC_SUPABASE_URL || "https://TU_PROYECTO.supabase.co"}`,
        `NEXT_PUBLIC_SUPABASE_ANON_KEY=${combinedEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""}`,
        "# Las claves personales de Gemini y YouTube se guardan por usuario en Configuración (/settings).",
        "",
      ].join("\n"),
      "utf8",
    );
  }
  void shell.openPath(envFile);
  dialog.showErrorBox(
    "Configuración inicial requerida",
    `Faltan NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY en:\n${envFile}\n\nDespués inicia sesión dentro de la app para configurar tus propias claves.`,
  );
  return false;
}

let updaterInitialized = false;
let manualUpdateCheck = false;

function broadcastUpdateState(snapshot) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("desktop:update-state", snapshot);
  }
}

const updateStore = createUpdaterStateStore({
  supported: Boolean(autoUpdater && app.isPackaged),
  currentVersion: app.getVersion(),
  onEmit: broadcastUpdateState,
});

function installDownloadedUpdate(opts) {
  if (!autoUpdater || !app.isPackaged) return false;
  if (!updateStore.requestInstall(opts)) return false;
  isQuitting = true;
  killProcessTree(workerProc);
  killProcessTree(webProc);
  autoUpdater.quitAndInstall();
  return true;
}

function initAutoUpdater(combinedEnv) {
  if (updaterInitialized || !autoUpdater || !app.isPackaged) return;
  updaterInitialized = true;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = {
    info: (m) => log(`[updater] ${m}`),
    warn: (m) => log(`[updater:warn] ${m}`),
    error: (m) => log(`[updater:err] ${m}`),
    debug: () => { },
  };

  const customFeedUrl = (combinedEnv.DESKTOP_UPDATE_URL || process.env.DESKTOP_UPDATE_URL || "").trim();
  const ghToken = (combinedEnv.GH_TOKEN || process.env.GH_TOKEN || "").trim();
  const owner = (combinedEnv.DESKTOP_UPDATE_OWNER || "oorolan").trim();
  const repo = (combinedEnv.DESKTOP_UPDATE_REPO || "video_generate").trim();

  if (customFeedUrl) {
    autoUpdater.setFeedURL({ provider: "generic", url: customFeedUrl });
  } else if (ghToken) {
    autoUpdater.setFeedURL({
      provider: "github",
      owner,
      repo,
      private: true,
      token: ghToken,
    });
  } else {
    autoUpdater.setFeedURL({
      provider: "github",
      owner,
      repo,
    });
  }

  autoUpdater.on("checking-for-update", () => {
    updateStore.markChecking();
  });

  autoUpdater.on("update-available", (info) => {
    log(`Actualización disponible: v${info.version}`);
    updateStore.markAvailable(info.version);
    if (Notification.isSupported()) {
      new Notification({
        title: "Actualización de VideoForge AI",
        body: `Descargando versión ${info.version} en segundo plano...`,
      }).show();
    }
  });

  autoUpdater.on("download-progress", (progress) => {
    updateStore.markProgress(progress?.percent ?? 0);
  });

  autoUpdater.on("update-not-available", () => {
    updateStore.markUpToDate();
    if (manualUpdateCheck) {
      manualUpdateCheck = false;
      dialog.showMessageBox(mainWindow || undefined, {
        type: "info",
        title: "VideoForge AI",
        message: `Ya tienes la versión más reciente (v${app.getVersion()}).`,
      });
    }
  });

  autoUpdater.on("update-downloaded", async (info) => {
    manualUpdateCheck = false;
    log(`Actualización descargada: v${info.version}`);
    updateStore.markDownloaded(info.version);
    if (Notification.isSupported()) {
      new Notification({
        title: `Actualización v${info.version} lista`,
        body: "Haz clic en 'Actualizar y reiniciar' en la barra superior de VideoForge AI cuando quieras aplicarla.",
      }).show();
    }
  });

  autoUpdater.on("error", (err) => {
    const message = err instanceof Error ? err.message : String(err);
    log(`Error en auto-actualización: ${message}`);
    updateStore.markError(message);
    if (manualUpdateCheck) {
      manualUpdateCheck = false;
      dialog.showMessageBox(mainWindow || undefined, {
        type: "warning",
        title: "No se pudo verificar actualización",
        message:
          "No se pudo consultar GitHub Releases. Si el repositorio es privado, agrega GH_TOKEN en runtime.env.",
      });
    }
  });
}

async function checkForDesktopUpdates(interactive = false) {
  if (!autoUpdater || !app.isPackaged) {
    if (interactive) {
      dialog.showMessageBox(mainWindow || undefined, {
        type: "info",
        title: "Modo desarrollo",
        message: "Las actualizaciones automáticas solo aplican en la versión instalada (.exe).",
      });
    }
    return updateStore.getSnapshot();
  }
  manualUpdateCheck = interactive;
  updateStore.recordCheckAttempt();
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(`checkForUpdates error: ${message}`);
    updateStore.markError(message);
  }
  return updateStore.getSnapshot();
}

function startServices() {
  const runtimeRoot = getRuntimeRoot();
  const combinedEnv = loadCombinedRuntimeEnv();

  const webServerPath = path.join(runtimeRoot, "web/apps/web/server.js");
  const workerEntryPath = path.join(runtimeRoot, "worker/dist/index.js");
  const remotionBundleDir = path.join(runtimeRoot, "remotion-bundle");
  const ffmpegPath = path.join(runtimeRoot, "bin/ffmpeg.exe");
  const ffprobePath = path.join(runtimeRoot, "bin/ffprobe.exe");
  const node22Path = path.join(runtimeRoot, "bin/node.exe");
  const whisperDir = path.join(runtimeRoot, "bin/whisper");
  const whisperCliPath = path.join(whisperDir, "whisper-cli.exe");
  const whisperModelFile = fs.existsSync(whisperDir)
    ? fs.readdirSync(whisperDir).find((name) => /^ggml-.*\.bin$/i.test(name))
    : null;
  const whisperModelPath = whisperModelFile ? path.join(whisperDir, whisperModelFile) : null;
  const chromeExe = findFileRecursive(
    path.join(runtimeRoot, "remotion-browser"),
    "chrome-headless-shell.exe",
  );

  if (!fs.existsSync(webServerPath) || !fs.existsSync(workerEntryPath)) {
    throw new Error(
      `No se encontró el paquete runtime en ${runtimeRoot}. Ejecuta "npm run stage --workspace=@video-gen/desktop" primero.`,
    );
  }

  const localMediaDir = path.join(app.getPath("userData"), "local-media");
  fs.mkdirSync(localMediaDir, { recursive: true });

  const sharedEnv = {
    ...process.env,
    ...combinedEnv,
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    PORT: String(activePort),
    HOSTNAME: "127.0.0.1",
    NEXT_PUBLIC_APP_URL: `http://localhost:${activePort}`,
    VIDEOFORGE_LOCAL_MEDIA_DIR: localMediaDir,
  };

  log(`Iniciando servidor web en http://localhost:${activePort}`);
  webProc = spawn(process.execPath, [webServerPath], {
    cwd: path.join(runtimeRoot, "web/apps/web"),
    env: sharedEnv,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  attachLineReader(webProc.stdout, (l) => log(`[web] ${l}`));
  attachLineReader(webProc.stderr, (l) => log(`[web:err] ${l}`));
  webProc.on("exit", (code) => {
    log(`Servidor web finalizó con código ${code}`);
    if (!isQuitting) {
      dialog.showErrorBox(
        "VideoForge AI",
        `El servidor local se detuvo inesperadamente (código ${code}). Revisa los logs en ${path.join(app.getPath("userData"), "logs")}.`,
      );
      isQuitting = true;
      app.quit();
    }
  });

  const workerEnvVars = {
    ...sharedEnv,
    WORKER_ID: `desktop-${process.pid}`,
    WORKER_SESSION_FILE: getUserSessionPath(),
    REMOTION_SERVE_URL: remotionBundleDir,
    ...(chromeExe
      ? {
        REMOTION_BROWSER_EXECUTABLE: chromeExe,
        HYPERFRAMES_BROWSER_PATH: chromeExe,
      }
      : {}),
    ...(fs.existsSync(node22Path) ? { HYPERFRAMES_NODE_BIN: node22Path } : {}),
    ...(fs.existsSync(ffmpegPath)
      ? { FFMPEG_PATH: ffmpegPath, HYPERFRAMES_FFMPEG_PATH: ffmpegPath }
      : {}),
    ...(fs.existsSync(ffprobePath)
      ? { FFPROBE_PATH: ffprobePath, HYPERFRAMES_FFPROBE_PATH: ffprobePath }
      : {}),
    ...(fs.existsSync(whisperCliPath) && whisperModelPath
      ? { WHISPER_CPP_BIN: whisperCliPath, WHISPER_CPP_MODEL: whisperModelPath }
      : {}),
  };

  log(
    `Iniciando worker integrado (node22=${fs.existsSync(node22Path) ? "bundled" : "fallback"}, browser=${chromeExe ? "bundled" : "auto"}, ffmpeg=${fs.existsSync(ffmpegPath) ? "bundled" : "path"}, ffprobe=${fs.existsSync(ffprobePath) ? "bundled" : "path"}, whisper=${whisperModelPath ? "bundled" : "edge_tts"})`,
  );
  workerProc = spawn(process.execPath, [workerEntryPath], {
    cwd: path.join(runtimeRoot, "worker"),
    env: workerEnvVars,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  attachLineReader(workerProc.stdout, handleWorkerLine);
  attachLineReader(workerProc.stderr, (l) => log(`[worker:err] ${l}`));
  workerProc.on("exit", (code) => {
    log(`Worker finalizó con código ${code}`);
    activeJobs.clear();
    syncActiveJobsCount();
    if (!isQuitting) {
      setTimeout(() => {
        if (!isQuitting) {
          log("Reiniciando worker automáticamente...");
          startWorkerOnly(runtimeRoot, workerEnvVars, workerEntryPath);
        }
      }, 3000);
    }
  });
}

function startWorkerOnly(runtimeRoot, workerEnvVars, workerEntryPath) {
  workerProc = spawn(process.execPath, [workerEntryPath], {
    cwd: path.join(runtimeRoot, "worker"),
    env: workerEnvVars,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  attachLineReader(workerProc.stdout, handleWorkerLine);
  attachLineReader(workerProc.stderr, (l) => log(`[worker:err] ${l}`));
}

function isInternalOrOAuthUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return true;
    if (u.hostname === "accounts.google.com" || u.hostname.endsWith(".google.com")) return true;
    if (u.hostname.endsWith(".supabase.co")) return true;
    return false;
  } catch {
    return false;
  }
}

function createWindow() {
  const iconPath = path.join(__dirname, "assets", "icon.png");
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: "VideoForge AI",
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.on("focus", () => {
    if (updateStore.shouldRunAutoCheck()) {
      void checkForDesktopUpdates(false);
    }
  });

  // Clean Chrome UA so Google OAuth doesn't reject Electron User-Agent
  const cleanUa = mainWindow.webContents.userAgent
    .replace(/\s*Electron\/\S+/gi, "")
    .replace(/\s*videoforge[^\s]*\/\S+/gi, "");
  mainWindow.webContents.userAgent = cleanUa;

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isInternalOrOAuthUrl(url)) {
      return { action: "allow" };
    }
    void shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isInternalOrOAuthUrl(url)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  mainWindow.on("close", (event) => {
    if (!isQuitting && activeJobs.size > 0) {
      event.preventDefault();
      mainWindow.hide();
      if (Notification.isSupported()) {
        new Notification({
          title: "VideoForge AI",
          body: "Hay un video renderizándose. La app seguirá en la bandeja del sistema hasta terminar.",
        }).show();
      }
    }
  });

  void mainWindow.loadFile(path.join(__dirname, "splash.html"));
}

function setupTray() {
  const trayIconPath = path.join(__dirname, "assets", "tray.png");
  if (!fs.existsSync(trayIconPath)) return;
  tray = new Tray(trayIconPath);
  tray.on("double-click", () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
  updateTrayMenu();
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (!mainWindow.isVisible()) mainWindow.show();
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const logDir = path.join(app.getPath("userData"), "logs");
    fs.mkdirSync(logDir, { recursive: true });
    logStream = fs.createWriteStream(path.join(logDir, "desktop.log"), { flags: "a" });

    createWindow();
    setupTray();

    ipcMain.handle("desktop:get-update-state", () => updateStore.getSnapshot());
    ipcMain.handle("desktop:check-updates", () => checkForDesktopUpdates(false));
    ipcMain.handle("desktop:install-update", (_event, opts) => {
      installDownloadedUpdate(opts);
      return updateStore.getSnapshot();
    });
    ipcMain.handle("desktop:sync-session", (_event, sessionPayload) =>
      writeWorkerSessionFile(sessionPayload),
    );

    try {
      const combinedEnv = loadCombinedRuntimeEnv();
      if (!ensureRuntimeSecretsConfigured(combinedEnv)) {
        isQuitting = true;
        app.quit();
        return;
      }
      initAutoUpdater(combinedEnv);
      activePort = await choosePort();
      startServices();
      await waitForHealth(`http://127.0.0.1:${activePort}/api/health`);
      if (mainWindow && !mainWindow.isDestroyed()) {
        await mainWindow.loadURL(`http://localhost:${activePort}/studio`);
      }
      setTimeout(() => void checkForDesktopUpdates(false), 5000);
      setInterval(() => {
        if (updateStore.shouldRunAutoCheck()) {
          void checkForDesktopUpdates(false);
        }
      }, BACKGROUND_CHECK_INTERVAL_MS);
    } catch (err) {
      log(`Error en arranque: ${err instanceof Error ? err.stack || err.message : String(err)}`);
      dialog.showErrorBox(
        "Error iniciando VideoForge AI",
        err instanceof Error ? err.message : String(err),
      );
      isQuitting = true;
      app.quit();
    }
  });

  app.on("window-all-closed", () => {
    if (activeJobs.size === 0 || isQuitting) {
      isQuitting = true;
      app.quit();
    }
  });

  app.on("before-quit", () => {
    isQuitting = true;
    killProcessTree(workerProc);
    killProcessTree(webProc);
    if (tray) tray.destroy();
    if (logStream) logStream.end();
  });
}
