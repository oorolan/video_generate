"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import {
  renderHyperframesHtmlDocument,
  toBrowserLocalMediaUrl,
  type RemotionVideoProps,
} from "@video-gen/shared";

interface HyperframesApiWindow extends Window {
  __hf?: {
    seek?: (t: number) => number;
    play?: () => void;
    pause?: () => void;
    getDuration?: () => number;
  };
}

/**
 * Interactive GSAP iframe preview powered by `@video-gen/shared`'s `renderHyperframesHtmlDocument`
 * (`window.__hf`), keeping browser Storyboard previews visually identical to worker MP4 renders.
 */
export function HyperframesPreview({ props }: { props: RemotionVideoProps }) {
  const width = props.width || 1080;
  const height = props.height || 1920;
  const isWide = width > height;
  const isSquare = width === height;
  const aspectRatio = isWide ? "16 / 9" : isSquare ? "1 / 1" : "9 / 16";

  const containerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);
  const [scale, setScale] = useState(0.27);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateScale = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        setScale(rect.width / width);
      }
    };
    updateScale();
    const obs = new ResizeObserver(updateScale);
    obs.observe(el);
    return () => obs.disconnect();
  }, [width]);

  const compiled = useMemo(
    () =>
      renderHyperframesHtmlDocument({
        props,
        rewriteAssetUrl: (uri) => toBrowserLocalMediaUrl(uri) || uri,
        gsapScriptSrc: "/vendor/gsap.min.js",
        includeAudioElement: false,
      }),
    [props],
  );

  const durationSec = compiled.durationSec;
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const audioUrl = toBrowserLocalMediaUrl(props.audioUrl);

  const seekBoth = (nextSec: number, syncAudio = true) => {
    const clamped = Math.max(0, Math.min(durationSec, nextSec));
    setCurrentSec(clamped);
    try {
      const win = iframeRef.current?.contentWindow as HyperframesApiWindow | null | undefined;
      if (win?.__hf?.seek) {
        win.__hf.seek(clamped);
      } else {
        win?.postMessage({ type: "hf:seek", time: clamped }, "*");
      }
    } catch {
      // ignore cross-frame timing race before load
    }
    if (syncAudio && audioRef.current && Math.abs(audioRef.current.currentTime - clamped) > 0.12) {
      try {
        audioRef.current.currentTime = clamped;
      } catch {
        // ignore if metadata not loaded yet
      }
    }
  };

  useEffect(() => {
    setPlaying(false);
    setCurrentSec(0);
  }, [compiled.html]);

  useEffect(() => {
    if (!playing) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      audioRef.current?.pause();
      return;
    }

    lastTickRef.current = performance.now();
    if (audioRef.current && audioUrl) {
      audioRef.current.currentTime = currentSec;
      void audioRef.current.play().catch(() => undefined);
    }

    const tick = (now: number) => {
      const audio = audioRef.current;
      let nextTime: number;
      if (audio && audioUrl && !audio.paused && Number.isFinite(audio.currentTime)) {
        nextTime = audio.currentTime;
      } else {
        const dt = Math.min(0.1, (now - lastTickRef.current) / 1000);
        lastTickRef.current = now;
        nextTime = currentSec + dt;
      }
      if (nextTime >= durationSec) {
        seekBoth(durationSec, false);
        setPlaying(false);
        return;
      }
      setCurrentSec((prev) => {
        const target = audio && audioUrl && !audio.paused ? nextTime : prev + Math.min(0.1, (now - lastTickRef.current) / 1000);
        lastTickRef.current = now;
        try {
          const win = iframeRef.current?.contentWindow as HyperframesApiWindow | null | undefined;
          win?.__hf?.seek?.(target);
        } catch {
          // ignore
        }
        return Math.min(durationSec, target);
      });
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [playing, durationSec, audioUrl]);

  return (
    <div
      className={`mx-auto w-full overflow-hidden rounded-2xl border border-gray-200 bg-zinc-950 shadow-lg ${
        isWide ? "max-w-[540px]" : isSquare ? "max-w-[360px]" : "max-w-[290px]"
      }`}
    >
      <div
        ref={containerRef}
        className="relative w-full overflow-hidden bg-zinc-950"
        style={{ aspectRatio }}
      >
        <iframe
          ref={iframeRef}
          title={`HyperFrames Preview: ${props.title}`}
          srcDoc={compiled.html}
          sandbox="allow-scripts allow-same-origin"
          onLoad={() => seekBoth(currentSec, false)}
          className="border-0"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: `${width}px`,
            height: `${height}px`,
            transformOrigin: "top left",
            transform: `scale(${scale})`,
          }}
        />
      </div>

      {audioUrl && <audio ref={audioRef} src={audioUrl} preload="auto" className="hidden" />}

      <div className="flex items-center gap-2 border-t border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-200">
        <button
          type="button"
          onClick={() => {
            if (currentSec >= durationSec - 0.05) seekBoth(0);
            setPlaying((p) => !p);
          }}
          aria-label={playing ? "Pausar preview" : "Reproducir preview"}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-zinc-800 text-white hover:bg-zinc-700"
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>

        <input
          type="range"
          min={0}
          max={durationSec}
          step={0.05}
          value={currentSec}
          onChange={(e) => {
            setPlaying(false);
            seekBoth(Number(e.target.value));
          }}
          aria-label="Línea de tiempo HyperFrames"
          className="h-1.5 w-full cursor-pointer accent-amber-400"
        />

        <span className="shrink-0 font-mono text-[11px] tabular-nums text-zinc-400">
          {currentSec.toFixed(1)}s / {durationSec.toFixed(1)}s
        </span>

        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            seekBoth(0);
          }}
          aria-label="Reiniciar preview"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
