export function isRealExternalPostUrl(
  url?: string | null,
  dryRun?: boolean,
): url is string {
  if (!url || dryRun) return false;
  return !url.includes("dry-run.videoforge.local");
}

