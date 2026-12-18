import { existsSync } from "node:fs";
import ffmpegStatic from "ffmpeg-static";

/**
 * Resolve the FFmpeg executable: prefer explicit `FFMPEG_PATH` (Desktop bundle),
 * then `ffmpeg-static` when present on disk, otherwise system `ffmpeg` on PATH.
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
  return "ffmpeg";
}

