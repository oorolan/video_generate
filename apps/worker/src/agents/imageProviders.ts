import { lookup } from "node:dns/promises";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildLocalAssetUri, isDisallowedIp } from "@video-gen/shared";
import { resolveLocalMediaRoot } from "@video-gen/shared/localMediaNode";
import { generateImageWithGemini } from "./geminiClient.js";
import { getActiveUserKeys } from "../userKeysContext.js";

const DEFAULT_CINEMA_STYLE =
  "cinematic animated film frame, dramatic volumetric lighting, rich color grading, deep atmospheric perspective, crisp 4k detail, no text, no watermarks, no UI boxes";

export function resolveVisualStylePromptHint(visualStyle?: string): string {
  switch (visualStyle) {
    case "flat_vector":
      return "clean stylized 2D flat vector illustration in Kurzgesagt / Vox animated storybook aesthetic, expressive characters with clear faces and hands, vibrant atmospheric depth lighting, rich color grading, zero text overlays, no UI boxes, no watermarks";
    case "vector_characters":
      return "expressive 2D animated series still frame, painterly storybook backgrounds, clear character silhouettes and facial emotion, dramatic lighting, zero text overlays, no watermarks";
    case "isometric":
      return "isometric 3D architectural diorama illustration, clean studio lighting, rich glowing details, crisp perspective, no text, no watermarks";
    case "whiteboard":
      return "clean hand-drawn editorial ink and warm watercolor marker illustration on cream parchment paper background, crisp minimalist shading, no text overlays, no watermarks";
    case "line_art":
      return "luminous golden minimalist continuous line-art illustration on deep obsidian dark background, dramatic theatrical chiaroscuro glow, no text, no watermarks";
    case "paper_halftone":
      return "editorial collage and halftone print magazine illustration style like Vox documentary, warm textured cream & ink aesthetics, dramatic lighting, no text, no watermarks";
    case "blueprint_tech":
      return "precision technical architectural blueprint aesthetic with luminous cyan schematics on deep navy surface, dramatic lighting, no text overlays, no watermarks";
    case "cosmos_vector":
      return "deep cosmic celestial editorial illustration, glowing nebulas, rich emerald and gold accents, storybook atmosphere, no text, no watermarks";
    case "documentary_board":
    case "editorial_glass":
      return "cinematic documentary film frame, shallow depth of field, moody volumetric lighting, rich historical or architectural atmosphere, no text, no watermarks";
    default:
      return DEFAULT_CINEMA_STYLE;
  }
}

export type ImageAspectRatio = "9:16" | "1:1" | "16:9";

function resolveAspectConfig(aspectRatio: ImageAspectRatio): {
  width: number;
  height: number;
  framing: string;
  openverse: string;
  pexels: string;
  pixabay: string;
} {
  if (aspectRatio === "16:9") {
    return {
      width: 1344,
      height: 768,
      framing: "horizontal 16:9 widescreen framing",
      openverse: "wide",
      pexels: "landscape",
      pixabay: "horizontal",
    };
  }
  if (aspectRatio === "1:1") {
    return {
      width: 1024,
      height: 1024,
      framing: "square 1:1 framing",
      openverse: "square",
      pexels: "square",
      pixabay: "all",
    };
  }
  return {
    width: 768,
    height: 1344,
    framing: "vertical 9:16 framing",
    openverse: "tall",
    pexels: "portrait",
    pixabay: "vertical",
  };
}

const POLLINATIONS_COOLDOWN_MS = 46_000;
const POLLINATIONS_PAYWALL_COOLDOWN_MS = 10 * 60_000;
let lastPollinationsCallAt = 0;
let pollinationsBlockedUntil = 0;

/**
 * Generate scene artwork using Pollinations.ai (zero API key)
 * respecting rate limits cleanly and backing off on 402/429 responses.
 */
export async function generatePollinationsImage(
  prompt: string,
  seed: number,
  aspectRatio: ImageAspectRatio = "9:16",
  styleHint?: string,
): Promise<Buffer | null> {
  const now = Date.now();
  if (now < pollinationsBlockedUntil || now - lastPollinationsCallAt < POLLINATIONS_COOLDOWN_MS) {
    return null;
  }
  lastPollinationsCallAt = now;

  const cfg = resolveAspectConfig(aspectRatio);
  const fullPrompt = `${prompt}, ${styleHint || DEFAULT_CINEMA_STYLE}, ${cfg.framing}`;
  const encoded = encodeURIComponent(fullPrompt.slice(0, 480));
  const url = `https://image.pollinations.ai/prompt/${encoded}?width=${cfg.width}&height=${cfg.height}&model=flux&nologo=true&seed=${Math.abs(seed)}`;

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "VideoForgeAI/1.0" },
      signal: AbortSignal.timeout(22_000),
    });
    if (res.status === 402 || res.status === 429) {
      pollinationsBlockedUntil = Date.now() + POLLINATIONS_PAYWALL_COOLDOWN_MS;
      return null;
    }
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") || "";
    if (!ct.startsWith("image/")) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    // Reject tiny error payloads
    if (bytes.byteLength < 8000) return null;
    return bytes;
  } catch {
    return null;
  }
}

export async function generateCinematicSceneImage(
  prompt: string,
  seed: number,
  aspectRatio: ImageAspectRatio = "9:16",
  styleHint?: string,
): Promise<{ buffer: Buffer; source: "gemini_imagen" | "pollinations" } | null> {
  const geminiBuf = await generateImageWithGemini(prompt, aspectRatio, styleHint);
  if (geminiBuf && geminiBuf.byteLength >= 4000) {
    return { buffer: geminiBuf, source: "gemini_imagen" };
  }

  const pollinationsBuf = await generatePollinationsImage(prompt, seed, aspectRatio, styleHint);
  if (pollinationsBuf) {
    return { buffer: pollinationsBuf, source: "pollinations" };
  }

  return null;
}

const WATERMARK_OR_BAD_URL_PATTERNS =
  /watermark|alamy|shutterstock|gettyimages|istockphoto|123rf|depositphotos|dreamstime|feredjian|flag_of|coat_of_arms|escudo|svg|commons-logo/i;

function isCleanPhotoUrl(url: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false;
  if (/\.(svg|gif|ico)(\?|$)/i.test(url)) return false;
  if (WATERMARK_OR_BAD_URL_PATTERNS.test(url)) return false;
  return true;
}

function significantQueryTokens(query: string): string[] {
  const stop = new Set([
    "the", "and", "for", "with", "from", "into", "that", "this", "what", "how",
    "para", "como", "entre", "sobre", "desde", "todo", "esta", "este", "unos", "unas", "pero", "donde",
  ]);
  return query
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !stop.has(t));
}

export async function searchOpenverseImage(
  query: string,
  aspectRatio: ImageAspectRatio = "9:16",
): Promise<string | null> {
  try {
    const cfg = resolveAspectConfig(aspectRatio);
    const url = new URL("https://api.openverse.org/v1/images/");
    url.searchParams.set("q", query);
    url.searchParams.set("aspect_ratio", cfg.openverse);
    url.searchParams.set("license_type", "commercial,modification");
    url.searchParams.set("page_size", "8");

    const res = await fetch(url.toString(), {
      headers: { "User-Agent": "VideoForgeAI/1.0" },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      results?: Array<{ url?: string; title?: string; width?: number; height?: number }>;
    };
    const hit = (json.results ?? []).find((r) => {
      if (!r.url || !isCleanPhotoUrl(r.url)) return false;
      if (r.width && r.width < 600) return false;
      if (aspectRatio === "16:9" && r.width && r.height && r.width < r.height) return false;
      if (r.title && WATERMARK_OR_BAD_URL_PATTERNS.test(r.title)) return false;
      return true;
    });
    return hit?.url ?? null;
  } catch {
    return null;
  }
}

export async function searchStockMediaFallback(
  query: string,
  preferVideo: boolean,
  aspectRatio: ImageAspectRatio = "9:16",
  allowOpenverse = false,
): Promise<{
  url: string;
  assetType: "video" | "image";
  source: "pexels" | "pixabay" | "openverse";
} | null> {
  const { pexelsApiKey, pixabayApiKey } = getActiveUserKeys();
  const cfg = resolveAspectConfig(aspectRatio);

  if (pexelsApiKey) {
    try {
      const endpoint = preferVideo
        ? `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=${cfg.pexels}&per_page=3`
        : `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&orientation=${cfg.pexels}&per_page=3`;
      const res = await fetch(endpoint, {
        headers: { Authorization: pexelsApiKey },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const json = (await res.json()) as Record<string, unknown>;
        if (preferVideo) {
          const videos = (json.videos as Array<{ video_files?: Array<{ link: string; width: number }> }>) ?? [];
          const files = videos[0]?.video_files ?? [];
          const best = files.find((f) => f.width >= 720 && f.width <= 1280) ?? files[0];
          if (best?.link) return { url: best.link, assetType: "video", source: "pexels" };
        } else {
          const photos = (json.photos as Array<{ src?: { large2x?: string; portrait?: string; landscape?: string } }>) ?? [];
          const photo =
            aspectRatio === "16:9"
              ? photos[0]?.src?.landscape || photos[0]?.src?.large2x
              : aspectRatio === "1:1"
                ? photos[0]?.src?.large2x || photos[0]?.src?.portrait
                : photos[0]?.src?.portrait || photos[0]?.src?.large2x;
          if (photo) return { url: photo, assetType: "image", source: "pexels" };
        }
      }
    } catch {
      // Fallback below
    }
  }

  if (pixabayApiKey) {
    try {
      const endpoint = preferVideo
        ? `https://pixabay.com/api/videos/?key=${pixabayApiKey}&q=${encodeURIComponent(query)}&per_page=3`
        : `https://pixabay.com/api/?key=${pixabayApiKey}&q=${encodeURIComponent(query)}&orientation=${cfg.pixabay}&per_page=3`;
      const res = await fetch(endpoint, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const json = (await res.json()) as Record<string, unknown>;
        if (preferVideo) {
          const hits = (json.hits as Array<{ videos?: { medium?: { url?: string } } }>) ?? [];
          const url = hits[0]?.videos?.medium?.url;
          if (url) return { url, assetType: "video", source: "pixabay" };
        } else {
          const hits = (json.hits as Array<{ largeImageURL?: string }>) ?? [];
          const url = hits[0]?.largeImageURL;
          if (url) return { url, assetType: "image", source: "pixabay" };
        }
      }
    } catch {
      // Fallback below
    }
  }

  if (allowOpenverse) {
    const openverseUrl = await searchOpenverseImage(query, aspectRatio);
    if (openverseUrl) {
      return { url: openverseUrl, assetType: "image", source: "openverse" };
    }
  }

  return null;
}

export async function searchWikipediaAndWikimediaImages(
  query: string,
  excludeUrls?: Set<string>,
): Promise<{ url: string; source: "wikimedia" } | null> {
  const ua = { "User-Agent": "VideoForgeAI/1.0 (https://github.com/oorolan/video_generate)" };
  const cleanQ = query.trim();
  const tokens = significantQueryTokens(cleanQ);
  if (!cleanQ || tokens.length === 0) return null;

  // Wikipedia encyclopedic page images with title relevance verification
  for (const lang of ["en", "es"]) {
    try {
      const wpUrl = new URL(`https://${lang}.wikipedia.org/w/api.php`);
      wpUrl.searchParams.set("action", "query");
      wpUrl.searchParams.set("format", "json");
      wpUrl.searchParams.set("generator", "search");
      wpUrl.searchParams.set("gsrsearch", cleanQ);
      wpUrl.searchParams.set("gsrlimit", "5");
      wpUrl.searchParams.set("prop", "pageimages");
      wpUrl.searchParams.set("piprop", "thumbnail|original");
      wpUrl.searchParams.set("pithumbsize", "1280");
      wpUrl.searchParams.set("origin", "*");

      const res = await fetch(wpUrl.toString(), {
        headers: ua,
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              thumbnail?: { source?: string; width?: number; height?: number };
              original?: { source?: string; width?: number; height?: number };
            }
          >;
        };
      };
      const pages = Object.values(json.query?.pages ?? {});
      for (const page of pages) {
        const titleNorm = (page.title || "")
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "");
        const matchedTokens = tokens.filter((t) => titleNorm.includes(t));
        const requiredMatches = tokens.length >= 2 ? 2 : 1;
        if (matchedTokens.length < requiredMatches) continue;

        const candidate = page.thumbnail?.source || page.original?.source;
        if (
          candidate &&
          !excludeUrls?.has(candidate) &&
          isCleanPhotoUrl(candidate) &&
          (!page.thumbnail?.width || page.thumbnail.width >= 500)
        ) {
          return { url: candidate, source: "wikimedia" };
        }
      }
    } catch {
      // Try next wiki endpoint
    }
  }

  // Fallback: direct Wikimedia Commons artwork/photo search (`gsrnamespace=6`)
  try {
    const cmUrl = new URL("https://commons.wikimedia.org/w/api.php");
    cmUrl.searchParams.set("action", "query");
    cmUrl.searchParams.set("format", "json");
    cmUrl.searchParams.set("generator", "search");
    cmUrl.searchParams.set("gsrnamespace", "6");
    cmUrl.searchParams.set("gsrsearch", `${cleanQ} filetype:bitmap`);
    cmUrl.searchParams.set("gsrlimit", "6");
    cmUrl.searchParams.set("prop", "imageinfo");
    cmUrl.searchParams.set("iiprop", "url|size|mime");
    cmUrl.searchParams.set("origin", "*");

    const res = await fetch(cmUrl.toString(), {
      headers: ua,
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              imageinfo?: Array<{ url?: string; width?: number; height?: number; mime?: string }>;
            }
          >;
        };
      };
      for (const page of Object.values(json.query?.pages ?? {})) {
        const info = page.imageinfo?.[0];
        const url = info?.url;
        const titleNorm = (page.title || "")
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "");
        const matched = tokens.filter((t) => titleNorm.includes(t));
        const required = tokens.length >= 2 ? 1 : 1;
        if (
          url &&
          matched.length >= required &&
          !excludeUrls?.has(url) &&
          isCleanPhotoUrl(url) &&
          (info?.mime?.startsWith("image/jpeg") || info?.mime?.startsWith("image/png")) &&
          (info?.width ?? 0) >= 600
        ) {
          return { url, source: "wikimedia" };
        }
      }
    }
  } catch {
    // No Commons hit
  }

  return null;
}

/**
 * Searches real internet images/videos across Wikipedia/Wikimedia, Openverse,
 * Pexels, and Pixabay WITHOUT calling AI image generators.
 */
export async function searchInternetMediaForCue(params: {
  query: string;
  preferVideo?: boolean;
  preferEditorial?: boolean;
  aspectRatio?: ImageAspectRatio;
  excludeUrls?: Set<string>;
}): Promise<{
  url: string;
  assetType: "video" | "image";
  source: "pexels" | "pixabay" | "openverse" | "wikimedia";
} | null> {
  const aspectRatio = params.aspectRatio ?? "16:9";

  if (params.preferEditorial) {
    const wikiHit = await searchWikipediaAndWikimediaImages(params.query, params.excludeUrls);
    if (wikiHit) return { ...wikiHit, assetType: "image" };
    const openverseUrl = await searchOpenverseImage(params.query, aspectRatio);
    if (openverseUrl && !params.excludeUrls?.has(openverseUrl)) {
      return { url: openverseUrl, assetType: "image", source: "openverse" };
    }
    const stock = await searchStockMediaFallback(params.query, Boolean(params.preferVideo), aspectRatio, false);
    if (stock && !params.excludeUrls?.has(stock.url)) return stock;
    return null;
  }

  const stock = await searchStockMediaFallback(params.query, Boolean(params.preferVideo), aspectRatio, true);
  if (stock && !params.excludeUrls?.has(stock.url)) return stock;

  if (params.preferVideo) {
    const photoFallback = await searchStockMediaFallback(params.query, false, aspectRatio, true);
    if (photoFallback && !params.excludeUrls?.has(photoFallback.url)) return photoFallback;
  }

  const wikiFallback = await searchWikipediaAndWikimediaImages(params.query, params.excludeUrls);
  if (wikiFallback) return { ...wikiFallback, assetType: "image" };
  return null;
}

/**
 * Saves an in-memory generated scene image buffer into local desktop storage and
 * returns a `local-asset://` URI ready for Remotion/HyperFrames.
 */
export async function saveGeneratedImageLocally(params: {
  buffer: Buffer;
  userId: string;
  projectId: string;
  slug: string;
}): Promise<string> {
  const isPng = params.buffer.length > 4 && params.buffer[0] === 0x89 && params.buffer[1] === 0x50;
  const ext = isPng ? ".png" : ".jpg";
  const safeSlug = params.slug.replace(/[^\w-]+/g, "_").slice(0, 32) || "scene";
  const relPosix = `${params.userId}/ai-art/${params.projectId}-${safeSlug}-${Date.now()}${ext}`;
  const dest = path.join(resolveLocalMediaRoot(), ...relPosix.split("/"));
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, params.buffer);
  return buildLocalAssetUri(relPosix);
}

/**
 * Downloads a verified internet image/video into local desktop storage so
 * Remotion/FFmpeg reads it cleanly without remote hotlink or timeout failures.
 */
export async function downloadInternetMediaLocally(params: {
  url: string;
  userId: string;
  projectId: string;
  assetType: "image" | "video";
  slug: string;
}): Promise<string | null> {
  try {
    const parsed = new URL(params.url);
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    const addrs = await lookup(parsed.hostname, { all: true }).catch(() => []);
    if (addrs.some((a) => isDisallowedIp(a.address))) return null;

    const res = await fetch(parsed.toString(), {
      headers: { "User-Agent": "VideoForgeAI/1.0" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    const isValidType =
      params.assetType === "video" ? ct.includes("video/") : ct.includes("image/");
    if (!isValidType) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    const minBytes = params.assetType === "video" ? 16_000 : 4_000;
    const maxBytes = 80 * 1024 * 1024;
    if (buf.byteLength < minBytes || buf.byteLength > maxBytes) return null;

    const ext =
      params.assetType === "video"
        ? ct.includes("webm")
          ? ".webm"
          : ".mp4"
        : ct.includes("png")
          ? ".png"
          : ct.includes("webp")
            ? ".webp"
            : ".jpg";
    const safeSlug = params.slug.replace(/[^\w-]+/g, "_").slice(0, 32) || "media";
    const relPosix = `${params.userId}/web-broll/${params.projectId}-${safeSlug}-${Date.now()}${ext}`;
    const dest = path.join(resolveLocalMediaRoot(), ...relPosix.split("/"));
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, buf);
    return buildLocalAssetUri(relPosix);
  } catch {
    return null;
  }
}
