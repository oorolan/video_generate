import React from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";

interface CaptionLine {
  words: string[];
  start: number;
  end: number;
  highlight: number[];
  size: number;
  y: number;
  /** frames between words */
  gap?: number;
}

const LINES: CaptionLine[] = [
  { words: ["Un", "día", "cualquiera..."], start: 6, end: 52, highlight: [], size: 84, y: 1640, gap: 5 },
  { words: ["...hasta", "que", "la", "Tierra", "empezó", "a", "FRENAR."], start: 56, end: 100, highlight: [6], size: 80, y: 1640, gap: 4 },
  { words: ["¡CORRE,", "ALEX!"], start: 112, end: 172, highlight: [0], size: 124, y: 1560, gap: 7 },
  { words: ["Y", "el", "SOL", "dejó", "de", "moverse."], start: 192, end: 238, highlight: [2], size: 84, y: 1640, gap: 5 },
];

const FONT = "'Segoe UI Black', 'Arial Black', Impact, sans-serif";

export const Captions: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const line = LINES.find((l) => frame >= l.start && frame <= l.end);
  if (!line) return null;
  const gap = line.gap ?? 5;
  const outro = Math.max(0, Math.min(1, (frame - (line.end - 5)) / 5));
  // split into rows of at most 3 words (or all words if short)
  const rows: { w: string; idx: number }[][] = [];
  const perRow = line.size > 120 ? 2 : 4;
  line.words.forEach((w, idx) => {
    if (idx % perRow === 0) rows.push([]);
    rows[rows.length - 1]!.push({ w, idx });
  });
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: line.y - 150,
        height: 300,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        opacity: 1 - outro,
        transform: `translateY(${outro * 16}px)`,
        pointerEvents: "none",
      }}
    >
      {rows.map((row, ri) => (
        <div key={ri} style={{ display: "flex", gap: line.size * 0.42, justifyContent: "center" }}>
          {row.map(({ w, idx }) => {
            const t = spring({ frame: frame - line.start - idx * gap, fps, config: { damping: 11, stiffness: 190, mass: 0.7 } });
            const hl = line.highlight.includes(idx);
            return (
              <span
                key={idx}
                style={{
                  display: "inline-block",
                  fontFamily: FONT,
                  fontSize: line.size,
                  fontWeight: 900,
                  letterSpacing: 1,
                  color: hl ? "#ffd23f" : "#ffffff",
                  WebkitTextStroke: `${Math.max(8, line.size * 0.1)}px #0d1230`,
                  paintOrder: "stroke fill",
                  textShadow: "0 8px 0 rgba(13,18,48,0.55)",
                  transform: `scale(${0.2 + 0.8 * t}) rotate(${(1 - t) * (idx % 2 ? 6 : -6)}deg) translateY(${(1 - t) * 40}px)`,
                  opacity: Math.min(1, t * 2),
                }}
              >
                {w}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
};
