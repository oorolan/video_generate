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
import { Navbar } from "@/components/Navbar";
import { VoiceSelector } from "@/components/VoiceSelector";

interface SecretStatus {
  configured: boolean;
  hint: string | null;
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

interface UserPreferencesState {
  default_template: "animated_story" | "narrative_scenes" | "gameplay_pixelated";
  default_language: string;
  default_tone: string;
  default_niche: string;
  default_tts_provider: "edge_tts" | "openai" | "elevenlabs";
  default_voice_id: string;
  default_publish_mode: "review_first" | "auto_publish";
  dry_run_publish: boolean;
}

const DEFAULT_PREFS: UserPreferencesState = {
  default_template: "animated_story",
  default_language: "es",
  default_tone: "dinamico y directo",
  default_niche: "curiosidades y tecnologia",
  default_tts_provider: "edge_tts",
  default_voice_id: "es-MX-DaliaNeural",
  default_publish_mode: "review_first",
  dry_run_publish: true,
};

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<"keys" | "preferences">("keys");
  const [loading, setLoading] = useState(true);
  const [savingKeys, setSavingKeys] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [originUrl, setOriginUrl] = useState("http://localhost:3000");
  const [copiedCallback, setCopiedCallback] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [keyStatus, setKeyStatus] = useState<ApiKeysResponse["secrets"] | null>(null);

  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [openaiApiKey, setOpenaiApiKey] = useState("");
  const [elevenlabsApiKey, setElevenlabsApiKey] = useState("");
  const [pexelsApiKey, setPexelsApiKey] = useState("");
  const [pixabayApiKey, setPixabayApiKey] = useState("");
  const [googleClientSecret, setGoogleClientSecret] = useState("");

  const [geminiModel, setGeminiModel] = useState("");
  const [geminiImageModel, setGeminiImageModel] = useState("");
  const [googleClientId, setGoogleClientId] = useState("");
  const [googleRedirectUri, setGoogleRedirectUri] = useState("");
  const [youtubeChannelHandle, setYoutubeChannelHandle] = useState("");

  const [prefs, setPrefs] = useState<UserPreferencesState>(DEFAULT_PREFS);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [keysRes, prefsRes] = await Promise.all([
        fetch("/api/settings/api-keys"),
        fetch("/api/preferences"),
      ]);

      if (keysRes.ok) {
        const data = (await keysRes.json()) as ApiKeysResponse;
        setMigrationRequired(Boolean(data.migrationRequired));
        setKeyStatus(data.secrets);
        setGeminiModel(data.ids.geminiModel || "");
        setGeminiImageModel(data.ids.geminiImageModel || "");
        setGoogleClientId(data.ids.googleClientId || "");
        setGoogleRedirectUri(data.ids.googleRedirectUri || "");
        setYoutubeChannelHandle(data.ids.youtubeChannelHandle || "");
      }

      if (prefsRes.ok) {
        const pJson = (await prefsRes.json()) as {
          preferences?: Partial<UserPreferencesState> | null;
        };
        if (pJson.preferences) {
          setPrefs((prev) => ({ ...prev, ...pJson.preferences }));
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setOriginUrl(window.location.origin);
    const params = new URLSearchParams(window.location.search);
    const err = params.get("error");
    if (err) {
      setFeedback({ type: "err", text: err });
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
      setFeedback({ type: "ok", text: "Clave eliminada de tu cuenta." });
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setSavingKeys(false);
    }
  }

  async function handleSavePreferences(e: React.FormEvent) {
    e.preventDefault();
    setSavingPrefs(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(prefs),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "No se pudieron guardar las preferencias");
      setFeedback({ type: "ok", text: "Preferencias guardadas." });
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setSavingPrefs(false);
    }
  }

  const suggestedCallback = `${originUrl}/api/oauth/youtube/callback`;

  return (
    <div className="min-h-screen pb-16">
      <Navbar />
      <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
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
          className="flex gap-6 border-b border-gray-200"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "keys"}
            onClick={() => setActiveTab("keys")}
            className={`border-b-2 pb-2.5 text-sm font-semibold transition ${
              activeTab === "keys"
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
            className={`border-b-2 pb-2.5 text-sm font-semibold transition ${
              activeTab === "preferences"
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
            className={`mt-5 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              feedback.type === "ok"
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
          <div className="mt-6 h-48 animate-pulse rounded-2xl bg-white shadow-sm" />
        ) : activeTab === "keys" ? (
          <form
            onSubmit={handleSaveKeys}
            className="mt-6 divide-y divide-gray-200 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm"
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
                      <option value="gemini-3.1-flash-lite" />
                      <option value="gemini-3.5-flash-lite" />
                      <option value="gemini-3.5-flash" />
                      <option value="gemini-2.5-flash" />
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
              <div>
                <h2 className="font-display text-base font-bold text-gray-900">YouTube OAuth</h2>
                <p className="text-xs text-gray-600">
                  Credenciales de Google Cloud Console para conectar tu canal y publicar Shorts.
                </p>
              </div>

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
                <span className="truncate">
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
                className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50"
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
          <form
            onSubmit={handleSavePreferences}
            className="mt-6 space-y-5 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="pref-template"
                  className="block text-xs font-semibold text-gray-700"
                >
                  Plantilla visual
                </label>
                <select
                  id="pref-template"
                  value={prefs.default_template}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      default_template: e.target.value as UserPreferencesState["default_template"],
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600"
                >
                  <option value="animated_story">Historia animada</option>
                  <option value="narrative_scenes">Escenas narrativas</option>
                  <option value="gameplay_pixelated">Gameplay retro</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="pref-language"
                  className="block text-xs font-semibold text-gray-700"
                >
                  Idioma
                </label>
                <select
                  id="pref-language"
                  value={prefs.default_language}
                  onChange={(e) => setPrefs((p) => ({ ...p, default_language: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600"
                >
                  <option value="es">Español</option>
                  <option value="en">Inglés</option>
                  <option value="pt">Portugués</option>
                </select>
              </div>

              <div>
                <label htmlFor="pref-tone" className="block text-xs font-semibold text-gray-700">
                  Tono narrativo
                </label>
                <input
                  id="pref-tone"
                  type="text"
                  value={prefs.default_tone}
                  onChange={(e) => setPrefs((p) => ({ ...p, default_tone: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="pref-publish"
                  className="block text-xs font-semibold text-gray-700"
                >
                  Al finalizar el video
                </label>
                <select
                  id="pref-publish"
                  value={prefs.default_publish_mode}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      default_publish_mode: e.target.value as "review_first" | "auto_publish",
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600"
                >
                  <option value="review_first">Revisar antes de publicar</option>
                  <option value="auto_publish">Publicar al terminar</option>
                </select>
              </div>
            </div>

            <div className="border-t border-gray-200 pt-5">
              <VoiceSelector
                value={prefs.default_voice_id}
                onChange={(voiceId) => setPrefs((p) => ({ ...p, default_voice_id: voiceId }))}
                ttsProvider={prefs.default_tts_provider}
                onProviderChange={(provider) =>
                  setPrefs((p) => ({ ...p, default_tts_provider: provider }))
                }
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 border-t border-gray-200 pt-4 text-xs font-medium text-gray-700">
              <input
                type="checkbox"
                checked={prefs.dry_run_publish}
                onChange={(e) => setPrefs((p) => ({ ...p, dry_run_publish: e.target.checked }))}
                className="accent-zinc-900"
              />
              Activar modo simulación (Dry-Run) por defecto
            </label>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingPrefs}
                className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50"
              >
                {savingPrefs ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Guardar preferencias
              </button>
            </div>
          </form>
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
          ) : status?.serverFallback ? (
            <span className="text-[11px] text-gray-500">Usa respaldo del servidor</span>
          ) : (
            <span className="text-[11px] text-gray-400">Sin configurar</span>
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
          placeholder={status?.configured ? "Mantener actual o pegar una nueva" : placeholder}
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
