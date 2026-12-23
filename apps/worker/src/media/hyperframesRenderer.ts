import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { isLocalAssetUri, type RemotionVideoProps } from "@video-gen/shared";
import { resolveLocalAssetFsPath } from "@video-gen/shared/localMediaNode";
import { stageHyperframesProjectDir } from "../hyperframes/staging.js";
import { resolveFfmpegPath, resolveFfprobePath } from "./ffmpegPath.js";
import { postProcessRenderedVideo } from "./renderer.js";

const require = createRequire(import.meta.url);

/**
 * Verifies a Node.js version string satisfies HyperFrames' `>=22.19.0` floor.
 */
export function assertCompatibleHyperframesNodeVersion(versionStr: string): boolean {
  const clean = versionStr.trim().replace(/^v/i, "");
  const parts = clean.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const major = parts[0] ?? 0;
  const minor = parts[1] ?? 0;
  if (major > 22) return true;
  if (major < 22) return false;
  return minor >= 19;
}

/**
 * Resolves a Node.js `>=22.19.0` executable for running HyperFrames safely even when the
 * parent worker process runs under an older Node (e.g. Electron 35's embedded Node 20).
 */
export function resolveHyperframesNodeBinary(opts?: {
  envBin?: string;
  currentVersion?: string;
  currentExecPath?: string;
  fileExists?: (p: string) => boolean;
}): string {
  const fileExists = opts?.fileExists ?? existsSync;
  const envBin = opts?.envBin ?? process.env.HYPERFRAMES_NODE_BIN;
  if (envBin && envBin.trim() && fileExists(envBin.trim())) {
    return envBin.trim();
  }

  const exeName = process.platform === "win32" ? "node.exe" : "node";
  const toolCandidates = [
    path.resolve(process.cwd(), ".tools/node/node-v22.24.0-win-x64", exeName),
    path.resolve(process.cwd(), "../../.tools/node/node-v22.24.0-win-x64", exeName),
  ];
  for (const candidate of toolCandidates) {
    if (fileExists(candidate)) {
      return candidate;
    }
  }

  const curVer = opts?.currentVersion ?? process.versions.node;
  const curExec = opts?.currentExecPath ?? process.execPath;
  if (curExec && assertCompatibleHyperframesNodeVersion(curVer)) {
    return curExec;
  }

  throw new Error(
    `HyperFrames requiere Node.js >=22.19.0 (actual: ${curVer}). Define HYPERFRAMES_NODE_BIN o instala Node >=22.19 en .tools/node.`,
  );
}

function resolveHyperframesCliEntry(): string {
  const candidates: string[] = [];
  try {
    const pkgPath = require.resolve("hyperframes/package.json");
    candidates.push(path.join(path.dirname(pkgPath), "bin/hyperframes.mjs"));
  } catch {
    // ignore
  }
  candidates.push(
    path.resolve(process.cwd(), "node_modules/hyperframes/bin/hyperframes.mjs"),
    path.resolve(process.cwd(), "../../node_modules/hyperframes/bin/hyperframes.mjs"),
  );
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error("No se encontró hyperframes/bin/hyperframes.mjs. Instala `hyperframes` en @video-gen/worker.");
}

export function buildHyperframesCliArgs(params: {
  cliEntry: string;
  projectDir: string;
  outputPath: string;
  fps: number;
  quality?: "standard" | "high";
}): string[] {
  return [
    params.cliEntry,
    "render",
    params.projectDir,
    "--output",
    params.outputPath,
    "--fps",
    String(Math.max(24, Math.min(60, Math.round(params.fps || 30)))),
    "--quality",
    params.quality ?? "high",
    "--no-browser-gpu",
  ];
}

async function resolveNarrationToLocalFile(
  audioUrl: string | undefined,
  workDir: string,
): Promise<string | undefined> {
  if (!audioUrl) return undefined;
  if (isLocalAssetUri(audioUrl)) {
    const abs = resolveLocalAssetFsPath(audioUrl);
    return abs && existsSync(abs) ? abs : undefined;
  }
  if (!/^https?:\/\//i.test(audioUrl)) {
    return existsSync(audioUrl) ? audioUrl : undefined;
  }
  const res = await fetch(audioUrl, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) return undefined;
  const dest = path.join(workDir, "voiceover.mp3");
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
  return dest;
}

export function buildHyperframesChildEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const rawFfmpeg = resolveFfmpegPath();
  const rawFfprobe = resolveFfprobePath(rawFfmpeg);
  const ffmpegPath =
    rawFfmpeg.includes("/") || rawFfmpeg.includes("\\") ? path.resolve(rawFfmpeg) : rawFfmpeg;
  const ffprobePath =
    rawFfprobe.includes("/") || rawFfprobe.includes("\\") ? path.resolve(rawFfprobe) : rawFfprobe;
  const ffDir =
    ffmpegPath.includes("/") || ffmpegPath.includes("\\") ? path.dirname(ffmpegPath) : "";
  const childPath = ffDir
    ? `${ffDir}${path.delimiter}${baseEnv.PATH || ""}`
    : baseEnv.PATH;
  const candidateBrowser =
    baseEnv.HYPERFRAMES_BROWSER_PATH?.trim() || baseEnv.REMOTION_BROWSER_EXECUTABLE?.trim();
  const browserEnv =
    candidateBrowser && existsSync(candidateBrowser)
      ? { HYPERFRAMES_BROWSER_PATH: path.resolve(candidateBrowser) }
      : {};
  return {
    ...baseEnv,
    PATH: childPath,
    FFMPEG_PATH: ffmpegPath,
    FFPROBE_PATH: ffprobePath,
    HYPERFRAMES_FFMPEG_PATH: ffmpegPath,
    HYPERFRAMES_FFPROBE_PATH: ffprobePath,
    ...browserEnv,
  };
}

/**
 * Stages a HyperFrames HTML/GSAP project and renders it inside an isolated Node `>=22.19`
 * subprocess with FFmpeg/FFprobe paths injected, then runs shared FFmpeg post-processing.
 */
export async function renderHyperframesVideo(params: {
  props: RemotionVideoProps;
  workDir: string;
  musicDb?: number;
  voicePolish?: boolean;
  cinemaFinish?: boolean;
  burnSubtitles?: boolean;
  shouldCancel?: () => Promise<boolean>;
  onProgress?: (pct: number) => void | Promise<void>;
}): Promise<{ finalVideoPath: string; thumbnailPath: string }> {
  const projectDir = path.join(params.workDir, "hf-project");
  const rawVideoPath = path.join(params.workDir, "raw-hf.mp4");

  await stageHyperframesProjectDir({
    props: params.props,
    outDir: projectDir,
  });
  await params.onProgress?.(12);

  const nodeBin = resolveHyperframesNodeBinary();
  const cliEntry = resolveHyperframesCliEntry();
  const args = buildHyperframesCliArgs({
    cliEntry,
    projectDir,
    outputPath: rawVideoPath,
    fps: params.props.fps || 30,
    quality: "high",
  });
  const childEnv = buildHyperframesChildEnv(process.env);

  await new Promise<void>((resolve, reject) => {
    const child = spawn(nodeBin, args, {
      cwd: projectDir,
      env: childEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stderrTail = "";
    let cancelled = false;
    let pctTick = 18;
    let lastEmittedPct = 12;

    child.stdout?.on("data", () => {
      pctTick = Math.min(78, pctTick + 2);
      if (pctTick !== lastEmittedPct) {
        lastEmittedPct = pctTick;
        void Promise.resolve(params.onProgress?.(pctTick)).catch(() => undefined);
      }
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderrTail = `${stderrTail}${chunk.toString("utf8")}`.slice(-2400);
    });

    const cancelTimer = params.shouldCancel
      ? setInterval(() => {
          if (cancelled) return;
          void params
            .shouldCancel!()
            .then((hit) => {
              if (hit && !cancelled) {
                cancelled = true;
                child.kill("SIGTERM");
              }
            })
            .catch(() => undefined);
        }, 2500)
      : null;

    child.on("error", (err) => {
      if (cancelTimer) clearInterval(cancelTimer);
      reject(err);
    });

    child.on("close", (code) => {
      if (cancelTimer) clearInterval(cancelTimer);
      if (cancelled) {
        reject(new Error("JOB_CANCELLED_BY_USER"));
        return;
      }
      if (code === 0 && existsSync(rawVideoPath)) {
        resolve();
        return;
      }
      reject(
        new Error(
          `HyperFrames render falló (exit=${code ?? "null"}): ${stderrTail.trim() || "sin salida"}`,
        ),
      );
    });
  });

  await params.onProgress?.(82);
  const overrideVoicePath = await resolveNarrationToLocalFile(params.props.audioUrl, params.workDir);

  return postProcessRenderedVideo({
    rawVideoPath,
    props: params.props,
    workDir: params.workDir,
    musicDb: params.musicDb,
    voicePolish: params.voicePolish,
    cinemaFinish: params.cinemaFinish,
    burnSubtitles: params.burnSubtitles,
    overrideVoicePath,
    onProgress: params.onProgress,
  });
}

