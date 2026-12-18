import { GoogleGenAI } from "@google/genai";
import { parseStructuredJsonResponse } from "@video-gen/shared";
import type { z } from "zod";
import { getActiveUserKeys } from "../userKeysContext.js";

const clientCache = new Map<string, GoogleGenAI>();

export function getGeminiClient(): GoogleGenAI {
  const apiKey = getActiveUserKeys().geminiApiKey;
  if (!apiKey) {
    throw new Error(
      "Falta tu Gemini API Key. Configúrala en Configuración (/settings) o en .env.local.",
    );
  }
  let client = clientCache.get(apiKey);
  if (!client) {
    client = new GoogleGenAI({ apiKey });
    clientCache.set(apiKey, client);
  }
  return client;
}

// Cooldown map for models that hit rate-limit (429) or don't exist (404) so retries skip straight to healthy models.
const modelCooldownUntil = new Map<string, number>();

function isTransientGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : "";
  return (
    name === "AbortError" ||
    msg.includes("429") ||
    msg.includes("502") ||
    msg.includes("503") ||
    msg.includes("504") ||
    msg.includes("500") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("INTERNAL") ||
    msg.includes("high demand") ||
    msg.includes("overloaded") ||
    msg.includes("quota") ||
    msg.includes("TIMEOUT") ||
    msg.includes("aborted") ||
    msg.includes("fetch failed")
  );
}

function isQuotaOrUnavailableError(err: unknown): { skipMs: number } | null {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("404") || msg.includes("no longer available")) {
    return { skipMs: 6 * 60 * 60_000 };
  }
  if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED") || msg.includes("quota")) {
    const isDaily = msg.includes("PerDay") || msg.includes("FreeTier");
    return { skipMs: isDaily ? 30 * 60_000 : 90_000 };
  }
  return null;
}

export async function generateStructuredJson<T>(params: {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  model?: string;
  useSearchGrounding?: boolean;
}): Promise<{ data: T; groundingSources: Array<{ title: string; url?: string }> }> {
  const ai = getGeminiClient();
  const primaryModel = params.model || getActiveUserKeys().geminiModel;
  const allCandidates = Array.from(
    new Set([
      primaryModel,
      "gemini-3.1-flash-lite",
      "gemini-3.5-flash-lite",
      "gemini-flash-lite-latest",
      "gemini-flash-latest",
    ]),
  );

  let allowGrounding = Boolean(params.useSearchGrounding);
  let jsonParseError: unknown = null;
  let lastError: unknown = null;
  const attemptedDeadInThisCall = new Set<string>();

  const pickModel = () => {
    const now = Date.now();
    const healthy = allCandidates.filter(
      (m) => !attemptedDeadInThisCall.has(m) && (modelCooldownUntil.get(m) ?? 0) <= now,
    );
    if (healthy.length > 0) return healthy[0];
    const fallback = allCandidates.filter((m) => !attemptedDeadInThisCall.has(m));
    return fallback[0] ?? allCandidates[0];
  };

  for (let attempt = 1; attempt <= 7; attempt++) {
    const activeModel = pickModel();
    const promptWithHint = jsonParseError
      ? `${params.userPrompt}\n\nIMPORTANT: Return ONLY valid JSON matching the requested schema. Previous error: ${String(jsonParseError)}`
      : params.userPrompt;

    let response;
    try {
      response = await ai.models.generateContent({
        model: activeModel,
        contents: promptWithHint,
        config: {
          abortSignal: AbortSignal.timeout(110_000),
          systemInstruction: params.systemPrompt,
          responseMimeType: allowGrounding ? undefined : "application/json",
          tools: allowGrounding ? [{ googleSearch: {} }] : undefined,
          temperature: jsonParseError ? 0.2 : 0.65,
        },
      });
    } catch (apiErr) {
      lastError = apiErr;
      const quotaSkip = isQuotaOrUnavailableError(apiErr);
      if (quotaSkip) {
        modelCooldownUntil.set(activeModel, Date.now() + quotaSkip.skipMs);
        attemptedDeadInThisCall.add(activeModel);
        console.warn(`[gemini] ${activeModel} sin cuota/no disponible; cambiando al siguiente modelo.`);
        if (allowGrounding) allowGrounding = false;
        continue;
      }
      if (allowGrounding && isTransientGeminiError(apiErr)) {
        console.warn("[gemini] Google Search grounding lento o sin cuota; continuando sin búsqueda web.");
        allowGrounding = false;
        continue;
      }
      if (isTransientGeminiError(apiErr)) {
        attemptedDeadInThisCall.add(activeModel);
        const waitMs = Math.min(4000, 1000 * attempt);
        console.warn(`[gemini] Error transitorio en ${activeModel} (${apiErr instanceof Error ? apiErr.name : "err"}), probando siguiente en ${waitMs}ms...`);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      throw apiErr;
    }

    const text = response.text || "";

    try {
      const validated = parseStructuredJsonResponse(text, (obj) => params.schema.parse(obj));

      const groundingChunks =
        response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const sources = groundingChunks
        .map((chunk) => ({
          title: chunk.web?.title || "Fuente web",
          url: chunk.web?.uri,
        }))
        .filter((s) => Boolean(s.url));

      return { data: validated, groundingSources: sources };
    } catch (err) {
      jsonParseError = err;
      lastError = err;
      // Disable search grounding on parse failure so the retry enforces strict JSON mode, and rotate model
      allowGrounding = false;
      attemptedDeadInThisCall.add(activeModel);
    }
  }

  throw new Error(`Gemini structured output failed after retries: ${String(lastError)}`);
}

export async function generateImageWithGemini(
  prompt: string,
  aspectRatio: "9:16" | "1:1" | "16:9" = "9:16",
  styleHint?: string,
): Promise<Buffer | null> {
  try {
    const ai = getGeminiClient();
    const imageModel = getActiveUserKeys().geminiImageModel;
    const orientationLabel =
      aspectRatio === "16:9"
        ? "Horizontal 16:9 widescreen composition"
        : aspectRatio === "1:1"
          ? "Square 1:1 balanced composition"
          : "Vertical 9:16 composition";
    const visualStyle = styleHint || "cinematic editorial illustration, vibrant lighting, crisp details";
    const fullPrompt = `${prompt}. ${visualStyle}, ${orientationLabel}, high visual richness, no text overlays, no watermarks.`;

    if (imageModel.startsWith("imagen-")) {
      const res = await ai.models.generateImages({
        model: imageModel,
        prompt: fullPrompt,
        config: {
          numberOfImages: 1,
          aspectRatio,
        },
      });
      const b64 = res.generatedImages?.[0]?.image?.imageBytes;
      if (!b64) return null;
      return Buffer.from(b64, "base64");
    }

    const res = await ai.models.generateContent({
      model: imageModel,
      contents: fullPrompt,
      config: {
        abortSignal: AbortSignal.timeout(20_000),
        responseModalities: ["IMAGE"],
      },
    });
    const parts = res.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      if (part.inlineData?.data) {
        return Buffer.from(part.inlineData.data, "base64");
      }
    }
    return null;
  } catch {
    return null;
  }
}
