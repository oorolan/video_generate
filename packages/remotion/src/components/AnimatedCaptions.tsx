import React, { useMemo } from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { SubtitleStyle, WordTiming } from "@video-gen/shared";

interface CaptionChunk {
  words: WordTiming[];
  startMs: number;
  endMs: number;
}

interface AnimatedCaptionsProps {
  words: WordTiming[];
  style: SubtitleStyle;
  lightBackground?: boolean;
}

const RTL_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LTR_RE = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;

function detectTextDirection(words: WordTiming[]): "ltr" | "rtl" {
  let rtl = 0;
  let ltr = 0;
  for (const w of words) {
    if (RTL_RE.test(w.word)) rtl++;
    else if (LTR_RE.test(w.word)) ltr++;
  }
  return rtl > ltr ? "rtl" : "ltr";
}

function buildCaptionChunks(words: WordTiming[], perLine: number): CaptionChunk[] {
  if (words.length === 0) return [];
  const limit = Math.max(1, perLine);
  const raw: WordTiming[][] = [];
  let cur: WordTiming[] = [];

  for (const w of words) {
    cur.push(w);
    const lastChar = w.word.slice(-1);
    if (cur.length >= limit || (limit > 1 && ".!?;:".includes(lastChar))) {
      raw.push(cur);
      cur = [];
    }
  }
  if (cur.length > 0) raw.push(cur);

  // Anti-orphan merge for lone 1-word chunks
  const merged: WordTiming[][] = [];
  for (const ch of raw) {
    if (
      limit > 1 &&
      ch.length === 1 &&
      merged.length > 0 &&
      ch[0].startMs - merged[merged.length - 1][merged[merged.length - 1].length - 1].endMs < 600
    ) {
      merged[merged.length - 1] = [...merged[merged.length - 1], ...ch];
    } else {
      merged.push(ch);
    }
  }

  const normalized: WordTiming[][] = [];
  for (let k = 0; k < merged.length; k++) {
    const ch = merged[k];
    if (limit > 1 && ch.length === 1 && k + 1 < merged.length) {
      merged[k + 1] = [...ch, ...merged[k + 1]];
    } else {
      normalized.push(ch);
    }
  }

  return normalized
    .filter((slice) => slice.length > 0)
    .map((slice) => ({
      words: slice,
      startMs: slice[0].startMs,
      endMs: slice[slice.length - 1].endMs,
    }));
}

export const AnimatedCaptions: React.FC<AnimatedCaptionsProps> = ({
  words,
  style,
  lightBackground = false,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const currentMs = (frame / fps) * 1000;
  const isLandscape = width > height;
  const isSquare = width === height;

  const chunks = useMemo<CaptionChunk[]>(
    () => buildCaptionChunks(words, style.wordsPerLine || 3),
    [words, style.wordsPerLine],
  );
  const direction = useMemo(() => detectTextDirection(words), [words]);

  const activeChunk = chunks.find(
    (c) => currentMs >= c.startMs - 80 && currentMs <= c.endMs + 140,
  );

  if (!activeChunk) return null;

  // Safe zone positioning adapted to 9:16 Shorts vs 16:9 / 1:1
  const topOffset =
    style.position === "top"
      ? isLandscape
        ? "10%"
        : "18%"
      : style.position === "bottom"
        ? isLandscape
          ? "76%"
          : isSquare
            ? "72%"
            : "64%"
        : "50%";

  const horizontalInsets = isLandscape
    ? { left: 96, right: 96 }
    : isSquare
      ? { left: 64, right: 64 }
      : { left: 52, right: 132 };

  const chunkStartFrame = Math.floor((activeChunk.startMs / 1000) * fps);
  const popProgress = spring({
    frame: Math.max(0, frame - chunkStartFrame),
    fps,
    config: { damping: 14, stiffness: 220, mass: 0.6 },
  });

  const hasCustomDarkBox =
    style.backgroundColor &&
    style.backgroundColor !== "rgba(0,0,0,0.45)" &&
    style.backgroundColor !== "rgba(4, 6, 12, 0.76)";

  return (
    <div
      dir={direction}
      style={{
        position: "absolute",
        left: horizontalInsets.left,
        right: horizontalInsets.right,
        top: topOffset,
        transform: `translateY(-50%) scale(${0.92 + popProgress * 0.08})`,
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        alignItems: "center",
        gap: "10px 18px",
        padding: lightBackground || hasCustomDarkBox ? "14px 24px" : "8px 16px",
        borderRadius: 18,
        backgroundColor: lightBackground
          ? "rgba(15, 23, 42, 0.88)"
          : hasCustomDarkBox
            ? style.backgroundColor
            : "rgba(4, 6, 12, 0.24)",
        boxShadow: lightBackground
          ? "0 12px 28px rgba(15, 23, 42, 0.25)"
          : hasCustomDarkBox
            ? "0 12px 32px rgba(0, 0, 0, 0.45)"
            : "none",
        zIndex: 35,
      }}
    >
      {activeChunk.words.map((w, idx) => {
        const isActive = currentMs >= w.startMs && currentMs <= w.endMs + 60;
        const wordStartFrame = Math.floor((w.startMs / 1000) * fps);
        const wordSpring = isActive
          ? spring({
              frame: Math.max(0, frame - wordStartFrame),
              fps,
              config: { damping: 14, stiffness: 260, mass: 0.45 },
            })
          : 0;
        const wordText = style.uppercase ? w.word.toUpperCase() : w.word;
        return (
          <span
            key={`${w.startMs}-${idx}`}
            style={{
              fontFamily: style.fontFamily || "Inter, system-ui, sans-serif",
              fontSize: style.fontSize || 60,
              fontWeight: 900,
              lineHeight: 1.12,
              letterSpacing: "0.01em",
              padding: "2px 6px",
              transformOrigin: "center bottom",
              color: isActive ? style.highlightColor || "#FACC15" : style.textColor || "#FFFFFF",
              transform: `translateY(${-wordSpring * 4}px) scale(${1 + wordSpring * 0.08})`,
              WebkitTextStroke: `2.5px ${style.strokeColor || "#000000"}`,
              textShadow: isActive
                ? `0 0 18px ${style.highlightColor || "#FACC15"}88, 0 5px 14px rgba(0,0,0,0.9)`
                : `0 5px 14px rgba(0,0,0,0.85)`,
              display: "inline-block",
            }}
          >
            {wordText}
          </span>
        );
      })}
    </div>
  );
};
