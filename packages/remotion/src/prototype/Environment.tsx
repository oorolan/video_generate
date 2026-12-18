import React from "react";
import { PROTO_H, PROTO_W, windAt, quakeEnergy, getSim, GROUND_Y, type CameraState, BEATS } from "./timeline.js";
import { clamp, fbm1, hash, lerp, mixColor, smoothstep } from "./math.js";

/* ------------------------------------------------------------------ */
/* Palette driven by the mood (0 calm afternoon -> 1 crimson dusk)     */
/* ------------------------------------------------------------------ */
export interface EnvPalette {
  skyTop: string;
  skyMid: string;
  skyLow: string;
  sunCore: string;
  sunGlow: string;
  cloudLight: string;
  cloudShade: string;
  farRidge: string;
  farRidgeLow: string;
  nearRidge: string;
  nearRidgeLow: string;
  hill: string;
  hillDark: string;
  leafLight: string;
  leafShade: string;
  leafHi: string;
  trunk: string;
  grassA: string;
  grassB: string;
  trail: string;
  trailEdge: string;
  fgDark: string;
  fgMid: string;
  haze: string;
}

export const envPalette = (m: number): EnvPalette => ({
  skyTop: mixColor(m, "#2f7fd8", "#24103f"),
  skyMid: mixColor(m, "#7cc2f2", "#a8305f"),
  skyLow: mixColor(m, "#ffe8c2", "#ff9a45"),
  sunCore: mixColor(m, "#fffbe8", "#ffd27a"),
  sunGlow: mixColor(m, "#ffd98a", "#ff4d2a"),
  cloudLight: mixColor(m, "#ffffff", "#ffa47c"),
  cloudShade: mixColor(m, "#c4dcf2", "#5a2760"),
  farRidge: mixColor(m, "#a7c8e6", "#7a3a78"),
  farRidgeLow: mixColor(m, "#d7e8f3", "#d9684f"),
  nearRidge: mixColor(m, "#7da9cc", "#4c2158"),
  nearRidgeLow: mixColor(m, "#b6d3df", "#a8426a"),
  hill: mixColor(m, "#5d9a78", "#38244a"),
  hillDark: mixColor(m, "#3f7d63", "#25163a"),
  leafLight: mixColor(m, "#6cc65e", "#c3743a"),
  leafShade: mixColor(m, "#2f8a4a", "#4a2850"),
  leafHi: mixColor(m, "#a5e87a", "#ffb064"),
  trunk: mixColor(m, "#6a4533", "#3a2036"),
  grassA: mixColor(m, "#86cc5a", "#9a5a3a"),
  grassB: mixColor(m, "#4f9c3e", "#3d2440"),
  trail: mixColor(m, "#d9b27a", "#c0765a"),
  trailEdge: mixColor(m, "#a47b4c", "#6e3a4a"),
  fgDark: mixColor(m, "#1f4d2e", "#1a0f26"),
  fgMid: mixColor(m, "#2f7a3d", "#34203a"),
  haze: mixColor(m, "#e8f3fb", "#ff8f5a"),
});

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/* ------------------------------------------------------------------ */
/* Sky, sun, rays                                                      */
/* ------------------------------------------------------------------ */
export const SkyLayer: React.FC<{ frame: number; mood: number; cam: CameraState }> = ({ frame, mood, cam }) => {
  const E = envPalette(mood);
  const ty = cam.camY * 0.25;
  const sunX = 790 - cam.camX * 0.02;
  const sunY = lerp(960, 1010, mood) + cam.camY * 0.3;
  const sunR = lerp(96, 190, smoothstep(0, 1, mood));
  const rays = Array.from({ length: 14 }, (_, i) => i);
  const rotate = frame * 0.18;
  const rayAlpha = 0.1 + 0.16 * mood + 0.05 * Math.sin(frame * 0.2);
  return (
    <g transform={`translate(0 ${ty})`}>
      <defs>
        <linearGradient id="sky-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={E.skyTop} />
          <stop offset="0.52" stopColor={E.skyMid} />
          <stop offset="1" stopColor={E.skyLow} />
        </linearGradient>
        <radialGradient id="sun-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor={E.sunGlow} stopOpacity={0.95} />
          <stop offset="0.35" stopColor={E.sunGlow} stopOpacity={0.45} />
          <stop offset="1" stopColor={E.sunGlow} stopOpacity={0} />
        </radialGradient>
      </defs>
      <rect x={-900} y={-1400} width={PROTO_W + 1800} height={1400 + 1180} fill="url(#sky-g)" />
      {/* stars waking up as the day breaks */}
      {mood > 0.5 &&
        Array.from({ length: 34 }, (_, i) => (
          <circle
            key={i}
            cx={-200 + hash(i, 3) * 1500}
            cy={-300 + hash(i, 4) * 800}
            r={1.4 + hash(i, 5) * 2.2}
            fill="#ffe6f0"
            opacity={(mood - 0.5) * 1.2 * (0.5 + 0.5 * Math.sin(frame * 0.2 + i))}
          />
        ))}
      <circle cx={sunX} cy={sunY} r={sunR * 5.2} fill="url(#sun-glow)" opacity={0.55 + 0.3 * mood} />
      <g transform={`translate(${sunX} ${sunY}) rotate(${rotate})`} style={{ mixBlendMode: "screen" }}>
        {rays.map((i) => {
          const a = (i / rays.length) * Math.PI * 2;
          const w = 0.07 + 0.04 * hash(i, 9);
          const r = 1700;
          return (
            <polygon
              key={i}
              points={`0,0 ${Math.cos(a - w) * r},${Math.sin(a - w) * r} ${Math.cos(a + w) * r},${Math.sin(a + w) * r}`}
              fill={E.sunGlow}
              opacity={rayAlpha * (0.5 + 0.5 * hash(i, 11))}
            />
          );
        })}
      </g>
      <circle cx={sunX} cy={sunY} r={sunR} fill={E.sunCore} />
      <circle cx={sunX} cy={sunY} r={sunR * 0.82} fill="#ffffff" opacity={0.55 - 0.35 * mood} />
    </g>
  );
};

/* ------------------------------------------------------------------ */
/* Clouds                                                              */
/* ------------------------------------------------------------------ */
const CloudShape: React.FC<{ id: string; w: number; light: string; shade: string; seed: number }> = ({ id, w, light, shade, seed }) => {
  const n = 6;
  const circles = Array.from({ length: n }, (_, j) => {
    const t = j / (n - 1);
    const r = w * (0.09 + 0.16 * Math.sin(Math.PI * t) + 0.03 * hash(j, seed));
    return { cx: (t - 0.5) * w * 0.85, cy: -r * 0.55, r };
  });
  return (
    <g>
      <clipPath id={id}>
        {circles.map((c, i) => (
          <circle key={i} cx={c.cx} cy={c.cy} r={c.r} />
        ))}
        <rect x={-w * 0.5} y={-w * 0.06} width={w} height={w * 0.07} rx={w * 0.03} />
      </clipPath>
      {circles.map((c, i) => (
        <circle key={i} cx={c.cx} cy={c.cy} r={c.r} fill={light} />
      ))}
      <rect x={-w * 0.5} y={-w * 0.06} width={w} height={w * 0.07} rx={w * 0.03} fill={light} />
      <g clipPath={`url(#${id})`}>
        <ellipse cx={-w * 0.05} cy={w * 0.02} rx={w * 0.62} ry={w * 0.14} fill={shade} opacity={0.9} />
      </g>
    </g>
  );
};

interface CloudLayerCfg {
  key: string;
  p: number;
  speed: number;
  yMin: number;
  yMax: number;
  count: number;
  wMin: number;
  wMax: number;
  alpha: number;
  seed: number;
}
const CLOUD_LAYERS: CloudLayerCfg[] = [
  { key: "cf", p: 0.035, speed: 0.22, yMin: 560, yMax: 880, count: 9, wMin: 180, wMax: 300, alpha: 0.9, seed: 1 },
  { key: "cm", p: 0.08, speed: 0.5, yMin: 330, yMax: 700, count: 8, wMin: 260, wMax: 440, alpha: 0.96, seed: 2 },
  { key: "cn", p: 0.16, speed: 1.0, yMin: 80, yMax: 520, count: 6, wMin: 380, wMax: 620, alpha: 1, seed: 3 },
];

export const CloudLayers: React.FC<{ frame: number; mood: number; cam: CameraState }> = ({ frame, mood, cam }) => {
  const E = envPalette(mood);
  const sim = getSim();
  const drift = sim.cloudDrift[frame] ?? 0;
  const stretch = 1 + 0.22 * smoothstep(54, 110, frame);
  const TW = 2800;
  return (
    <g>
      {CLOUD_LAYERS.map((L) => (
        <g key={L.key} transform={`translate(0 ${cam.camY * (0.25 + L.p)})`} opacity={L.alpha}>
          {Array.from({ length: L.count }, (_, i) => {
            const u = (i / L.count) * TW + hash(i, L.seed) * 160;
            const x = mod(u - cam.camX * L.p - drift * L.speed, TW) - 800;
            const w = lerp(L.wMin, L.wMax, hash(i, L.seed + 20));
            const y = lerp(L.yMin, L.yMax, hash(i, L.seed + 40)) + 6 * Math.sin(frame * 0.03 + i);
            return (
              <g key={i} transform={`translate(${x} ${y}) scale(${stretch} 1)`}>
                <CloudShape id={`cl-${L.key}-${i}`} w={w} light={E.cloudLight} shade={E.cloudShade} seed={i + L.seed} />
              </g>
            );
          })}
        </g>
      ))}
    </g>
  );
};

/* ------------------------------------------------------------------ */
/* Birds                                                               */
/* ------------------------------------------------------------------ */
export const Birds: React.FC<{ frame: number; mood: number; cam: CameraState }> = ({ frame, mood, cam }) => {
  const color = mixColor(mood, "#2a3a55", "#1a0d24");
  const N = 9;
  return (
    <g transform={`translate(0 ${cam.camY * 0.35})`}>
      {Array.from({ length: N }, (_, i) => {
        const scatterT = Math.max(0, frame - BEATS.tremor1 - hash(i, 2) * 3);
        const baseX = 300 + (i % 5) * 90 + hash(i, 7) * 60 - cam.camX * 0.09 + frame * 1.1;
        const baseY = 560 + Math.floor(i / 5) * 80 + hash(i, 8) * 50 + Math.sin(frame * 0.05 + i) * 12;
        const ang = (-0.4 - hash(i, 5) * 2.2) * 1 + (i % 2 ? 0.2 : -0.2);
        const sp = 9 + hash(i, 6) * 10;
        const x = baseX + Math.cos(ang) * sp * scatterT * 1.4 * (scatterT > 0 ? 1 : 0);
        const y = baseY + Math.sin(ang) * sp * scatterT * 1.4 * (scatterT > 0 ? 1 : 0);
        const flapRate = scatterT > 0 ? 0.85 : 0.22;
        const flap = Math.sin(frame * flapRate + i * 1.3);
        const s = 1.0 - 0.1 * (i % 3);
        const alpha = clamp(1 - Math.max(0, scatterT - 40) / 25);
        return (
          <g key={i} transform={`translate(${x} ${y}) scale(${s * (scatterT > 0 ? 1.15 : 1)})`} opacity={alpha}>
            <path
              d={`M -34 ${-4 * flap} Q -18 ${-26 * flap - 4} 0 0 Q 18 ${-26 * flap - 4} 34 ${-4 * flap}`}
              stroke={color}
              strokeWidth={6}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        );
      })}
    </g>
  );
};

/* ------------------------------------------------------------------ */
/* Mountains and hills                                                 */
/* ------------------------------------------------------------------ */
const ridge = (
  camX: number,
  p: number,
  base: number,
  amp: number,
  scale: number,
  salt: number,
  x0 = -460,
  x1 = 1540,
  step = 28,
): { d: string; pts: [number, number][] } => {
  const pts: [number, number][] = [];
  for (let x = x0; x <= x1; x += step) {
    const u = x + camX * p;
    const y = base - amp * (0.5 + 0.5 * fbm1(u / scale, salt));
    pts.push([x, y]);
  }
  const d = `M ${x0} 2600 ` + pts.map(([x, y]) => `L ${x.toFixed(1)} ${y.toFixed(1)}`).join(" ") + ` L ${x1} 2600 Z`;
  return { d, pts };
};

export const Mountains: React.FC<{ frame: number; mood: number; cam: CameraState }> = ({ mood, cam }) => {
  const E = envPalette(mood);
  const far = ridge(cam.camX, 0.06, 1090, 360, 520, 11);
  const near = ridge(cam.camX, 0.12, 1130, 280, 380, 23);
  const hills = ridge(cam.camX, 0.24, 1190, 130, 300, 37);
  const hillTrees = hills.pts.filter((_, i) => i % 1 === 0);
  return (
    <g transform={`translate(0 ${cam.camY * 0.5})`}>
      <defs>
        <linearGradient id="far-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={E.farRidge} />
          <stop offset="0.55" stopColor={E.farRidgeLow} />
          <stop offset="1" stopColor={E.farRidgeLow} />
        </linearGradient>
        <linearGradient id="near-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={E.nearRidge} />
          <stop offset="0.45" stopColor={E.nearRidgeLow} />
          <stop offset="1" stopColor={E.nearRidgeLow} />
        </linearGradient>
        <linearGradient id="hill-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={E.hill} />
          <stop offset="1" stopColor={E.hillDark} />
        </linearGradient>
      </defs>
      <path d={far.d} fill="url(#far-g)" />
      <polyline points={far.pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={E.haze} strokeWidth={4} opacity={0.5} />
      <path d={near.d} fill="url(#near-g)" />
      <polyline points={near.pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={E.haze} strokeWidth={5} opacity={0.4} />
      <path d={hills.d} fill="url(#hill-g)" />
      {/* tiny forest along the hill crest */}
      {hillTrees.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y + 4} r={20 + 10 * hash(Math.round(x + cam.camX * 0.24), 4)} fill={E.hillDark} opacity={0.9} />
      ))}
    </g>
  );
};

/* ------------------------------------------------------------------ */
/* Mid trees (swaying)                                                 */
/* ------------------------------------------------------------------ */
const Tree: React.FC<{
  x: number;
  base: number;
  s: number;
  kind: number;
  phase: number;
  bend: number;
  leaf: { light: string; shade: string; hi: string; trunk: string };
  frame: number;
  flutter: number;
}> = ({ x, base, s, kind, phase, bend, leaf, frame, flutter }) => {
  const sway = bend + Math.sin(frame * 0.09 + phase) * (0.8 + flutter * 1.8);
  if (kind < 0.62) {
    const circles = [
      [-70, -300, 70],
      [62, -312, 72],
      [0, -388, 90],
      [-56, -382, 62],
      [58, -388, 60],
      [0, -312, 82],
    ];
    return (
      <g transform={`translate(${x} ${base}) scale(${s}) rotate(${sway})`}>
        <path d="M -16 0 C -13 -120 -9 -230 -7 -310 L 9 -310 C 11 -230 15 -120 18 0 Z" fill={leaf.trunk} />
        <g transform={`rotate(${sway * 0.8} 0 -310)`}>
          {circles.map(([cx, cy, r], i) => (
            <circle
              key={`s${i}`}
              cx={cx! + Math.sin(frame * 0.23 + i + phase) * flutter * 3}
              cy={cy! + Math.cos(frame * 0.19 + i) * flutter * 2}
              r={r}
              fill={leaf.shade}
            />
          ))}
          {circles.map(([cx, cy, r], i) => (
            <circle
              key={`l${i}`}
              cx={cx! + 8 + Math.sin(frame * 0.23 + i + phase) * flutter * 3}
              cy={cy! - 12 + Math.cos(frame * 0.19 + i) * flutter * 2}
              r={r! * 0.84}
              fill={leaf.light}
            />
          ))}
          {circles.slice(0, 4).map(([cx, cy, r], i) => (
            <circle key={`h${i}`} cx={cx! + 22} cy={cy! - 30} r={r! * 0.38} fill={leaf.hi} opacity={0.8} />
          ))}
        </g>
      </g>
    );
  }
  const tiers = [0, 1, 2, 3];
  return (
    <g transform={`translate(${x} ${base}) scale(${s}) rotate(${sway * 1.3})`}>
      <rect x={-10} y={-130} width={20} height={130} fill={leaf.trunk} />
      {tiers.map((t) => {
        const w = 200 - t * 34;
        const y = -110 - t * 105;
        const off = Math.sin(frame * 0.17 + t + phase) * flutter * 6;
        return (
          <g key={t} transform={`translate(${off} 0)`}>
            <polygon points={`${-w},${y} 0,${y - 190} ${w},${y}`} fill={leaf.shade} />
            <polygon points={`0,${y - 190} ${w},${y} 4,${y}`} fill={leaf.light} />
            <polygon points={`0,${y - 190} ${w * 0.5},${y - 90} 0,${y - 70}`} fill={leaf.hi} opacity={0.55} />
          </g>
        );
      })}
    </g>
  );
};

export const MidTrees: React.FC<{ frame: number; mood: number; cam: CameraState }> = ({ frame, mood, cam }) => {
  const E = envPalette(mood);
  const wind = windAt(frame);
  const q = quakeEnergy(frame);
  const p = 0.5;
  const spacing = 330;
  const leaf = {
    light: mixColor(0.22, E.leafLight, E.haze),
    shade: mixColor(0.18, E.leafShade, E.haze),
    hi: mixColor(0.2, E.leafHi, E.haze),
    trunk: mixColor(0.15, E.trunk, E.haze),
  };
  const i0 = Math.floor((cam.camX * p - 520) / spacing);
  const i1 = Math.ceil((cam.camX * p + 1700) / spacing);
  const items = [];
  for (let i = i0; i <= i1; i++) {
    const u = i * spacing + hash(i, 1) * 170;
    const x = u - cam.camX * p;
    const s = lerp(0.62, 0.92, hash(i, 2));
    const bend = -(wind * 3.2) + q * 5 * Math.sin(frame * 1.7 + i * 2.1);
    items.push(
      <Tree key={i} x={x} base={1346 + hash(i, 3) * 26} s={s} kind={hash(i, 4)} phase={hash(i, 5) * 6.28} bend={bend} leaf={leaf} frame={frame} flutter={wind * 0.9 + q * 1.4} />,
    );
  }
  return <g transform={`translate(0 ${cam.camY * 0.7})`}>{items}</g>;
};

/* ------------------------------------------------------------------ */
/* Ground, trail and nearby grass                                      */
/* ------------------------------------------------------------------ */
const Tuft: React.FC<{ x: number; y: number; s: number; c1: string; c2: string; sway: number }> = ({ x, y, s, c1, c2, sway }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path d={`M -14 0 Q ${-18 + sway} -26 ${-12 + sway * 1.4} -44 Q ${-4 + sway * 0.6} -22 0 0 Z`} fill={c2} />
    <path d={`M -4 0 Q ${-2 + sway} -34 ${4 + sway * 1.6} -58 Q ${12 + sway * 0.7} -30 8 0 Z`} fill={c1} />
    <path d={`M 6 0 Q ${14 + sway} -22 ${22 + sway * 1.3} -38 Q ${20 + sway * 0.5} -16 18 0 Z`} fill={c2} />
  </g>
);

export const Ground: React.FC<{ frame: number; mood: number; cam: CameraState }> = ({ frame, mood, cam }) => {
  const E = envPalette(mood);
  const wind = windAt(frame);
  const sway = -wind * 7 + Math.sin(frame * 0.2) * 1.5;
  const trailTopPts: [number, number][] = [];
  const trailBotPts: [number, number][] = [];
  for (let x = -460; x <= 1540; x += 40) {
    const u = x + cam.camX;
    trailTopPts.push([x, 1392 + 7 * fbm1(u / 260, 51)]);
    trailBotPts.push([x, 1482 + 9 * fbm1(u / 230, 52)]);
  }
  const trailD =
    "M " + trailTopPts.map(([x, y]) => `${x} ${y.toFixed(1)}`).join(" L ") + " L " + [...trailBotPts].reverse().map(([x, y]) => `${x} ${y.toFixed(1)}`).join(" L ") + " Z";

  const rows = [
    { y: 1366, p: 0.9, sp: 150, s: 0.7, salt: 61 },
    { y: 1380, p: 0.96, sp: 130, s: 0.8, salt: 62 },
    { y: 1512, p: 1.05, sp: 150, s: 1.0, salt: 63 },
    { y: 1590, p: 1.18, sp: 170, s: 1.25, salt: 64 },
    { y: 1700, p: 1.36, sp: 210, s: 1.6, salt: 65 },
    { y: 1850, p: 1.62, sp: 280, s: 2.1, salt: 66 },
  ];

  const tufts: React.ReactNode[] = [];
  rows.forEach((row) => {
    const i0 = Math.floor((cam.camX * row.p - 520) / row.sp);
    const i1 = Math.ceil((cam.camX * row.p + 1700) / row.sp);
    for (let i = i0; i <= i1; i++) {
      const u = i * row.sp + hash(i, row.salt) * row.sp * 0.8;
      const x = u - cam.camX * row.p;
      tufts.push(
        <Tuft key={`${row.salt}-${i}`} x={x} y={row.y + hash(i, row.salt + 9) * 16} s={row.s * (0.8 + 0.5 * hash(i, row.salt + 3))} c1={E.grassA} c2={E.grassB} sway={sway * row.s} />,
      );
    }
  });

  // pebbles & trail marks (p = 1)
  const pebbles: React.ReactNode[] = [];
  const pi0 = Math.floor((cam.camX - 520) / 110);
  const pi1 = Math.ceil((cam.camX + 1700) / 110);
  for (let i = pi0; i <= pi1; i++) {
    const x = i * 110 + hash(i, 71) * 100 - cam.camX;
    const y = 1405 + hash(i, 72) * 70;
    pebbles.push(<ellipse key={i} cx={x} cy={y} rx={5 + hash(i, 73) * 9} ry={3 + hash(i, 74) * 4} fill={E.trailEdge} opacity={0.65} />);
  }
  const dashes: React.ReactNode[] = [];
  const di0 = Math.floor((cam.camX - 520) / 230);
  const di1 = Math.ceil((cam.camX + 1700) / 230);
  for (let i = di0; i <= di1; i++) {
    const x = i * 230 + hash(i, 81) * 120 - cam.camX;
    dashes.push(<rect key={i} x={x} y={1440 + hash(i, 82) * 22} width={80 + hash(i, 83) * 80} height={5} rx={2.5} fill={E.trailEdge} opacity={0.4} />);
  }

  return (
    <g>
      <defs>
        <linearGradient id="meadow-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={E.grassA} />
          <stop offset="0.25" stopColor={E.grassA} />
          <stop offset="1" stopColor={E.grassB} />
        </linearGradient>
      </defs>
      <rect x={-900} y={1330} width={PROTO_W + 1800} height={1500} fill="url(#meadow-g)" />
      {/* soft haze where the meadow meets the hills */}
      <rect x={-900} y={1318} width={PROTO_W + 1800} height={46} fill={E.haze} opacity={0.18} />
      {tufts.filter((_, i) => i % 1 === 0).slice(0, 80)}
      <path d={trailD} fill={E.trail} />
      <path d={"M " + trailTopPts.map(([x, y]) => `${x} ${y.toFixed(1)}`).join(" L ")} fill="none" stroke={E.trailEdge} strokeWidth={5} opacity={0.65} />
      {pebbles}
      {dashes}
      {tufts.slice(80)}
    </g>
  );
};

/* ------------------------------------------------------------------ */
/* Foreground (very close, fast, blurred)                              */
/* ------------------------------------------------------------------ */
export const Foreground: React.FC<{ frame: number; mood: number; cam: CameraState }> = ({ frame, mood, cam }) => {
  const E = envPalette(mood);
  const wind = windAt(frame);
  const p = 1.9;
  const spacing = 520;
  const i0 = Math.floor((cam.camX * p - 700) / spacing);
  const i1 = Math.ceil((cam.camX * p + 1900) / spacing);
  const bushes: React.ReactNode[] = [];
  for (let i = i0; i <= i1; i++) {
    const u = i * spacing + hash(i, 91) * 220;
    const x = u - cam.camX * p;
    const s = lerp(0.9, 1.7, hash(i, 92));
    const sway = -wind * 12 + Math.sin(frame * 0.15 + i) * 4;
    const blades = Array.from({ length: 9 }, (_, b) => {
      const bx = (b - 4) * 34;
      const h = 150 + 120 * hash(i * 13 + b, 93);
      const lean = sway * (h / 220) + (b - 4) * 6;
      return (
        <path
          key={b}
          d={`M ${bx - 16} 0 Q ${bx + lean * 0.4} ${-h * 0.6} ${bx + lean} ${-h} Q ${bx + lean * 0.4 + 8} ${-h * 0.5} ${bx + 18} 0 Z`}
          fill={b % 2 ? E.fgDark : E.fgMid}
        />
      );
    });
    bushes.push(
      <g key={i} transform={`translate(${x} ${1990}) scale(${s})`}>
        {blades}
        <ellipse cx={0} cy={0} rx={200} ry={70} fill={E.fgDark} />
      </g>,
    );
  }
  return (
    <g transform={`translate(0 ${cam.camY * 1.2})`} style={{ filter: "blur(3.2px)" }}>
      {bushes}
    </g>
  );
};

export { GROUND_Y, PROTO_H };
