"use client";

import { useRef, useState } from "react";
import { Loader2, Mic, Square, Volume2 } from "lucide-react";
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
    <div className="space-y-3 rounded-xl border border-slate-800/80 bg-[#080B12] p-4">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 text-xs font-semibold text-slate-200">
          <Mic className="h-4 w-4 text-amber-400" />
          Voz Narradora
        </span>
        <select
          aria-label="Proveedor de voz"
          value={ttsProvider}
          onChange={(e) =>
            onProviderChange(e.target.value as "edge_tts" | "openai" | "elevenlabs")
          }
          className="rounded-lg border border-slate-700/80 bg-[#111827] px-2.5 py-1 text-xs text-slate-200 outline-none focus:border-amber-400"
        >
          <option value="edge_tts">Edge-TTS (Gratis)</option>
          <option value="openai">OpenAI TTS</option>
          <option value="elevenlabs">ElevenLabs</option>
        </select>
      </div>

      {ttsProvider === "edge_tts" ? (
        <>
          <select
            aria-label="Seleccionar voz neural"
            value={selected.id}
            onChange={(e) => onChange(e.target.value)}
            className="w-full rounded-xl border border-slate-700/80 bg-[#111827] px-3 py-2.5 text-sm text-white outline-none focus:border-amber-400"
          >
            {CURATED_VOICES.map((voice) => (
              <option key={voice.id} value={voice.id}>
                {voice.name} · {voice.languageLabel} — {voice.styleTag}
              </option>
            ))}
          </select>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#0D121D] px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-100">
                {selected.name} ({selected.gender})
              </p>
              <p className="truncate text-[11px] text-slate-400">{selected.styleTag}</p>
            </div>

            <button
              type="button"
              onClick={handlePreview}
              disabled={loadingPreview}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-400/15 px-3 py-1.5 text-xs font-semibold text-amber-300 ring-1 ring-amber-400/40 transition hover:bg-amber-400/25 disabled:opacity-50"
            >
              {loadingPreview ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : playing ? (
                <Square className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
              {loadingPreview ? "Cargando..." : playing ? "Detener" : "Escuchar muestra"}
            </button>
          </div>
        </>
      ) : (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Voice ID del proveedor externo"
          className="w-full rounded-xl border border-slate-700/80 bg-[#111827] px-3 py-2.5 font-mono text-xs text-white outline-none focus:border-amber-400"
        />
      )}

      {previewError && <p className="text-xs text-red-400">{previewError}</p>}
    </div>
  );
}
