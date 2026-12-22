export const LOCAL_ASSET_URI_PREFIX = "local-asset://";

export function isLocalAssetUri(value?: string | null): boolean {
  return typeof value === "string" && value.startsWith(LOCAL_ASSET_URI_PREFIX);
}

/**
 * Normalizes a relative POSIX storage path into a `local-asset://` URI.
 */
export function buildLocalAssetUri(relativePosixPath: string): string {
  const cleaned = relativePosixPath
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .filter((seg) => seg.length > 0 && seg !== "." && seg !== "..")
    .join("/");
  return `${LOCAL_ASSET_URI_PREFIX}${cleaned}`;
}

/**
 * Parses a `local-asset://` URI into its validated relative POSIX segments.
 * Returns null if the URI is malformed or contains path traversal segments.
 */
export function parseLocalAssetUri(uri: string): string | null {
  if (!isLocalAssetUri(uri)) return null;
  const raw = uri.slice(LOCAL_ASSET_URI_PREFIX.length).replace(/\\/g, "/");
  const segments = raw.split("/").filter(Boolean);
  if (segments.length === 0) return null;
  if (segments.some((seg) => seg === "." || seg === ".." || seg.includes(":"))) {
    return null;
  }
  return segments.join("/");
}

/**
 * Converts a `local-asset://` URI into an authenticated Next.js streaming URL
 * suitable for browser `<video>`, `<img>`, `<audio>` and `@remotion/player`.
 */
export function toBrowserLocalMediaUrl(uri?: string | null): string | undefined {
  if (!uri) return undefined;
  if (isLocalAssetUri(uri)) {
    return `/api/local-media/stream?uri=${encodeURIComponent(uri)}`;
  }
  return uri;
}
