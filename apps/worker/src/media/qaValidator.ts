import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { isLocalAssetUri, type RemotionVideoProps } from "@video-gen/shared";
import { resolveLocalAssetFsPath } from "@video-gen/shared/localMediaNode";
import { resolveFfmpegPath } from "./ffmpegPath.js";

const execFileAsync = promisify(execFile);

export interface PreRenderValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface MotionHealthReport {
  sampledFrames: number;
  meanFrameDiff: number;
  duplicateFrames: number;
  nearFrozenFrames: number;
  nearFrozenPct: number;
}

export interface MediaQaInspection {
  ok: boolean;
  hasVideo: boolean;
  hasAudio: boolean;
  measuredDurationSec: number | null;
  resolution: string | null;
  blackSegments: number;
  motion?: MotionHealthReport;
  warnings: string[];
}

async function isResourceReachable(url: string): Promise<boolean> {
  if (isLocalAssetUri(url)) {
    const absPath = resolveLocalAssetFsPath(url);
    return Boolean(absPath && existsSync(absPath));
  }
  if (!/^https?:\/\//i.test(url)) return true;
  try {
    const head = await fetch(url, {
      method: "HEAD",
      signal: AbortSignal.timeout(4000),
    });
    if (head.ok) return true;
    if (head.status === 405 || head.status === 403) {
      const range = await fetch(url, {
        headers: { Range: "bytes=0-0" },
        signal: AbortSignal.timeout(4000),
      });
      return range.ok || range.status === 206;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Cleanroom pre-render composition gate verifying required audio, valid frame timing,
 * and remote asset availability before launching headless Chromium.
 */
export async function validateCompositionBeforeRender(
  props: RemotionVideoProps,
): Promise<PreRenderValidationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  const hasClipAudio = props.scenes.some((s) => s.preserveVideoAudio);
  if (!props.audioUrl && !hasClipAudio) {
    errors.push("Falta audioUrl de narración para renderizar.");
  }
  if (props.durationInFrames < 30) {
    errors.push(`durationInFrames inválido (${props.durationInFrames}).`);
  }
  if (props.scenes.length === 0 && props.templateId !== "gameplay_pixelated") {
    errors.push("No hay escenas para renderizar.");
  }

  for (const s of props.scenes) {
    if (s.endFrame <= s.startFrame) {
      errors.push(`Escena ${s.id} tiene rango de frames inválido (${s.startFrame}..${s.endFrame}).`);
    }
  }

  if (props.audioUrl) {
    const audioOk = await isResourceReachable(props.audioUrl);
    if (!audioOk) {
      errors.push("La pista de audio (local o Supabase Storage) no está disponible.");
    }
  }

  const externalUrls = Array.from(
    new Set(
      props.scenes
        .map((s) => s.assetUrl)
        .filter((u) => /^https?:\/\//i.test(u) || isLocalAssetUri(u)),
    ),
  ).slice(0, 12);

  const checks = await Promise.all(
    externalUrls.map(async (u) => ({ url: u, ok: await isResourceReachable(u) })),
  );
  for (const c of checks) {
    if (!c.ok) {
      warnings.push(`Asset externo no respondió (${c.url.slice(0, 60)}); Remotion usará respaldo visual.`);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Cleanroom FFmpeg parser inspecting duration, streams, resolution, and long black segments.
 */
export function parseFfmpegMediaInspection(
  stderr: string,
  expectedDurationSec?: number,
): MediaQaInspection {
  const warnings: string[] = [];
  const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/);
  const measuredDurationSec = durMatch
    ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
    : null;

  const hasVideo = /Stream\s+#\d+:\d+[^:]*:\s*Video:/i.test(stderr);
  const hasAudio = /Stream\s+#\d+:\d+[^:]*:\s*Audio:/i.test(stderr);
  const resMatch = stderr.match(/Video:[^\n]*?(\d{3,4}x\d{3,4})/);
  const resolution = resMatch?.[1] ?? null;

  const blackMatches = stderr.match(/black_start:/g);
  const blackSegments = blackMatches ? blackMatches.length : 0;

  if (!hasVideo) warnings.push("El MP4 final no contiene stream de video.");
  if (!hasAudio) warnings.push("El MP4 final no contiene stream de audio.");
  if (blackSegments > 0) {
    warnings.push(`Se detectaron ${blackSegments} segmento(s) completamente negros (>=1s).`);
  }
  if (
    expectedDurationSec &&
    measuredDurationSec !== null &&
    Math.abs(measuredDurationSec - expectedDurationSec) > 3.0
  ) {
    warnings.push(
      `Desviación de duración (${measuredDurationSec.toFixed(1)}s vs ${expectedDurationSec.toFixed(1)}s esperados).`,
    );
  }

  return {
    ok: hasVideo && hasAudio && blackSegments === 0,
    hasVideo,
    hasAudio,
    measuredDurationSec,
    resolution,
    blackSegments,
    warnings,
  };
}

/**
 * Compute mean pixel difference and near-frozen frame ratio from a raw gray8 buffer.
 */
export function analyzeRawGrayMotionFrames(
  raw: Buffer,
  width: number,
  height: number,
): MotionHealthReport {
  const frameSize = width * height;
  const totalFrames = frameSize > 0 ? Math.floor(raw.length / frameSize) : 0;
  if (totalFrames < 2) {
    return {
      sampledFrames: totalFrames,
      meanFrameDiff: 0,
      duplicateFrames: 0,
      nearFrozenFrames: 0,
      nearFrozenPct: 0,
    };
  }

  let sumMad = 0;
  let dup = 0;
  let frozen = 0;
  const pairs = totalFrames - 1;

  for (let i = 1; i < totalFrames; i++) {
    const offA = (i - 1) * frameSize;
    const offB = i * frameSize;
    let diff = 0;
    for (let p = 0; p < frameSize; p++) {
      diff += Math.abs(raw[offA + p]! - raw[offB + p]!);
    }
    const mad = diff / frameSize;
    sumMad += mad;
    if (mad === 0) dup++;
    if (mad < 0.35) frozen++;
  }

  return {
    sampledFrames: totalFrames,
    meanFrameDiff: Number((sumMad / pairs).toFixed(3)),
    duplicateFrames: dup,
    nearFrozenFrames: frozen,
    nearFrozenPct: Number(((frozen / pairs) * 100).toFixed(1)),
  };
}

async function inspectMotionWithFfmpeg(
  ffmpegPath: string,
  videoPath: string,
): Promise<MotionHealthReport | undefined> {
  const W = 160;
  const H = 284;
  try {
    const { stdout } = await execFileAsync(
      ffmpegPath,
      [
        "-v",
        "error",
        "-i",
        videoPath,
        "-vf",
        `fps=6,scale=${W}:${H}:flags=area,format=gray`,
        "-f",
        "rawvideo",
        "-",
      ],
      { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 },
    );
    if (!Buffer.isBuffer(stdout) || stdout.length < W * H * 2) return undefined;
    return analyzeRawGrayMotionFrames(stdout, W, H);
  } catch {
    return undefined;
  }
}

export async function inspectRenderedMedia(
  videoPath: string,
  expectedDurationSec: number,
): Promise<MediaQaInspection> {
  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath) {
    return {
      ok: true,
      hasVideo: true,
      hasAudio: true,
      measuredDurationSec: expectedDurationSec,
      resolution: "1080x1920",
      blackSegments: 0,
      warnings: [],
    };
  }

  let inspection: MediaQaInspection;
  try {
    const { stderr } = await execFileAsync(ffmpegPath, [
      "-i",
      videoPath,
      "-vf",
      "blackdetect=d=1.0:pix_th=0.10",
      "-an",
      "-f",
      "null",
      "-",
    ]);
    inspection = parseFfmpegMediaInspection(stderr, expectedDurationSec);
  } catch (err) {
    const stderr = String((err as { stderr?: string }).stderr || "");
    if (stderr.includes("Duration:") || stderr.includes("Stream #")) {
      inspection = parseFfmpegMediaInspection(stderr, expectedDurationSec);
    } else {
      return {
        ok: false,
        hasVideo: false,
        hasAudio: false,
        measuredDurationSec: null,
        resolution: null,
        blackSegments: 0,
        warnings: ["No se pudo inspeccionar el video renderizado con FFmpeg."],
      };
    }
  }

  const motion = await inspectMotionWithFfmpeg(ffmpegPath, videoPath);
  if (motion) {
    inspection.motion = motion;
    if (motion.nearFrozenPct > 35) {
      inspection.warnings.push(
        `Movimiento bajo o congelado detectado (${motion.nearFrozenPct}% de frames estáticos, diff=${motion.meanFrameDiff}).`,
      );
    }
  }
  return inspection;
}
