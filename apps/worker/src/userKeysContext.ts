import { AsyncLocalStorage } from "node:async_hooks";
import { decryptSecret } from "@video-gen/shared/crypto";
import { workerEnv } from "./env.js";
import { getSupabaseAdmin } from "./supabase.js";
import { discoverGeminiModels } from "./agents/geminiModelDiscovery.js";

export interface ActiveUserKeys {
  geminiApiKey: string;
  geminiModel: string;
  geminiImageModel: string;
  geminiAvailableModels: string[];
  openaiApiKey: string;
  elevenlabsApiKey: string;
  pexelsApiKey: string;
  pixabayApiKey: string;
  googleClientId: string;
  googleClientSecret: string;
}

const keyStorage = new AsyncLocalStorage<ActiveUserKeys>();

function defaultWorkerKeys(): ActiveUserKeys {
  const allowShared = process.env.ALLOW_SHARED_SERVER_API_KEYS?.trim().toLowerCase() === "true";
  return {
    geminiApiKey: allowShared ? workerEnv.geminiApiKey : "",
    geminiModel: workerEnv.geminiModel,
    geminiImageModel: workerEnv.geminiImageModel,
    geminiAvailableModels: [],
    openaiApiKey: allowShared ? workerEnv.openaiApiKey : "",
    elevenlabsApiKey: allowShared ? workerEnv.elevenlabsApiKey : "",
    pexelsApiKey: allowShared ? workerEnv.pexelsApiKey : "",
    pixabayApiKey: allowShared ? workerEnv.pixabayApiKey : "",
    googleClientId: allowShared ? workerEnv.googleClientId : "",
    googleClientSecret: allowShared ? workerEnv.googleClientSecret : "",
  };
}

const FALLBACK_ENCRYPTION_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function tryDecrypt(encrypted: string | null | undefined): string {
  if (!encrypted) return "";
  const primary = workerEnv.tokenEncryptionKey;
  const candidates =
    primary === FALLBACK_ENCRYPTION_KEY ? [primary] : [primary, FALLBACK_ENCRYPTION_KEY];
  for (const key of candidates) {
    try {
      const plain = decryptSecret(encrypted, key).trim();
      if (plain) return plain;
    } catch {
      // Try next key
    }
  }
  return "";
}

export function getActiveUserKeys(): ActiveUserKeys {
  return keyStorage.getStore() ?? defaultWorkerKeys();
}

export async function runWithUserKeys<T>(
  keys: ActiveUserKeys,
  fn: () => Promise<T>,
): Promise<T> {
  return keyStorage.run(keys, fn);
}

export async function loadUserKeysForJob(userId: string): Promise<ActiveUserKeys> {
  const defaults = defaultWorkerKeys();
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("user_api_keys")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    if (error || !data) {
      return defaults;
    }

    const row = data as Record<string, string | null | undefined>;
    const geminiApiKey = tryDecrypt(row.encrypted_gemini_api_key) || defaults.geminiApiKey;
    const geminiAvailableModels = await discoverGeminiModels(geminiApiKey);
    return {
      geminiApiKey,
      geminiModel: row.gemini_model?.trim() || defaults.geminiModel,
      geminiImageModel: row.gemini_image_model?.trim() || defaults.geminiImageModel,
      geminiAvailableModels,
      openaiApiKey: tryDecrypt(row.encrypted_openai_api_key) || defaults.openaiApiKey,
      elevenlabsApiKey: tryDecrypt(row.encrypted_elevenlabs_api_key) || defaults.elevenlabsApiKey,
      pexelsApiKey: tryDecrypt(row.encrypted_pexels_api_key) || defaults.pexelsApiKey,
      pixabayApiKey: tryDecrypt(row.encrypted_pixabay_api_key) || defaults.pixabayApiKey,
      googleClientId: row.google_client_id?.trim() || defaults.googleClientId,
      googleClientSecret:
        tryDecrypt(row.encrypted_google_client_secret) || defaults.googleClientSecret,
    };
  } catch {
    return defaults;
  }
}
