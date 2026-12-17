import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import type { SceneMood } from "@video-gen/shared";

const MOOD_GRADIENTS: Record<SceneMood, [string, string, string]> = {
  celestial: ["#0b1026", "#1e1b4b", "#4c1d95"],
  mystery: ["#09090b", "#1e1b4b", "#0f172a"],
  energy: ["#1a0b2e", "#7c2d12", "#0f172a"],
  tech: ["#020617", "#0f172a", "#0c4a6e"],
  nature: ["#052e16", "#064e3b", "#0f172a"],
  dramatic: ["#090d16", "#31102f", "#1e1b4b"],
};

const PARTICLES = Array.from({ length: 18 }, (_, i) => ({
  id: i,
  x: ((i * 137) % 90) + 5,
  y: ((i * 73) % 85) + 5,
  size: (i % 4) * 4 + 6,
  speed: (i % 3) * 0.45 + 0.35,
  phase: i * 0.9,
}));

export const AnimatedStageBackdrop: React.FC<{
  mood: SceneMood;
  accentColor: string;
}> = ({ mood, accentColor }) => {
  const frame = useCurrentFrame();
  const [c1, c2, c3] = MOOD_GRADIENTS[mood] || MOOD_GRADIENTS.dramatic;
  const rayRotation = interpolate(frame, [0, 300], [0, 36]);
  const ringScale = 1 + Math.sin(frame / 22) * 0.06;

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 50% 35%, ${c2} 0%, ${c1} 55%, ${c3} 100%)`,
        overflow: "hidden",
      }}
    >
      {/* Volumetric light rays */}
      <div
        style={{
          position: "absolute",
          top: "-25%",
          left: "-25%",
          width: "150%",
          height: "150%",
          background: `conic-gradient(from 0deg at 50% 42%, transparent 0deg, ${accentColor}16 20deg, transparent 42deg, transparent 90deg, ${accentColor}12 115deg, transparent 140deg, transparent 210deg, ${accentColor}16 235deg, transparent 260deg)`,
          transform: `rotate(${rayRotation}deg)`,
          pointerEvents: "none",
        }}
      />

      {/* Glowing focal aura behind character/figure */}
      <div
        style={{
          position: "absolute",
          top: "36%",
          left: "50%",
          width: 720,
          height: 720,
          transform: `translate(-50%, -50%) scale(${ringScale})`,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${accentColor}33 0%, ${accentColor}0d 45%, transparent 70%)`,
          pointerEvents: "none",
        }}
      />

      {/* Layered cinematic horizon & mountain/temple silhouettes */}
      <svg
        viewBox="0 0 1080 1920"
        preserveAspectRatio="none"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
          opacity: 0.78,
        }}
      >
        <path
          d="M 0 1320 Q 220 1160 440 1270 T 860 1190 L 1080 1260 L 1080 1920 L 0 1920 Z"
          fill={c3}
          opacity="0.55"
        />
        <path
          d="M 0 1440 Q 280 1340 540 1430 T 1080 1370 L 1080 1920 L 0 1920 Z"
          fill="#050814"
          opacity="0.72"
        />
        <path
          d="M 0 1580 Q 360 1510 720 1575 T 1080 1545 L 1080 1920 L 0 1920 Z"
          fill="#02040a"
          opacity="0.92"
        />
      </svg>

      {/* Atmospheric horizon mist */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: "45%",
          background: `linear-gradient(180deg, transparent 0%, ${accentColor}12 45%, rgba(2,4,10,0.92) 100%)`,
          pointerEvents: "none",
        }}
      />

      {/* Floating sparkles / bokeh particles */}
      {PARTICLES.map((p) => {
        const dy = Math.sin(frame * 0.04 * p.speed + p.phase) * 26;
        const dx = Math.cos(frame * 0.03 * p.speed + p.phase) * 16;
        const opacity = 0.25 + (Math.sin(frame * 0.08 + p.phase) + 1) * 0.25;
        return (
          <div
            key={p.id}
            style={{
              position: "absolute",
              left: `${p.x}%`,
              top: `${p.y}%`,
              width: p.size,
              height: p.size,
              borderRadius: "50%",
              backgroundColor: p.id % 2 === 0 ? accentColor : "#FFFFFF",
              opacity,
              transform: `translate3d(${dx}px, ${dy}px, 0)`,
              boxShadow: `0 0 14px ${accentColor}88`,
            }}
          />
        );
      })}
    </AbsoluteFill>
  );
};
