import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import {
  CURATED_VOICES,
  EnhancePromptInputSchema,
  EnhancePromptOutputSchema,
  parseStructuredJsonResponse,
  type TrendingVideoSummary,
} from "@video-gen/shared";
import { decryptSecret, encryptSecret } from "@video-gen/shared/crypto";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getUserResolvedKeys } from "@/lib/userApiKeys";

const FALLBACK_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

async function fetchYoutubeTrendingVideos(
  query: string,
  userId: string,
  googleClientId: string,
  googleClientSecret: string,
): Promise<TrendingVideoSummary[]> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: account } = await supabase
      .from("social_accounts")
      .select("id, encrypted_access_token, encrypted_refresh_token, token_expires_at")
      .eq("user_id", userId)
      .eq("platform", "youtube")
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();

    if (!account) return [];

    const encKey = process.env.TOKEN_ENCRYPTION_KEY || FALLBACK_KEY;
    let accessToken = decryptSecret(account.encrypted_access_token, encKey);

    if (account.token_expires_at && account.encrypted_refresh_token) {
      const expiresMs = new Date(account.token_expires_at).getTime();
      if (expiresMs - Date.now() <= 60_000) {
        const refreshToken = decryptSecret(account.encrypted_refresh_token, encKey);
        const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: googleClientId,
            client_secret: googleClientSecret,
            refresh_token: refreshToken,
            grant_type: "refresh_token",
          }),
        });
        if (tokenRes.ok) {
          const tokenJson = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
          if (tokenJson.access_token) {
            accessToken = tokenJson.access_token;
            await supabase
              .from("social_accounts")
              .update({
                encrypted_access_token: encryptSecret(accessToken, encKey),
                token_expires_at: tokenJson.expires_in
                  ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString()
                  : null,
              })
              .eq("id", account.id);
          }
        }
      }
    }

    const searchUrl = new URL("https://www.googleapis.com/youtube/v3/search");
    searchUrl.searchParams.set("part", "snippet");
    searchUrl.searchParams.set("type", "video");
    searchUrl.searchParams.set("order", "viewCount");
    searchUrl.searchParams.set("maxResults", "5");
    searchUrl.searchParams.set("q", query);

    const searchRes = await fetch(searchUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!searchRes.ok) return [];

    const searchJson = (await searchRes.json()) as {
      items?: Array<{
        id?: { videoId?: string };
        snippet?: { title?: string; channelTitle?: string };
      }>;
    };

    const items = searchJson.items ?? [];
    const videoIds = items.map((i) => i.id?.videoId).filter(Boolean) as string[];
    const statsMap = new Map<string, string>();

    if (videoIds.length > 0) {
      const statsUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
      statsUrl.searchParams.set("part", "statistics");
      statsUrl.searchParams.set("id", videoIds.join(","));
      const statsRes = await fetch(statsUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(6000),
      });
      if (statsRes.ok) {
        const statsJson = (await statsRes.json()) as {
          items?: Array<{ id: string; statistics?: { viewCount?: string } }>;
        };
        for (const v of statsJson.items ?? []) {
          if (v.statistics?.viewCount) {
            statsMap.set(v.id, Number(v.statistics.viewCount).toLocaleString("es-ES"));
          }
        }
      }
    }

    return items.map((item) => {
      const vid = item.id?.videoId;
      return {
        videoId: vid,
        title: item.snippet?.title || "Video en tendencia",
        channelTitle: item.snippet?.channelTitle,
        viewCount: vid ? statsMap.get(vid) : undefined,
      };
    });
  } catch {
    return [];
  }
}

export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const parsed = EnhancePromptInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Escribe una idea o tema primero (mínimo 3 caracteres)." },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const userKeys = await getUserResolvedKeys(supabase, user.id);
  const searchQuery = (input.topic || input.instruction).slice(0, 80);
  const trendingVideos = await fetchYoutubeTrendingVideos(
    searchQuery,
    user.id,
    userKeys.googleClientId,
    userKeys.googleClientSecret,
  );

  const geminiKey = userKeys.geminiApiKey;
  if (!geminiKey) {
    return NextResponse.json(
      {
        error:
          "Falta tu Gemini API Key. Configúrala en /settings o define GEMINI_API_KEY en el servidor.",
      },
      { status: 400 },
    );
  }

  const ai = new GoogleGenAI({ apiKey: geminiKey });
  const voiceCatalogStr = CURATED_VOICES.map(
    (v) => `${v.id} (${v.name} - ${v.gender} - ${v.styleTag})`,
  ).join("\n");

  const systemPrompt = `Eres el Estratega Jefe de Viralidad en YouTube Shorts.
Analizas la idea del creador y los videos reales más vistos en YouTube relacionados al tema para:
1. Mejorar el título/tema ("improvedTopic") haciéndolo irresistible para Shorts (< 70 chars).
2. Mejorar la instrucción creativa ("improvedInstruction") especificando: gancho de los primeros 2 segundos, ritmo dinámico de escenas cada 4–6 segundos, tono emocional y llamada a la acción.
3. Recomendar 6 hashtags ganadores ("hashtags", incluyendo siempre "#Shorts" y hashtags específicos del nicho).
4. Elegir el mejor "recommendedVoiceId" exactamente de este catálogo:
${voiceCatalogStr}
5. Recomendar "recommendedTone", "recommendedCharacter" ("narrator"|"angel"|"sage"|"explorer"|"scientist"|"guardian"|"robot") y un resumen breve "trendInsights" explicando qué patrones funcionan según las tendencias encontradas.
${
  input.mode === "batch"
    ? `6. Como el modo es LOTE ("batch"), genera exactamente ${input.count} objetos en "batchIdeas" (cada uno con topic, title, instruction, hashtags, recommendedCharacter) cubriendo ángulos distintos y complementarios del tema.`
    : ""
}
Devuelve SOLO JSON válido.`;

  const userPrompt = `Modo: ${input.mode}
Idioma: ${input.language}
Tema inicial: "${input.topic || "(sin título aún)"}"
Instrucción inicial: "${input.instruction}"
${
  trendingVideos.length > 0
    ? `\nVideos con más vistas en YouTube sobre este tema:\n${trendingVideos
        .map((v, i) => `${i + 1}. "${v.title}" (${v.channelTitle || "Canal"}${v.viewCount ? `, ${v.viewCount} vistas` : ""})`)
        .join("\n")}`
    : "\n(Sin resultados externos de YouTube; basa tu análisis en patrones virales de YouTube Shorts del nicho)."
}`;

  const models = [
    userKeys.geminiModel || "gemini-3.1-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3.5-flash-lite",
  ];

  let lastErr: unknown;
  for (const model of Array.from(new Set(models))) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: userPrompt,
        config: {
          abortSignal: AbortSignal.timeout(25_000),
          systemInstruction: systemPrompt,
          responseMimeType: "application/json",
          temperature: 0.75,
        },
      });
      const validated = parseStructuredJsonResponse(response.text || "{}", (raw) =>
        EnhancePromptOutputSchema.parse({
          ...(raw as Record<string, unknown>),
          trendingVideos,
        }),
      );
      return NextResponse.json(validated);
    } catch (err) {
      lastErr = err;
    }
  }

  return NextResponse.json(
    { error: `No se pudo mejorar la idea ahora: ${String(lastErr)}` },
    { status: 502 },
  );
}
