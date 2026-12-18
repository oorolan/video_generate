function isLocalUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url.trim());
}

/**
 * Resolve the public origin for OAuth redirects on Vercel/proxies without
 * accidentally falling back to `http://localhost:3000` when NEXT_PUBLIC_APP_URL
 * is unset or copied from `.env.example`.
 */
export function resolveRequestBaseUrl(req: Request, envAppUrl = process.env.NEXT_PUBLIC_APP_URL): string {
  const fwdHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const fwdProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  const reqOrigin = fwdHost ? `${fwdProto}://${fwdHost}` : new URL(req.url).origin;

  const configured = envAppUrl?.trim().replace(/\/+$/, "");
  if (configured && (!isLocalUrl(configured) || isLocalUrl(reqOrigin))) {
    return configured;
  }
  return reqOrigin;
}

export function resolveYouTubeRedirectUri(
  baseUrl: string,
  configuredRedirectUri?: string | null,
): string {
  const trimmed = configuredRedirectUri?.trim();
  if (trimmed && (!isLocalUrl(trimmed) || isLocalUrl(baseUrl))) {
    return trimmed;
  }
  return `${baseUrl}/api/oauth/youtube/callback`;
}

