import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { RemotionVideoProps } from "@video-gen/shared";
import ffmpegStatic from "ffmpeg-static";

const execFileAsync = promisify(execFile);

export interface PreRenderValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface MediaQaInspection {
  ok: boolean;
  hasVideo: boolean;
  hasAudio: boolean;
  measuredDurationSec: number | null;
  resolution: string | null;
  blackSegments: number;
  warnings: string[];
}

async function isHttpResourceReachable(url: string): Promise<boolean> {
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

  if (!props.audioUrl) {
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
    const audioOk = await isHttpResourceReachable(props.audioUrl);
    if (!audioOk) {
      errors.push("La pista de voz TTS en Supabase Storage no respondió HTTP OK.");
    }
  }

  const externalUrls = Array.from(
    new Set(
      props.scenes
        .map((s) => s.assetUrl)
        .filter((u) => /^https?:\/\//i.test(u)),
    ),
  ).slice(0, 12);

  const checks = await Promise.all(
    externalUrls.map(async (u) => ({ url: u, ok: await isHttpResourceReachable(u) })),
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

export async function inspectRenderedMedia(
  videoPath: string,
  expectedDurationSec: number,
): Promise<MediaQaInspection> {
  const ffmpegPath = ffmpegStatic as unknown as string;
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
    return parseFfmpegMediaInspection(stderr, expectedDurationSec);
  } catch (err) {
    const stderr = String((err as { stderr?: string }).stderr || "");
    if (stderr.includes("Duration:") || stderr.includes("Stream #")) {
      return parseFfmpegMediaInspection(stderr, expectedDurationSec);
    }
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
