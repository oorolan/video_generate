"use client";

import { useRef, useState } from "react";
import { Loader2, Square, Volume2 } from "lucide-react";
import { CURATED_VOICES, findCuratedVoice } from "@video-gen/shared";

interface VoiceSelectorProps {
  value: string;
  onChange: (voiceId: string) => void;
  ttsProvider: "edge_tts" | "openai" | "elevenlabs";
  onProviderChange: (provider: "edge_tts" | "openai" | "elevenlabs") => void;
}

export function VoiceSelector({
  value,
  onChange,
  ttsProvider,
  onProviderChange,
}: VoiceSelectorProps) {
  const [playing, setPlaying] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const selected = findCuratedVoice(value);

  async function handlePreview() {
    if (playing && audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
      setPlaying(false);
      return;
    }

    setLoadingPreview(true);
    setPreviewError(null);

    try {
      const res = await fetch("/api/tts/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voiceId: selected.id }),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || "No se pudo reproducir la muestra");
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        setPlaying(false);
        URL.revokeObjectURL(url);
      };
      audio.onerror = () => {
        setPlaying(false);
        setPreviewError("El navegador no pudo reproducir el audio.");
      };
      await audio.play();
      setPlaying(true);
    } catch (err) {
      setPreviewError((err as Error).message);
    } finally {
      setLoadingPreview(false);
    }
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="voice-provider-select" className="text-xs font-semibold text-gray-800">
          Voz narradora
        </label>
        <select
          id="voice-provider-select"
          value={ttsProvider}
          onChange={(e) =>
            onProviderChange(e.target.value as "edge_tts" | "openai" | "elevenlabs")
          }
          className="rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-800 focus:border-blue-600"
        >
          <option value="edge_tts">Edge-TTS (gratis)</option>
          <option value="openai">OpenAI TTS</option>
          <option value="elevenlabs">ElevenLabs</option>
        </select>
      </div>

      {ttsProvider === "edge_tts" ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <select
            aria-label="Seleccionar voz neural"
            value={selected.id}
            onChange={(e) => onChange(e.target.value)}
            className="flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600"
          >
            {CURATED_VOICES.map((voice) => (
              <option key={voice.id} value={voice.id}>
                {voice.name} ({voice.languageLabel}, {voice.styleTag})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handlePreview}
            disabled={loadingPreview}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-800 transition hover:bg-gray-50 disabled:opacity-50"
          >
            {loadingPreview ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : playing ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
            {loadingPreview ? "Cargando..." : playing ? "Detener" : "Escuchar"}
          </button>
        </div>
      ) : (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Voice ID del proveedor externo"
          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 font-mono text-xs text-gray-900 focus:border-blue-600"
        />
      )}

      {previewError && <p className="text-xs text-rose-600">{previewError}</p>}
    </div>
  );
}
