"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Film,
  KeyRound,
  Loader2,
  Mic,
  Save,
  ShieldCheck,
  Sliders,
  Trash2,
  Youtube,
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
  updatedAt: string | null;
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
  const [serverHasGoogleId, setServerHasGoogleId] = useState(false);

  // Secret input drafts (blank means keep current saved encrypted secret)
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [openaiApiKey, setOpenaiApiKey] = useState("");
  const [elevenlabsApiKey, setElevenlabsApiKey] = useState("");
  const [pexelsApiKey, setPexelsApiKey] = useState("");
  const [pixabayApiKey, setPixabayApiKey] = useState("");
  const [googleClientSecret, setGoogleClientSecret] = useState("");

  // Non-secret IDs & model choices
  const [geminiModel, setGeminiModel] = useState("");
  const [geminiImageModel, setGeminiImageModel] = useState("");
  const [googleClientId, setGoogleClientId] = useState("");
  const [googleRedirectUri, setGoogleRedirectUri] = useState("");
  const [youtubeChannelHandle, setYoutubeChannelHandle] = useState("");

  // Preferences state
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
        setServerHasGoogleId(Boolean(data.ids.serverHasGoogleClientId));
      }

      if (prefsRes.ok) {
        const pJson = (await prefsRes.json()) as {
          preferences?: Partial<UserPreferencesState> | null;
        };
        if (pJson.preferences) {
          setPrefs((prev) => ({
            ...prev,
            ...pJson.preferences,
          }));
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
      setFeedback({
        type: "ok",
        text: "Credenciales cifradas y guardadas en tu cuenta correctamente.",
      });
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
      setFeedback({ type: "ok", text: "Clave eliminada de tu perfil." });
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
      setFeedback({ type: "ok", text: "Preferencias predeterminadas del estudio guardadas." });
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
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-800/80 pb-6 sm:flex-row sm:items-end">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white">
              Configuración y API Keys
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Cada usuario gestiona sus propias claves API, IDs de YouTube OAuth y preferencias de
              producción.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Cifrado AES-256-GCM por usuario
          </span>
        </div>

        {migrationRequired && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-3 rounded-2xl border border-amber-400/50 bg-amber-400/10 p-4 text-xs text-amber-100"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <div>
              <p className="font-semibold text-amber-200">
                Falta crear la tabla `user_api_keys` en Supabase
              </p>
              <p className="mt-1 text-amber-100/90">
                Abre el SQL Editor de tu proyecto Supabase y ejecuta el contenido de{" "}
                <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono">
                  supabase/migrations/0002_user_api_keys.sql
                </code>{" "}
                (y{" "}
                <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono">
                  0001_init.sql
                </code>{" "}
                si es un proyecto nuevo).
              </p>
            </div>
          </div>
        )}

        {feedback && (
          <div
            role="status"
            className={`mt-5 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs ${
              feedback.type === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/40 bg-rose-500/10 text-rose-200"
            }`}
          >
            {feedback.type === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Selector de pestañas */}
        <div
          role="tablist"
          aria-label="Secciones de configuración"
          className="mt-6 inline-flex rounded-xl border border-slate-800 bg-vf-panel p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "keys"}
            onClick={() => setActiveTab("keys")}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              activeTab === "keys"
                ? "bg-vf-tally text-slate-950"
                : "text-slate-300 hover:text-white"
            }`}
          >
            <KeyRound className="h-4 w-4" />
            Claves API e IDs
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "preferences"}
            onClick={() => setActiveTab("preferences")}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              activeTab === "preferences"
                ? "bg-vf-tally text-slate-950"
                : "text-slate-300 hover:text-white"
            }`}
          >
            <Sliders className="h-4 w-4" />
            Preferencias de Studio
          </button>
        </div>

        {loading ? (
          <div className="mt-6 h-64 animate-pulse rounded-2xl border border-slate-800 bg-vf-panel" />
        ) : activeTab === "keys" ? (
          <form onSubmit={handleSaveKeys} className="mt-6 space-y-6">
            {/* Bloque 1: Gemini AI */}
            <section className="rounded-2xl border border-slate-800/80 bg-vf-panel p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                <div className="flex items-center gap-2">
                  <Bot className="h-4 w-4 text-amber-400" />
                  <h2 className="font-display text-base font-bold text-white">
                    Gemini API (Guion, Escenas e Imágenes)
                  </h2>
                </div>
                <span className="text-xs text-slate-400">Requerida para crear videos</span>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="md:col-span-2">
                  <SecretKeyField
                    id="gemini-key"
                    label="Gemini API Key"
                    placeholder="AIzaSy..."
                    value={geminiApiKey}
                    onChange={setGeminiApiKey}
                    status={keyStatus?.geminiApiKey}
                    onClear={() => void handleClearSecret("clearGeminiApiKey")}
                    helper="Se usa para analizar tu prompt, escribir guiones, planificar escenas y generar arte."
                  />
                </div>

                <div>
                  <label htmlFor="gemini-model" className="block text-xs font-medium text-slate-300">
                    Modelo de texto / guion
                  </label>
                  <input
                    id="gemini-model"
                    type="text"
                    list="gemini-text-models"
                    value={geminiModel}
                    onChange={(e) => setGeminiModel(e.target.value)}
                    placeholder="gemini-3.1-flash-lite"
                    className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-vf-inset px-3.5 py-2.5 font-mono text-xs text-white placeholder-slate-500 focus:border-amber-400"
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
                    className="block text-xs font-medium text-slate-300"
                  >
                    Modelo de generación de imagen
                  </label>
                  <input
                    id="gemini-image-model"
                    type="text"
                    list="gemini-image-models"
                    value={geminiImageModel}
                    onChange={(e) => setGeminiImageModel(e.target.value)}
                    placeholder="gemini-2.5-flash-image"
                    className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-vf-inset px-3.5 py-2.5 font-mono text-xs text-white placeholder-slate-500 focus:border-amber-400"
                  />
                  <datalist id="gemini-image-models">
                    <option value="gemini-2.5-flash-image" />
                    <option value="imagen-3.0-generate-002" />
                  </datalist>
                </div>
              </div>
            </section>

            {/* Bloque 2: Voz y Media Stock */}
            <section className="rounded-2xl border border-slate-800/80 bg-vf-panel p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                <div className="flex items-center gap-2">
                  <Mic className="h-4 w-4 text-sky-400" />
                  <h2 className="font-display text-base font-bold text-white">
                    Voz Premium y Stock Visual (Opcional)
                  </h2>
                </div>
                <span className="text-xs text-slate-400">
                  Edge-TTS y Pollinations/Openverse ya funcionan gratis sin clave
                </span>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <SecretKeyField
                  id="openai-key"
                  label="OpenAI API Key (TTS)"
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
                  label="Pexels API Key (clips e imágenes)"
                  placeholder="Pega tu clave de Pexels"
                  value={pexelsApiKey}
                  onChange={setPexelsApiKey}
                  status={keyStatus?.pexelsApiKey}
                  onClear={() => void handleClearSecret("clearPexelsApiKey")}
                />

                <SecretKeyField
                  id="pixabay-key"
                  label="Pixabay API Key (clips e imágenes)"
                  placeholder="Pega tu clave de Pixabay"
                  value={pixabayApiKey}
                  onChange={setPixabayApiKey}
                  status={keyStatus?.pixabayApiKey}
                  onClear={() => void handleClearSecret("clearPixabayApiKey")}
                />
              </div>
            </section>

            {/* Bloque 3: YouTube / Google OAuth IDs */}
            <section className="rounded-2xl border border-slate-800/80 bg-vf-panel p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                <div className="flex items-center gap-2">
                  <Youtube className="h-4 w-4 text-red-500" />
                  <h2 className="font-display text-base font-bold text-white">
                    Credenciales Google / YouTube OAuth
                  </h2>
                </div>
                <span className="text-xs text-slate-400">
                  {serverHasGoogleId
                    ? "Servidor con OAuth por defecto (puedes usar tus propios IDs)"
                    : "Ingresa tus IDs de Google Cloud Console"}
                </span>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div>
                  <label
                    htmlFor="google-client-id"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Google Client ID
                  </label>
                  <input
                    id="google-client-id"
                    type="text"
                    value={googleClientId}
                    onChange={(e) => setGoogleClientId(e.target.value)}
                    placeholder="1234567890-abc.apps.googleusercontent.com"
                    className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-vf-inset px-3.5 py-2.5 font-mono text-xs text-white placeholder-slate-500 focus:border-amber-400"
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

                <div>
                  <label
                    htmlFor="google-redirect-uri"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Google Redirect URI (opcional)
                  </label>
                  <input
                    id="google-redirect-uri"
                    type="url"
                    value={googleRedirectUri}
                    onChange={(e) => setGoogleRedirectUri(e.target.value)}
                    placeholder={suggestedCallback}
                    className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-vf-inset px-3.5 py-2.5 font-mono text-xs text-white placeholder-slate-500 focus:border-amber-400"
                  />
                </div>

                <div>
                  <label
                    htmlFor="youtube-channel-handle"
                    className="block text-xs font-medium text-slate-300"
                  >
                    ID o @handle de tu canal YouTube (referencia)
                  </label>
                  <input
                    id="youtube-channel-handle"
                    type="text"
                    value={youtubeChannelHandle}
                    onChange={(e) => setYoutubeChannelHandle(e.target.value)}
                    placeholder="@tucanal o UC..."
                    className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-vf-inset px-3.5 py-2.5 font-mono text-xs text-white placeholder-slate-500 focus:border-amber-400"
                  />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-vf-inset px-3.5 py-2.5 text-xs">
                <span className="truncate text-slate-300">
                  URI de redirección autorizada:{" "}
                  <code className="font-mono text-amber-300">{suggestedCallback}</code>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(suggestedCallback);
                    setCopiedCallback(true);
                    setTimeout(() => setCopiedCallback(false), 1800);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-vf-panel px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-amber-400/50"
                >
                  {copiedCallback ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  {copiedCallback ? "Copiada" : "Copiar URI"}
                </button>
              </div>
            </section>

            <div className="flex items-center justify-end gap-3">
              <button
                type="submit"
                disabled={savingKeys || migrationRequired}
                className="inline-flex items-center gap-2 rounded-xl bg-vf-tally px-6 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-300 disabled:opacity-50"
              >
                {savingKeys ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Guardar API Keys e IDs
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleSavePreferences} className="mt-6 space-y-6">
            <section className="rounded-2xl border border-slate-800/80 bg-vf-panel p-6">
              <div className="flex items-center gap-2 border-b border-slate-800/80 pb-3">
                <Film className="h-4 w-4 text-amber-400" />
                <h2 className="font-display text-base font-bold text-white">
                  Valores por defecto del estudio
                </h2>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div>
                  <label htmlFor="pref-template" className="block text-xs font-medium text-slate-300">
                    Plantilla visual predeterminada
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
                    className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-vf-inset px-3.5 py-2.5 text-sm text-white focus:border-amber-400"
                  >
                    <option value="animated_story">Historia animada (personajes SVG)</option>
                    <option value="narrative_scenes">Escenas narrativas (documental/stock)</option>
                    <option value="gameplay_pixelated">Gameplay retro pixelado</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="pref-language" className="block text-xs font-medium text-slate-300">
                    Idioma principal
                  </label>
                  <select
                    id="pref-language"
                    value={prefs.default_language}
                    onChange={(e) =>
                      setPrefs((p) => ({ ...p, default_language: e.target.value }))
                    }
                    className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-vf-inset px-3.5 py-2.5 text-sm text-white focus:border-amber-400"
                  >
                    <option value="es">Español</option>
                    <option value="en">Inglés</option>
                    <option value="pt">Portugués</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="pref-tone" className="block text-xs font-medium text-slate-300">
                    Tono de narración
                  </label>
                  <input
                    id="pref-tone"
                    type="text"
                    value={prefs.default_tone}
                    onChange={(e) => setPrefs((p) => ({ ...p, default_tone: e.target.value }))}
                    className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-vf-inset px-3.5 py-2.5 text-sm text-white focus:border-amber-400"
                  />
                </div>

                <div>
                  <label htmlFor="pref-publish" className="block text-xs font-medium text-slate-300">
                    Modo de publicación por defecto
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
                    className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-vf-inset px-3.5 py-2.5 text-sm text-white focus:border-amber-400"
                  >
                    <option value="review_first">Revisar antes de publicar</option>
                    <option value="auto_publish">Publicar al terminar</option>
                  </select>
                </div>
              </div>

              <div className="mt-5">
                <VoiceSelector
                  value={prefs.default_voice_id}
                  onChange={(voiceId) => setPrefs((p) => ({ ...p, default_voice_id: voiceId }))}
                  ttsProvider={prefs.default_tts_provider}
                  onProviderChange={(provider) =>
                    setPrefs((p) => ({ ...p, default_tts_provider: provider }))
                  }
                />
              </div>

              <label className="mt-4 flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-vf-inset px-4 py-3 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={prefs.dry_run_publish}
                  onChange={(e) =>
                    setPrefs((p) => ({ ...p, dry_run_publish: e.target.checked }))
                  }
                  className="accent-amber-400"
                />
                Activar modo simulación (Dry-Run) por defecto en nuevos videos
              </label>
            </section>

            <div className="flex items-center justify-end">
              <button
                type="submit"
                disabled={savingPrefs}
                className="inline-flex items-center gap-2 rounded-xl bg-vf-tally px-6 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-300 disabled:opacity-50"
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
  helper,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (next: string) => void;
  status?: SecretStatus;
  onClear: () => void;
  helper?: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-medium text-slate-300">
          {label}
        </label>
        <div className="flex items-center gap-2 text-[11px]">
          {status?.configured ? (
            <>
              <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-emerald-300">
                Guardada ({status.hint})
              </span>
              <button
                type="button"
                onClick={onClear}
                aria-label={`Eliminar ${label}`}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-rose-300 hover:bg-rose-500/15"
              >
                <Trash2 className="h-3 w-3" />
                Quitar
              </button>
            </>
          ) : status?.serverFallback ? (
            <span className="rounded-full border border-slate-700 bg-vf-inset px-2 py-0.5 text-slate-400">
              Usa clave global del servidor
            </span>
          ) : (
            <span className="text-slate-500">Sin configurar</span>
          )}
        </div>
      </div>

      <div className="relative mt-1.5">
        <input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={
            status?.configured
              ? "Deja vacío para mantener la clave actual o escribe una nueva"
              : placeholder
          }
          className="w-full rounded-xl border border-slate-700/80 bg-vf-inset py-2.5 pl-3.5 pr-10 font-mono text-xs text-white placeholder-slate-500 focus:border-amber-400"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Ocultar clave" : "Mostrar clave"}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-white"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {helper && <p className="mt-1 text-[11px] text-slate-400">{helper}</p>}
    </div>
  );
}
