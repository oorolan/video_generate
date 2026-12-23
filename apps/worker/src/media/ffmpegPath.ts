import { existsSync } from "node:fs";
import path from "node:path";
import ffmpegStatic from "ffmpeg-static";
import ffprobeStatic from "ffprobe-static";

/**
 * Resolve the FFmpeg executable: prefer explicit `FFMPEG_PATH` (Desktop bundle),
 * workspace `.tools/ffmpeg/ffmpeg(.exe)`, then `ffmpeg-static` when present on disk,
 * otherwise system `ffmpeg` on PATH.
 */
export function resolveFfmpegPath(
  bundledPath: unknown = ffmpegStatic,
  fileExists: (p: string) => boolean = existsSync,
  envPath: string | undefined = process.env.FFMPEG_PATH,
): string {
  if (envPath && envPath.trim() && fileExists(envPath.trim())) {
    return envPath.trim();
  }
  if (typeof bundledPath === "string" && bundledPath.trim() && fileExists(bundledPath)) {
    return bundledPath;
  }
  if (fileExists === existsSync) {
    const toolBin = path.resolve(
      process.cwd(),
      process.cwd().endsWith("worker") ? "../../.tools/ffmpeg" : ".tools/ffmpeg",
      process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg",
    );
    if (fileExists(toolBin)) {
      return toolBin;
    }
  }
  return "ffmpeg";
}

/**
 * Resolve the FFprobe executable: prefer explicit `FFPROBE_PATH`, then a sibling
 * `ffprobe(.exe)` next to `ffmpegPath`, then `.tools/ffmpeg/ffprobe(.exe)`,
 * otherwise system `ffprobe` on PATH.
 */
export function resolveFfprobePath(
  ffmpegPath: string = resolveFfmpegPath(),
  fileExists: (p: string) => boolean = existsSync,
  envPath: string | undefined = process.env.FFPROBE_PATH,
): string {
  if (envPath && envPath.trim() && fileExists(envPath.trim())) {
    return envPath.trim();
  }
  const exeName = process.platform === "win32" || /\.exe$/i.test(ffmpegPath) ? "ffprobe.exe" : "ffprobe";
  if (ffmpegPath && (ffmpegPath.includes("/") || ffmpegPath.includes("\\"))) {
    const sibling = path.join(path.dirname(ffmpegPath), exeName);
    if (fileExists(sibling)) {
      return sibling;
    }
  }
  const toolBin = path.resolve(
    process.cwd(),
    process.cwd().endsWith("worker") ? "../../.tools/ffmpeg" : ".tools/ffmpeg",
    exeName,
  );
  if (fileExists(toolBin)) {
    return toolBin;
  }
  if (fileExists === existsSync && ffprobeStatic?.path && fileExists(ffprobeStatic.path)) {
    return ffprobeStatic.path;
  }
  return "ffprobe";
}

