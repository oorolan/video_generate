import { generateImageWithGemini } from "./geminiClient.js";
import { getActiveUserKeys } from "../userKeysContext.js";

const CINEMA_STYLE_SUFFIX =
  "cinematic animated film frame, dramatic volumetric lighting, rich color grading, deep atmospheric perspective, crisp 4k detail, vertical 9:16 framing, no text, no watermarks, no UI boxes";

/**
 * Generate vertical 9:16 cinematic scene artwork using Pollinations.ai (zero API key)
 * when Gemini Imagen quota is unavailable.
 */
export async function generatePollinationsImage(
  prompt: string,
  seed: number,
): Promise<Buffer | null> {
  const fullPrompt = `${prompt}, ${CINEMA_STYLE_SUFFIX}`;
  const encoded = encodeURIComponent(fullPrompt.slice(0, 480));
  const url = `https://image.pollinations.ai/prompt/${encoded}?width=768&height=1344&model=flux&nologo=true&seed=${Math.abs(seed)}`;

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "VideoForgeAI/1.0" },
      signal: AbortSignal.timeout(22_000),
    });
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
): Promise<{ buffer: Buffer; source: "gemini_imagen" | "pollinations" } | null> {
  const geminiBuf = await generateImageWithGemini(prompt);
  if (geminiBuf && geminiBuf.byteLength >= 4000) {
    return { buffer: geminiBuf, source: "gemini_imagen" };
  }

  const pollinationsBuf = await generatePollinationsImage(prompt, seed);
  if (pollinationsBuf) {
    return { buffer: pollinationsBuf, source: "pollinations" };
  }

  return null;
}

export async function searchOpenverseImage(query: string): Promise<string | null> {
  try {
    const url = new URL("https://api.openverse.org/v1/images/");
    url.searchParams.set("q", query);
    url.searchParams.set("aspect_ratio", "tall");
    url.searchParams.set("page_size", "5");

    const res = await fetch(url.toString(), {
      headers: { "User-Agent": "VideoForgeAI/1.0" },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      results?: Array<{ url?: string; width?: number; height?: number }>;
    };
    const hit = (json.results ?? []).find(
      (r) => r.url && /^https?:\/\//i.test(r.url) && (!r.width || r.width >= 400),
    );
    return hit?.url ?? null;
  } catch {
    return null;
  }
}

export async function searchStockMediaFallback(
  query: string,
  preferVideo: boolean,
): Promise<{
  url: string;
  assetType: "video" | "image";
  source: "pexels" | "pixabay" | "openverse";
} | null> {
  const { pexelsApiKey, pixabayApiKey } = getActiveUserKeys();

  if (pexelsApiKey) {
    try {
      const endpoint = preferVideo
        ? `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=portrait&per_page=3`
        : `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&orientation=portrait&per_page=3`;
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
          const photos = (json.photos as Array<{ src?: { large2x?: string; portrait?: string } }>) ?? [];
          const photo = photos[0]?.src?.portrait || photos[0]?.src?.large2x;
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
        : `https://pixabay.com/api/?key=${pixabayApiKey}&q=${encodeURIComponent(query)}&orientation=vertical&per_page=3`;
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

  const openverseUrl = await searchOpenverseImage(query);
  if (openverseUrl) {
    return { url: openverseUrl, assetType: "image", source: "openverse" };
  }

  return null;
}
