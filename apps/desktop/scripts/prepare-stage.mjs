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

function shouldSkipOptionalPkg(pkgName) {
  if (!pkgName.startsWith("@remotion/compositor-")) return false;
  return pkgName !== "@remotion/compositor-win32-x64-msvc";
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
    if (collected.has(pkgName) || shouldSkipOptionalPkg(pkgName)) continue;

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
  if (pkgName === "@video-gen/shared" || pkgName === "@video-gen/remotion") {
    mkdirSync(destDir, { recursive: true });
    cpSync(path.join(srcDir, "package.json"), path.join(destDir, "package.json"));
    if (existsSync(path.join(srcDir, "dist"))) {
      cpSync(path.join(srcDir, "dist"), path.join(destDir, "dist"), {
        recursive: true,
        dereference: true,
      });
    }
    if (pkgName === "@video-gen/remotion" && existsSync(path.join(srcDir, "src"))) {
      cpSync(path.join(srcDir, "src"), path.join(destDir, "src"), {
        recursive: true,
        dereference: true,
      });
    }
    return;
  }

  cpSync(srcDir, destDir, {
    recursive: true,
    dereference: true,
    filter: (source) => {
      const rel = path.relative(srcDir, source).replace(/\\/g, "/");
      if (rel === ".remotion" || rel.startsWith(".remotion/")) return false;
      return true;
    },
  });
}

const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
if (process.env.SKIP_BUILD !== "1") {
  console.log("=== 1. Compilando workspaces para Desktop ===");
  run(`${npmBin} run build --workspace=@video-gen/shared`);
  run(`${npmBin} run build --workspace=@video-gen/remotion`);
  run(`${npmBin} run build --workspace=@video-gen/worker`);
  run(`${npmBin} run build --workspace=@video-gen/web`);
} else {
  console.log("=== 1. Usando compilaciones existentes (SKIP_BUILD=1) ===");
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

// 2b. Pre-bundle Remotion composition (avoids webpack bundling inside installed .exe)
console.log("=== 3. Pre-empaquetando composición Remotion ===");
const require = createRequire(path.join(repoRoot, "apps/worker/package.json"));
const { bundle } = await import(pathToFileURL(require.resolve("@remotion/bundler")).href);
const remotionEntry = require.resolve("@video-gen/remotion/entry");
const remotionPublicDir = path.join(repoRoot, "packages/remotion/public");
const remotionBundleOut = path.join(stageDir, "remotion-bundle");
await bundle({
  entryPoint: remotionEntry,
  outDir: remotionBundleOut,
  publicDir: existsSync(remotionPublicDir) ? remotionPublicDir : undefined,
});
console.log("Remotion bundle listo en:", remotionBundleOut);

// 2c. Worker dist + transitive node_modules
console.log("=== 4. Copiando @video-gen/worker y dependencias ===");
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

// 2d. Remotion Chrome Headless Shell
console.log("=== 5. Copiando Chrome Headless Shell + FFmpeg ===");
const browserCandidates = [
  ...new Set([
    path.join(repoRoot, "apps/worker/node_modules/.remotion/chrome-headless-shell"),
    path.join(desktopDir, "node_modules/.remotion/chrome-headless-shell"),
    path.join(repoRoot, "node_modules/.remotion/chrome-headless-shell"),
    path.join(process.cwd(), "node_modules/.remotion/chrome-headless-shell"),
  ]),
];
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

let foundBrowserSrc = findChromeExeDir(browserCandidates);
if (!foundBrowserSrc) {
  console.log("Descargando Chrome Headless Shell con @remotion/renderer...");
  const { ensureBrowser } = await import(pathToFileURL(require.resolve("@remotion/renderer")).href);
  const status = await ensureBrowser();
  const ensuredExePath =
    status && typeof status === "object" && "path" in status && typeof status.path === "string"
      ? status.path
      : null;
  if (ensuredExePath && existsSync(ensuredExePath)) {
    foundBrowserSrc = path.dirname(ensuredExePath);
  } else {
    foundBrowserSrc = findChromeExeDir(browserCandidates);
  }
}
if (!foundBrowserSrc) {
  throw new Error(
    `No se encontró chrome-headless-shell.exe después de ensureBrowser(). Revisados: ${browserCandidates.join(", ")}`,
  );
}
cpSync(foundBrowserSrc, path.join(stageDir, "remotion-browser/chrome-headless-shell"), {
  recursive: true,
  dereference: true,
});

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
