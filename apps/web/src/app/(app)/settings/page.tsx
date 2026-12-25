"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Save,
} from "lucide-react";
import {
  StudioPreferencesSchema,
  SubtitleStyleSchema,
} from "@video-gen/shared";
import { clearClientCache, getClientCache, setClientCache } from "@/lib/desktopClientCache";
import {
  VideoPreferencesPanel,
  type CapabilitiesInfo,
  type PreferencesPayloadState,
} from "@/components/VideoPreferencesPanel";

interface SecretStatus {
  configured: boolean;
  hint: string | null;
  needsReentry?: boolean;
  serverFallback: boolean;
}

interface ApiKeysResponse {
  migrationRequired?: boolean;
  secrets: {
    geminiApiKey: SecretStatus;
    openaiApiKey: SecretStatus;
    elevenlabsApiKey: SecretStatus;
    pexelsApiKey: SecretStatus;
    pixabayApiKey: SecretStatus;
    googleClientSecret: SecretStatus;
  };
  ids: {
    geminiModel: string;
    geminiImageModel: string;
    googleClientId: string;
    googleRedirectUri: string;
    youtubeChannelHandle: string;
    serverHasGoogleClientId: boolean;
  };
}

const DEFAULT_PREFS: PreferencesPayloadState = {
  default_template: "hyperframes_motion",
  default_language: "es",
  default_tone: "cinematografico (directo)",
  default_niche: "curiosidades y tecnologia",
  default_tts_provider: "edge_tts",
  default_voice_id: "es-MX-DaliaNeural",
  default_subtitle_style: SubtitleStyleSchema.parse({
    position: "bottom",
    wordsPerLine: 3,
    uppercase: false,
    backgroundColor: "rgba(4, 6, 12, 0.24)",
  }),
  default_pixel_intensity: 0,
  default_platforms: ["youtube"],
  default_publish_mode: "review_first",
  dry_run_publish: true,
  studio_settings: StudioPreferencesSchema.parse({ visualPreset: "hyperframes_editorial" }),
};

const DEFAULT_CAPABILITIES: CapabilitiesInfo = {
  hasActiveYoutube: false,
  youtubeChannel: null,
  hasOpenAiKey: false,
  hasElevenLabsKey: false,
  hasGeminiKey: false,
  hasStockKeys: false,
};

export default function SettingsPage() {
  const cachedKeys = getClientCache<{
    migrationRequired: boolean;
    secrets: ApiKeysResponse["secrets"];
    ids: ApiKeysResponse["ids"];
  }>("settings:keys");
  const cachedPrefs = getClientCache<{
    prefs: PreferencesPayloadState;
    capabilities: CapabilitiesInfo;
  }>("settings:prefs");

  const [activeTab, setActiveTab] = useState<"keys" | "preferences">("keys");
  const [loading, setLoading] = useState(() => !cachedKeys);
  const [savingKeys, setSavingKeys] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [migrationRequired, setMigrationRequired] = useState(
    () => cachedKeys?.migrationRequired ?? false,
  );
  const [prefsMigrationRequired, setPrefsMigrationRequired] = useState(false);
  const [originUrl, setOriginUrl] = useState("http://localhost:3000");
  const [copiedCallback, setCopiedCallback] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [keyStatus, setKeyStatus] = useState<ApiKeysResponse["secrets"] | null>(
    () => cachedKeys?.secrets ?? null,
  );

  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [openaiApiKey, setOpenaiApiKey] = useState("");
  const [elevenlabsApiKey, setElevenlabsApiKey] = useState("");
  const [pexelsApiKey, setPexelsApiKey] = useState("");
  const [pixabayApiKey, setPixabayApiKey] = useState("");
  const [googleClientSecret, setGoogleClientSecret] = useState("");

  const [geminiModel, setGeminiModel] = useState(() => cachedKeys?.ids.geminiModel ?? "");
  const [geminiImageModel, setGeminiImageModel] = useState(
    () => cachedKeys?.ids.geminiImageModel ?? "",
  );
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [detectingModels, setDetectingModels] = useState(false);
  const [googleClientId, setGoogleClientId] = useState(() => cachedKeys?.ids.googleClientId ?? "");
  const [googleRedirectUri, setGoogleRedirectUri] = useState(
    () => cachedKeys?.ids.googleRedirectUri ?? "",
  );
  const [youtubeChannelHandle, setYoutubeChannelHandle] = useState(
    () => cachedKeys?.ids.youtubeChannelHandle ?? "",
  );

  const [prefs, setPrefs] = useState<PreferencesPayloadState>(
    () => cachedPrefs?.prefs ?? DEFAULT_PREFS,
  );
  const [capabilities, setCapabilities] = useState<CapabilitiesInfo>(
    () => cachedPrefs?.capabilities ?? DEFAULT_CAPABILITIES,
  );

  const loadAll = useCallback(async () => {
    const keysPromise = fetch("/api/settings/api-keys")
      .then(async (keysRes) => {
        if (!keysRes.ok) return;
        const data = (await keysRes.json()) as ApiKeysResponse;
        const nextMigration = Boolean(data.migrationRequired);
        setMigrationRequired(nextMigration);
        setKeyStatus(data.secrets);
        setGeminiModel(data.ids.geminiModel || "");
        setGeminiImageModel(data.ids.geminiImageModel || "");
        setGoogleClientId(data.ids.googleClientId || "");
        setGoogleRedirectUri(data.ids.googleRedirectUri || "");
        setYoutubeChannelHandle(data.ids.youtubeChannelHandle || "");
        setClientCache("settings:keys", {
          migrationRequired: nextMigration,
          secrets: data.secrets,
          ids: data.ids,
        });
      })
      .finally(() => {
        setLoading(false);
      });

    const prefsPromise = fetch("/api/preferences").then(async (prefsRes) => {
      if (!prefsRes.ok) return;
      const pJson = (await prefsRes.json()) as {
        preferences?: Partial<PreferencesPayloadState> | null;
        capabilities?: CapabilitiesInfo | null;
      };
      let nextPrefs = DEFAULT_PREFS;
      let nextCaps = DEFAULT_CAPABILITIES;
      if (pJson.preferences) {
        nextPrefs = {
          ...DEFAULT_PREFS,
          ...pJson.preferences,
          default_subtitle_style: SubtitleStyleSchema.parse(
            pJson.preferences?.default_subtitle_style ?? DEFAULT_PREFS.default_subtitle_style,
          ),
          studio_settings: StudioPreferencesSchema.parse(
            pJson.preferences?.studio_settings ?? DEFAULT_PREFS.studio_settings,
          ),
        };
        setPrefs(nextPrefs);
      }
      if (pJson.capabilities) {
        nextCaps = pJson.capabilities;
        setCapabilities(nextCaps);
      }
      setClientCache("settings:prefs", { prefs: nextPrefs, capabilities: nextCaps });
    });

    await Promise.all([keysPromise, prefsPromise]);
  }, []);

  useEffect(() => {
    setOriginUrl(window.location.origin);
    const params = new URLSearchParams(window.location.search);
    const err = params.get("error");
    const connected = params.get("connected");
    const tab = params.get("tab");
    if (tab === "preferences") {
      setActiveTab("preferences");
    }
    if (err) {
      setFeedback({ type: "err", text: err });
    } else if (connected === "youtube") {
      setFeedback({
        type: "ok",
        text: "¡Canal de YouTube conectado correctamente a tu cuenta!",
      });
    }
    void loadAll();
  }, [loadAll]);

  async function handleSaveKeys(e: React.FormEvent) {
    e.preventDefault();
    setSavingKeys(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/settings/api-keys", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          geminiApiKey: geminiApiKey || undefined,
          openaiApiKey: openaiApiKey || undefined,
          elevenlabsApiKey: elevenlabsApiKey || undefined,
          pexelsApiKey: pexelsApiKey || undefined,
          pixabayApiKey: pixabayApiKey || undefined,
          googleClientSecret: googleClientSecret || undefined,
          geminiModel,
          geminiImageModel,
          googleClientId,
          googleRedirectUri,
          youtubeChannelHandle,
        }),
      });
      const json = (await res.json()) as ApiKeysResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || "No se pudieron guardar las credenciales");

      setKeyStatus(json.secrets);
      setClientCache("settings:keys", {
        migrationRequired: Boolean(json.migrationRequired),
        secrets: json.secrets,
        ids: json.ids,
      });
      clearClientCache("studio:");
      clearClientCache("social:");
      setGeminiApiKey("");
      setOpenaiApiKey("");
      setElevenlabsApiKey("");
      setPexelsApiKey("");
      setPixabayApiKey("");
      setGoogleClientSecret("");
      setFeedback({ type: "ok", text: "Claves e IDs guardados de forma segura." });
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setSavingKeys(false);
    }
  }

  async function handleClearSecret(
    field:
      | "clearGeminiApiKey"
      | "clearOpenaiApiKey"
      | "clearElevenlabsApiKey"
      | "clearPexelsApiKey"
      | "clearPixabayApiKey"
      | "clearGoogleClientSecret",
  ) {
    setSavingKeys(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/settings/api-keys", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: true }),
      });
      const json = (await res.json()) as ApiKeysResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || "No se pudo eliminar la clave");
      setKeyStatus(json.secrets);
      setClientCache("settings:keys", {
        migrationRequired: Boolean(json.migrationRequired),
        secrets: json.secrets,
        ids: json.ids,
      });
      clearClientCache("studio:");
      clearClientCache("social:");
      setFeedback({ type: "ok", text: "Clave eliminada de tu cuenta." });
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setSavingKeys(false);
    }
  }

  async function handleSavePreferences() {
    setSavingPrefs(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(prefs),
      });
      const json = (await res.json()) as {
        error?: string;
        preferences?: Partial<PreferencesPayloadState>;
        capabilities?: CapabilitiesInfo;
        migrationRequired?: boolean;
      };
      if (!res.ok) throw new Error(json.error || "No se pudieron guardar las preferencias");
      setPrefsMigrationRequired(Boolean(json.migrationRequired));
      if (json.capabilities) setCapabilities(json.capabilities);
      const nextPrefs = json.preferences ? { ...prefs, ...json.preferences } : prefs;
      setClientCache("settings:prefs", {
        prefs: nextPrefs,
        capabilities: json.capabilities ?? capabilities,
      });
      clearClientCache("studio:");
      setFeedback({
        type: "ok",
        text: json.migrationRequired
          ? "Preferencias base guardadas. Ejecuta 0003_preferences_studio_settings.sql para los ajustes avanzados."
          : "Preferencias de video guardadas y activas para tus próximas producciones.",
      });
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleDetectModels() {
    setDetectingModels(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/settings/gemini-models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: geminiApiKey || undefined }),
      });
      const json = (await res.json()) as { models?: string[]; bestModel?: string; error?: string };
      if (!res.ok) throw new Error(json.error || "No se pudieron detectar modelos");
      const models = json.models ?? [];
      setAvailableModels(models);
      if (models.length > 0 && !geminiModel.trim()) {
        setGeminiModel(json.bestModel || models[0]);
      }
      setFeedback({
        type: "ok",
        text: `${models.length} modelos disponibles detectados para tu clave.`,
      });
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setDetectingModels(false);
    }
  }

  const suggestedCallback = `${originUrl}/api/oauth/youtube/callback`;

  return (
    <div className="pb-12">
      <main className="w-full max-w-[1400px] px-4 py-5 sm:px-7 sm:py-6">
        <header className="pb-4">
          <h1 className="font-display text-2xl font-bold tracking-tight text-gray-900">
            Configuración
          </h1>
          <p className="mt-1 text-sm text-gray-600">
            Administra tus claves API privadas y las opciones predeterminadas al crear videos.
          </p>
        </header>

        <div
          role="tablist"
          aria-label="Secciones de configuración"
          className="flex gap-5 overflow-x-auto border-b border-gray-200 sm:gap-6"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "keys"}
            onClick={() => setActiveTab("keys")}
            className={`border-b-2 pb-2.5 text-sm font-semibold transition ${activeTab === "keys"
                ? "border-zinc-900 text-gray-900"
                : "border-transparent text-gray-500 hover:text-gray-900"
              }`}
          >
            Claves API e IDs
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "preferences"}
            onClick={() => setActiveTab("preferences")}
            className={`border-b-2 pb-2.5 text-sm font-semibold transition ${activeTab === "preferences"
                ? "border-zinc-900 text-gray-900"
                : "border-transparent text-gray-500 hover:text-gray-900"
              }`}
          >
            Preferencias de video
          </button>
        </div>

        {migrationRequired && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Ejecuta <code className="font-mono">supabase/migrations/0002_user_api_keys.sql</code>{" "}
              en el SQL Editor de Supabase para habilitar el guardado por usuario.
            </span>
          </div>
        )}

        {feedback && (
          <div
            role="status"
            className={`mt-5 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${feedback.type === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
              }`}
          >
            {feedback.type === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {loading ? (
          <div className="mt-6 space-y-4 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
            <div className="h-5 w-44 animate-pulse rounded bg-gray-200" />
            <div className="h-10 w-full animate-pulse rounded-lg bg-gray-100" />
            <div className="h-5 w-36 animate-pulse rounded bg-gray-200" />
            <div className="h-10 w-full animate-pulse rounded-lg bg-gray-100" />
          </div>
        ) : activeTab === "keys" ? (
          <form
            onSubmit={handleSaveKeys}
            className="mt-6 divide-y divide-gray-200 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6"
          >
            {/* Sección 1: Gemini */}
            <section className="space-y-4 pb-6">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-gray-900">
                    Motor de IA (Gemini)
                  </h2>
                  <p className="text-xs text-gray-600">
                    Necesaria para redactar guiones, planificar escenas e imágenes.
                  </p>
                </div>
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                >
                  Obtener clave <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <details
                open={!keyStatus?.geminiApiKey.configured}
                className="rounded-xl border border-blue-100 bg-blue-50/70 p-3.5 text-xs text-blue-950"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between font-semibold">
                  <span>Guía rápida (gratis con Google AI Studio)</span>
                  <ChevronDown className="h-3.5 w-3.5 text-blue-700" />
                </summary>
                <ol className="mt-2 list-decimal space-y-1 pl-4 text-blue-900">
                  <li>
                    Abre{" "}
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold underline hover:text-blue-700"
                    >
                      Google AI Studio → API Keys
                    </a>{" "}
                    e inicia sesión con tu cuenta Google.
                  </li>
                  <li>Pulsa <strong>Create API key</strong> y copia la clave generada.</li>
                  <li>Pégala en el campo de abajo y guarda tus cambios.</li>
                </ol>
              </details>

              <SecretKeyField
                id="gemini-key"
                label="Gemini API Key"
                placeholder="AIzaSy..."
                value={geminiApiKey}
                onChange={setGeminiApiKey}
                status={keyStatus?.geminiApiKey}
                onClear={() => void handleClearSecret("clearGeminiApiKey")}
              />

              <details className="pt-1">
                <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-gray-600 hover:text-gray-900">
                  <ChevronDown className="h-3.5 w-3.5" />
                  Cambiar modelos de Gemini (opcional)
                </summary>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDetectModels()}
                    disabled={detectingModels}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-60"
                  >
                    {detectingModels ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : null}
                    {detectingModels ? "Detectando..." : "Detectar modelos disponibles"}
                  </button>
                  {availableModels.length > 0 && (
                    <span className="text-xs text-gray-500">
                      {availableModels.length} modelos para tu clave
                    </span>
                  )}
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="gemini-model"
                      className="block text-xs font-semibold text-gray-700"
                    >
                      Modelo de texto
                    </label>
                    <input
                      id="gemini-model"
                      type="text"
                      list="gemini-text-models"
                      value={geminiModel}
                      onChange={(e) => setGeminiModel(e.target.value)}
                      placeholder="gemini-3.1-flash-lite"
                      className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 font-mono text-xs text-gray-900 placeholder-gray-400 focus:border-blue-600"
                    />
                    <datalist id="gemini-text-models">
                      {(availableModels.length > 0
                        ? availableModels
                        : [
                            "gemini-3.1-flash-lite",
                            "gemini-2.5-flash",
                            "gemini-2.5-flash-lite",
                            "gemini-3.5-flash-lite",
                            "gemini-flash-lite-latest",
                            "gemini-flash-latest",
                          ]
                      ).map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label
                      htmlFor="gemini-image-model"
                      className="block text-xs font-semibold text-gray-700"
                    >
                      Modelo de imágenes
                    </label>
                    <input
                      id="gemini-image-model"
                      type="text"
                      list="gemini-image-models"
                      value={geminiImageModel}
                      onChange={(e) => setGeminiImageModel(e.target.value)}
                      placeholder="gemini-2.5-flash-image"
                      className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 font-mono text-xs text-gray-900 placeholder-gray-400 focus:border-blue-600"
                    />
                    <datalist id="gemini-image-models">
                      <option value="gemini-2.5-flash-image" />
                      <option value="imagen-3.0-generate-002" />
                    </datalist>
                  </div>
                </div>
              </details>
            </section>

            {/* Sección 2: YouTube OAuth */}
            <section className="space-y-4 py-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-gray-900">YouTube OAuth</h2>
                  <p className="text-xs text-gray-600">
                    Credenciales personales de Google Cloud Console para conectar tu canal y publicar Shorts.
                  </p>
                </div>
                {capabilities.hasActiveYoutube ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Conectado: {capabilities.youtubeChannel || "YouTube"}
                  </span>
                ) : (
                  <a
                    href="/api/oauth/youtube?returnTo=/settings"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700"
                  >
                    Conectar mi canal de YouTube
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              <details
                open={!capabilities.hasActiveYoutube && !googleClientId}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-800"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between font-semibold text-slate-900">
                  <span>Guía paso a paso para conectar tu canal de YouTube</span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                </summary>
                <ol className="mt-2 list-decimal space-y-1.5 pl-4">
                  <li>
                    <a
                      href="https://console.cloud.google.com/projectcreate"
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-blue-600 hover:underline"
                    >
                      1. Crear proyecto en Google Cloud
                    </a>{" "}
                    (o elige uno existente).
                  </li>
                  <li>
                    <a
                      href="https://console.cloud.google.com/apis/library/youtube.googleapis.com"
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-blue-600 hover:underline"
                    >
                      2. Habilitar YouTube Data API v3
                    </a>{" "}
                    en ese proyecto.
                  </li>
                  <li>
                    <a
                      href="https://console.cloud.google.com/apis/credentials/consent"
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-blue-600 hover:underline"
                    >
                      3. Configurar pantalla de consentimiento OAuth
                    </a>{" "}
                    (tipo <em>Externa</em> y agrega tu Gmail en <em>Usuarios de prueba</em>).
                  </li>
                  <li>
                    <a
                      href="https://console.cloud.google.com/apis/credentials/oauthclient"
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-blue-600 hover:underline"
                    >
                      4. Crear ID de cliente de OAuth → Aplicación web
                    </a>{" "}
                    y pega el <strong>URI de redirección</strong> que aparece abajo.
                  </li>
                  <li>
                    Copia aquí tu <strong>Client ID</strong> y <strong>Client Secret</strong>, pulsa{" "}
                    <strong>Guardar cambios</strong> abajo y luego haz clic en{" "}
                    <strong>Conectar mi canal de YouTube</strong>.
                  </li>
                </ol>
              </details>

              <div>
                <label
                  htmlFor="google-client-id"
                  className="block text-xs font-semibold text-gray-700"
                >
                  Google Client ID
                </label>
                <input
                  id="google-client-id"
                  type="text"
                  value={googleClientId}
                  onChange={(e) => setGoogleClientId(e.target.value)}
                  placeholder="1234567890-abc.apps.googleusercontent.com"
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 font-mono text-xs text-gray-900 placeholder-gray-400 focus:border-blue-600"
                />
              </div>

              <SecretKeyField
                id="google-client-secret"
                label="Google Client Secret"
                placeholder="GOCSPX-..."
                value={googleClientSecret}
                onChange={setGoogleClientSecret}
                status={keyStatus?.googleClientSecret}
                onClear={() => void handleClearSecret("clearGoogleClientSecret")}
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="google-redirect-uri"
                    className="block text-xs font-semibold text-gray-700"
                  >
                    Redirect URI (opcional)
                  </label>
                  <input
                    id="google-redirect-uri"
                    type="url"
                    value={googleRedirectUri}
                    onChange={(e) => setGoogleRedirectUri(e.target.value)}
                    placeholder={suggestedCallback}
                    className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 font-mono text-xs text-gray-900 placeholder-gray-400 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="youtube-channel-handle"
                    className="block text-xs font-semibold text-gray-700"
                  >
                    Canal (@handle o ID)
                  </label>
                  <input
                    id="youtube-channel-handle"
                    type="text"
                    value={youtubeChannelHandle}
                    onChange={(e) => setYoutubeChannelHandle(e.target.value)}
                    placeholder="@tucanal"
                    className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 font-mono text-xs text-gray-900 placeholder-gray-400 focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
                <span className="min-w-0 flex-1 break-all">
                  Callback para Google Cloud:{" "}
                  <code className="font-mono font-medium text-gray-900">{suggestedCallback}</code>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(suggestedCallback);
                    setCopiedCallback(true);
                    setTimeout(() => setCopiedCallback(false), 1800);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                >
                  {copiedCallback ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedCallback ? "Copiado" : "Copiar"}
                </button>
              </div>
            </section>

            {/* Sección 3: Proveedores opcionales */}
            <section className="py-6">
              <details>
                <summary className="flex cursor-pointer list-none items-center justify-between">
                  <div>
                    <h2 className="font-display text-base font-bold text-gray-900">
                      Proveedores opcionales de voz y video
                    </h2>
                    <p className="text-xs text-gray-600">
                      Edge-TTS e imágenes IA ya están incluidos gratis. Configura esto solo si usas
                      OpenAI, ElevenLabs, Pexels o Pixabay.
                    </p>
                  </div>
                  <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
                </summary>

                <div className="mt-5 space-y-4">
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-blue-600">
                    <span className="text-gray-500">Enlaces oficiales:</span>
                    <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer" className="hover:underline">
                      OpenAI API Keys ↗
                    </a>
                    <a href="https://elevenlabs.io/app/settings/api-keys" target="_blank" rel="noreferrer" className="hover:underline">
                      ElevenLabs Keys ↗
                    </a>
                    <a href="https://www.pexels.com/api/" target="_blank" rel="noreferrer" className="hover:underline">
                      Pexels API ↗
                    </a>
                    <a href="https://pixabay.com/api/docs/" target="_blank" rel="noreferrer" className="hover:underline">
                      Pixabay API ↗
                    </a>
                  </div>
                  <SecretKeyField
                    id="openai-key"
                    label="OpenAI API Key"
                    placeholder="sk-..."
                    value={openaiApiKey}
                    onChange={setOpenaiApiKey}
                    status={keyStatus?.openaiApiKey}
                    onClear={() => void handleClearSecret("clearOpenaiApiKey")}
                  />
                  <SecretKeyField
                    id="elevenlabs-key"
                    label="ElevenLabs API Key"
                    placeholder="sk_..."
                    value={elevenlabsApiKey}
                    onChange={setElevenlabsApiKey}
                    status={keyStatus?.elevenlabsApiKey}
                    onClear={() => void handleClearSecret("clearElevenlabsApiKey")}
                  />
                  <SecretKeyField
                    id="pexels-key"
                    label="Pexels API Key"
                    placeholder="Clave de Pexels"
                    value={pexelsApiKey}
                    onChange={setPexelsApiKey}
                    status={keyStatus?.pexelsApiKey}
                    onClear={() => void handleClearSecret("clearPexelsApiKey")}
                  />
                  <SecretKeyField
                    id="pixabay-key"
                    label="Pixabay API Key"
                    placeholder="Clave de Pixabay"
                    value={pixabayApiKey}
                    onChange={setPixabayApiKey}
                    status={keyStatus?.pixabayApiKey}
                    onClear={() => void handleClearSecret("clearPixabayApiKey")}
                  />
                </div>
              </details>
            </section>

            <div className="flex justify-end pt-5">
              <button
                type="submit"
                disabled={savingKeys || migrationRequired}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50 sm:w-auto"
              >
                {savingKeys ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Guardar cambios
              </button>
            </div>
          </form>
        ) : (
          <VideoPreferencesPanel
            prefs={prefs}
            capabilities={capabilities}
            saving={savingPrefs}
            migrationNotice={prefsMigrationRequired}
            onChange={setPrefs}
            onSave={handleSavePreferences}
            onReset={() => {
              setPrefs(DEFAULT_PREFS);
              setFeedback({
                type: "ok",
                text: "Valores restablecidos. Pulsa Guardar preferencias para aplicarlos.",
              });
            }}
            onGoToKeysTab={() => setActiveTab("keys")}
          />
        )}
      </main>
    </div>
  );
}

function SecretKeyField({
  id,
  label,
  placeholder,
  value,
  onChange,
  status,
  onClear,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (next: string) => void;
  status?: SecretStatus;
  onClear: () => void;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-semibold text-gray-700">
          {label}
        </label>
        <div className="flex items-center gap-2.5 text-xs">
          {status?.configured ? (
            <>
              <span className="font-mono text-[11px] font-medium text-emerald-700">
                Guardada ({status.hint})
              </span>
              <button
                type="button"
                onClick={onClear}
                className="text-[11px] font-medium text-gray-500 hover:text-rose-600"
              >
                Quitar
              </button>
            </>
          ) : status?.needsReentry ? (
            <span className="text-[11px] font-medium text-amber-700">
              Cifrada con otra clave — re-ingresa y guarda
            </span>
          ) : status?.serverFallback ? (
            <span className="text-[11px] text-gray-500">Usa respaldo del servidor</span>
          ) : (
            <span className="text-[11px] font-medium text-gray-500">Sin configurar</span>
          )}
        </div>
      </div>

      <div className="relative mt-1">
        <input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={
            status?.configured
              ? "Mantener actual o pegar una nueva"
              : status?.needsReentry
                ? "Pega de nuevo la clave para re-cifrarla aquí"
                : placeholder
          }
          className="w-full rounded-lg border border-gray-300 bg-white py-2 pl-3 pr-9 font-mono text-xs text-gray-900 placeholder-gray-400 focus:border-blue-600"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Ocultar clave" : "Mostrar clave"}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-700"
        >
          {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}
