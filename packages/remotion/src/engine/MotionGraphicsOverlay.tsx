import React from "react";
import {
  sanitizeVectorSvg,
  type MotionGraphicSpec,
  type ScreenRegion,
  type StorySceneProp,
  type SvgSubjectMotion,
} from "@video-gen/shared";
import { interpolate, spring, useVideoConfig } from "remotion";
import { clamp, lerp } from "./math.js";

export interface MotionGraphicsOverlayProps {
  localFrame: number;
  durationInFrames: number;
  triggerOffsetFrames?: number;
  spec?: MotionGraphicSpec;
  sceneProp?: StorySceneProp;
  propText?: string;
  propSvgMarkup?: string;
  propRegion?: ScreenRegion;
  svgMotion?: SvgSubjectMotion;
  accentColor: string;
  viewportWidth: number;
  viewportHeight: number;
}

function wrapQuoteLines(text: string, maxCharsPerLine = 32, maxLines = 3): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]!;
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
      } else {
        lines.push(word.slice(0, maxCharsPerLine - 1) + "…");
      }
      if (lines.length >= maxLines) {
        const lastIdx = lines.length - 1;
        if (!lines[lastIdx]!.endsWith("…")) {
          lines[lastIdx] = `${lines[lastIdx]!.slice(0, maxCharsPerLine - 1)}…`;
        }
        return lines;
      }
      current = candidate.length > maxCharsPerLine && current ? word : "";
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

/**
 * Integrated animated 2.5D motion graphics (planet rotation, animated bar charts,
 * comparison scales, kinetic formulas, timeline/map arcs, and scene props).
 */
export const MotionGraphicsOverlay: React.FC<MotionGraphicsOverlayProps> = ({
  localFrame,
  durationInFrames,
  triggerOffsetFrames = 0,
  spec,
  sceneProp = "none",
  propText,
  propSvgMarkup,
  propRegion = "upper_right",
  svgMotion = "float",
  accentColor,
  viewportWidth,
  viewportHeight,
}) => {
  const { fps } = useVideoConfig();
  const cleanPropSvg = React.useMemo(
    () =>
      propSvgMarkup
        ? sanitizeVectorSvg(propSvgMarkup, {
            defaultViewBox: "0 0 360 360",
            preserveAspectRatio: "xMidYMid meet",
            idPrefix: "mgprop",
          })
        : null,
    [propSvgMarkup],
  );
  const animFrame = localFrame - triggerOffsetFrames;
  if (animFrame < 0) {
    return null;
  }
  const animDuration = Math.max(10, durationInFrames - triggerOffsetFrames);
  const enter = spring({
    frame: animFrame,
    fps,
    config: { damping: 14, stiffness: 150, mass: 0.75 },
  });
  const fadeOut = interpolate(
    localFrame,
    [Math.max(triggerOffsetFrames + 8, durationInFrames - 8), durationInFrames],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const opacity = clamp(enter * fadeOut);
  const isWide = viewportWidth > viewportHeight;
  const resolveAnchor = (): { cx: number; cy: number } => {
    if (propRegion === "left" || propRegion === "upper_left") {
      return { cx: viewportWidth * 0.28, cy: viewportHeight * (propRegion === "upper_left" ? 0.27 : 0.42) };
    }
    if (propRegion === "right" || propRegion === "upper_right") {
      return { cx: viewportWidth * 0.72, cy: viewportHeight * (propRegion === "upper_right" ? 0.27 : 0.42) };
    }
    return { cx: isWide ? viewportWidth * 0.68 : viewportWidth * 0.5, cy: isWide ? viewportHeight * 0.4 : viewportHeight * 0.26 };
  };
  const { cx, cy } = resolveAnchor();

  const kind = spec?.kind ?? "none";

  const renderObjectSvgProp = () => {
    if (!cleanPropSvg || kind !== "none") return null;
    const vbMatch = cleanPropSvg.match(/viewBox\s*=\s*["']([^"']+)["']/i);
    const propViewBox = vbMatch?.[1] || "0 0 360 360";
    const inner = cleanPropSvg.replace(/^<svg[^>]*>|<\/svg>$/gi, "");
    const size = Math.round(Math.min(viewportWidth, viewportHeight) * (isWide ? 0.36 : 0.38));
    const dy =
      svgMotion === "pulse"
        ? Math.sin(animFrame * 0.16) * 8
        : svgMotion === "shake"
          ? Math.sin(animFrame * 1.4) * 6
          : Math.sin(animFrame * 0.11) * 14;
    const sc =
      (0.7 + 0.3 * enter) *
      (svgMotion === "pulse" ? 1 + Math.sin(animFrame * 0.2) * 0.05 : 1);
    return (
      <g
        transform={`translate(${cx - (size * sc) / 2} ${cy - (size * sc) / 2 + dy}) scale(${sc})`}
        opacity={opacity}
        style={{ filter: "drop-shadow(0 14px 24px rgba(2,6,23,0.42))" }}
      >
        <svg width={size} height={size} viewBox={propViewBox}>
          <g dangerouslySetInnerHTML={{ __html: inner }} />
        </svg>
      </g>
    );
  };

  const renderMotionGraphic = () => {
    if (kind === "planet_rotation") {
      const rot = animFrame * 1.6;
      const slowFactor = Math.max(0.15, 1 - animFrame / Math.max(30, animDuration));
      return (
        <g transform={`translate(${cx} ${cy}) scale(${0.72 + 0.28 * enter})`} opacity={opacity}>
          <circle cx={0} cy={0} r={165} fill="none" stroke={accentColor} strokeWidth={4} strokeDasharray="16 12" opacity={0.45} transform={`rotate(${rot * 0.5})`} />
          <g transform="rotate(-18)">
            <line x1={0} y1={-195} x2={0} y2={195} stroke="#f8fafc" strokeWidth={4} strokeDasharray="8 8" opacity={0.65} />
            <circle cx={0} cy={0} r={120} fill="#1d4ed8" stroke="#0f172a" strokeWidth={6} />
            <clipPath id="mg-planet">
              <circle cx={0} cy={0} r={117} />
            </clipPath>
            <g clipPath="url(#mg-planet)" transform={`translate(${((animFrame * 3.5 * slowFactor) % 240) - 120} 0)`}>
              <path d="M -90 -50 C -60 -70, -10 -40, 10 -10 C 30 20, -20 65, -70 40 Z" fill="#22c55e" opacity={0.9} />
              <path d="M 70 -70 C 110 -50, 130 10, 95 45 C 65 55, 45 -20, 70 -70 Z" fill="#4ade80" opacity={0.85} />
            </g>
            <ellipse cx={-36} cy={-38} rx={44} ry={26} fill="#ffffff" opacity={0.18} transform="rotate(-28 -36 -38)" />
            <path d="M -145 0 A 145 48 0 0 0 145 0" fill="none" stroke="#facc15" strokeWidth={7} strokeLinecap="round" />
            <polygon points="145,-12 166,2 138,14" fill="#facc15" />
          </g>
          {spec?.title && (
            <text x={0} y={205} textAnchor="middle" fill="#ffffff" fontSize={34} fontWeight={900} stroke="#0f172a" strokeWidth={8} paintOrder="stroke">
              {spec.title}
            </text>
          )}
        </g>
      );
    }

    if (kind === "bar_chart" && spec?.items && spec.items.length > 0) {
      const items = spec.items.slice(0, 4);
      const maxVal = Math.max(1, ...items.map((it) => it.value));
      const bw = 96;
      const gap = 36;
      const totalW = items.length * bw + (items.length - 1) * gap;
      return (
        <g transform={`translate(${cx} ${cy + 40}) scale(${0.75 + 0.25 * enter})`} opacity={opacity}>
          {spec.title && (
            <text x={0} y={-170} textAnchor="middle" fill="#ffffff" fontSize={36} fontWeight={900} stroke="#0f172a" strokeWidth={8} paintOrder="stroke">
              {spec.title}
            </text>
          )}
          <line x1={-totalW / 2 - 20} y1={110} x2={totalW / 2 + 20} y2={110} stroke="#ffffff" strokeWidth={5} strokeLinecap="round" />
          {items.map((it, idx) => {
            const prog = spring({
              frame: Math.max(0, animFrame - idx * 5),
              fps,
              config: { damping: 14, stiffness: 120 },
            });
            const h = Math.max(38, (it.value / maxVal) * 210 * prog);
            const x = -totalW / 2 + idx * (bw + gap);
            const shown = Math.round(it.value * prog);
            return (
              <g key={idx} transform={`translate(${x} 110)`}>
                <rect x={0} y={-h} width={bw} height={h} rx={12} fill={idx === 0 ? accentColor : "#38bdf8"} stroke="#0f172a" strokeWidth={5} />
                <text x={bw / 2} y={-h - 18} textAnchor="middle" fill="#facc15" fontSize={28} fontWeight={900} stroke="#0f172a" strokeWidth={6} paintOrder="stroke">
                  {shown}{it.unit || ""}
                </text>
                <text x={bw / 2} y={38} textAnchor="middle" fill="#ffffff" fontSize={24} fontWeight={800} stroke="#0f172a" strokeWidth={6} paintOrder="stroke">
                  {it.label.slice(0, 14)}
                </text>
              </g>
            );
          })}
        </g>
      );
    }

    if (kind === "formula_card" || (kind === "comparison" && (!spec?.items || spec.items.length < 2))) {
      const label = spec?.formula || spec?.title || "";
      if (!label) return null;
      return (
        <g transform={`translate(${cx} ${cy}) scale(${0.75 + 0.25 * enter})`} opacity={opacity}>
          <rect x={-260} y={-68} width={520} height={136} rx={26} fill="#1e293b" fillOpacity={0.86} stroke={accentColor} strokeWidth={6} />
          <text x={0} y={-6} textAnchor="middle" fill="#facc15" fontSize={44} fontWeight={900}>
            {label.slice(0, 26)}
          </text>
          {spec?.subtitle && (
            <text x={0} y={40} textAnchor="middle" fill="#e2e8f0" fontSize={26} fontWeight={700}>
              {spec.subtitle.slice(0, 42)}
            </text>
          )}
        </g>
      );
    }

    if (kind === "comparison" && spec?.items && spec.items.length >= 2) {
      const [a, b] = spec.items;
      const tilt = Math.sin(animFrame * 0.08) * 4;
      return (
        <g transform={`translate(${cx} ${cy}) scale(${0.78 + 0.22 * enter})`} opacity={opacity}>
          {spec.title && (
            <text x={0} y={-140} textAnchor="middle" fill="#ffffff" fontSize={34} fontWeight={900} stroke="#0f172a" strokeWidth={8} paintOrder="stroke">
              {spec.title}
            </text>
          )}
          <g transform={`rotate(${tilt})`}>
            <line x1={-190} y1={0} x2={190} y2={0} stroke={accentColor} strokeWidth={8} strokeLinecap="round" />
            <rect x={-230} y={-78} width={170} height={92} rx={16} fill="#2563eb" stroke="#0f172a" strokeWidth={5} />
            <text x={-145} y={-24} textAnchor="middle" fill="#ffffff" fontSize={26} fontWeight={900}>
              {a!.label.slice(0, 12)}
            </text>
            <rect x={60} y={-78} width={170} height={92} rx={16} fill="#f59e0b" stroke="#0f172a" strokeWidth={5} />
            <text x={145} y={-24} textAnchor="middle" fill="#0f172a" fontSize={26} fontWeight={900}>
              {b!.label.slice(0, 12)}
            </text>
          </g>
        </g>
      );
    }

    if (kind === "timeline_arc" || kind === "map_route") {
      const prog = clamp(animFrame / Math.max(16, animDuration * 0.75));
      const bx = lerp(-210, 210, prog);
      const by = -Math.sin(prog * Math.PI) * 90;
      return (
        <g transform={`translate(${cx} ${cy + 20}) scale(${0.78 + 0.22 * enter})`} opacity={opacity}>
          {spec?.title && (
            <text x={0} y={-145} textAnchor="middle" fill="#ffffff" fontSize={34} fontWeight={900} stroke="#0f172a" strokeWidth={8} paintOrder="stroke">
              {spec.title}
            </text>
          )}
          <path d="M -210 0 Q 0 -180 210 0" fill="none" stroke="#94a3b8" strokeWidth={7} strokeDasharray="14 10" />
          <circle cx={-210} cy={0} r={14} fill="#478ba8ff" stroke="#0f172a" strokeWidth={4} />
          <circle cx={210} cy={0} r={14} fill={accentColor} stroke="#0f172a" strokeWidth={4} />
          <circle cx={bx} cy={by} r={18} fill="#facc15" stroke="#0f172a" strokeWidth={5} />
        </g>
      );
    }
    return null;
  };

  const renderProp = () => {
    if (sceneProp === "quote_scroll" && propText) {
      const lines = wrapQuoteLines(propText, 30, 3);
      const lineHeight = 34;
      const boxHeight = Math.max(120, 54 + lines.length * lineHeight);
      const startY = -((lines.length - 1) * lineHeight) / 2 + 8;
      return (
        <g transform={`translate(${cx} ${cy - 30}) scale(${0.78 + 0.22 * enter})`} opacity={opacity}>
          <rect
            x={-300}
            y={-boxHeight / 2}
            width={600}
            height={boxHeight}
            rx={22}
            fill="#fef3c7"
            stroke="#78350f"
            strokeWidth={6}
          />
          <text textAnchor="middle" fill="#451a03" fontSize={26} fontWeight={800}>
            {lines.map((line, idx) => (
              <tspan key={idx} x={0} y={startY + idx * lineHeight}>
                {line}
              </tspan>
            ))}
          </text>
        </g>
      );
    }
    if (sceneProp === "hourglass") {
      const tilt = Math.sin(animFrame * 0.12) * 8;
      return (
        <g transform={`translate(${viewportWidth * 0.8} ${cy}) rotate(${tilt}) scale(${0.7 + 0.3 * enter})`} opacity={opacity}>
          <polygon points="-44,-66 44,-66 0,0" fill="#bae6fd" stroke="#0f172a" strokeWidth={5} />
          <polygon points="0,0 44,66 -44,66" fill="#fde047" stroke="#0f172a" strokeWidth={5} />
          <rect x={-52} y={-76} width={104} height={12} rx={4} fill="#92400e" stroke="#0f172a" strokeWidth={4} />
          <rect x={-52} y={64} width={104} height={12} rx={4} fill="#92400e" stroke="#0f172a" strokeWidth={4} />
        </g>
      );
    }
    return null;
  };

  return (
    <g>
      {renderMotionGraphic()}
      {renderObjectSvgProp()}
      {renderProp()}
    </g>
  );
};
