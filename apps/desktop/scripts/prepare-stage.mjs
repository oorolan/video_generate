import { execSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(desktopDir, "../..");
const stageDir = path.join(desktopDir, "stage");

function run(cmd, cwd = repoRoot) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { cwd, stdio: "inherit" });
}

function resolvePackageDir(pkgName, fromDir) {
  let current = path.resolve(fromDir);
  while (true) {
    const candidate = path.join(current, "node_modules", ...pkgName.split("/"));
    if (existsSync(path.join(candidate, "package.json"))) {
      return realpathSync(candidate);
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

function collectWorkerPackages(workerDir) {
  const collected = new Map(); // pkgName -> sourceDir
  const queue = [];

  const rootPkg = JSON.parse(readFileSync(path.join(workerDir, "package.json"), "utf8"));
  for (const dep of Object.keys(rootPkg.dependencies || {})) {
    queue.push({ pkgName: dep, fromDir: workerDir });
  }

  while (queue.length > 0) {
    const { pkgName, fromDir } = queue.shift();
    if (collected.has(pkgName)) continue;

    const resolvedDir = resolvePackageDir(pkgName, fromDir);
    if (!resolvedDir) {
      // Optional dependency for another platform or unused optional dep
      continue;
    }

    collected.set(pkgName, resolvedDir);
    const pkgJson = JSON.parse(readFileSync(path.join(resolvedDir, "package.json"), "utf8"));
    const nextDeps = {
      ...(pkgJson.dependencies || {}),
      ...(pkgJson.optionalDependencies || {}),
    };
    for (const dep of Object.keys(nextDeps)) {
      if (!collected.has(dep)) {
        queue.push({ pkgName: dep, fromDir: resolvedDir });
      }
    }
  }
  return collected;
}

function copyPackageTrimmed(srcDir, destDir, pkgName) {
  mkdirSync(path.dirname(destDir), { recursive: true });
  if (pkgName === "@video-gen/shared") {
    mkdirSync(destDir, { recursive: true });
    cpSync(path.join(srcDir, "package.json"), path.join(destDir, "package.json"));
    if (existsSync(path.join(srcDir, "dist"))) {
      cpSync(path.join(srcDir, "dist"), path.join(destDir, "dist"), {
        recursive: true,
        dereference: true,
      });
    }
    return;
  }

  cpSync(srcDir, destDir, {
    recursive: true,
    dereference: true,
  });
}

const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
if (process.env.SKIP_BUILD !== "1") {
  console.log("=== 1. Compilando workspaces para Desktop ===");
  run(`${npmBin} run build --workspace=@video-gen/shared`);
  run(`${npmBin} run build --workspace=@video-gen/worker`);
  run(`${npmBin} run build --workspace=@video-gen/web`);
} else {
  console.log("=== 1. Usando compilaciones existentes (SKIP_BUILD=1) ===");
}

const findChromeExeDir = (roots) => {
  for (const root of roots) {
    if (!root || !existsSync(root)) continue;
    const stack = [root];
    while (stack.length > 0) {
      const dir = stack.pop();
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) stack.push(full);
        else if (entry.name.toLowerCase() === "chrome-headless-shell.exe") {
          return path.dirname(full);
        }
      }
    }
  }
  return null;
};

// Preserve any locally downloaded chrome-headless-shell across stage rebuilds
const toolsChromiumCache = path.join(repoRoot, ".tools/chromium");
if (!findChromeExeDir([toolsChromiumCache])) {
  const previousStageChrome = findChromeExeDir([
    path.join(stageDir, "chromium-browser"),
    path.join(stageDir, "remotion-browser"),
  ]);
  if (previousStageChrome) {
    mkdirSync(toolsChromiumCache, { recursive: true });
    cpSync(previousStageChrome, path.join(toolsChromiumCache, "chrome-headless-shell"), {
      recursive: true,
      dereference: true,
    });
  }
}

console.log("=== 2. Preparando carpeta apps/desktop/stage ===");
rmSync(stageDir, { recursive: true, force: true });
mkdirSync(stageDir, { recursive: true });

// 2a. Web Next.js standalone
const standaloneSrc = path.join(repoRoot, "apps/web/.next/standalone");
if (!existsSync(path.join(standaloneSrc, "apps/web/server.js"))) {
  throw new Error(`No se encontró Next.js standalone en ${standaloneSrc}`);
}
const webStage = path.join(stageDir, "web");
cpSync(standaloneSrc, webStage, { recursive: true, dereference: true });

const nextStaticSrc = path.join(repoRoot, "apps/web/.next/static");
const nextStaticDest = path.join(webStage, "apps/web/.next/static");
if (existsSync(nextStaticSrc)) {
  cpSync(nextStaticSrc, nextStaticDest, { recursive: true, dereference: true });
}
const webPublicSrc = path.join(repoRoot, "apps/web/public");
if (existsSync(webPublicSrc)) {
  cpSync(webPublicSrc, path.join(webStage, "apps/web/public"), {
    recursive: true,
    dereference: true,
  });
}

// 2b. Worker dist + transitive node_modules
console.log("=== 3. Copiando @video-gen/worker y dependencias ===");
const workerSrcDir = path.join(repoRoot, "apps/worker");
const workerStageDir = path.join(stageDir, "worker");
mkdirSync(workerStageDir, { recursive: true });
cpSync(path.join(workerSrcDir, "package.json"), path.join(workerStageDir, "package.json"));
cpSync(path.join(workerSrcDir, "dist"), path.join(workerStageDir, "dist"), {
  recursive: true,
  dereference: true,
});

const pkgMap = collectWorkerPackages(workerSrcDir);
console.log(`Dependencias runtime del worker detectadas: ${pkgMap.size}`);
for (const [pkgName, srcPath] of pkgMap.entries()) {
  const destPath = path.join(workerStageDir, "node_modules", ...pkgName.split("/"));
  copyPackageTrimmed(srcPath, destPath, pkgName);
}

// 2c. Chrome Headless Shell + FFmpeg for HyperFrames
console.log("=== 4. Copiando Chrome Headless Shell + FFmpeg ===");
const require = createRequire(path.join(repoRoot, "apps/worker/package.json"));
const envBrowserPath = process.env.HYPERFRAMES_BROWSER_PATH?.trim();
const envBrowserDir =
  envBrowserPath && existsSync(envBrowserPath)
    ? envBrowserPath.toLowerCase().endsWith("chrome-headless-shell.exe")
      ? path.dirname(envBrowserPath)
      : envBrowserPath
    : null;
const browserCandidates = [
  ...new Set(
    [
      envBrowserDir,
      toolsChromiumCache,
      path.join(os.homedir(), ".hyperframes/chrome"),
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "hyperframes/chrome") : null,
      path.join(os.homedir(), ".cache/puppeteer/chrome-headless-shell"),
    ].filter(Boolean),
  ),
];

let foundBrowserSrc = findChromeExeDir(browserCandidates);
if (!foundBrowserSrc) {
  console.log("Descargando Chrome Headless Shell (158.0.8127.107) con @puppeteer/browsers...");
  const hfPkgJson = require.resolve("hyperframes/package.json");
  const hfRequire = createRequire(hfPkgJson);
  const { install, Browser, BrowserPlatform } = await import(
    pathToFileURL(hfRequire.resolve("@puppeteer/browsers")).href
  );
  mkdirSync(toolsChromiumCache, { recursive: true });
  const installed = await install({
    browser: Browser.CHROMEHEADLESSSHELL,
    platform: BrowserPlatform.WIN64,
    buildId: "158.0.8127.107",
    cacheDir: toolsChromiumCache,
    downloadProgressCallback: "default",
  });
  if (installed?.executablePath && existsSync(installed.executablePath)) {
    foundBrowserSrc = path.dirname(installed.executablePath);
  } else {
    foundBrowserSrc = findChromeExeDir([toolsChromiumCache]);
  }
}
if (!foundBrowserSrc) {
  throw new Error(
    `No se encontró chrome-headless-shell.exe. Revisados: ${browserCandidates.join(", ")}`,
  );
}
const stagedChromeDir = path.join(stageDir, "chromium-browser/chrome-headless-shell");
cpSync(foundBrowserSrc, stagedChromeDir, {
  recursive: true,
  dereference: true,
});
if (!existsSync(path.join(stagedChromeDir, "chrome-headless-shell.exe"))) {
  throw new Error(`No se encontró chrome-headless-shell.exe en ${stagedChromeDir}`);
}

// 2e. FFmpeg, FFprobe, Node >= 22.19 & optional Whisper.cpp runtime binaries
let ffmpegStaticPath = require("ffmpeg-static");
if (!ffmpegStaticPath || !existsSync(ffmpegStaticPath)) {
  const installerPath = path.join(path.dirname(require.resolve("ffmpeg-static/package.json")), "install.js");
  if (existsSync(installerPath)) {
    console.log("Descargando binario ffmpeg-static...");
    run(`node "${installerPath}"`, path.dirname(installerPath));
    ffmpegStaticPath = require("ffmpeg-static");
  }
}
if (!ffmpegStaticPath || !existsSync(ffmpegStaticPath)) {
  throw new Error("No se encontró ffmpeg.exe de ffmpeg-static");
}
const binDir = path.join(stageDir, "bin");
mkdirSync(binDir, { recursive: true });
cpSync(ffmpegStaticPath, path.join(binDir, "ffmpeg.exe"));

let ffprobeSrc = path.join(repoRoot, ".tools/ffmpeg/ffprobe.exe");
if (!existsSync(ffprobeSrc)) {
  try {
    const ffprobePkg = require("ffprobe-static");
    if (ffprobePkg?.path && existsSync(ffprobePkg.path)) {
      ffprobeSrc = ffprobePkg.path;
    }
  } catch {
    // checked below
  }
}
if (!ffprobeSrc || !existsSync(ffprobeSrc)) {
  throw new Error("No se encontró ffprobe.exe ni en .tools/ffmpeg ni en ffprobe-static");
}
cpSync(ffprobeSrc, path.join(binDir, "ffprobe.exe"));

function isCompatibleNode22_19(versionStr) {
  const clean = String(versionStr || "").trim().replace(/^v/i, "");
  const [majRaw, minRaw] = clean.split(".");
  const maj = Number.parseInt(majRaw || "0", 10);
  const min = Number.parseInt(minRaw || "0", 10);
  return maj > 22 || (maj === 22 && min >= 19);
}

function readNodeBinaryVersion(binPath) {
  try {
    return execSync(`"${binPath}" -v`, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

console.log("=== 6. Empaquetando Node >=22.19 para HyperFrames ===");
let node22Src = "";
const nodeCandidates = [
  process.env.HYPERFRAMES_NODE_BIN,
  path.join(repoRoot, ".tools/node/node-v22.24.0-win-x64/node.exe"),
  isCompatibleNode22_19(process.versions.node) ? process.execPath : null,
].filter(Boolean);

for (const candidate of nodeCandidates) {
  if (existsSync(candidate) && isCompatibleNode22_19(readNodeBinaryVersion(candidate))) {
    node22Src = candidate;
    break;
  }
}

const nodeDest = path.join(binDir, "node.exe");
if (node22Src) {
  cpSync(node22Src, nodeDest);
  console.log("Node >=22.19 copiado desde:", node22Src);
} else {
  const nodeUrl = "https://nodejs.org/dist/v22.24.0/win-x64/node.exe";
  console.log(`Descargando Node v22.24.0 desde ${nodeUrl}...`);
  const res = await fetch(nodeUrl, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) {
    throw new Error(`No se pudo descargar Node >=22.19 (${res.status} ${res.statusText})`);
  }
  writeFileSync(nodeDest, Buffer.from(await res.arrayBuffer()));
}

if (process.env.DESKTOP_SKIP_WHISPER !== "1") {
  const whisperToolDir = path.join(repoRoot, ".tools/whisper");
  const whisperCliSrc = path.join(whisperToolDir, "whisper-cli.exe");
  if (existsSync(whisperCliSrc)) {
    const bins = readdirSync(whisperToolDir).filter((f) => /^ggml-.*\.bin$/i.test(f));
    const chosenModel = bins.find((f) => /base/i.test(f)) || bins.find((f) => /small/i.test(f)) || bins[0];
    if (chosenModel) {
      const whisperDest = path.join(binDir, "whisper");
      mkdirSync(whisperDest, { recursive: true });
      cpSync(whisperCliSrc, path.join(whisperDest, "whisper-cli.exe"));
      for (const dll of ["whisper.dll", "ggml.dll", "ggml-base.dll", "ggml-cpu.dll", "SDL2.dll"]) {
        const dllSrc = path.join(whisperToolDir, dll);
        if (existsSync(dllSrc)) cpSync(dllSrc, path.join(whisperDest, dll));
      }
      cpSync(path.join(whisperToolDir, chosenModel), path.join(whisperDest, chosenModel));
      console.log(`Whisper.cpp empaquetado con modelo: ${chosenModel}`);
    }
  }
}

function parseSimpleEnv(filePath) {
  const vars = {};
  if (!filePath || !existsSync(filePath)) return vars;
  for (const rawLine of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (k && v) vars[k] = v;
  }
  return vars;
}

// 2f. Runtime env: multi-user builds only bake public Supabase URL/Anon key (never private secrets)
const isCi = process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true";
const rootEnvLocal = path.join(repoRoot, ".env.local");
const rootEnv = path.join(repoRoot, ".env");
const envSource = existsSync(rootEnvLocal) ? rootEnvLocal : existsSync(rootEnv) ? rootEnv : null;

if (isCi || process.env.DESKTOP_INCLUDE_SECRETS === "0") {
  const fallbackVars = parseSimpleEnv(envSource);
  const publicUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    fallbackVars.NEXT_PUBLIC_SUPABASE_URL ||
    fallbackVars.SUPABASE_URL;
  const publicAnon =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    fallbackVars.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    fallbackVars.SUPABASE_PUBLISHABLE_KEY;
  const publicPairs = [
    ["NEXT_PUBLIC_SUPABASE_URL", publicUrl],
    ["NEXT_PUBLIC_SUPABASE_ANON_KEY", publicAnon],
  ]
    .filter(([, v]) => Boolean(v && v.trim()))
    .map(([k, v]) => `${k}=${v.trim()}`);
  writeFileSync(path.join(stageDir, "runtime.env"), publicPairs.length ? `${publicPairs.join("\n")}\n` : "");
  console.log("Multiusuario staging: runtime.env generado solo con variables públicas de Supabase.");
} else if (envSource) {
  cpSync(envSource, path.join(stageDir, "runtime.env"));
  console.log("Variables de entorno incluidas desde:", path.basename(envSource));
} else {
  writeFileSync(path.join(stageDir, "runtime.env"), "");
  console.warn("ADVERTENCIA: No se encontró .env.local ni .env en la raíz del repo.");
}

console.log("=== Staging completo en apps/desktop/stage ===");
