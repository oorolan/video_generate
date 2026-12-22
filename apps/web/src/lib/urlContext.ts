import { lookup } from "node:dns/promises";
import { extractUrlsFromText, isDisallowedIp, parseYoutubeVideoId } from "@video-gen/shared";
import { decryptSecret } from "@video-gen/shared/crypto";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const FALLBACK_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)));
}

async function fetchYoutubePublicTranscript(videoId: string): Promise<string | null> {
  try {
    const watchRes = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
      headers: {
        "Accept-Language": "es-419,es;q=0.9,en;q=0.8",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!watchRes.ok) return null;

    const html = (await watchRes.text()).slice(0, 600_000);
    const tracksMatch = html.match(/"captionTracks":(\[[\s\S]*?\])/);
    if (!tracksMatch?.[1]) return null;

    const tracks = JSON.parse(tracksMatch[1]) as Array<{
      baseUrl?: string;
      languageCode?: string;
    }>;
    if (!Array.isArray(tracks) || tracks.length === 0) return null;

    const preferred =
      tracks.find((t) => t.languageCode?.startsWith("es")) ||
      tracks.find((t) => t.languageCode?.startsWith("en")) ||
      tracks[0];
    if (!preferred?.baseUrl) return null;

    const parsedTrackUrl = new URL(preferred.baseUrl);
    if (
      parsedTrackUrl.protocol !== "https:" ||
      (!parsedTrackUrl.hostname.endsWith(".youtube.com") &&
        parsedTrackUrl.hostname !== "www.youtube.com")
    ) {
      return null;
    }

    const capRes = await fetch(parsedTrackUrl.toString(), {
      signal: AbortSignal.timeout(5000),
    });
    if (!capRes.ok) return null;
    const xml = await capRes.text();

    const segments: string[] = [];
    for (const match of xml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)) {
      const cleaned = decodeXmlEntities(match[1]).replace(/\s+/g, " ").trim();
      if (cleaned) segments.push(cleaned);
    }
    const transcript = segments.join(" ").trim();
    return transcript ? transcript.slice(0, 1800) : null;
  } catch {
    return null;
  }
}

async function fetchYoutubeVideoDetails(
  videoId: string,
  userId: string,
): Promise<string | null> {
  let metadataSummary: string | null = null;
  try {
    const supabase = await createSupabaseServerClient();
    const { data: account } = await supabase
      .from("social_accounts")
      .select("encrypted_access_token, token_expires_at")
      .eq("user_id", userId)
      .eq("platform", "youtube")
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();

    const expiresAtMs = account?.token_expires_at
      ? Date.parse(account.token_expires_at)
      : Number.POSITIVE_INFINITY;
    if (account?.encrypted_access_token && expiresAtMs > Date.now() + 30_000) {
      const encKey = process.env.TOKEN_ENCRYPTION_KEY || FALLBACK_KEY;
      const token = decryptSecret(account.encrypted_access_token, encKey);
      const apiUrl = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,topicDetails&id=${videoId}`;
      const res = await fetch(apiUrl, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          items?: Array<{
            snippet?: {
              title?: string;
              description?: string;
              channelTitle?: string;
              tags?: string[];
            };
            statistics?: { viewCount?: string };
          }>;
        };
        const item = json.items?.[0];
        if (item?.snippet) {
          const desc = (item.snippet.description || "").slice(0, 500);
          const tags = (item.snippet.tags || []).slice(0, 10).join(", ");
          metadataSummary = [
            `Video de YouTube referenciado (${videoId}): "${item.snippet.title || ""}"`,
            item.snippet.channelTitle ? `Canal: ${item.snippet.channelTitle}` : "",
            item.statistics?.viewCount ? `Vistas: ${item.statistics.viewCount}` : "",
            tags ? `Tags: ${tags}` : "",
            desc ? `Descripción: ${desc}` : "",
          ]
            .filter(Boolean)
            .join("\n");
        }
      }
    }
  } catch {
    // Fallback to public oEmbed below
  }

  if (!metadataSummary) {
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
      const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const json = (await res.json()) as { title?: string; author_name?: string };
        metadataSummary = `Video de YouTube referenciado (${videoId}): "${json.title || ""}" — Canal: ${json.author_name || "YouTube"}`;
      }
    } catch {
      // Ignore
    }
  }

  const transcript = await fetchYoutubePublicTranscript(videoId);
  if (!metadataSummary && !transcript) return null;
  return [
    metadataSummary,
    transcript ? `Transcripción hablada del video:\n${transcript}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

async function fetchSafeWebSummary(rawUrl: string): Promise<string | null> {
  try {
    const parsed = new URL(rawUrl);
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && !["80", "443"].includes(parsed.port)) return null;

    const addrs = await lookup(parsed.hostname, { all: true });
    if (addrs.length === 0 || addrs.some((a) => isDisallowedIp(a.address))) {
      return null;
    }

    const res = await fetch(parsed.toString(), {
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
      headers: { "User-Agent": "VideoForgeBot/1.0" },
    });
    if (!res.ok) return null;

    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("text/html") && !ct.includes("text/plain")) return null;

    const text = (await res.text()).slice(0, 350_000);
    const titleMatch = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const metaDescMatch = text.match(
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i,
    );
    const headings: string[] = [];
    for (const hMatch of text.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)) {
      const cleanHeading = hMatch[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (cleanHeading && cleanHeading.length <= 140) {
        headings.push(cleanHeading);
      }
      if (headings.length >= 16) break;
    }

    const articleMatch =
      text.match(/<article[^>]*>([\s\S]*?)<\/article>/i) ??
      text.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
    const bodySource = articleMatch?.[1] || text;
    const cleanBody = bodySource
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
      .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 9000);

    return [
      `Artículo / Página web referenciada (${parsed.hostname}):`,
      titleMatch?.[1] ? `Título: ${titleMatch[1].trim()}` : "",
      metaDescMatch?.[1] ? `Resumen: ${metaDescMatch[1].trim()}` : "",
      headings.length > 0 ? `Secciones del blog: ${headings.join(" | ")}` : "",
      cleanBody ? `Contenido del artículo: ${cleanBody}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  } catch {
    return null;
  }
}

export async function extractReferenceContextFromPrompt(
  prompt: string,
  userId: string,
): Promise<{ urls: string[]; referenceContext: string }> {
  const urls = extractUrlsFromText(prompt).slice(0, 2);
  if (urls.length === 0) return { urls: [], referenceContext: "" };

  const summaries: string[] = [];
  for (const u of urls) {
    const ytId = parseYoutubeVideoId(u);
    if (ytId) {
      const ytSummary = await fetchYoutubeVideoDetails(ytId, userId);
      if (ytSummary) summaries.push(ytSummary);
    } else {
      const webSummary = await fetchSafeWebSummary(u);
      if (webSummary) summaries.push(webSummary);
    }
  }

  return {
    urls,
    referenceContext: summaries.join("\n\n"),
  };
}
