import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { VisualFx } from "@video-gen/shared";

const SPEED_RAYS = Array.from({ length: 16 }, (_, i) => ({
  angle: i * 22.5,
  len: i % 2 === 0 ? 340 : 240,
}));

const EMBERS = Array.from({ length: 14 }, (_, i) => ({
  x: ((i * 83) % 88) + 6,
  speed: (i % 4) * 4 + 8,
  size: (i % 3) * 4 + 6,
  phase: i * 17,
}));

export const SceneVisualFx: React.FC<{
  fx: VisualFx;
  accentColor: string;
}> = ({ fx, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (fx === "none") return null;

  if (fx === "shockwave_ring") {
    const p = spring({ frame, fps, config: { damping: 18, stiffness: 90 } });
    const radius = interpolate(p, [0, 1], [60, 620]);
    const opacity = interpolate(p, [0, 0.2, 1], [0.85, 0.65, 0]);
    return (
      <AbsoluteFill style={{ pointerEvents: "none", zIndex: 26 }}>
        <svg viewBox="0 0 1080 1920" width="100%" height="100%">
          <circle
            cx="540"
            cy="720"
            r={radius}
            fill="none"
            stroke={accentColor}
            strokeWidth={14 * (1 - p * 0.7)}
            opacity={opacity}
          />
          <circle
            cx="540"
            cy="720"
            r={radius * 0.68}
            fill="none"
            stroke="#FFFFFF"
            strokeWidth={6 * (1 - p * 0.7)}
            opacity={opacity * 0.7}
          />
        </svg>
      </AbsoluteFill>
    );
  }

  if (fx === "speed_lines") {
    const pulse = 0.35 + Math.abs(Math.sin(frame * 0.45)) * 0.35;
    return (
      <AbsoluteFill style={{ pointerEvents: "none", zIndex: 26, opacity: pulse }}>
        <svg viewBox="0 0 1080 1920" width="100%" height="100%">
          <g transform="translate(540, 740)">
            {SPEED_RAYS.map((ray, idx) => {
              const offset = ((frame * 18 + idx * 35) % 180) + 320;
              return (
                <g key={ray.angle} transform={`rotate(${ray.angle})`}>
                  <line
                    x1={offset}
                    y1={0}
                    x2={offset + ray.len}
                    y2={0}
                    stroke={idx % 2 === 0 ? accentColor : "#FFFFFF"}
                    strokeWidth={idx % 3 === 0 ? 7 : 4}
                    strokeLinecap="round"
                  />
                </g>
              );
            })}
          </g>
        </svg>
      </AbsoluteFill>
    );
  }

  if (fx === "lightning") {
    const flash = frame % 28 < 4 ? 0.92 : frame % 28 === 5 ? 0.45 : 0;
    if (flash === 0) return null;
    const xShift = ((frame * 73) % 360) - 180;
    return (
      <AbsoluteFill style={{ pointerEvents: "none", zIndex: 27, opacity: flash }}>
        <svg viewBox="0 0 1080 1920" width="100%" height="100%">
          <polyline
            points={`${540 + xShift},120 ${470 + xShift},420 ${580 + xShift},460 ${490 + xShift},820 ${560 + xShift},860 ${460 + xShift},1160`}
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="12"
            strokeLinejoin="round"
          />
          <polyline
            points={`${540 + xShift},120 ${470 + xShift},420 ${580 + xShift},460 ${490 + xShift},820 ${560 + xShift},860 ${460 + xShift},1160`}
            fill="none"
            stroke={accentColor}
            strokeWidth="24"
            strokeLinejoin="round"
            opacity="0.45"
          />
        </svg>
      </AbsoluteFill>
    );
  }

  if (fx === "floating_embers") {
    return (
      <AbsoluteFill style={{ pointerEvents: "none", zIndex: 26 }}>
        {EMBERS.map((e, i) => {
          const y = 1650 - ((frame * e.speed + e.phase * 12) % 1450);
          const x = e.x + Math.sin(frame * 0.08 + i) * 3;
          const op = interpolate(y, [200, 500, 1400, 1650], [0, 0.85, 0.85, 0], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          return (
            <div
              key={i}
              style={{
                position: "absolute",
                left: `${x}%`,
                top: y,
                width: e.size,
                height: e.size,
                borderRadius: "50%",
                backgroundColor: i % 2 === 0 ? accentColor : "#FB923C",
                opacity: op,
              }}
            />
          );
        })}
      </AbsoluteFill>
    );
  }

  // light_burst
  const burstOpacity = interpolate(frame, [0, 6, 24], [0.7, 0.45, 0.25], {
    extrapolateRight: "clamp",
  });
  return (
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        zIndex: 25,
        opacity: burstOpacity,
        background: `radial-gradient(circle at 50% 42%, ${accentColor}55 0%, transparent 62%)`,
      }}
    />
  );
};
