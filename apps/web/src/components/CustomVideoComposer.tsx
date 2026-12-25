"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  Film,
  Image as ImageIcon,
  Loader2,
  Mic,
  Music2,
  Sparkles,
  Stamp,
  Subtitles,
  UploadCloud,
  X,
} from "lucide-react";
import {
  formatDurationLabel,
  toBrowserLocalMediaUrl,
  type AudioSourceMode,
  type LogoPosition,
  type SilenceTrimMode,
  type UploadedMediaItem,
  type UploadedMediaKind,
  type VideoAspectRatio,
  type VisualEnrichmentMode,
} from "@video-gen/shared";

interface CustomVideoComposerProps {
  hasGeminiKey: boolean;
  publishMode: "review_first" | "auto_publish";
  onPublishModeChange: (next: "review_first" | "auto_publish") => void;
}

const DURATION_PRESETS = [
  { label: "Automática según materiales", value: 0 },
  { label: "3 minutos", value: 180 },
  { label: "5 minutos", value: 300 },
  { label: "10 minutos", value: 600 },
  { label: "15 minutos", value: 900 },
  { label: "20 minutos", value: 1200 },
  { label: "30 minutos (máx.)", value: 1800 },
];

async function probeLocalFileMetadata(
  file: File,
  kind: UploadedMediaKind,
): Promise<{ durationSec?: number; width?: number; height?: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    if (kind === "video") {
      return await new Promise((resolve) => {
        const video = document.createElement("video");
        video.preload = "metadata";
        const done = (val: { durationSec?: number; width?: number; height?: number }) => {
          resolve(val);
        };
        const timer = setTimeout(() => done({}), 2500);
        video.onloadedmetadata = () => {
          clearTimeout(timer);
          done({
            durationSec:
              Number.isFinite(video.duration) && video.duration > 0
                ? Number(video.duration.toFixed(2))
                : undefined,
            width: video.videoWidth || undefined,
            height: video.videoHeight || undefined,
          });
        };
        video.onerror = () => {
          clearTimeout(timer);
          done({});
        };
        video.src = objectUrl;
      });
    }
    if (kind === "audio") {
      return await new Promise((resolve) => {
        const audio = document.createElement("audio");
        audio.preload = "metadata";
        const timer = setTimeout(() => resolve({}), 2500);
        audio.onloadedmetadata = () => {
          clearTimeout(timer);
          resolve({
            durationSec:
              Number.isFinite(audio.duration) && audio.duration > 0
                ? Number(audio.duration.toFixed(2))
                : undefined,
          });
        };
        audio.onerror = () => {
          clearTimeout(timer);
          resolve({});
        };
        audio.src = objectUrl;
      });
    }
    if (kind === "image" || kind === "logo") {
      return await new Promise((resolve) => {
        const img = new Image();
        const timer = setTimeout(() => resolve({}), 2500);
        img.onload = () => {
          clearTimeout(timer);
          resolve({
            width: img.naturalWidth || undefined,
            height: img.naturalHeight || undefined,
          });
        };
        img.onerror = () => {
          clearTimeout(timer);
          resolve({});
        };
        img.src = objectUrl;
      });
    }
    return {};
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function inferDefaultKind(file: File): UploadedMediaKind {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  if (type.startsWith("video/") || /\.(mp4|mov|mkv|webm|avi|m4v)$/.test(name)) return "video";
  if (type.startsWith("audio/") || /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/.test(name)) return "audio";
  if (name.includes("logo") || name.includes("watermark") || name.includes("marca")) return "logo";
  return "image";
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function CustomVideoComposer({
  hasGeminiKey,
  publishMode,
  onPublishModeChange,
}: CustomVideoComposerProps) {
  const router = useRouter();
  const generalInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const [title, setTitle] = useState("");
  const [instruction, setInstruction] = useState("");
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>("16:9");
  const [visualEnrichmentMode, setVisualEnrichmentMode] =
    useState<VisualEnrichmentMode>("smart_mix");
  const [audioSourceMode, setAudioSourceMode] = useState<AudioSourceMode>("auto");
  const [silenceTrimMode, setSilenceTrimMode] = useState<SilenceTrimMode>("natural");
  const [denoiseAudio, setDenoiseAudio] = useState(true);
  const [optimizeHeavyClips, setOptimizeHeavyClips] = useState(true);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [subtitlePosition, setSubtitlePosition] = useState<"top" | "bottom">("bottom");
  const [includeBackgroundMusic, setIncludeBackgroundMusic] = useState(true);
  const [generateChapters, setGenerateChapters] = useState(true);
  const [targetDurationSec, setTargetDurationSec] = useState<number>(0);
  const [logoPosition, setLogoPosition] = useState<LogoPosition>("top_right");

  const [items, setItems] = useState<UploadedMediaItem[]>([]);
  const [uploadingNames, setUploadingNames] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const visualItems = items.filter((m) => m.kind === "video" || m.kind === "image");
  const audioItems = items.filter((m) => m.kind === "audio");
  const logoItem = items.find((m) => m.kind === "logo");

  const estimatedTotalSec = (() => {
    const sumVideo = visualItems.reduce(
      (acc, it) => acc + (it.kind === "video" ? (it.durationSec ?? 8) : 6),
      0,
    );
    const audioDur = audioItems.reduce((acc, it) => acc + (it.durationSec ?? 0), 0);
    if (targetDurationSec > 0) return targetDurationSec;
    if (items.length === 0) return 180;
    return Math.max(15, Math.min(1800, Math.round(Math.max(sumVideo, audioDur))));
  })();

  async function handleFilesSelected(fileList: FileList | null, forcedKind?: UploadedMediaKind) {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    const files = Array.from(fileList);

    for (const file of files) {
      const kind = forcedKind ?? inferDefaultKind(file);
      setUploadingNames((prev) => [...prev, file.name]);
      try {
        const meta = await probeLocalFileMetadata(file, kind);
        const res = await fetch("/api/local-media/upload", {
          method: "POST",
          headers: {
            "x-file-name": encodeURIComponent(file.name),
            "x-mime-type": file.type || "application/octet-stream",
            "x-file-kind": kind,
          },
          body: file,
        });
        const json = (await res.json()) as {
          asset?: {
            id: string;
            name: string;
            kind: UploadedMediaKind;
            localUri: string;
            mimeType?: string;
            sizeBytes?: number;
          };
          error?: string;
        };
        if (!res.ok || !json.asset) {
          throw new Error(json.error || `No se pudo cargar ${file.name}`);
        }
        const uploadedItem: UploadedMediaItem = {
          ...json.asset,
          durationSec: meta.durationSec,
          width: meta.width,
          height: meta.height,
        };
        setItems((prev) => {
          if (uploadedItem.kind === "logo") {
            return [...prev.filter((p) => p.kind !== "logo"), uploadedItem];
          }
          return [...prev, uploadedItem];
        });
      } catch (err) {
        setErrorMsg((err as Error).message);
      } finally {
        setUploadingNames((prev) => prev.filter((n) => n !== file.name));
      }
    }
  }

  async function removeItem(id: string) {
    const target = items.find((i) => i.id === id);
    setItems((prev) => prev.filter((i) => i.id !== id));
    if (target) {
      await fetch(`/api/local-media/upload?uri=${encodeURIComponent(target.localUri)}`, {
        method: "DELETE",
      }).catch(() => undefined);
    }
  }

  function moveVisualItem(id: string, dir: -1 | 1) {
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.id === id);
      if (idx === -1) return prev;
      const targetIdx = idx + dir;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [picked] = next.splice(idx, 1);
      next.splice(targetIdx, 0, picked!);
      return next;
    });
  }

  function changeItemKind(id: string, nextKind: UploadedMediaKind) {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id === id) return { ...it, kind: nextKind };
        if (nextKind === "logo" && it.kind === "logo") return { ...it, kind: "image" };
        return it;
      }),
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (uploadingNames.length > 0) return;

    if (items.length === 0 && instruction.trim().length < 3 && title.trim().length < 3) {
      setErrorMsg("Sube al menos un video/imagen/audio o describe qué video quieres producir.");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    const derivedTopic =
      title.trim() ||
      instruction.trim().slice(0, 80) ||
      visualItems[0]?.name.replace(/\.[^.]+$/, "") ||
      audioItems[0]?.name.replace(/\.[^.]+$/, "") ||
      "Video producido con materiales propios";

    const resolvedInstruction =
      instruction.trim() ||
      "Ensambla los materiales locales en orden manteniendo su ritmo natural, sincroniza subtítulos claros al audio y aplica acabados de producción.";

    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: derivedTopic.slice(0, 220),
          userInstruction: resolvedInstruction,
          templateId: "hyperframes_motion",
          publishMode,
          targetPlatforms: ["youtube"],
          config: {
            productionMode: "custom_media",
            visualEnrichmentMode,
            aspectRatio,
            audioSourceMode,
            silenceTrimMode,
            denoiseAudio,
            optimizeHeavyClips,
            subtitlesEnabled,
            subtitleStyle: {
              position: subtitlePosition,
            },
            includeBackgroundMusic,
            generateChapters,
            narratorInstructions: instruction.trim().slice(0, 550) || undefined,
            targetDurationSec: estimatedTotalSec,
            uploadedMedia: items,
            ...(logoItem
              ? {
                  brandLogo: {
                    localUri: logoItem.localUri,
                    position: logoPosition,
                    opacity: 0.9,
                    scale: 1,
                  },
                }
              : {}),
          },
        }),
      });
      const json = (await res.json()) as {
        project?: { id: string };
        error?: string;
      };
      if (!res.ok || !json.project?.id) {
        throw new Error(json.error || "No se pudo iniciar la producción del video.");
      }
      router.push(`/projects/${json.project.id}`);
    } catch (err) {
      setErrorMsg((err as Error).message);
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {!hasGeminiKey && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-950">
          Con tu clave de Gemini podrás transcribir audio sin OpenAI, analizar tus clips y redactar
          títulos/descripciones SEO automáticos para YouTube.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-gray-900">
            ¿Qué video quieres producir hoy?
          </h2>
          <p className="text-xs text-gray-500">
            Sube tus clips, imágenes, audio o logo desde tu equipo. Todo se procesa y subtitula
            en local, listo para YouTube largo (hasta 30 min).
          </p>
        </div>
        {items.length > 0 && (
          <span className="rounded-lg bg-gray-100 px-2.5 py-1 font-mono text-xs font-semibold text-gray-700">
            {items.length} archivo(s) · ~{formatDurationLabel(estimatedTotalSec)}
          </span>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="custom-video-title" className="block text-xs font-semibold text-gray-700">
            Título del video (opcional)
          </label>
          <input
            id="custom-video-title"
            type="text"
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ej. Tutorial completo de edición o Historia del proyecto"
            className="mt-1 w-full rounded-xl border border-gray-300 bg-gray-50/60 px-3.5 py-2 text-sm text-gray-900 placeholder-gray-500 focus:border-blue-600 focus:bg-white"
          />
        </div>
        <div>
          <label
            htmlFor="custom-video-duration"
            className="block text-xs font-semibold text-gray-700"
          >
            Duración objetivo (hasta 30 min)
          </label>
          <select
            id="custom-video-duration"
            value={targetDurationSec}
            onChange={(e) => setTargetDurationSec(Number(e.target.value))}
            className="mt-1 w-full rounded-xl border border-gray-300 bg-gray-50/60 px-3 py-2 text-sm text-gray-900 focus:border-blue-600 focus:bg-white"
          >
            {DURATION_PRESETS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="custom-video-prompt" className="block text-xs font-semibold text-gray-700">
          Enlace de blog, guion o indicaciones de edición (opcional)
        </label>
        <textarea
          id="custom-video-prompt"
          rows={2}
          maxLength={4000}
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          placeholder="Pega la URL de tu blog (https://...), pega un guion o indica qué resaltar de tus clips (buscaremos fotos reales de internet y crearemos SVGs según lo que hables)..."
          className="mt-1 w-full rounded-xl border border-gray-300 bg-gray-50/60 px-3.5 py-2 text-sm text-gray-900 placeholder-gray-500 focus:border-blue-600 focus:bg-white"
        />
      </div>

      {/* Dropzone local sin límite de nube */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void handleFilesSelected(e.dataTransfer.files);
        }}
        className={`rounded-xl border-2 border-dashed p-4 text-center transition ${
          dragOver
            ? "border-blue-600 bg-blue-50/60"
            : "border-gray-300 bg-gray-50/60 hover:border-gray-400"
        }`}
      >
        <input
          ref={generalInputRef}
          type="file"
          multiple
          accept="video/*,image/*,audio/*,.mp4,.mov,.mkv,.webm,.mp3,.wav,.m4a,.png,.jpg,.jpeg,.webp,.svg"
          onChange={(e) => {
            void handleFilesSelected(e.target.files);
            e.target.value = "";
          }}
          className="hidden"
        />
        <input
          ref={audioInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
          onChange={(e) => {
            void handleFilesSelected(e.target.files, "audio");
            e.target.value = "";
          }}
          className="hidden"
        />
        <input
          ref={logoInputRef}
          type="file"
          accept="image/png,image/webp,image/svg+xml,image/jpeg,.png,.webp,.svg,.jpg"
          onChange={(e) => {
            void handleFilesSelected(e.target.files, "logo");
            e.target.value = "";
          }}
          className="hidden"
        />

        <div className="flex flex-col items-center gap-2 sm:flex-row sm:justify-between sm:text-left">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-blue-600 shadow-sm ring-1 ring-gray-200">
              <UploadCloud className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-gray-900">
                Arrastra aquí tus videos, imágenes, audio o logo
              </p>
              <p className="text-[11px] text-gray-500">
                Se guardan directo en tu disco local para edición rápida sin subir archivos pesados
                a internet.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => generalInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-100"
            >
              <Film className="h-3.5 w-3.5 text-blue-600" />+ Videos / Fotos
            </button>
            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-100"
            >
              <Music2 className="h-3.5 w-3.5 text-emerald-600" />+ Audio (opc.)
            </button>
            <button
              type="button"
              onClick={() => logoInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-100"
            >
              <Stamp className="h-3.5 w-3.5 text-amber-600" />+ Logo (opc.)
            </button>
          </div>
        </div>

        {uploadingNames.length > 0 && (
          <div className="mt-3 flex items-center justify-center gap-2 text-xs font-medium text-blue-700">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Guardando en disco local: {uploadingNames.join(", ")}
          </div>
        )}
      </div>

      {/* Lista de materiales subidos */}
      {items.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item, idx) => {
            const previewUrl = toBrowserLocalMediaUrl(item.localUri);
            return (
              <div
                key={item.id}
                className="flex items-center gap-2.5 rounded-xl border border-gray-200 bg-gray-50/70 p-2"
              >
                <div className="relative h-12 w-16 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                  {item.kind === "video" && previewUrl ? (
                    <video
                      src={previewUrl}
                      muted
                      playsInline
                      className="h-full w-full object-cover"
                    />
                  ) : (item.kind === "image" || item.kind === "logo") && previewUrl ? (
                    <img
                      src={previewUrl}
                      alt={item.name}
                      className={`h-full w-full ${
                        item.kind === "logo" ? "bg-white object-contain p-1" : "object-cover"
                      }`}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-emerald-400">
                      <Music2 className="h-5 w-5" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-gray-900">{item.name}</p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-gray-500">
                    <select
                      aria-label={`Tipo de ${item.name}`}
                      value={item.kind}
                      onChange={(e) => changeItemKind(item.id, e.target.value as UploadedMediaKind)}
                      className="rounded border border-gray-200 bg-white px-1 py-0.5 text-[10px] font-semibold text-gray-700"
                    >
                      <option value="video">Video</option>
                      <option value="image">Imagen</option>
                      <option value="audio">Audio</option>
                      <option value="logo">Logo</option>
                    </select>
                    {item.durationSec ? (
                      <span className="font-mono">{formatDurationLabel(item.durationSec)}</span>
                    ) : null}
                    {item.sizeBytes ? <span>{formatFileSize(item.sizeBytes)}</span> : null}
                  </div>
                </div>

                <div className="flex shrink-0 flex-col gap-0.5">
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveVisualItem(item.id, -1)}
                      aria-label="Subir orden"
                      className="rounded p-1 text-gray-500 hover:bg-white hover:text-gray-900 disabled:opacity-30"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === items.length - 1}
                      onClick={() => moveVisualItem(item.id, 1)}
                      aria-label="Bajar orden"
                      className="rounded p-1 text-gray-500 hover:bg-white hover:text-gray-900 disabled:opacity-30"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeItem(item.id)}
                      aria-label={`Quitar ${item.name}`}
                      className="rounded p-1 text-gray-400 hover:bg-white hover:text-rose-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Opciones simples sin saturar */}
      <div className="grid gap-3 rounded-xl border border-gray-200 bg-gray-50/70 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            Apoyo visual (Web + SVG)
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {(
              [
                { id: "smart_mix", label: "B-Roll web + SVG" },
                { id: "pip_overlay", label: "Tarjetas PiP (Vlog)" },
                { id: "none", label: "Solo mis archivos" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setVisualEnrichmentMode(opt.id)}
                className={`rounded-lg border px-2 py-1 text-xs font-semibold transition ${
                  visualEnrichmentMode === opt.id
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-gray-200 bg-white text-gray-700 hover:bg-gray-100"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            Formato de salida
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {(
              [
                { id: "16:9", label: "16:9 YouTube" },
                { id: "9:16", label: "9:16 Short" },
                { id: "1:1", label: "1:1 Cuadrado" },
              ] as const
            ).map((fmt) => (
              <button
                key={fmt.id}
                type="button"
                onClick={() => setAspectRatio(fmt.id)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  aspectRatio === fmt.id
                    ? "border-zinc-900 bg-zinc-900 text-white"
                    : "border-gray-200 bg-white text-gray-700 hover:bg-gray-100"
                }`}
              >
                {fmt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            Audio y narración (opcional)
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {(
              [
                { id: "auto", label: "Auto" },
                { id: "original_video_audio", label: "Audio de clips" },
                { id: "uploaded_audio", label: "Audio subido" },
                { id: "ai_tts", label: "Voz IA" },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setAudioSourceMode(mode.id)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold transition ${
                  audioSourceMode === mode.id
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-gray-200 bg-white text-gray-700 hover:bg-gray-100"
                }`}
              >
                {mode.id === "ai_tts" ? <Mic className="h-3 w-3" /> : null}
                {mode.label}
              </button>
            ))}
          </div>

          <p className="mt-2.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            Cortar silencios
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            {(
              [
                { id: "natural", label: "Natural (>0.8s)" },
                { id: "dynamic", label: "Dinámico (>0.5s)" },
                { id: "off", label: "No" },
              ] as const
            ).map((sil) => (
              <button
                key={sil.id}
                type="button"
                onClick={() => setSilenceTrimMode(sil.id)}
                className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                  silenceTrimMode === sil.id
                    ? "border-zinc-900 bg-zinc-900 text-white"
                    : "border-gray-200 bg-white text-gray-700 hover:bg-gray-100"
                }`}
              >
                {sil.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col justify-between gap-1.5">
          <div className="space-y-1.5">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-gray-800">
              <input
                type="checkbox"
                checked={subtitlesEnabled}
                onChange={(e) => setSubtitlesEnabled(e.target.checked)}
                className="accent-blue-600"
              />
              <Subtitles className="h-3.5 w-3.5 text-blue-600" />
              <span>Subtítulos automáticos</span>
            </label>
            {subtitlesEnabled && (
              <div className="flex items-center gap-1.5 pl-5">
                <span className="text-[11px] font-medium text-gray-500">Posición:</span>
                {(
                  [
                    { id: "top", label: "Arriba" },
                    { id: "bottom", label: "Abajo" },
                  ] as const
                ).map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => setSubtitlePosition(pos.id)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                      subtitlePosition === pos.id
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-gray-200 bg-white text-gray-700 hover:bg-gray-100"
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-gray-700">
            <input
              type="checkbox"
              checked={includeBackgroundMusic}
              onChange={(e) => setIncludeBackgroundMusic(e.target.checked)}
              className="accent-blue-600"
            />
            <span>Música de fondo suave</span>
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-gray-700">
            <input
              type="checkbox"
              checked={generateChapters}
              onChange={(e) => setGenerateChapters(e.target.checked)}
              className="accent-blue-600"
            />
            <span>Capítulos en pantalla / YouTube</span>
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-gray-700">
            <input
              type="checkbox"
              checked={denoiseAudio}
              onChange={(e) => setDenoiseAudio(e.target.checked)}
              className="accent-blue-600"
            />
            <span>Limpiar ruido de micrófono</span>
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-gray-700">
            <input
              type="checkbox"
              checked={optimizeHeavyClips}
              onChange={(e) => setOptimizeHeavyClips(e.target.checked)}
              className="accent-blue-600"
            />
            <span>Optimizar clips 4K automáticamente</span>
          </label>

          {logoItem ? (
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-600">
                <ImageIcon className="h-3 w-3" /> Logo:
              </span>
              <select
                value={logoPosition}
                onChange={(e) => setLogoPosition(e.target.value as LogoPosition)}
                className="rounded-lg border border-gray-200 bg-white px-2 py-0.5 text-xs font-medium text-gray-800"
              >
                <option value="top_right">Arriba der.</option>
                <option value="top_left">Arriba izq.</option>
                <option value="bottom_right">Abajo der.</option>
                <option value="bottom_left">Abajo izq.</option>
              </select>
            </div>
          ) : null}
        </div>
      </div>

      {errorMsg && (
        <p role="alert" className="text-xs font-medium text-rose-600">
          {errorMsg}
        </p>
      )}

      <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex cursor-pointer items-center gap-1.5 text-xs">
          <input
            type="checkbox"
            checked={publishMode === "auto_publish"}
            onChange={(e) =>
              onPublishModeChange(e.target.checked ? "auto_publish" : "review_first")
            }
            className="accent-zinc-900"
          />
          <span className="font-medium text-gray-700">Subir a YouTube al terminar</span>
        </label>

        <button
          type="submit"
          disabled={submitting || uploadingNames.length > 0}
          className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-zinc-800 disabled:opacity-50 sm:w-auto"
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          {submitting ? "Iniciando producción..." : "Producir video"}
        </button>
      </div>
    </form>
  );
}
