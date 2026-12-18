import { existsSync } from "node:fs";
import ffmpegStatic from "ffmpeg-static";

/**
 * Resolve the FFmpeg executable: prefer bundled `ffmpeg-static` when its binary
 * exists on disk, otherwise fall back to system `ffmpeg` on PATH (e.g. Docker).
 */
export function resolveFfmpegPath(
  bundledPath: unknown = ffmpegStatic,
  fileExists: (p: string) => boolean = existsSync,
): string {
  if (typeof bundledPath === "string" && bundledPath.trim() && fileExists(bundledPath)) {
    return bundledPath;
  }
  return "ffmpeg";
}

