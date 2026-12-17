const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtube-nocookie.com",
]);

/**
 * Extracts http/https URLs from a natural-language prompt.
 */
export function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"')]+/gi) ?? [];
  return Array.from(new Set(matches.map((u) => u.replace(/[.,;!?]+$/, ""))));
}

/**
 * Parses a canonical YouTube video ID from watch, youtu.be, shorts, embed, or live URLs.
 */
export function parseYoutubeVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    const host = parsed.hostname.toLowerCase();
    if (!YOUTUBE_HOSTS.has(host)) return null;

    let candidate: string | null = null;
    if (host === "youtu.be") {
      candidate = parsed.pathname.split("/").filter(Boolean)[0] ?? null;
    } else if (parsed.pathname === "/watch") {
      candidate = parsed.searchParams.get("v");
    } else {
      const parts = parsed.pathname.split("/").filter(Boolean);
      if (parts.length >= 2 && ["shorts", "embed", "live"].includes(parts[0])) {
        candidate = parts[1];
      }
    }

    if (candidate && /^[A-Za-z0-9_-]{11}$/.test(candidate)) {
      return candidate;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Checks whether a resolved IPv4 or IPv6 address belongs to private, loopback, link-local,
 * CGNAT, or reserved ranges to mitigate SSRF attacks.
 */
export function isDisallowedIp(ip: string): boolean {
  const clean = ip.toLowerCase().trim();
  if (clean.startsWith("::ffff:")) {
    return isDisallowedIp(clean.slice(7));
  }

  // IPv6 checks
  if (clean.includes(":")) {
    if (clean === "::" || clean === "::1") return true;
    if (clean.startsWith("fc") || clean.startsWith("fd")) return true; // ULA fc00::/7
    if (/^fe[89ab][0-9a-f]/i.test(clean)) return true; // Link-local fe80::/10
    if (clean.startsWith("ff")) return true; // Multicast
    return false;
  }

  // IPv4 checks
  const octets = clean.split(".").map((n) => Number(n));
  if (octets.length !== 4 || octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918
  if (a === 192 && b === 168) return true; // RFC 1918
  if (a >= 224) return true; // Multicast & reserved
  return false;
}
