import os from "node:os";
import path from "node:path";
import { parseLocalAssetUri } from "./localMedia.js";

/**
 * Resolves the shared local media root used by Electron Desktop, Next.js web,
 * and the local Worker so multi-hundred-MB clips never need cloud roundtrips.
 */
export function resolveLocalMediaRoot(): string {
  const configured = process.env.VIDEOFORGE_LOCAL_MEDIA_DIR?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  const appData = process.env.APPDATA?.trim();
  if (appData && process.platform === "win32") {
    return path.join(appData, "VideoForge AI", "local-media");
  }
  return path.join(os.homedir(), ".videoforge-ai", "local-media");
}

/**
 * Resolves a `local-asset://` URI to an absolute filesystem path strictly inside
 * `resolveLocalMediaRoot()`, rejecting any path traversal attempt.
 */
export function resolveLocalAssetFsPath(uri: string, rootDir = resolveLocalMediaRoot()): string | null {
  const relPosix = parseLocalAssetUri(uri);
  if (!relPosix) return null;
  const rootResolved = path.resolve(rootDir);
  const fullPath = path.resolve(rootResolved, ...relPosix.split("/"));
  const relCheck = path.relative(rootResolved, fullPath);
  if (!relCheck || relCheck.startsWith("..") || path.isAbsolute(relCheck)) {
    return null;
  }
  return fullPath;
}
