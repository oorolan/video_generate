import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret, encryptSecret } from "@video-gen/shared/crypto";

const FALLBACK_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

export function allowSharedServerApiKeys(): boolean {
  return process.env.ALLOW_SHARED_SERVER_API_KEYS?.trim().toLowerCase() === "true";
}

export function getTokenEncryptionKey(): string {
  return process.env.TOKEN_ENCRYPTION_KEY?.trim() || FALLBACK_KEY;
}

export function maskApiKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return "••••••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function safeDecrypt(encrypted: string | null | undefined): string {
  if (!encrypted) return "";
  const primaryKey = getTokenEncryptionKey();
  const candidates = primaryKey === FALLBACK_KEY ? [primaryKey] : [primaryKey, FALLBACK_KEY];
  for (const key of candidates) {
    try {
      const plain = decryptSecret(encrypted, key).trim();
      if (plain) return plain;
    } catch {
      // Try next fallback key
    }
  }
  return "";
}

export function safeEncrypt(plain: string): string {
  return encryptSecret(plain.trim(), getTokenEncryptionKey());
}

export interface UserApiKeysRow {
  user_id: string;
  encrypted_gemini_api_key: string | null;
  gemini_model: string | null;
  gemini_image_model: string | null;
  encrypted_openai_api_key: string | null;
  encrypted_elevenlabs_api_key: string | null;
  encrypted_pexels_api_key: string | null;
  encrypted_pixabay_api_key: string | null;
  google_client_id: string | null;
  encrypted_google_client_secret: string | null;
  google_redirect_uri: string | null;
  youtube_channel_handle: string | null;
  updated_at?: string;
}

export interface ResolvedUserKeys {
  geminiApiKey: string;
  geminiModel: string;
  geminiImageModel: string;
  openaiApiKey: string;
  elevenlabsApiKey: string;
  pexelsApiKey: string;
  pixabayApiKey: string;
  googleClientId: string;
  googleClientSecret: string;
  googleRedirectUri: string;
  youtubeChannelHandle: string;
  googleSecretMismatch: boolean;
  geminiKeyMismatch: boolean;
  tableMissing: boolean;
}

export function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    (error.message ?? "").toLowerCase().includes("user_api_keys")
  );
}

export async function fetchUserApiKeysRow(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ row: UserApiKeysRow | null; tableMissing: boolean }> {
  const { data, error } = await supabase
    .from("user_api_keys")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return { row: null, tableMissing: true };
    }
    throw new Error(error.message);
  }

  return { row: (data as UserApiKeysRow | null) ?? null, tableMissing: false };
}

export async function getUserResolvedKeys(
  supabase: SupabaseClient,
  userId: string,
): Promise<ResolvedUserKeys> {
  const { row, tableMissing } = await fetchUserApiKeysRow(supabase, userId);

  const userGemini = safeDecrypt(row?.encrypted_gemini_api_key);
  const userOpenai = safeDecrypt(row?.encrypted_openai_api_key);
  const userEleven = safeDecrypt(row?.encrypted_elevenlabs_api_key);
  const userPexels = safeDecrypt(row?.encrypted_pexels_api_key);
  const userPixabay = safeDecrypt(row?.encrypted_pixabay_api_key);
  const userGoogleSecret = safeDecrypt(row?.encrypted_google_client_secret);

  const allowShared = allowSharedServerApiKeys();

  return {
    geminiApiKey: userGemini || (allowShared ? process.env.GEMINI_API_KEY?.trim() || "" : ""),
    geminiModel:
      row?.gemini_model?.trim() || process.env.GEMINI_MODEL?.trim() || "gemini-3.1-flash-lite",
    geminiImageModel:
      row?.gemini_image_model?.trim() ||
      process.env.GEMINI_IMAGE_MODEL?.trim() ||
      "gemini-2.5-flash-image",
    openaiApiKey: userOpenai || (allowShared ? process.env.OPENAI_API_KEY?.trim() || "" : ""),
    elevenlabsApiKey:
      userEleven || (allowShared ? process.env.ELEVENLABS_API_KEY?.trim() || "" : ""),
    pexelsApiKey: userPexels || (allowShared ? process.env.PEXELS_API_KEY?.trim() || "" : ""),
    pixabayApiKey: userPixabay || (allowShared ? process.env.PIXABAY_API_KEY?.trim() || "" : ""),
    googleClientId:
      row?.google_client_id?.trim() ||
      (allowShared ? process.env.GOOGLE_CLIENT_ID?.trim() || "" : ""),
    googleClientSecret:
      userGoogleSecret || (allowShared ? process.env.GOOGLE_CLIENT_SECRET?.trim() || "" : ""),
    googleRedirectUri:
      row?.google_redirect_uri?.trim() ||
      (allowShared ? process.env.GOOGLE_REDIRECT_URI?.trim() || "" : ""),
    youtubeChannelHandle: row?.youtube_channel_handle?.trim() || "",
    googleSecretMismatch: Boolean(row?.encrypted_google_client_secret && !userGoogleSecret),
    geminiKeyMismatch: Boolean(row?.encrypted_gemini_api_key && !userGemini),
    tableMissing,
  };
}
