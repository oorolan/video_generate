import React from "react";
import { GROUND_Y, QUAKES, getSim, quakeEnergy, speedAt, windAt, flashAt, type CameraState } from "./timeline.js";
import { clamp, hash, lerp, mixColor, smoothstep } from "./math.js";
import { envPalette } from "./Environment.js";

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/* ------------------------------------------------------------------ */
/* Foot-strike dust & debris                                           */
/* ------------------------------------------------------------------ */
export const DustPuffs: React.FC<{ frame: number; mood: number; cam: CameraState }> = ({ frame, mood, cam }) => {
  const E = envPalette(mood);
  const sim = getSim();
  const wind = windAt(frame);
  const col = mixColor(0.45, E.trail, E.haze);
  const out: React.ReactNode[] = [];
  for (const s of sim.strikes) {
    const age = frame - s.f;
    if (age < 0 || age > 30) continue;
    const t = age / 30;
    const sx = s.worldX - cam.camX;
    for (let k = 0; k < 5; k++) {
      const hx = hash(s.f * 7 + k, 1);
      const hy = hash(s.f * 7 + k, 2);
      const r = (12 + 30 * hy) * (0.5 + s.strength) * (0.5 + t * 1.3);
      const x = sx - (28 + 70 * hx) * t * (0.6 + wind * 0.5) - k * 10;
      const y = GROUND_Y - 6 - (14 + 52 * hy) * Math.sqrt(t) - k * 2;
      out.push(<circle key={`${s.f}-${k}`} cx={x} cy={y} r={r} fill={col} opacity={0.62 * (1 - t) * (0.55 + 0.45 * hx)} />);
    }
    // flying pebbles
    for (let k = 0; k < 4; k++) {
      const hx = hash(s.f * 11 + k, 3);
      const hy = hash(s.f * 11 + k, 4);
      const x = sx - (8 + 26 * hx) * age * 0.9;
      const y = GROUND_Y - 4 - (10 + 13 * hy) * age + 0.9 * age * age * 0.5;
      if (y > GROUND_Y + 8) continue;
      out.push(<circle key={`p${s.f}-${k}`} cx={x} cy={y} r={3 + hy * 3} fill={E.trailEdge} opacity={1 - t} />);
    }
  }
  return <g>{out}</g>;
};

/* ------------------------------------------------------------------ */
/* Wind-blown leaves                                                   */
/* ------------------------------------------------------------------ */
let leafIntegral: number[] | null = null;
const leafDrift = (f: number): number => {
  if (!leafIntegral) {
    leafIntegral = [0];
    for (let i = 1; i <= 260; i++) leafIntegral.push(leafIntegral[i - 1]! + 2.5 + 20 * Math.pow(windAt(i), 2));
  }
  return leafIntegral[clamp(Math.floor(f), 0, 260)]!;
};

export const Leaves: React.FC<{ frame: number; mood: number; cam: CameraState; front: boolean }> = ({ frame, mood, cam, front }) => {
  const wind = windAt(frame);
  const active = smoothstep(0.12, 0.95, wind);
  const N = 56;
  const drift = leafDrift(frame);
  const colors = [
    mixColor(mood, "#79c65a", "#ffb15c"),
    mixColor(mood, "#4fa24a", "#e07a3a"),
    mixColor(mood, "#a6d86a", "#ffd27a"),
    mixColor(mood, "#d99a3a", "#b4482e"),
  ];
  const out: React.ReactNode[] = [];
  for (let i = 0; i < N; i++) {
    if (hash(i, 5) > active) continue;
    const p = lerp(0.55, 2.0, hash(i, 6));
    if (front !== p >= 1.05) continue;
    const TW = 3400;
    const x = mod(hash(i, 7) * TW - cam.camX * p * 0.9 - drift * (0.5 + p * 0.5), TW) - 900;
    const y = 240 + hash(i, 8) * 1350 + Math.sin(frame * 0.11 + i * 1.7) * 38 + (frame - 60) * 0.5 * hash(i, 9);
    const size = (12 + 16 * hash(i, 10)) * p;
    const spin = frame * (4 + 10 * hash(i, 11)) + hash(i, 12) * 360;
    const flip = Math.cos(frame * 0.17 + i);
    out.push(
      <g key={i} transform={`translate(${x} ${y}) rotate(${spin}) scale(${size / 20} ${(size / 20) * (0.35 + 0.65 * Math.abs(flip))})`}>
        <path d="M 0 -20 C 16 -10, 16 10, 0 22 C -16 10, -16 -10, 0 -20 Z" fill={colors[i % 4]} />
        <path d="M 0 -18 L 0 20" stroke="#00000033" strokeWidth={2} />
      </g>,
    );
  }
  return <g style={{ filter: undefined }}>{out}</g>;
};

/* ------------------------------------------------------------------ */
/* Speed lines                                                         */
/* ------------------------------------------------------------------ */
export const SpeedLines: React.FC<{ frame: number; mood: number }> = ({ frame, mood }) => {
  const v = speedAt(frame);
  const run = smoothstep(26, 48, v);
  if (run < 0.02) return null;
  const col = mixColor(mood, "#ffffff", "#ffd9b8");
  const TW = 2800;
  return (
    <g style={{ mixBlendMode: "screen" }}>
      {Array.from({ length: 22 }, (_, i) => {
        const len = 260 + 420 * hash(i, 21);
        const sp = v * (2.8 + 2.4 * hash(i, 22));
        const x = mod(hash(i, 23) * TW - frame * sp, TW) - 800;
        const y = 380 + hash(i, 24) * 1250;
        const th = 3 + 5 * hash(i, 25);
        return <rect key={i} x={x} y={y} width={len} height={th} rx={th / 2} fill={col} opacity={0.2 * run * (0.4 + 0.6 * hash(i, 26))} />;
      })}
    </g>
  );
};

/* ------------------------------------------------------------------ */
/* Sunlit motes + light shafts                                         */
/* ------------------------------------------------------------------ */
export const Motes: React.FC<{ frame: number; mood: number; cam: CameraState }> = ({ frame, mood, cam }) => {
  const TW = 2400;
  return (
    <g>
      {Array.from({ length: 44 }, (_, i) => {
        const p = 0.6 + hash(i, 31) * 1.1;
        const x = mod(hash(i, 32) * TW - cam.camX * p - frame * (0.4 + 1.2 * windAt(frame)), TW) - 700;
        const y = 500 + hash(i, 33) * 1000 + Math.sin(frame * 0.04 + i) * 24;
        const tw = 0.5 + 0.5 * Math.sin(frame * 0.12 + i * 2.1);
        return <circle key={i} cx={x} cy={y} r={2 + 3 * hash(i, 34) * p} fill={mixColor(mood, "#fff6d0", "#ffd0a0")} opacity={0.5 * tw} />;
      })}
    </g>
  );
};

export const LightShafts: React.FC<{ frame: number; mood: number; cam: CameraState }> = ({ frame, mood, cam }) => {
  const col = mixColor(mood, "#fff2c8", "#ff9a5a");
  return (
    <g style={{ mixBlendMode: "screen" }} transform={`translate(${-cam.camX * 0.05} 0)`}>
      {Array.from({ length: 6 }, (_, i) => {
        const x0 = 380 + i * 170 + 40 * Math.sin(frame * 0.02 + i);
        const w = 70 + 60 * hash(i, 41);
        const a = (0.07 + 0.09 * mood) * (0.6 + 0.4 * Math.sin(frame * 0.05 + i * 1.7));
        return <polygon key={i} points={`${x0},-200 ${x0 + w},-200 ${x0 - 520 + w},1500 ${x0 - 520 - w * 0.4},1500`} fill={col} opacity={a} />;
      })}
    </g>
  );
};

/* ------------------------------------------------------------------ */
/* Quake debris + horizon dust                                         */
/* ------------------------------------------------------------------ */
export const QuakeDebris: React.FC<{ frame: number; mood: number }> = ({ frame, mood }) => {
  const E = envPalette(mood);
  const out: React.ReactNode[] = [];
  QUAKES.forEach((q, qi) => {
    for (let k = 0; k < 16; k++) {
      const t0 = q.f + hash(k + qi * 20, 51) * 12;
      const t = frame - t0;
      if (t < 0 || t > 70) continue;
      const x = -100 + hash(k + qi * 20, 52) * 1300;
      const y = -120 + 0.5 * 1.15 * t * t + 6 * t;
      if (y > 2100) continue;
      const r = 4 + 12 * hash(k + qi * 20, 53);
      out.push(
        <g key={`${qi}-${k}`} transform={`translate(${x} ${y}) rotate(${t * (6 + 12 * hash(k, 54))})`}>
          <polygon points={`${-r},${-r * 0.6} ${r * 0.9},${-r} ${r},${r * 0.7} ${-r * 0.5},${r}`} fill={E.trailEdge} stroke="#00000044" strokeWidth={1.5} />
        </g>,
      );
    }
  });
  return <g>{out}</g>;
};

export const HorizonDust: React.FC<{ frame: number; mood: number }> = ({ frame, mood }) => {
  const q = quakeEnergy(frame);
  const E = envPalette(mood);
  const base = 0.12 * smoothstep(60, 130, frame);
  const a = clamp(q * 0.45 + base);
  if (a < 0.01) return null;
  return (
    <g>
      <defs>
        <linearGradient id="hz-dust" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={E.haze} stopOpacity={0} />
          <stop offset="0.6" stopColor={E.haze} stopOpacity={1} />
          <stop offset="1" stopColor={E.haze} stopOpacity={0} />
        </linearGradient>
      </defs>
      <rect x={-900} y={1160} width={3000} height={330} fill="url(#hz-dust)" opacity={a} />
    </g>
  );
};

/* ------------------------------------------------------------------ */
/* Screen-space grade: vignette, warm overlay, flash                   */
/* ------------------------------------------------------------------ */
export const Grade: React.FC<{ frame: number; mood: number }> = ({ frame, mood }) => {
  const flash = flashAt(frame);
  const warm = mixColor(mood, "#ffe9c0", "#ff5a28");
  return (
    <g pointerEvents="none">
      <defs>
        <radialGradient id="vig" cx="0.5" cy="0.5" r="0.75">
          <stop offset="0.55" stopColor="#000" stopOpacity={0} />
          <stop offset="1" stopColor={mixColor(mood, "#0a1230", "#14061c")} stopOpacity={0.35 + 0.35 * mood} />
        </radialGradient>
        <linearGradient id="grade-v" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={mixColor(mood, "#9ec8ff", "#3b0f4f")} stopOpacity={0.0} />
          <stop offset="1" stopColor={warm} stopOpacity={0.35} />
        </linearGradient>
      </defs>
      <rect x={0} y={0} width={1080} height={1920} fill={warm} opacity={0.05 + 0.13 * mood} style={{ mixBlendMode: "soft-light" }} />
      <rect x={0} y={0} width={1080} height={1920} fill="url(#grade-v)" opacity={0.5} style={{ mixBlendMode: "soft-light" }} />
      <rect x={0} y={0} width={1080} height={1920} fill="url(#vig)" />
      {flash > 0.005 && <rect x={0} y={0} width={1080} height={1920} fill="#fff4dd" opacity={flash} />}
    </g>
  );
};
