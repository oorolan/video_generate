import { GoogleGenAI } from "@google/genai";
import { parseStructuredJsonResponse } from "@video-gen/shared";
import type { z } from "zod";
import { getActiveUserKeys } from "../userKeysContext.js";
import { discoverGeminiModels } from "./geminiModelDiscovery.js";

const clientCache = new Map<string, GoogleGenAI>();

export function getGeminiClient(): GoogleGenAI {
  const apiKey = getActiveUserKeys().geminiApiKey;
  if (!apiKey) {
    throw new Error(
      "Falta tu Gemini API Key. Ve a Configuración (/settings), sigue la guía y guarda tu clave personal.",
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
// Separate permanent/daily-exhausted tracker so fallback NEVER loops back to a dead PerDay/404 model.
const dailyExhaustedModels = new Map<string, number>();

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

export function classifyQuotaError(err: unknown): { kind: "dead" | "rpm"; skipMs: number } | null {
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes("404") ||
    msg.includes("NOT_FOUND") ||
    msg.includes("is not found") ||
    msg.includes("no longer available")
  ) {
    return { kind: "dead", skipMs: 6 * 60 * 60_000 };
  }
  if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED") || msg.includes("quota")) {
    // Only treat as daily-exhausted if Google explicitly says PerDay, RequestsPerDay, or limit: 0
    const isDaily = /RequestsPerDay|PerDay|limit:\s*0/i.test(msg);
    if (isDaily) {
      return { kind: "dead", skipMs: 60 * 60_000 };
    }
    return { kind: "rpm", skipMs: 35_000 };
  }
  return null;
}

function summarizeSchemaError(err: unknown): string {
  if (err && typeof err === "object" && "issues" in err && Array.isArray((err as { issues: unknown[] }).issues)) {
    const issues = (err as { issues: Array<{ path?: Array<string | number>; message?: string }> }).issues.slice(0, 4);
    return issues.map((i) => `${(i.path ?? []).join(".") || "root"}: ${i.message ?? "invalid"}`).join("; ");
  }
  return String(err).slice(0, 300);
}

// Cache models that reject systemInstruction or JSON responseMimeType so retries adapt seamlessly.
const modelsWithoutSystemInstruction = new Set<string>();
const modelsWithoutJsonMode = new Set<string>();

export function classifyModelConfigError(
  err: unknown,
): "no_system" | "no_json_mode" | "unsupported_model" | null {
  const msg = err instanceof Error ? err.message : String(err);
  if (/Developer instruction is not enabled|system[_ ]?instruction/i.test(msg)) {
    return "no_system";
  }
  if (/JSON mode is not enabled|response_?mime_?type/i.test(msg)) {
    return "no_json_mode";
  }
  if (
    /INVALID_ARGUMENT|not enabled for this model|not supported for generateContent|does not support/i.test(
      msg,
    )
  ) {
    return "unsupported_model";
  }
  return null;
}

function isDiscoveredTextModel(name: string): boolean {
  return (
    /^gemini-\d/i.test(name) &&
    !/(tts|image|audio|robotics|computer-use|embedding|customtools|live|nano|exp|thinking|deep-research|veo|imagen|lyria)/i.test(
      name,
    )
  );
}

export function buildGeminiCandidateModels(
  primaryModel?: string,
  availableModels?: string[],
  options?: { excludeLite?: boolean; preferQuality?: boolean },
): string[] {
  const qualityDefaults = [
    ...(primaryModel ? [primaryModel] : []),
    "gemini-3-flash-preview",
    "gemini-2.5-flash",
    "gemini-flash-latest",
    "gemini-2.5-pro",
  ];
  const liteDefaults = [
    "gemini-3.1-flash-lite-preview",
    "gemini-3.1-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-2.5-flash-lite",
  ];

  const discoveredExtra = (availableModels ?? []).filter(isDiscoveredTextModel);
  const discoveredQuality = discoveredExtra.filter((m) => !m.includes("lite"));
  const discoveredLite = discoveredExtra.filter((m) => m.includes("lite"));

  const baseList = options?.excludeLite
    ? [...qualityDefaults]
    : options?.preferQuality
      ? [...qualityDefaults, ...discoveredQuality, ...liteDefaults, ...discoveredLite]
      : [
          ...(primaryModel ? [primaryModel] : []),
          "gemini-2.5-flash",
          "gemini-3-flash-preview",
          "gemini-flash-latest",
          ...liteDefaults,
          ...discoveredQuality,
          ...discoveredLite,
        ];

  const base = Array.from(new Set(baseList)).filter((m) =>
    options?.excludeLite ? !m.includes("lite") : true,
  );
  if (!availableModels || availableModels.length === 0) return base;
  const avail = new Set(availableModels);
  const filtered = base.filter((m) => avail.has(m) || m === primaryModel);
  if (filtered.length > 0) return filtered;
  if (options?.excludeLite) {
    const nonLite = availableModels.filter((m) => !m.includes("lite"));
    if (nonLite.length > 0) return nonLite;
  }
  return base;
}

export async function generateStructuredJson<T>(params: {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  model?: string;
  excludeLite?: boolean;
  preferQuality?: boolean;
  useSearchGrounding?: boolean;
  timeoutMs?: number;
  maxOutputTokens?: number;
  temperature?: number;
  inlineParts?: Array<{ mimeType: string; data: string; label?: string }>;
  preprocess?: (raw: unknown) => unknown;
}): Promise<{ data: T; groundingSources: Array<{ title: string; url?: string }> }> {
  const ai = getGeminiClient();
  const activeKeys = getActiveUserKeys();
  if (!activeKeys.geminiAvailableModels || activeKeys.geminiAvailableModels.length === 0) {
    const discovered = await discoverGeminiModels(activeKeys.geminiApiKey);
    if (discovered.length > 0) activeKeys.geminiAvailableModels = discovered;
  }
  const primaryModel = params.model || activeKeys.geminiModel;
  const allCandidates = buildGeminiCandidateModels(primaryModel, activeKeys.geminiAvailableModels, {
    excludeLite: params.excludeLite,
    preferQuality: params.preferQuality,
  });

  let allowGrounding = Boolean(params.useSearchGrounding);
  let jsonParseError: unknown = null;
  let lastError: unknown = null;
  const attemptedInThisCall = new Set<string>();

  const pickModel = (): { model: string; waitedForRpm: boolean; allDailyExhausted: boolean } => {
    const now = Date.now();
    const notDailyDead = allCandidates.filter((m) => (dailyExhaustedModels.get(m) ?? 0) <= now);
    if (notDailyDead.length === 0) {
      return { model: allCandidates[0], waitedForRpm: false, allDailyExhausted: true };
    }

    const healthy = notDailyDead.filter(
      (m) => !attemptedInThisCall.has(m) && (modelCooldownUntil.get(m) ?? 0) <= now,
    );
    if (healthy.length > 0) {
      return { model: healthy[0], waitedForRpm: false, allDailyExhausted: false };
    }

    const notTriedYet = notDailyDead.filter((m) => !attemptedInThisCall.has(m));
    if (notTriedYet.length > 0) {
      return { model: notTriedYet[0], waitedForRpm: false, allDailyExhausted: false };
    }

    // All remaining live models hit RPM in this cycle: reset once and wait for RPM window
    attemptedInThisCall.clear();
    return { model: notDailyDead[0], waitedForRpm: true, allDailyExhausted: false };
  };

  for (let attempt = 1; attempt <= 12; attempt++) {
    const picked = pickModel();
    if (picked.allDailyExhausted) {
      throw new Error(
        `Gemini quota exhausted across all available models (${allCandidates.join(", ")}). ${lastError ? String(lastError) : "Daily free-tier limit reached."}`,
      );
    }
    const activeModel = picked.model;
    if (picked.waitedForRpm) {
      console.warn(`[gemini] Todos los modelos ocupados o en pausa; esperando 10s antes de reintentar con ${activeModel}...`);
      await new Promise((r) => setTimeout(r, 10_000));
    }

    const promptWithHint = jsonParseError
      ? `${params.userPrompt}\n\nIMPORTANT: Return ONLY valid JSON matching the requested schema. Fix: ${summarizeSchemaError(jsonParseError)}`
      : params.userPrompt;

    let response;
    try {
      const requestTimeoutMs = params.timeoutMs ?? (allowGrounding ? 75_000 : 60_000);
      const supportsSystem =
        !modelsWithoutSystemInstruction.has(activeModel) && !/^gemma-/i.test(activeModel);
      const supportsJsonMode = !modelsWithoutJsonMode.has(activeModel);
      const effectivePromptText = supportsSystem
        ? promptWithHint
        : `${params.systemPrompt}\n\n---\n${promptWithHint}`;
      const contents =
        params.inlineParts && params.inlineParts.length > 0
          ? [
              {
                role: "user" as const,
                parts: [
                  ...params.inlineParts.flatMap((part) => [
                    ...(part.label ? [{ text: part.label }] : []),
                    { inlineData: { mimeType: part.mimeType, data: part.data } },
                  ]),
                  { text: effectivePromptText },
                ],
              },
            ]
          : effectivePromptText;
      response = await ai.models.generateContent({
        model: activeModel,
        contents,
        config: {
          abortSignal: AbortSignal.timeout(requestTimeoutMs),
          ...(supportsSystem ? { systemInstruction: params.systemPrompt } : {}),
          responseMimeType: allowGrounding || !supportsJsonMode ? undefined : "application/json",
          tools: allowGrounding ? [{ googleSearch: {} }] : undefined,
          temperature: jsonParseError ? 0.2 : (params.temperature ?? 0.65),
          ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
        },
      });
    } catch (apiErr) {
      lastError = apiErr;
      const modelCfgErr = classifyModelConfigError(apiErr);
      if (modelCfgErr === "no_system") {
        modelsWithoutSystemInstruction.add(activeModel);
        console.warn(`[gemini] ${activeModel} no admite systemInstruction; reintentando dentro del mensaje principal.`);
        continue;
      }
      if (modelCfgErr === "no_json_mode") {
        modelsWithoutJsonMode.add(activeModel);
        console.warn(`[gemini] ${activeModel} no admite responseMimeType=application/json; reintentando sin JSON mode.`);
        continue;
      }
      if (modelCfgErr === "unsupported_model") {
        dailyExhaustedModels.set(activeModel, Date.now() + 60 * 60_000);
        attemptedInThisCall.add(activeModel);
        console.warn(`[gemini] ${activeModel} incompatible con la solicitud; rotando al siguiente modelo.`);
        if (allowGrounding) allowGrounding = false;
        continue;
      }
      const quota = classifyQuotaError(apiErr);
      if (quota?.kind === "dead") {
        dailyExhaustedModels.set(activeModel, Date.now() + quota.skipMs);
        attemptedInThisCall.add(activeModel);
        console.warn(`[gemini] ${activeModel} sin cuota diaria o retirado; descartado del pool.`);
        if (allowGrounding) allowGrounding = false;
        continue;
      }
      if (quota?.kind === "rpm") {
        modelCooldownUntil.set(activeModel, Date.now() + quota.skipMs);
        attemptedInThisCall.add(activeModel);
        console.warn(`[gemini] ${activeModel} en límite por minuto (RPM); rotando al siguiente modelo.`);
        if (allowGrounding) allowGrounding = false;
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      if (allowGrounding && isTransientGeminiError(apiErr)) {
        console.warn("[gemini] Google Search grounding lento o no disponible; continuando sin búsqueda web.");
        allowGrounding = false;
        continue;
      }
      if (isTransientGeminiError(apiErr)) {
        attemptedInThisCall.add(activeModel);
        const isTimeout =
          (apiErr instanceof Error && apiErr.name === "AbortError") ||
          /TIMEOUT|aborted/i.test(apiErr instanceof Error ? apiErr.message : String(apiErr));
        if (isTimeout) {
          modelCooldownUntil.set(activeModel, Date.now() + 5 * 60_000);
        } else {
          modelCooldownUntil.set(activeModel, Date.now() + 15_000);
        }
        const waitMs = isTimeout ? 500 : Math.min(4000, 1000 * attempt);
        console.warn(`[gemini] Error transitorio en ${activeModel} (${apiErr instanceof Error ? apiErr.name : "err"}), probando siguiente en ${waitMs}ms...`);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      throw apiErr;
    }

    const text = response.text || "";

    try {
      const validated = parseStructuredJsonResponse(text, (obj) => {
        const prepared = params.preprocess ? params.preprocess(obj) : obj;
        return params.schema.parse(prepared);
      });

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
      attemptedInThisCall.add(activeModel);
    }
  }

  throw new Error(`Gemini structured output failed after retries: ${String(lastError)}`);
}

const imageModelCooldownUntil = new Map<string, number>();

export function buildImageCandidateModels(
  primaryModel?: string,
  availableModels?: string[],
): string[] {
  const discoveredImage = (availableModels ?? []).filter(
    (m) => /^gemini-|^imagen-/i.test(m) && /(image|imagen)/i.test(m) && !/preview-tts/i.test(m),
  );
  const defaults = [
    ...(primaryModel ? [primaryModel] : []),
    ...discoveredImage,
    "gemini-2.5-flash-image",
    "gemini-2.0-flash-exp-image-generation",
    "imagen-3.0-generate-002",
  ];
  return Array.from(new Set(defaults));
}

export async function generateImageWithGemini(
  prompt: string,
  aspectRatio: "9:16" | "1:1" | "16:9" = "9:16",
  styleHint?: string,
): Promise<Buffer | null> {
  const active = getActiveUserKeys();
  if (!active.geminiApiKey) return null;
  const ai = getGeminiClient();
  const candidates = buildImageCandidateModels(
    active.geminiImageModel,
    active.geminiAvailableModels,
  );
  const now = Date.now();
  const liveCandidates = candidates.filter(
    (m) => (imageModelCooldownUntil.get(m) ?? 0) <= now,
  );
  if (liveCandidates.length === 0) return null;

  const orientationLabel =
    aspectRatio === "16:9"
      ? "Horizontal 16:9 widescreen composition"
      : aspectRatio === "1:1"
        ? "Square 1:1 balanced composition"
        : "Vertical 9:16 composition";
  const visualStyle =
    styleHint || "cinematic editorial illustration, vibrant lighting, crisp details";
  const fullPrompt = `${prompt}. ${visualStyle}, ${orientationLabel}, high visual richness, no text overlays, no watermarks.`;

  for (const imageModel of liveCandidates) {
    try {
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
        if (b64) return Buffer.from(b64, "base64");
        continue;
      }

      const res = await ai.models.generateContent({
        model: imageModel,
        contents: fullPrompt,
        config: {
          abortSignal: AbortSignal.timeout(25_000),
          responseModalities: ["IMAGE"],
        },
      });
      const parts = res.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        if (part.inlineData?.data) {
          return Buffer.from(part.inlineData.data, "base64");
        }
      }
    } catch (err) {
      const quota = classifyQuotaError(err);
      const cfgErr = classifyModelConfigError(err);
      if (quota?.kind === "dead" || cfgErr) {
        imageModelCooldownUntil.set(imageModel, Date.now() + 60 * 60_000);
      } else if (quota?.kind === "rpm") {
        imageModelCooldownUntil.set(imageModel, Date.now() + 45_000);
      } else {
        imageModelCooldownUntil.set(imageModel, Date.now() + 20_000);
      }
    }
  }
  return null;
}
