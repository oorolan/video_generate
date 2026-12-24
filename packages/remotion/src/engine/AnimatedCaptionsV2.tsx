import React from "react";
import type { SubtitleStyle, WordTiming } from "@video-gen/shared";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";

interface CaptionPhrase {
  words: WordTiming[];
  startMs: number;
  endMs: number;
}

function groupWordsIntoPhrases(words: WordTiming[], wordsPerLine: number): CaptionPhrase[] {
  if (words.length === 0) return [];
  const limit = Math.max(2, Math.min(5, wordsPerLine));
  const phrases: CaptionPhrase[] = [];
  let buf: WordTiming[] = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    buf.push(w);
    const endsSentence = /[.!?…,:;]$/.test(w.word.trim());
    const nextPause =
      i + 1 < words.length ? words[i + 1]!.startMs - w.endMs > 280 : true;
    const hitLimit = buf.length >= limit && (!nextPause ? buf.length >= limit : true);
    if (endsSentence || nextPause || hitLimit || i === words.length - 1) {
      phrases.push({
        words: buf,
        startMs: buf[0]!.startMs,
        endMs: buf[buf.length - 1]!.endMs + 140,
      });
      buf = [];
    }
  }
  return phrases;
}

/**
 * Kinetic word-by-word captions rendered from real TTS/Whisper WordTiming timestamps.
 * Wide flex gap prevents thick text strokes from touching between adjacent words.
 */
export const AnimatedCaptionsV2: React.FC<{
  words: WordTiming[];
  style: SubtitleStyle;
  width: number;
  height: number;
}> = ({ words, style, width, height }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentMs = (frame / fps) * 1000;

  const phrases = React.useMemo(
    () => groupWordsIntoPhrases(words, style.wordsPerLine ?? 3),
    [words, style.wordsPerLine],
  );
  const active = phrases.find((p) => currentMs >= p.startMs - 80 && currentMs <= p.endMs);
  if (!active) return null;

  const isWide = width > height;
  const baseSize = Math.round(height * (isWide ? 0.044 : 0.042));
  const scaledStyleSize = style.fontSize
    ? Math.round(style.fontSize * (isWide ? Math.min(0.75, height / 1450) : 1))
    : baseSize;
  const fontSize = isWide
    ? Math.max(28, Math.min(54, scaledStyleSize))
    : Math.max(38, Math.min(84, style.fontSize || baseSize));
  const strokePx = Math.max(4, Math.round(fontSize * 0.11));
  const topPx =
    style.position === "top"
      ? Math.round(height * (isWide ? 0.075 : 0.11))
      : style.position === "center"
        ? Math.round(height * 0.46)
        : Math.round(height * (isWide ? 0.80 : 0.77));

  return (
    <div
      style={{
        position: "absolute",
        left: Math.round(width * 0.06),
        right: Math.round(width * 0.06),
        top: topPx,
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        alignItems: "center",
        columnGap: Math.round(fontSize * 0.44),
        rowGap: Math.round(fontSize * 0.18),
        pointerEvents: "none",
        zIndex: 40,
      }}
    >
      {active.words.map((w, idx) => {
        const wordStartFrame = Math.floor((w.startMs / 1000) * fps);
        const pop = spring({
          frame: Math.max(0, frame - wordStartFrame),
          fps,
          config: { damping: 12, stiffness: 210, mass: 0.65 },
        });
        const isCurrent = currentMs >= w.startMs - 40 && currentMs <= w.endMs + 40;
        const spoken = currentMs >= w.startMs - 60;
        const display = style.uppercase ? w.word.toUpperCase() : w.word;
        return (
          <span
            key={`${w.startMs}-${idx}`}
            style={{
              display: "inline-block",
              paddingInline: 3,
              fontFamily: style.fontFamily || "'Segoe UI Black', 'Arial Black', Impact, sans-serif",
              fontSize,
              fontWeight: 900,
              lineHeight: 1.08,
              color: isCurrent ? style.highlightColor || "#FFD23F" : style.textColor || "#FFFFFF",
              WebkitTextStroke: `${strokePx}px ${style.strokeColor || "#0D1230"}`,
              paintOrder: "stroke fill",
              textShadow: "0 6px 14px rgba(4, 6, 18, 0.85)",
              opacity: spoken ? Math.min(1, 0.72 + pop * 0.28) : 0.82,
              transform: spoken
                ? `scale(${isCurrent ? 0.94 + pop * 0.16 : 0.9 + pop * 0.1}) translateY(${(1 - pop) * 26}px)`
                : "scale(0.92)",
            }}
          >
            {display}
          </span>
        );
      })}
    </div>
  );
};
