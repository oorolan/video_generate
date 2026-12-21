import { existsSync } from "node:fs";
import path from "node:path";
import { config } from "dotenv";

const candidates = [
  path.resolve(process.cwd(), ".env.local"),
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), "../../.env.local"),
  path.resolve(process.cwd(), "../../.env"),
];

for (const file of candidates) {
  if (existsSync(file)) {
    config({ path: file, override: false });
  }
}

function optionalEnv(name: string, fallback = ""): string {
  return process.env[name]?.trim() || fallback;
}

export const workerEnv = {
  supabaseUrl: optionalEnv("NEXT_PUBLIC_SUPABASE_URL") || optionalEnv("SUPABASE_URL"),
  supabaseAnonKey:
    optionalEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY") ||
    optionalEnv("SUPABASE_ANON_KEY") ||
    optionalEnv("SUPABASE_PUBLISHABLE_KEY"),
  supabaseServiceKey: optionalEnv("SUPABASE_SERVICE_ROLE_KEY") || optionalEnv("SUPABASE_SECRET_KEY"),
  workerSessionFile: optionalEnv("WORKER_SESSION_FILE"),
  geminiApiKey: optionalEnv("GEMINI_API_KEY"),
  geminiModel: optionalEnv("GEMINI_MODEL", "gemini-3.1-flash-lite"),
  geminiProModel: optionalEnv("GEMINI_PRO_MODEL", "gemini-3.5-flash"),
  geminiImageModel: optionalEnv("GEMINI_IMAGE_MODEL", "gemini-2.5-flash-image"),
  defaultTtsProvider: optionalEnv("DEFAULT_TTS_PROVIDER", "edge_tts"),
  openaiApiKey: optionalEnv("OPENAI_API_KEY"),
  elevenlabsApiKey: optionalEnv("ELEVENLABS_API_KEY"),
  whisperMode: optionalEnv("WHISPER_MODE", "estimated"),
  whisperCppBin: optionalEnv("WHISPER_CPP_BIN"),
  whisperCppModel: optionalEnv("WHISPER_CPP_MODEL"),
  pexelsApiKey: optionalEnv("PEXELS_API_KEY"),
  pixabayApiKey: optionalEnv("PIXABAY_API_KEY"),
  freesoundApiKey: optionalEnv("FREESOUND_API_KEY"),
  tokenEncryptionKey: optionalEnv(
    "TOKEN_ENCRYPTION_KEY",
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  ),
  googleClientId: optionalEnv("GOOGLE_CLIENT_ID"),
  googleClientSecret: optionalEnv("GOOGLE_CLIENT_SECRET"),
  youtubeDefaultPrivacy: (optionalEnv("YOUTUBE_DEFAULT_PRIVACY", "private") as
    | "private"
    | "unlisted"
    | "public"),
  workerId: optionalEnv("WORKER_ID", `worker-${process.pid}`),
  pollIntervalMs: Number(optionalEnv("WORKER_POLL_MS", "2500")),
};

export function isUserSessionWorkerMode(): boolean {
  return Boolean(
    !workerEnv.supabaseServiceKey && workerEnv.supabaseAnonKey && workerEnv.workerSessionFile,
  );
}

export function assertWorkerEnv(): void {
  const missing: string[] = [];
  if (!workerEnv.supabaseUrl) missing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!workerEnv.supabaseServiceKey && (!workerEnv.supabaseAnonKey || !workerEnv.workerSessionFile)) {
    missing.push("SUPABASE_SERVICE_ROLE_KEY (o NEXT_PUBLIC_SUPABASE_ANON_KEY + WORKER_SESSION_FILE)");
  }
  if (missing.length > 0) {
    throw new Error(`Missing required worker environment variables: ${missing.join(", ")}`);
  }
  if (isUserSessionWorkerMode()) {
    console.log("[worker] Modo multiusuario RLS activo (sin SUPABASE_SECRET_KEY; usando sesión del usuario).");
  } else if (!workerEnv.geminiApiKey) {
    console.warn(
      "[worker] Sin GEMINI_API_KEY global; se usará la clave configurada por cada usuario en /settings.",
    );
  }
}
