"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Captions,
  ChevronDown,
  Clock,
  Film,
  Info,
  Loader2,
  Mic,
  Music,
  Palette,
  Play,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Square,
  UploadCloud,
  Volume2,
} from "lucide-react";
import {
  StudioPreferencesSchema,
  SubtitleStyleSchema,
  getVoicesForProvider,
  resolveDimensionsFromFormat,
  type EditingPace,
  type PrimaryToneId,
  type PublishMode,
  type SecondaryToneTrait,
  type StudioPreferences,
  type SubtitleStyle,
  type TtsProvider,
  type VideoAspectRatio,
  type VideoResolution,
  type VisualPresetId,
} from "@video-gen/shared";

export interface PreferencesPayloadState {
  default_template: "animated_story" | "narrative_scenes" | "gameplay_pixelated";
  default_language: string;
  default_tone: string;
  default_niche: string;
  default_tts_provider: TtsProvider;
  default_voice_id: string;
  default_subtitle_style: SubtitleStyle;
  default_pixel_intensity: number;
  default_platforms: ["youtube"];
  default_publish_mode: PublishMode;
  dry_run_publish: boolean;
  studio_settings: StudioPreferences;
}

export interface CapabilitiesInfo {
  hasActiveYoutube: boolean;
  youtubeChannel: string | null;
  hasOpenAiKey: boolean;
  hasElevenLabsKey: boolean;
  hasGeminiKey: boolean;
  hasStockKeys: boolean;
}

interface Props {
  prefs: PreferencesPayloadState;
  capabilities: CapabilitiesInfo;
  saving: boolean;
  migrationNotice?: boolean;
  onChange: (next: PreferencesPayloadState) => void;
  onSave: () => Promise<void>;
  onReset: () => void;
  onGoToKeysTab: () => void;
}

interface VisualOptionMeta {
  id: VisualPresetId;
  title: string;
  engineBadge: string;
  description: string;
  accent: string;
  bg: string;
}

const VISUAL_PRESETS: VisualOptionMeta[] = [
  {
    id: "2d_flat",
    title: "Animación 2D Editorial",
    engineBadge: "Motion SVG",
    description: "Ilustraciones vectoriales limpias con transiciones suaves.",
    accent: "#2563EB",
    bg: "#EFF6FF",
  },
  {
    id: "2d_characters",
    title: "Personajes 2D Actuando",
    engineBadge: "Motion SVG",
    description: "Actores vectoriales expresivos para historias y diálogos narrados.",
    accent: "#7C3AED",
    bg: "#F5F3FF",
  },
  {
    id: "isometric_3d",
    title: "Isométrico Tech",
    engineBadge: "SVG Perspectiva",
    description: "Redes, servidores y arquitectura en perspectiva isométrica.",
    accent: "#0284C7",
    bg: "#F0F9FF",
  },
  {
    id: "whiteboard",
    title: "Pizarra Explicativa",
    engineBadge: "Whiteboard SVG",
    description: "Trazos sobre papel claro ideal para tutoriales y educación.",
    accent: "#D97706",
    bg: "#FFFBEB",
  },
  {
    id: "infographics",
    title: "Infografías y Datos",
    engineBadge: "Gráficas SVG",
    description: "Barras animadas, métricas y comparativas visuales.",
    accent: "#059669",
    bg: "#ECFDF5",
  },
  {
    id: "line_art",
    title: "Line-Art Cinematográfico",
    engineBadge: "Trazos Luz SVG",
    description: "Líneas luminosas minimalistas sobre fondo oscuro.",
    accent: "#EAB308",
    bg: "#18181B",
  },
  {
    id: "documentary_realistic",
    title: "Documental Realista",
    engineBadge: "Imagen IA / Stock",
    description: "Fotografía generada por IA y clips reales (Pexels/Pixabay).",
    accent: "#0F766E",
    bg: "#F0FDFA",
  },
  {
    id: "pixel_gameplay",
    title: "Pixel Art Retro",
    engineBadge: "Shader FFmpeg",
    description: "Fondo pixelado estilo arcade con filtro CRT opcional.",
    accent: "#DB2777",
    bg: "#FDF2F8",
  },
  {
    id: "custom",
    title: "Estilo Personalizado",
    engineBadge: "Prompt Visual",
    description: "Define tu propia dirección artística para guion e imágenes.",
    accent: "#3F3F46",
    bg: "#F4F4F5",
  },
];

const PRIMARY_TONES: Array<{ id: PrimaryToneId; label: string; hint: string }> = [
  { id: "cinematografico", label: "Cinematográfico", hint: "Evocador y visual" },
  { id: "misterioso", label: "Misterioso", hint: "Intriga desde el segundo 1" },
  { id: "educativo", label: "Educativo", hint: "Didáctico y claro" },
  { id: "documental", label: "Documental", hint: "Rigor narrativo" },
  { id: "emocional", label: "Emocional", hint: "Conexión humana" },
  { id: "epico", label: "Épico", hint: "Gran escala y clímax" },
  { id: "divertido", label: "Divertido", hint: "Ágil y ameno" },
  { id: "conversacional", label: "Conversacional", hint: "Cercano y natural" },
  { id: "suspenso", label: "Suspenso", hint: "Tensión sostenida" },
  { id: "periodistico", label: "Periodístico", hint: "Datos al grano" },
];

const SECONDARY_TRAITS: Array<{ id: SecondaryToneTrait; label: string }> = [
  { id: "directo", label: "Directo" },
  { id: "poetico", label: "Poético" },
  { id: "con_humor", label: "Toque de humor" },
  { id: "ritmo_rapido", label: "Ritmo rápido" },
  { id: "reflexivo", label: "Reflexivo" },
  { id: "provocador", label: "Provocador" },
];

const FONT_OPTIONS = [
  { label: "Inter (Moderna)", value: "Inter, system-ui, sans-serif" },
  { label: "Montserrat (Impacto)", value: "Montserrat, Inter, sans-serif" },
  { label: "Georgia (Editorial)", value: "Georgia, serif" },
  { label: "Monospace (Tech)", value: "ui-monospace, SFMono-Regular, monospace" },
];

function PresetThumbnail({ preset }: { preset: VisualOptionMeta }) {
  const isDark = preset.id === "line_art" || preset.id === "pixel_gameplay";
  return (
    <div
      className="relative flex h-14 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-black/10"
      style={{ backgroundColor: preset.bg }}
      aria-hidden="true"
    >
      {preset.id === "2d_flat" && (
        <svg viewBox="0 0 44 56" className="h-full w-full">
          <circle cx="28" cy="18" r="10" fill={preset.accent} opacity="0.22" />
          <rect x="8" y="28" width="28" height="16" rx="4" fill={preset.accent} />
          <circle cx="15" cy="18" r="5" fill="#F59E0B" />
        </svg>
      )}
      {preset.id === "2d_characters" && (
        <svg viewBox="0 0 44 56" className="h-full w-full">
          <circle cx="22" cy="18" r="6" fill={preset.accent} />
          <path d="M12 42c0-7 4.5-11 10-11s10 4 10 11" fill={preset.accent} opacity="0.85" />
          <circle cx="33" cy="13" r="3" fill="#F59E0B" />
        </svg>
      )}
      {preset.id === "isometric_3d" && (
        <svg viewBox="0 0 44 56" className="h-full w-full">
          <polygon points="22,12 36,20 22,28 8,20" fill="#38BDF8" />
          <polygon points="8,20 22,28 22,44 8,36" fill="#0284C7" />
          <polygon points="36,20 22,28 22,44 36,36" fill="#0369A1" />
        </svg>
      )}
      {preset.id === "whiteboard" && (
        <svg viewBox="0 0 44 56" className="h-full w-full">
          <rect x="6" y="10" width="32" height="36" rx="3" fill="#FFFFFF" stroke="#D97706" strokeWidth="1.5" />
          <path d="M12 22h18M12 29h14M12 36h20" stroke="#1F2937" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )}
      {preset.id === "infographics" && (
        <svg viewBox="0 0 44 56" className="h-full w-full">
          <rect x="8" y="30" width="6" height="16" rx="1.5" fill="#10B981" opacity="0.45" />
          <rect x="19" y="21" width="6" height="25" rx="1.5" fill="#10B981" opacity="0.75" />
          <rect x="30" y="12" width="6" height="34" rx="1.5" fill="#059669" />
        </svg>
      )}
      {preset.id === "line_art" && (
        <svg viewBox="0 0 44 56" className="h-full w-full">
          <circle cx="22" cy="24" r="10" fill="none" stroke="#FACC15" strokeWidth="1.75" />
          <path d="M12 42 Q22 30 32 42" fill="none" stroke="#FDE047" strokeWidth="1.75" />
        </svg>
      )}
      {preset.id === "documentary_realistic" && (
        <svg viewBox="0 0 44 56" className="h-full w-full">
          <rect x="4" y="8" width="36" height="40" rx="4" fill="#134E4A" />
          <path d="M4 38 L16 25 L26 34 L34 27 L40 35 L40 48 L4 48 Z" fill="#2DD4BF" opacity="0.65" />
          <circle cx="30" cy="18" r="4" fill="#FDE68A" />
        </svg>
      )}
      {preset.id === "pixel_gameplay" && (
        <svg viewBox="0 0 44 56" className="h-full w-full" shapeRendering="crispEdges">
          <rect width="44" height="56" fill="#1E1B4B" />
          <rect x="8" y="14" width="8" height="8" fill="#EC4899" />
          <rect x="16" y="22" width="8" height="8" fill="#8B5CF6" />
          <rect x="24" y="14" width="8" height="8" fill="#22D3EE" />
          <rect x="12" y="34" width="20" height="6" fill="#F43F5E" />
        </svg>
      )}
      {preset.id === "custom" && (
        <Sparkles className={`h-5 w-5 ${isDark ? "text-white" : "text-zinc-600"}`} />
      )}
    </div>
  );
}

function SectionCard({
  icon,
  title,
  subtitle,
  badge,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  badge?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2 border-b border-gray-100 pb-3.5">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700">
            {icon}
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-gray-900">{title}</h2>
            <p className="text-xs text-gray-600">{subtitle}</p>
          </div>
        </div>
        {badge && (
          <span className="shrink-0 rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium text-zinc-700">
            {badge}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

export function VideoPreferencesPanel({
  prefs,
  capabilities,
  saving,
  migrationNotice,
  onChange,
  onSave,
  onReset,
  onGoToKeysTab,
}: Props) {
  const studio = useMemo(
    () => StudioPreferencesSchema.parse(prefs.studio_settings ?? {}),
    [prefs.studio_settings],
  );
  const sub = useMemo(
    () => SubtitleStyleSchema.parse(prefs.default_subtitle_style ?? {}),
    [prefs.default_subtitle_style],
  );

  const [voiceLangFilter, setVoiceLangFilter] = useState<"all" | "es" | "en">("all");
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(null);
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const updateStudio = (patch: Partial<StudioPreferences>) => {
    const nextStudio = StudioPreferencesSchema.parse({ ...studio, ...patch });
    onChange({
      ...prefs,
      studio_settings: nextStudio,
    });
  };

  const updateSubtitle = (patch: Partial<SubtitleStyle>) => {
    const nextSub = SubtitleStyleSchema.parse({ ...sub, ...patch });
    onChange({
      ...prefs,
      default_subtitle_style: nextSub,
    });
  };

  const voices = useMemo(() => {
    const list = getVoicesForProvider(prefs.default_tts_provider);
    if (voiceLangFilter === "all") return list;
    return list.filter((v) => v.locale.startsWith(voiceLangFilter) || v.locale === "multi");
  }, [prefs.default_tts_provider, voiceLangFilter]);

  const providerMissingKey =
    (prefs.default_tts_provider === "openai" && !capabilities.hasOpenAiKey) ||
    (prefs.default_tts_provider === "elevenlabs" && !capabilities.hasElevenLabsKey);

  const dims = resolveDimensionsFromFormat(studio.aspectRatio, studio.resolution);

  function stopVoicePreview() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    setPlayingVoiceId(null);
  }

  async function handlePlaySample(voiceId: string) {
    if (playingVoiceId === voiceId) {
      stopVoicePreview();
      return;
    }
    stopVoicePreview();
    setPreviewError(null);
    setPreviewingVoiceId(voiceId);
    try {
      const res = await fetch("/api/tts/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: prefs.default_tts_provider,
          voiceId,
          speed: studio.voiceSpeed,
          stability: studio.voiceStability,
          style: studio.voiceStyle,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || "No se pudo reproducir la muestra.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      setPlayingVoiceId(voiceId);
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setPlayingVoiceId(null);
        audioRef.current = null;
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setPlayingVoiceId(null);
        audioRef.current = null;
      };
      await audio.play();
    } catch (err) {
      setPreviewError((err as Error).message);
    } finally {
      setPreviewingVoiceId(null);
    }
  }

  function toggleSecondaryTrait(trait: SecondaryToneTrait) {
    const exists = studio.secondaryTones.includes(trait);
    const next = exists
      ? studio.secondaryTones.filter((t) => t !== trait)
      : studio.secondaryTones.length >= 3
        ? [...studio.secondaryTones.slice(1), trait]
        : [...studio.secondaryTones, trait];
    updateStudio({ secondaryTones: next });
  }

  const activePresetMeta =
    VISUAL_PRESETS.find((p) => p.id === studio.visualPreset) ?? VISUAL_PRESETS[0];

  const previewPositionClass =
    sub.position === "top"
      ? "top-4"
      : sub.position === "bottom"
        ? "bottom-4"
        : "top-1/2 -translate-y-1/2";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onSave();
      }}
      className="mt-6 space-y-5"
    >
      {migrationNotice && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Ejecuta <code className="font-mono">supabase/migrations/0003_preferences_studio_settings.sql</code>{" "}
            en el SQL Editor de Supabase para persistir los ajustes avanzados (estilo, velocidad, formato y mezcla).
          </span>
        </div>
      )}

      {/* Resumen + Inteligencia */}
      <SectionCard
        icon={<Sparkles className="h-4 w-4" />}
        title="Comportamiento del Agente Inteligente"
        subtitle="Define cómo interpreta tus preferencias al recibir un prompt nuevo (ej. “hazme un video sobre Nikola Tesla”)."
        badge={studio.preferenceMode === "smart" ? "Adaptativo" : "Fijo"}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => updateStudio({ preferenceMode: "smart" })}
            className={`rounded-xl border p-3.5 text-left transition ${
              studio.preferenceMode === "smart"
                ? "border-blue-600 bg-blue-50/60 ring-1 ring-blue-600"
                : "border-gray-200 hover:border-gray-300"
            }`}
          >
            <div className="text-sm font-semibold text-gray-900">Inteligente (Recomendado)</div>
            <p className="mt-1 text-xs text-gray-600">
              Aplica tu idioma, estilo, voz y formato por defecto, pero el agente puede adaptar
              la plantilla si el tema claramente lo mejora (ej. documental para historia).
            </p>
          </button>

          <button
            type="button"
            onClick={() => updateStudio({ preferenceMode: "strict" })}
            className={`rounded-xl border p-3.5 text-left transition ${
              studio.preferenceMode === "strict"
                ? "border-blue-600 bg-blue-50/60 ring-1 ring-blue-600"
                : "border-gray-200 hover:border-gray-300"
            }`}
          >
            <div className="text-sm font-semibold text-gray-900">Estricto</div>
            <p className="mt-1 text-xs text-gray-600">
              Fuerza exactamente tu idioma, estilo visual, tono narrativo y voz guardada en cada
              producción salvo instrucción contraria explícita.
            </p>
          </button>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="pref-language" className="block text-xs font-semibold text-gray-700">
              Idioma predeterminado
            </label>
            <select
              id="pref-language"
              value={prefs.default_language}
              onChange={(e) => onChange({ ...prefs, default_language: e.target.value })}
              className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600"
            >
              <option value="es">Español</option>
              <option value="en">Inglés</option>
              <option value="pt">Portugués</option>
            </select>
          </div>
          <div>
            <label htmlFor="pref-niche" className="block text-xs font-semibold text-gray-700">
              Temática o nicho habitual
            </label>
            <input
              id="pref-niche"
              type="text"
              value={prefs.default_niche}
              onChange={(e) => onChange({ ...prefs, default_niche: e.target.value })}
              placeholder="Ej. historia científica, tecnología, finanzas..."
              className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600"
            />
          </div>
        </div>
      </SectionCard>

      {/* Identidad visual */}
      <SectionCard
        icon={<Palette className="h-4 w-4" />}
        title="Identidad visual"
        subtitle="Solo mostramos estilos que nuestro motor Remotion + Imagen IA/Stock puede producir realmente."
        badge={activePresetMeta.engineBadge}
      >
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {VISUAL_PRESETS.map((preset) => {
            const active = studio.visualPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => updateStudio({ visualPreset: preset.id })}
                className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                  active
                    ? "border-blue-600 bg-blue-50/50 ring-1 ring-blue-600"
                    : "border-gray-200 hover:border-gray-300 hover:bg-gray-50/60"
                }`}
              >
                <PresetThumbnail preset={preset} />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-gray-900">{preset.title}</div>
                  <div className="text-[11px] font-medium text-blue-700">{preset.engineBadge}</div>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-gray-600">
                    {preset.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {studio.visualPreset === "pixel_gameplay" && (
          <div className="mt-4 grid gap-4 rounded-xl border border-gray-200 bg-gray-50 p-3.5 sm:grid-cols-2">
            <div>
              <div className="flex justify-between text-xs font-semibold text-gray-700">
                <label htmlFor="pref-pixel">Intensidad pixelado</label>
                <span>{prefs.default_pixel_intensity}</span>
              </div>
              <input
                id="pref-pixel"
                type="range"
                min={2}
                max={14}
                step={2}
                value={Math.max(2, prefs.default_pixel_intensity || 6)}
                onChange={(e) =>
                  onChange({ ...prefs, default_pixel_intensity: Number(e.target.value) })
                }
                className="mt-2 w-full accent-zinc-900"
              />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-gray-800">
              <input
                type="checkbox"
                checked={studio.crtEffect}
                onChange={(e) => updateStudio({ crtEffect: e.target.checked })}
                className="accent-zinc-900"
              />
              Activar líneas CRT retro en el renderizado
            </label>
          </div>
        )}

        {(studio.visualPreset === "custom" || studio.visualPreset === "documentary_realistic") && (
          <div className="mt-4">
            <label htmlFor="pref-custom-style" className="block text-xs font-semibold text-gray-700">
              Indicaciones visuales {studio.visualPreset === "custom" ? "(obligatorio para estilo personalizado)" : "(opcional)"}
            </label>
            <input
              id="pref-custom-style"
              type="text"
              maxLength={400}
              value={studio.customVisualStyle}
              onChange={(e) => updateStudio({ customVisualStyle: e.target.value })}
              placeholder="Ej. iluminación cálida estilo cine analógico 35mm, tonos azul cobalto y ámbar"
              className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600"
            />
          </div>
        )}
      </SectionCard>

      {/* Tono narrativo */}
      <SectionCard
        icon={<Film className="h-4 w-4" />}
        title="Tono narrativo y dirección de guion"
        subtitle="Combina un tono principal con hasta 3 matices e instrucciones directas al narrador."
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {PRIMARY_TONES.map((t) => {
            const selected = studio.primaryTone === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => updateStudio({ primaryTone: t.id })}
                className={`rounded-xl border px-3 py-2 text-left transition ${
                  selected
                    ? "border-zinc-900 bg-zinc-900 text-white"
                    : "border-gray-200 bg-white text-gray-800 hover:border-gray-300"
                }`}
              >
                <div className="text-xs font-semibold">{t.label}</div>
                <div className={`text-[10px] ${selected ? "text-zinc-300" : "text-gray-500"}`}>
                  {t.hint}
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-4">
          <div className="text-xs font-semibold text-gray-700">
            Matices secundarios ({studio.secondaryTones.length}/3)
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {SECONDARY_TRAITS.map((trait) => {
              const active = studio.secondaryTones.includes(trait.id);
              return (
                <button
                  key={trait.id}
                  type="button"
                  onClick={() => toggleSecondaryTrait(trait.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    active
                      ? "border-blue-600 bg-blue-50 text-blue-700"
                      : "border-gray-200 bg-white text-gray-600 hover:border-gray-300"
                  }`}
                >
                  {trait.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4">
          <label
            htmlFor="pref-narrator-instructions"
            className="block text-xs font-semibold text-gray-700"
          >
            Instrucciones para el narrador (opcional)
          </label>
          <textarea
            id="pref-narrator-instructions"
            rows={2}
            maxLength={600}
            value={studio.narratorInstructions}
            onChange={(e) => updateStudio({ narratorInstructions: e.target.value })}
            placeholder="Ej. Abre con una pregunta intrigante sin decir 'Hola chicos', usa frases cortas de menos de 14 palabras y cierra invitando a debatir."
            className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-600"
          />
        </div>
      </SectionCard>

      {/* Voz + Audio */}
      <SectionCard
        icon={<Mic className="h-4 w-4" />}
        title="Voz de narración y mezcla de audio"
        subtitle="Filtra por proveedor real y escucha una muestra con tus parámetros aplicados."
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="grid w-full grid-cols-3 rounded-xl border border-gray-200 bg-gray-100 p-1 sm:inline-flex sm:w-auto">
            {(
              [
                { id: "edge_tts", label: "Edge-TTS" },
                { id: "openai", label: "OpenAI TTS" },
                { id: "elevenlabs", label: "ElevenLabs" },
              ] as const
            ).map((p) => {
              const active = prefs.default_tts_provider === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    const nextVoices = getVoicesForProvider(p.id);
                    onChange({
                      ...prefs,
                      default_tts_provider: p.id,
                      default_voice_id: nextVoices[0]?.id ?? prefs.default_voice_id,
                    });
                  }}
                  className={`truncate rounded-lg px-2 py-1.5 text-center text-xs font-semibold transition sm:px-3 ${
                    active ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            {(["all", "es", "en"] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => setVoiceLangFilter(lang)}
                className={`rounded-lg px-2.5 py-1 font-medium ${
                  voiceLangFilter === lang
                    ? "bg-zinc-900 text-white"
                    : "border border-gray-200 text-gray-600 hover:bg-gray-50"
                }`}
              >
                {lang === "all" ? "Todos" : lang === "es" ? "Español" : "Inglés"}
              </button>
            ))}
          </div>
        </div>

        {providerMissingKey && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <span>
              Este proveedor requiere tu API Key personal; sin ella el worker usará Edge-TTS
              como respaldo.
            </span>
            <button
              type="button"
              onClick={onGoToKeysTab}
              className="font-semibold text-amber-900 underline"
            >
              Configurar clave
            </button>
          </div>
        )}

        {previewError && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
            {previewError}
          </div>
        )}

        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {voices.map((v) => {
            const selected = prefs.default_voice_id === v.id;
            const isPreviewing = previewingVoiceId === v.id;
            const isPlaying = playingVoiceId === v.id;
            return (
              <div
                key={v.id}
                onClick={() => onChange({ ...prefs, default_voice_id: v.id })}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border p-3 transition ${
                  selected
                    ? "border-blue-600 bg-blue-50/50 ring-1 ring-blue-600"
                    : "border-gray-200 hover:border-gray-300"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-gray-900">{v.name}</span>
                    <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600">
                      {v.accentLabel}
                    </span>
                  </div>
                  <div className="truncate text-[11px] text-gray-600">{v.styleTag}</div>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handlePlaySample(v.id);
                  }}
                  title={isPlaying ? "Detener muestra" : "Escuchar muestra"}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                >
                  {isPreviewing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : isPlaying ? (
                    <Square className="h-3 w-3 fill-current" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  <span>{isPlaying ? "Parar" : "Oír"}</span>
                </button>
              </div>
            );
          })}
        </div>

        <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-gray-500">
          <Info className="h-3.5 w-3.5 shrink-0" />
          Pista única de locución por video (Edge-TTS/OpenAI/ElevenLabs). La velocidad aplica en
          todos los proveedores; estabilidad y expresividad solo aplican en ElevenLabs.
        </p>

        {/* Controles reales de voz */}
        <div className="mt-4 grid gap-4 border-t border-gray-100 pt-4 sm:grid-cols-3">
          <div>
            <div className="flex justify-between text-xs font-semibold text-gray-700">
              <label htmlFor="pref-voice-speed">Velocidad de narración</label>
              <span>{studio.voiceSpeed.toFixed(2)}x</span>
            </div>
            <input
              id="pref-voice-speed"
              type="range"
              min={0.8}
              max={1.25}
              step={0.05}
              value={studio.voiceSpeed}
              onChange={(e) => updateStudio({ voiceSpeed: Number(e.target.value) })}
              className="mt-2 w-full accent-zinc-900"
            />
          </div>

          {prefs.default_tts_provider === "elevenlabs" && (
            <>
              <div>
                <div className="flex justify-between text-xs font-semibold text-gray-700">
                  <label htmlFor="pref-voice-stability">Estabilidad (ElevenLabs)</label>
                  <span>{Math.round(studio.voiceStability * 100)}%</span>
                </div>
                <input
                  id="pref-voice-stability"
                  type="range"
                  min={0.1}
                  max={0.95}
                  step={0.05}
                  value={studio.voiceStability}
                  onChange={(e) => updateStudio({ voiceStability: Number(e.target.value) })}
                  className="mt-2 w-full accent-zinc-900"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold text-gray-700">
                  <label htmlFor="pref-voice-style">Expresividad (ElevenLabs)</label>
                  <span>{Math.round(studio.voiceStyle * 100)}%</span>
                </div>
                <input
                  id="pref-voice-style"
                  type="range"
                  min={0}
                  max={0.9}
                  step={0.05}
                  value={studio.voiceStyle}
                  onChange={(e) => updateStudio({ voiceStyle: Number(e.target.value) })}
                  className="mt-2 w-full accent-zinc-900"
                />
              </div>
            </>
          )}
        </div>

        {/* Música y SFX */}
        <div className="mt-4 grid gap-4 border-t border-gray-100 pt-4 sm:grid-cols-3">
          <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-gray-800">
            <input
              type="checkbox"
              checked={studio.musicEnabled}
              onChange={(e) => updateStudio({ musicEnabled: e.target.checked })}
              className="accent-zinc-900"
            />
            <Music className="h-3.5 w-3.5 text-gray-500" />
            Incluir música ambiental de fondo
          </label>

          <div>
            <div className="flex justify-between text-xs font-semibold text-gray-700">
              <label htmlFor="pref-music-db">Volumen música vs voz</label>
              <span>{studio.musicDb} dB</span>
            </div>
            <input
              id="pref-music-db"
              type="range"
              min={-28}
              max={-10}
              step={2}
              disabled={!studio.musicEnabled}
              value={studio.musicDb}
              onChange={(e) => updateStudio({ musicDb: Number(e.target.value) })}
              className="mt-2 w-full accent-zinc-900 disabled:opacity-40"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs font-semibold text-gray-700">
              <label htmlFor="pref-sfx-vol" className="flex items-center gap-1">
                <Volume2 className="h-3.5 w-3.5 text-gray-500" /> Efectos SFX
              </label>
              <span>{Math.round(studio.sfxVolume * 100)}%</span>
            </div>
            <input
              id="pref-sfx-vol"
              type="range"
              min={0}
              max={0.6}
              step={0.05}
              value={studio.sfxVolume}
              onChange={(e) => updateStudio({ sfxVolume: Number(e.target.value) })}
              className="mt-2 w-full accent-zinc-900"
            />
          </div>
        </div>
      </SectionCard>

      {/* Formato y Subtítulos */}
      <SectionCard
        icon={<Captions className="h-4 w-4" />}
        title="Formato, ritmo y subtítulos"
        subtitle={`Salida configurada: ${dims.width} × ${dims.height} px a 30 fps.`}
        badge={`${studio.aspectRatio} · ${studio.resolution}`}
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="pref-aspect" className="block text-xs font-semibold text-gray-700">
              Relación de aspecto
            </label>
            <select
              id="pref-aspect"
              value={studio.aspectRatio}
              onChange={(e) => updateStudio({ aspectRatio: e.target.value as VideoAspectRatio })}
              className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600"
            >
              <option value="9:16">9:16 Vertical (Shorts/Reels)</option>
              <option value="1:1">1:1 Cuadrado (Feed)</option>
              <option value="16:9">16:9 Horizontal (YouTube)</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-res" className="block text-xs font-semibold text-gray-700">
              Resolución
            </label>
            <select
              id="pref-res"
              value={studio.resolution}
              onChange={(e) => updateStudio({ resolution: e.target.value as VideoResolution })}
              className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600"
            >
              <option value="1080p">Full HD (1080p)</option>
              <option value="720p">HD Rápido (720p)</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-duration" className="block text-xs font-semibold text-gray-700">
              Duración preferida
            </label>
            <select
              id="pref-duration"
              value={studio.targetDurationSec}
              onChange={(e) => updateStudio({ targetDurationSec: Number(e.target.value) })}
              className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600"
            >
              <option value={30}>~30 segundos (Ultra corto)</option>
              <option value={45}>~45 segundos (Short ideal)</option>
              <option value={60}>~60 segundos (Máximo Shorts)</option>
              <option value={90}>~90 segundos (Explicativo)</option>
              <option value={120}>~120 segundos (Desarrollo)</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-pace" className="block text-xs font-semibold text-gray-700">
              Ritmo de edición
            </label>
            <select
              id="pref-pace"
              value={studio.editingPace}
              onChange={(e) => updateStudio({ editingPace: e.target.value as EditingPace })}
              className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600"
            >
              <option value="dynamic">Dinámico (cortes cada 2–3.5s)</option>
              <option value="balanced">Equilibrado (cortes 3–5s)</option>
              <option value="slow">Pausado (tomas largas 4.5–7s)</option>
            </select>
          </div>
        </div>

        <div className="mt-5 grid gap-5 border-t border-gray-100 pt-5 lg:grid-cols-[1fr_220px]">
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="sub-pos" className="block text-xs font-semibold text-gray-700">
                  Posición
                </label>
                <select
                  id="sub-pos"
                  value={sub.position}
                  onChange={(e) =>
                    updateSubtitle({ position: e.target.value as "top" | "center" | "bottom" })
                  }
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
                >
                  <option value="top">Superior</option>
                  <option value="center">Centro</option>
                  <option value="bottom">Inferior (Seguro Shorts)</option>
                </select>
              </div>

              <div>
                <label htmlFor="sub-words" className="block text-xs font-semibold text-gray-700">
                  Densidad (palabras/bloque)
                </label>
                <select
                  id="sub-words"
                  value={sub.wordsPerLine}
                  onChange={(e) => updateSubtitle({ wordsPerLine: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
                >
                  <option value={2}>2 palabras (Dinámico)</option>
                  <option value={3}>3 palabras (Estándar)</option>
                  <option value={4}>4 palabras (Narrativo)</option>
                  <option value={5}>5 palabras (Bloque amplio)</option>
                </select>
              </div>

              <div>
                <label htmlFor="sub-font" className="block text-xs font-semibold text-gray-700">
                  Tipografía
                </label>
                <select
                  id="sub-font"
                  value={sub.fontFamily}
                  onChange={(e) => updateSubtitle({ fontFamily: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
                >
                  {FONT_OPTIONS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs font-semibold text-gray-700">
                <span>Texto</span>
                <input
                  type="color"
                  value={sub.textColor}
                  onChange={(e) => updateSubtitle({ textColor: e.target.value })}
                  className="h-7 w-10 cursor-pointer rounded border border-gray-300 bg-white p-0.5"
                />
              </label>

              <label className="flex items-center gap-2 text-xs font-semibold text-gray-700">
                <span>Resaltado palabra</span>
                <input
                  type="color"
                  value={sub.highlightColor}
                  onChange={(e) => updateSubtitle({ highlightColor: e.target.value })}
                  className="h-7 w-10 cursor-pointer rounded border border-gray-300 bg-white p-0.5"
                />
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-gray-700">
                <input
                  type="checkbox"
                  checked={sub.uppercase}
                  onChange={(e) => updateSubtitle({ uppercase: e.target.checked })}
                  className="accent-zinc-900"
                />
                Mayúsculas
              </label>
            </div>

            <details>
              <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-gray-600 hover:text-gray-900">
                <ChevronDown className="h-3.5 w-3.5" />
                Ajustes tipográficos avanzados (tamaño y borde)
              </summary>
              <div className="mt-3 grid gap-3 rounded-xl border border-gray-200 bg-gray-50 p-3 sm:grid-cols-2">
                <div>
                  <div className="flex justify-between text-xs font-semibold text-gray-700">
                    <label htmlFor="sub-size">Tamaño fuente</label>
                    <span>{sub.fontSize} px</span>
                  </div>
                  <input
                    id="sub-size"
                    type="range"
                    min={38}
                    max={92}
                    step={2}
                    value={sub.fontSize}
                    onChange={(e) => updateSubtitle({ fontSize: Number(e.target.value) })}
                    className="mt-1.5 w-full accent-zinc-900"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold text-gray-700">
                  <span>Color de borde</span>
                  <input
                    type="color"
                    value={sub.strokeColor}
                    onChange={(e) => updateSubtitle({ strokeColor: e.target.value })}
                    className="h-7 w-10 cursor-pointer rounded border border-gray-300 bg-white p-0.5"
                  />
                </label>
              </div>
            </details>
          </div>

          {/* Vista previa en vivo del subtítulo */}
          <div className="flex flex-col items-center justify-center rounded-xl border border-gray-200 bg-gray-50 p-3">
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-gray-500">
              Vista previa ({studio.aspectRatio})
            </div>
            <div
              className={`relative overflow-hidden rounded-lg bg-gradient-to-br from-zinc-800 via-slate-900 to-zinc-950 shadow-inner ${
                studio.aspectRatio === "16:9"
                  ? "h-28 w-48"
                  : studio.aspectRatio === "1:1"
                    ? "h-36 w-36"
                    : "h-48 w-28"
              }`}
            >
              <div
                className={`absolute inset-x-2 flex flex-wrap justify-center gap-1 rounded-lg px-2 py-1 text-center leading-tight ${previewPositionClass}`}
                style={{
                  backgroundColor: sub.backgroundColor || "rgba(0,0,0,0.5)",
                  fontFamily: sub.fontFamily,
                  fontSize: `${Math.max(10, Math.round(sub.fontSize / 4.5))}px`,
                  fontWeight: 800,
                }}
              >
                {["NIKOLA", "TESLA", "DESCUBRIÓ"]
                  .slice(0, Math.min(3, sub.wordsPerLine))
                  .map((w, i) => (
                    <span
                      key={w}
                      style={{
                        color: i === 1 ? sub.highlightColor : sub.textColor,
                        textShadow: `0 1px 2px ${sub.strokeColor}`,
                        textTransform: sub.uppercase ? "uppercase" : "none",
                      }}
                    >
                      {w}
                    </span>
                  ))}
              </div>
            </div>
          </div>
        </div>
      </SectionCard>

      {/* Finalización + Dry-Run honesto */}
      <SectionCard
        icon={<UploadCloud className="h-4 w-4" />}
        title="Al finalizar el video y Simulación (Dry-Run)"
        subtitle="Controla qué ocurre tras completar el render y qué operaciones se simulan realmente."
      >
        <div className="grid gap-2.5 sm:grid-cols-2">
          {(
            [
              {
                id: "draft_only",
                title: "Guardar como borrador",
                desc: "Genera el MP4 y el copy SEO, sin crear cola de publicación.",
                disabled: false,
              },
              {
                id: "review_first",
                title: "Solicitar revisión y aprobación",
                desc: "Queda listo para aprobar privacidad y horario antes de subir.",
                disabled: false,
              },
              {
                id: "auto_publish",
                title: "Publicar automáticamente",
                desc: capabilities.hasActiveYoutube
                  ? `Publica al terminar en ${capabilities.youtubeChannel || "YouTube"}.`
                  : "Requiere conectar un canal de YouTube activo primero.",
                disabled: !capabilities.hasActiveYoutube,
              },
              {
                id: "scheduled",
                title: "Programar publicación",
                desc: capabilities.hasActiveYoutube
                  ? "Prepara el envío programado según fecha elegida en Studio."
                  : "Requiere conectar un canal de YouTube activo primero.",
                disabled: !capabilities.hasActiveYoutube,
              },
            ] as const
          ).map((opt) => {
            const selected = prefs.default_publish_mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={opt.disabled}
                onClick={() => onChange({ ...prefs, default_publish_mode: opt.id })}
                className={`rounded-xl border p-3 text-left transition ${
                  opt.disabled
                    ? "cursor-not-allowed border-gray-200 bg-gray-50 opacity-60"
                    : selected
                      ? "border-blue-600 bg-blue-50/50 ring-1 ring-blue-600"
                      : "border-gray-200 hover:border-gray-300"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-bold text-gray-900">
                  <span>{opt.title}</span>
                  {opt.id === "scheduled" && <Clock className="h-3.5 w-3.5 text-gray-500" />}
                </div>
                <p className="mt-1 text-[11px] text-gray-600">{opt.desc}</p>
              </button>
            );
          })}
        </div>

        <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50/70 p-4">
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-zinc-700" />
              <div>
                <div className="text-xs font-bold text-gray-900">
                  Modo simulación (Dry-Run) al publicar
                </div>
                <div className="text-[11px] text-gray-600">
                  Prueba el flujo completo sin subir videos reales a YouTube.
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={prefs.dry_run_publish}
              onChange={(e) => onChange({ ...prefs, dry_run_publish: e.target.checked })}
              className="h-4 w-4 accent-zinc-900"
            />
          </label>

          <div className="mt-3 grid gap-2 border-t border-gray-200 pt-3 text-[11px] sm:grid-cols-2">
            <div className="text-emerald-800">
              <span className="font-semibold">Sí se simula:</span> subida final a YouTube Data API
              (devuelve enlace simulado aunque tu canal esté conectado).
            </div>
            <div className="text-gray-700">
              <span className="font-semibold">Sí se ejecuta realmente:</span> llamadas a Gemini
              (guion/escenas), TTS seleccionado (OpenAI/ElevenLabs tienen costo) y render MP4 local.
            </div>
          </div>
        </div>
      </SectionCard>

      {/* Barra de acciones */}
      <div className="flex flex-col-reverse gap-2.5 pt-1 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={onReset}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 sm:w-auto"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Restablecer valores
        </button>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50 sm:w-auto"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Guardar preferencias
        </button>
      </div>
    </form>
  );
}
