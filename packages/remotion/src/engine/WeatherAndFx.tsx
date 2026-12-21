import React from "react";
import type { StoryAtmosphere, VisualFx, WeatherEffect } from "@video-gen/shared";
import { hash, lerp, mixColor, mod, smoothstep } from "./math.js";
import { resolveBiomePalette, type StageCamera } from "./BiomeStage.js";

export interface WeatherLayerProps {
  frame: number;
  atmosphere: StoryAtmosphere;
  timeMood: number;
  weather: WeatherEffect;
  wind: number;
  quake: number;
  isMoving: boolean;
  isRunning: boolean;
  groundY: number;
  visualFx: VisualFx;
  accentColor: string;
  cam: StageCamera;
}

/**
 * Environmental particles, footstep dust, weather (rain/snow/leaves/embers/sparks),
 * speed lines, quake debris, and cinematic color grade.
 */
export const WeatherAndFx: React.FC<WeatherLayerProps> = ({
  frame,
  atmosphere,
  timeMood,
  weather,
  wind,
  quake,
  isMoving,
  isRunning,
  groundY,
  visualFx,
  accentColor,
  cam,
}) => {
  const P = resolveBiomePalette(atmosphere, timeMood);
  const TW = 3200;

  return (
    <g>
      {/* Footstep dust clouds when walking/running */}
      {isMoving &&
        Array.from({ length: 6 }, (_, k) => {
          const stepFrames = isRunning ? 8 : 15;
          const age = mod(frame + k * 2, stepFrames);
          const t = age / stepFrames;
          const x = 420 - (24 + 55 * hash(k, 1)) * t - k * 14;
          const y = groundY - 8 - (14 + 34 * hash(k, 2)) * Math.sqrt(t);
          const r = (10 + 20 * hash(k, 3)) * (isRunning ? 1.15 : 0.65) * (0.5 + t);
          return <circle key={k} cx={x} cy={y} r={r} fill={P.haze} opacity={0.48 * (1 - t)} />;
        })}

      {/* Speed lines during sprint or speed_lines FX */}
      {(isRunning || visualFx === "speed_lines") && (
        <g style={{ mixBlendMode: "screen" }}>
          {Array.from({ length: 18 }, (_, i) => {
            const len = 240 + 380 * hash(i, 21);
            const sp = 90 + 80 * hash(i, 22);
            const x = mod(hash(i, 23) * TW - frame * sp, TW) - 800;
            const y = 320 + hash(i, 24) * 1260;
            return (
              <rect
                key={i}
                x={x}
                y={y}
                width={len}
                height={3 + 4 * hash(i, 25)}
                rx={3}
                fill="#fff6e0"
                opacity={0.18 * (0.4 + 0.6 * hash(i, 26))}
              />
            );
          })}
        </g>
      )}

      {/* Leaves */}
      {(weather === "leaves" || (weather === "windy" && wind > 0.25)) &&
        Array.from({ length: 34 }, (_, i) => {
          const p = lerp(0.6, 1.8, hash(i, 6));
          const drift = frame * (4 + wind * 18);
          const x = mod(hash(i, 7) * TW - cam.camX * p * 0.85 - drift * p, TW) - 800;
          const y = 200 + hash(i, 8) * 1400 + Math.sin(frame * 0.1 + i) * 34;
          const spin = frame * (4 + 8 * hash(i, 11)) + i * 35;
          const col = i % 3 === 0 ? P.leafHi : i % 2 === 0 ? P.leafLight : "#e07a3a";
          return (
            <g key={i} transform={`translate(${x} ${y}) rotate(${spin}) scale(${p * 0.7})`}>
              <path d="M 0 -20 C 16 -10, 16 10, 0 22 C -16 10, -16 -10, 0 -20 Z" fill={col} />
            </g>
          );
        })}

      {/* Rain */}
      {weather === "rain" &&
        Array.from({ length: 55 }, (_, i) => {
          const x = mod(hash(i, 101) * 1600 - frame * 14 - cam.camX * 0.7, 1600) - 200;
          const y = mod(hash(i, 102) * 2100 + frame * 44, 2100) - 100;
          return (
            <line
              key={i}
              x1={x}
              y1={y}
              x2={x - 16}
              y2={y + 64}
              stroke="#bae6fd"
              strokeWidth={2.5}
              opacity={0.42 + 0.3 * hash(i, 103)}
              strokeLinecap="round"
            />
          );
        })}

      {/* Snow */}
      {weather === "snow" &&
        Array.from({ length: 48 }, (_, i) => {
          const x = mod(hash(i, 111) * 1600 - frame * (2 + wind * 6) + Math.sin(frame * 0.08 + i) * 24, 1600) - 200;
          const y = mod(hash(i, 112) * 2100 + frame * (5 + hash(i, 113) * 5), 2100) - 100;
          return <circle key={i} cx={x} cy={y} r={3 + hash(i, 114) * 5} fill="#ffffff" opacity={0.78} />;
        })}

      {/* Embers / Sparks */}
      {(weather === "embers" || weather === "sparks" || visualFx === "floating_embers") &&
        Array.from({ length: 32 }, (_, i) => {
          const x = mod(hash(i, 121) * 1600 - frame * 5 + Math.sin(frame * 0.1 + i) * 32, 1600) - 200;
          const y = 2000 - mod(hash(i, 122) * 1900 + frame * (6 + hash(i, 123) * 8), 1900);
          return (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={2.5 + hash(i, 124) * 4.5}
              fill={i % 2 === 0 ? "#fde047" : "#fb7185"}
              opacity={0.45 + 0.55 * Math.sin(frame * 0.25 + i)}
            />
          );
        })}

      {/* Clear ambient subtle bokeh motes (clean editorial depth without clutter) */}
      {weather === "clear" &&
        Array.from({ length: 10 }, (_, i) => {
          const x = mod(hash(i, 81) * 1600 - cam.camX * 0.25 + frame * (0.8 + hash(i, 82) * 0.8), 1600) - 200;
          const y = 180 + hash(i, 83) * 1500 + Math.sin(frame * 0.03 + i) * 22;
          return (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={3 + hash(i, 84) * 5}
              fill={P.haze}
              opacity={0.08 + 0.08 * Math.sin(frame * 0.05 + i)}
            />
          );
        })}

      {/* Visual FX overlays (smooth non-jittering highlights) */}
      {visualFx === "shockwave_ring" && (
        <circle
          cx={540}
          cy={groundY - 220}
          r={80 + (frame % 45) * 22}
          fill="none"
          stroke={accentColor}
          strokeWidth={5}
          opacity={Math.max(0, 1 - (frame % 45) / 45) * 0.45}
        />
      )}
    </g>
  );
};

export const StageColorGrade: React.FC<{
  timeMood: number;
  flash: number;
  width: number;
  height: number;
  idPrefix?: string;
}> = ({ timeMood, flash, width, height, idPrefix = "sc" }) => {
  const gradId = `${idPrefix.replace(/[^a-zA-Z0-9_-]/g, "_")}-vg-grade`;
  const warm = mixColor(timeMood, "#ffe9c0", "#ff5a28");
  const edge = mixColor(timeMood, "#0a1230", "#14061c");
  return (
    <g pointerEvents="none">
      <defs>
        <radialGradient id={gradId} cx="0.5" cy="0.5" r="0.75">
          <stop offset="0.55" stopColor="#000" stopOpacity={0} />
          <stop offset="1" stopColor={edge} stopOpacity={0.32 + 0.32 * timeMood} />
        </radialGradient>
      </defs>
      <rect x={0} y={0} width={width} height={height} fill={warm} opacity={0.04 + 0.12 * timeMood} style={{ mixBlendMode: "soft-light" }} />
      <rect x={0} y={0} width={width} height={height} fill={`url(#${gradId})`} />
      {flash > 0.01 && <rect x={0} y={0} width={width} height={height} fill="#fff4dd" opacity={flash} />}
    </g>
  );
};
