import React from "react";
import type { CelestialBody, StoryAtmosphere } from "@video-gen/shared";
import { fbm1, hash, lerp, mixColor, mod, smoothstep } from "./math.js";

export interface BiomePalette {
  skyTop: string;
  skyMid: string;
  skyLow: string;
  sunCore: string;
  sunGlow: string;
  cloudLight: string;
  cloudShade: string;
  farRidge: string;
  nearRidge: string;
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
  haze: string;
  isNight: boolean;
  architecture: "trees" | "city" | "ancient" | "cosmos" | "sacred";
}

const BIOME_BASE: Record<StoryAtmosphere, BiomePalette> = {
  nature_horizon: {
    skyTop: "#2f7fd8",
    skyMid: "#7cc2f2",
    skyLow: "#ffe8c2",
    sunCore: "#fffbe8",
    sunGlow: "#ffd98a",
    cloudLight: "#ffffff",
    cloudShade: "#c4dcf2",
    farRidge: "#a7c8e6",
    nearRidge: "#7da9cc",
    hill: "#5d9a78",
    hillDark: "#3f7d63",
    leafLight: "#6cc65e",
    leafShade: "#2f8a4a",
    leafHi: "#a5e87a",
    trunk: "#6a4533",
    grassA: "#86cc5a",
    grassB: "#4f9c3e",
    trail: "#d9b27a",
    trailEdge: "#a47b4c",
    fgDark: "#1f4d2e",
    haze: "#e8f3fb",
    isNight: false,
    architecture: "trees",
  },
  dawn_battle: {
    skyTop: "#361447",
    skyMid: "#b83b5e",
    skyLow: "#ff9b42",
    sunCore: "#ffe699",
    sunGlow: "#ff5722",
    cloudLight: "#ffb284",
    cloudShade: "#592556",
    farRidge: "#7a3b72",
    nearRidge: "#502154",
    hill: "#3c2246",
    hillDark: "#241432",
    leafLight: "#c87b3b",
    leafShade: "#592d4a",
    leafHi: "#ffb668",
    trunk: "#3b2030",
    grassA: "#8c4f37",
    grassB: "#3d2038",
    trail: "#b56c4f",
    trailEdge: "#6e3844",
    fgDark: "#180d22",
    haze: "#ff9460",
    isNight: false,
    architecture: "trees",
  },
  night_camp: {
    skyTop: "#090f26",
    skyMid: "#13294b",
    skyLow: "#264e70",
    sunCore: "#e2f1ff",
    sunGlow: "#7dd3fc",
    cloudLight: "#334d6e",
    cloudShade: "#16243d",
    farRidge: "#1d3557",
    nearRidge: "#132642",
    hill: "#163042",
    hillDark: "#0d1f2d",
    leafLight: "#1e5148",
    leafShade: "#0f2e2d",
    leafHi: "#387868",
    trunk: "#261c24",
    grassA: "#214b46",
    grassB: "#11282b",
    trail: "#48424d",
    trailEdge: "#27232d",
    fgDark: "#08141a",
    haze: "#5ea3c4",
    isNight: true,
    architecture: "trees",
  },
  city_modern: {
    skyTop: "#132043",
    skyMid: "#294b7e",
    skyLow: "#60a5fa",
    sunCore: "#fef9c3",
    sunGlow: "#38bdf8",
    cloudLight: "#cbd5e1",
    cloudShade: "#64748b",
    farRidge: "#334155",
    nearRidge: "#1e293b",
    hill: "#1e293b",
    hillDark: "#0f172a",
    leafLight: "#38bdf8",
    leafShade: "#1d4ed8",
    leafHi: "#bae6fd",
    trunk: "#334155",
    grassA: "#334155",
    grassB: "#1e293b",
    trail: "#475569",
    trailEdge: "#1e293b",
    fgDark: "#090f1e",
    haze: "#7dd3fc",
    isNight: true,
    architecture: "city",
  },
  space_cosmos: {
    skyTop: "#050714",
    skyMid: "#1e1b4b",
    skyLow: "#4c1d95",
    sunCore: "#38bdf8",
    sunGlow: "#a855f7",
    cloudLight: "#8b5cf6",
    cloudShade: "#312e81",
    farRidge: "#1e1b4b",
    nearRidge: "#141236",
    hill: "#18183d",
    hillDark: "#0c0c24",
    leafLight: "#818cf8",
    leafShade: "#4338ca",
    leafHi: "#c4b5fd",
    trunk: "#312e81",
    grassA: "#222454",
    grassB: "#111333",
    trail: "#31366e",
    trailEdge: "#191c42",
    fgDark: "#06081c",
    haze: "#a78bfa",
    isNight: true,
    architecture: "cosmos",
  },
  ancient_gate: {
    skyTop: "#283655",
    skyMid: "#c97a5b",
    skyLow: "#f6bd78",
    sunCore: "#fff3c4",
    sunGlow: "#fb923c",
    cloudLight: "#fde6be",
    cloudShade: "#9e6868",
    farRidge: "#a66c5c",
    nearRidge: "#784942",
    hill: "#6e463a",
    hillDark: "#452a25",
    leafLight: "#d99b52",
    leafShade: "#73422c",
    leafHi: "#fde68a",
    trunk: "#573626",
    grassA: "#b58351",
    grassB: "#6e4b30",
    trail: "#deb887",
    trailEdge: "#946b42",
    fgDark: "#2b1912",
    haze: "#fbd3a4",
    isNight: false,
    architecture: "ancient",
  },
  sacred_light: {
    skyTop: "#1e1b4b",
    skyMid: "#7c3aed",
    skyLow: "#fde68a",
    sunCore: "#ffffff",
    sunGlow: "#facc15",
    cloudLight: "#fef3c7",
    cloudShade: "#a78bfa",
    farRidge: "#6d28d9",
    nearRidge: "#4c1d95",
    hill: "#4338ca",
    hillDark: "#312e81",
    leafLight: "#fcd34d",
    leafShade: "#b45309",
    leafHi: "#fef9c3",
    trunk: "#78350f",
    grassA: "#a16207",
    grassB: "#422006",
    trail: "#fde68a",
    trailEdge: "#b45309",
    fgDark: "#1e1038",
    haze: "#fef08a",
    isNight: false,
    architecture: "sacred",
  },
};

export function resolveBiomePalette(atmosphere: StoryAtmosphere, timeMood: number): BiomePalette {
  const base = BIOME_BASE[atmosphere] ?? BIOME_BASE.nature_horizon;
  if (timeMood <= 0.02 || atmosphere === "dawn_battle") return base;
  const dusk = BIOME_BASE.dawn_battle;
  const blend = atmosphere === "nature_horizon" ? timeMood : timeMood * 0.45;
  return {
    ...base,
    skyTop: mixColor(blend, base.skyTop, dusk.skyTop),
    skyMid: mixColor(blend, base.skyMid, dusk.skyMid),
    skyLow: mixColor(blend, base.skyLow, dusk.skyLow),
    sunCore: mixColor(blend, base.sunCore, dusk.sunCore),
    sunGlow: mixColor(blend, base.sunGlow, dusk.sunGlow),
    cloudLight: mixColor(blend, base.cloudLight, dusk.cloudLight),
    cloudShade: mixColor(blend, base.cloudShade, dusk.cloudShade),
    farRidge: mixColor(blend, base.farRidge, dusk.farRidge),
    nearRidge: mixColor(blend, base.nearRidge, dusk.nearRidge),
    hill: mixColor(blend, base.hill, dusk.hill),
    hillDark: mixColor(blend, base.hillDark, dusk.hillDark),
    leafLight: mixColor(blend, base.leafLight, dusk.leafLight),
    leafShade: mixColor(blend, base.leafShade, dusk.leafShade),
    grassA: mixColor(blend, base.grassA, dusk.grassA),
    grassB: mixColor(blend, base.grassB, dusk.grassB),
    trail: mixColor(blend, base.trail, dusk.trail),
    haze: mixColor(blend, base.haze, dusk.haze),
  };
}

export interface StageCamera {
  camX: number;
  camY: number;
  zoom: number;
  focusX: number;
  focusY: number;
  outX: number;
  outY: number;
  shakeX: number;
  shakeY: number;
  roll: number;
}

const buildRidge = (
  camX: number,
  p: number,
  base: number,
  amp: number,
  scale: number,
  salt: number,
): { d: string; pts: [number, number][] } => {
  const pts: [number, number][] = [];
  for (let x = -540; x <= 1620; x += 32) {
    const u = x + camX * p;
    pts.push([x, base - amp * (0.5 + 0.5 * fbm1(u / scale, salt))]);
  }
  const d =
    "M -540 2600 " +
    pts.map(([x, y]) => `L ${x.toFixed(1)} ${y.toFixed(1)}`).join(" ") +
    " L 1620 2600 Z";
  return { d, pts };
};

export interface BiomeStageProps {
  frame: number;
  atmosphere: StoryAtmosphere;
  celestialBody: CelestialBody;
  timeMood: number;
  wind: number;
  quake: number;
  groundY: number;
  cam: StageCamera;
}

/**
 * 2.5D layered animated vector biome stage shared across all story worlds:
 * sky + celestial body + rays, drifting clouds/nebulae, parallax ridges/city/temples,
 * wind-reactive midground structures, ground trail, and parallax foreground depth.
 */
export const BiomeBackStage: React.FC<BiomeStageProps> = ({
  frame,
  atmosphere,
  celestialBody,
  timeMood,
  wind,
  quake,
  groundY,
  cam,
}) => {
  const P = resolveBiomePalette(atmosphere, timeMood);
  const skyTy = cam.camY * 0.25;
  const sunX = 790 - cam.camX * 0.02;
  const sunY = lerp(890, 960, timeMood) + cam.camY * 0.28;
  const sunR = celestialBody === "solar_eclipse" ? 115 : lerp(92, 165, timeMood);
  const starOpacity = P.isNight ? 0.78 : Math.max(0, (timeMood - 0.5) * 1.1);

  const far = buildRidge(cam.camX, 0.06, groundY - 340, 340, 520, 11);
  const near = buildRidge(cam.camX, 0.12, groundY - 300, 260, 380, 23);
  const hills = buildRidge(cam.camX, 0.24, groundY - 230, 120, 300, 37);

  // Parallax clouds / nebula puffs
  const cloudDrift = frame * (1.2 + wind * 8.5);
  const cloudLayers = [
    { key: "cf", p: 0.04, sp: 0.3, yMin: 460, yMax: 780, n: 8, wMin: 180, wMax: 300, a: P.architecture === "cosmos" ? 0.32 : 0.85 },
    { key: "cm", p: 0.09, sp: 0.65, yMin: 240, yMax: 600, n: 7, wMin: 250, wMax: 420, a: P.architecture === "cosmos" ? 0.4 : 0.94 },
    { key: "cn", p: 0.16, sp: 1.0, yMin: 40, yMax: 420, n: 5, wMin: 340, wMax: 560, a: P.architecture === "cosmos" ? 0.45 : 0.98 },
  ];

  // Midground objects at p = 0.5
  const midP = 0.5;
  const midSpacing = 320;
  const i0 = Math.floor((cam.camX * midP - 620) / midSpacing);
  const i1 = Math.ceil((cam.camX * midP + 1800) / midSpacing);
  const midItems: React.ReactNode[] = [];

  for (let i = i0; i <= i1; i++) {
    const u = i * midSpacing + hash(i, 1) * 160;
    const x = u - cam.camX * midP;
    const s = lerp(0.65, 0.96, hash(i, 2));
    const sway = -(wind * 3.4) + Math.sin(frame * 0.11 + i * 1.4) * (1 + wind * 2) + quake * 5 * Math.sin(frame * 1.7 + i);

    if (P.architecture === "city") {
      const h = 260 + hash(i, 4) * 340;
      const w = 110 + hash(i, 5) * 90;
      midItems.push(
        <g key={i} transform={`translate(${x} ${groundY - 40}) scale(${s})`}>
          <rect x={-w / 2} y={-h} width={w} height={h} rx={6} fill={P.nearRidge} stroke={P.fgDark} strokeWidth={4} />
          {Array.from({ length: 6 }, (_, r) =>
            Array.from({ length: 3 }, (_, c) => (
              <rect
                key={`${r}-${c}`}
                x={-w / 2 + 18 + c * (w * 0.27)}
                y={-h + 26 + r * 42}
                width={14}
                height={20}
                rx={2}
                fill={hash(i * 19 + r * 3 + c, 8) > 0.35 ? "#fde047" : "#38bdf8"}
                opacity={0.4 + 0.5 * Math.sin(frame * 0.05 + i + r)}
              />
            )),
          )}
        </g>,
      );
    } else if (P.architecture === "ancient" || P.architecture === "sacred") {
      const h = 260 + hash(i, 4) * 180;
      const isGate = i % 2 === 0;
      midItems.push(
        <g key={i} transform={`translate(${x} ${groundY - 44}) scale(${s})`}>
          <rect x={-26} y={-h} width={52} height={h} rx={4} fill={P.farRidge} stroke={P.fgDark} strokeWidth={4} />
          <rect x={-36} y={-h - 18} width={72} height={24} rx={4} fill={P.nearRidge} stroke={P.fgDark} strokeWidth={4} />
          {isGate && <path d={`M -70 ${-h * 0.55} Q 0 ${-h * 0.95} 70 ${-h * 0.55}`} fill="none" stroke={P.nearRidge} strokeWidth={24} />}
          {P.architecture === "sacred" && (
            <polygon points={`-24,${-h} 24,${-h} 58,-900 -58,-900`} fill={P.sunGlow} opacity={0.14} />
          )}
        </g>,
      );
    } else if (P.architecture === "cosmos") {
      const r = 44 + hash(i, 4) * 56;
      const py = groundY - 420 - hash(i, 5) * 320 + Math.sin(frame * 0.04 + i) * 18;
      midItems.push(
        <g key={i} transform={`translate(${x} ${py}) rotate(${frame * 0.25 + i * 30})`}>
          <circle cx={0} cy={0} r={r} fill={P.farRidge} stroke={P.leafHi} strokeWidth={3} opacity={0.85} />
          {i % 2 === 0 && (
            <ellipse cx={0} cy={0} rx={r * 1.9} ry={r * 0.42} fill="none" stroke={P.sunCore} strokeWidth={6} opacity={0.55} />
          )}
        </g>,
      );
    } else {
      // Swaying trees
      const kind = hash(i, 4);
      midItems.push(
        <g key={i} transform={`translate(${x} ${groundY - 78 + hash(i, 3) * 24}) scale(${s}) rotate(${sway})`}>
          <path d="M -14 0 C -11 -110 -8 -210 -6 -290 L 8 -290 C 10 -210 13 -110 16 0 Z" fill={P.trunk} />
          {kind < 0.65 ? (
            <g transform={`rotate(${sway * 0.7} 0 -290)`}>
              {[
                [-64, -290, 68],
                [58, -300, 70],
                [0, -370, 86],
                [-52, -365, 58],
                [54, -370, 58],
              ].map(([cx, cy, r], ci) => (
                <g key={ci}>
                  <circle cx={cx} cy={cy} r={r} fill={P.leafShade} />
                  <circle cx={cx! + 8} cy={cy! - 10} r={r! * 0.84} fill={P.leafLight} />
                </g>
              ))}
            </g>
          ) : (
            [0, 1, 2, 3].map((t) => {
              const w = 185 - t * 32;
              const y = -105 - t * 98;
              return (
                <g key={t}>
                  <polygon points={`${-w},${y} 0,${y - 180} ${w},${y}`} fill={P.leafShade} />
                  <polygon points={`0,${y - 180} ${w},${y} 4,${y}`} fill={P.leafLight} />
                </g>
              );
            })
          )}
        </g>,
      );
    }
  }

  // Trail + Grass tufts + Pebbles at p = 1.0
  const trailTop: [number, number][] = [];
  const trailBot: [number, number][] = [];
  for (let x = -540; x <= 1620; x += 44) {
    const u = x + cam.camX;
    trailTop.push([x, groundY - 38 + 7 * fbm1(u / 260, 51)]);
    trailBot.push([x, groundY + 52 + 8 * fbm1(u / 230, 52)]);
  }
  const trailD =
    "M " +
    trailTop.map(([x, y]) => `${x} ${y.toFixed(1)}`).join(" L ") +
    " L " +
    [...trailBot].reverse().map(([x, y]) => `${x} ${y.toFixed(1)}`).join(" L ") +
    " Z";

  const tuftSway = -wind * 7 + Math.sin(frame * 0.2) * 1.5;
  const tufts: React.ReactNode[] = [];
  const ti0 = Math.floor((cam.camX - 540) / 140);
  const ti1 = Math.ceil((cam.camX + 1700) / 140);
  for (let i = ti0; i <= ti1; i++) {
    const x = i * 140 + hash(i, 61) * 100 - cam.camX;
    const y = groundY + 75 + hash(i, 62) * 260;
    const sc = 0.8 + hash(i, 63) * 0.9;
    tufts.push(
      P.architecture === "cosmos" ? (
        <g key={i} transform={`translate(${x} ${y}) scale(${sc})`}>
          <polygon points="-14,0 -6,-26 8,-14 14,0" fill={P.leafShade} opacity={0.85} />
          <polygon points="0,0 10,-32 18,-6 14,0" fill={P.leafHi} opacity={0.55} />
        </g>
      ) : (
        <g key={i} transform={`translate(${x} ${y}) scale(${sc})`}>
          <path d={`M -12 0 Q ${-14 + tuftSway} -24 ${-10 + tuftSway * 1.3} -42 Q ${-2 + tuftSway * 0.5} -20 0 0 Z`} fill={P.grassB} />
          <path d={`M -2 0 Q ${tuftSway} -32 ${4 + tuftSway * 1.5} -52 Q ${12 + tuftSway * 0.6} -24 8 0 Z`} fill={P.leafLight} />
        </g>
      ),
    );
  }

  return (
    <g>
      <defs>
        <linearGradient id="bm-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={P.skyTop} />
          <stop offset="0.52" stopColor={P.skyMid} />
          <stop offset="1" stopColor={P.skyLow} />
        </linearGradient>
        <radialGradient id="bm-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor={P.sunGlow} stopOpacity={0.9} />
          <stop offset="0.4" stopColor={P.sunGlow} stopOpacity={0.35} />
          <stop offset="1" stopColor={P.sunGlow} stopOpacity={0} />
        </radialGradient>
        <linearGradient id="bm-meadow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={P.grassA} />
          <stop offset="1" stopColor={P.grassB} />
        </linearGradient>
      </defs>

      {/* 1. Sky + Stars + Sun/Moon/Eclipse + Rays */}
      <g transform={`translate(0 ${skyTy})`}>
        <rect x={-1200} y={-1400} width={3600} height={3200} fill="url(#bm-sky)" />
        {starOpacity > 0.02 &&
          Array.from({ length: 40 }, (_, i) => (
            <circle
              key={i}
              cx={-300 + hash(i, 3) * 1800}
              cy={-400 + hash(i, 4) * 1100}
              r={1.5 + hash(i, 5) * 2.4}
              fill="#f8fafc"
              opacity={starOpacity * (0.55 + 0.45 * Math.sin(frame * 0.14 + i))}
            />
          ))}
        {celestialBody !== "none" && (
          <g>
            <circle cx={sunX} cy={sunY} r={sunR * 4.8} fill="url(#bm-glow)" opacity={0.6 + 0.25 * timeMood} />
            <g transform={`translate(${sunX} ${sunY}) rotate(${frame * 0.18})`} style={{ mixBlendMode: "screen" }}>
              {Array.from({ length: 12 }, (_, i) => {
                const a = (i / 12) * Math.PI * 2;
                const w = 0.08;
                const r = 1600;
                return (
                  <polygon
                    key={i}
                    points={`0,0 ${Math.cos(a - w) * r},${Math.sin(a - w) * r} ${Math.cos(a + w) * r},${Math.sin(a + w) * r}`}
                    fill={P.sunGlow}
                    opacity={0.14 + 0.1 * timeMood}
                  />
                );
              })}
            </g>
            <circle cx={sunX} cy={sunY} r={sunR} fill={P.sunCore} />
            {celestialBody === "solar_eclipse" && (
              <circle cx={sunX + 6} cy={sunY - 4} r={sunR * 0.88} fill="#090714" />
            )}
            {celestialBody === "divine_beam" && (
              <polygon points={`${sunX - 90},-600 ${sunX + 90},-600 ${sunX + 260},${groundY + 120} ${sunX - 260},${groundY + 120}`} fill={P.sunGlow} opacity={0.18} />
            )}
          </g>
        )}
      </g>

      {/* 2. Parallax clouds / nebula puffs */}
      {cloudLayers.map((L) => (
        <g key={L.key} transform={`translate(0 ${cam.camY * (0.25 + L.p)})`} opacity={L.a}>
          {Array.from({ length: L.n }, (_, i) => {
            const tw = 2800;
            const u = (i / L.n) * tw + hash(i, 12) * 180;
            const x = mod(u - cam.camX * L.p - cloudDrift * L.sp, tw) - 800;
            const w = lerp(L.wMin, L.wMax, hash(i, 22));
            const y = lerp(L.yMin, L.yMax, hash(i, 42)) + 6 * Math.sin(frame * 0.03 + i);
            return (
              <g key={i} transform={`translate(${x} ${y})`}>
                {Array.from({ length: 5 }, (__, j) => {
                  const t = j / 4;
                  const r = w * (0.1 + 0.14 * Math.sin(Math.PI * t));
                  return <circle key={j} cx={(t - 0.5) * w * 0.8} cy={-r * 0.5} r={r} fill={P.cloudLight} />;
                })}
                <ellipse cx={0} cy={w * 0.01} rx={w * 0.45} ry={w * 0.08} fill={P.cloudShade} opacity={0.85} />
              </g>
            );
          })}
        </g>
      ))}

      {/* 3. Birds / distant motion */}
      {!P.isNight && (
        <g transform={`translate(0 ${cam.camY * 0.35})`}>
          {Array.from({ length: 6 }, (_, i) => {
            const x = mod(320 + i * 160 - cam.camX * 0.09 + frame * (2.2 + wind * 5), 2200) - 400;
            const y = 440 + (i % 3) * 70 + Math.sin(frame * 0.07 + i) * 16;
            const flap = Math.sin(frame * 0.28 + i * 1.4);
            return (
              <path
                key={i}
                transform={`translate(${x} ${y})`}
                d={`M -28 ${-3 * flap} Q -14 ${-20 * flap - 3} 0 0 Q 14 ${-20 * flap - 3} 28 ${-3 * flap}`}
                stroke={P.fgDark}
                strokeWidth={5}
                fill="none"
                strokeLinecap="round"
              />
            );
          })}
        </g>
      )}

      {/* 4. Mountain / horizon ridges */}
      <g transform={`translate(0 ${cam.camY * 0.5})`}>
        <path d={far.d} fill={P.farRidge} />
        <path d={near.d} fill={P.nearRidge} />
        <path d={hills.d} fill={P.hill} />
      </g>

      {/* 5. Midground swaying biome structures */}
      <g transform={`translate(0 ${cam.camY * 0.7})`}>{midItems}</g>

      {/* 6. Ground & trail */}
      <g transform={`translate(0 ${cam.camY})`}>
        <rect x={-1200} y={groundY - 95} width={3600} height={1600} fill="url(#bm-meadow)" />
        <rect x={-1200} y={groundY - 110} width={3600} height={42} fill={P.haze} opacity={0.18} />
        <path d={trailD} fill={P.trail} />
        <path
          d={"M " + trailTop.map(([x, y]) => `${x} ${y.toFixed(1)}`).join(" L ")}
          fill="none"
          stroke={P.trailEdge}
          strokeWidth={5}
          opacity={0.65}
        />
        {tufts}
      </g>
    </g>
  );
};

/**
 * Blurred fast-moving foreground depth silhouettes (rendered over actors/FX).
 */
export const BiomeForeground: React.FC<{
  frame: number;
  atmosphere: StoryAtmosphere;
  timeMood: number;
  wind: number;
  cam: StageCamera;
}> = ({ frame, atmosphere, timeMood, wind, cam }) => {
  const P = resolveBiomePalette(atmosphere, timeMood);
  const p = 1.9;
  const sp = 560;
  const i0 = Math.floor((cam.camX * p - 700) / sp);
  const i1 = Math.ceil((cam.camX * p + 1900) / sp);
  return (
    <g transform={`translate(0 ${cam.camY * 1.15})`} style={{ filter: "blur(3.2px)" }}>
      {Array.from({ length: i1 - i0 + 1 }, (_, idx) => {
        const i = i0 + idx;
        const x = i * sp + hash(i, 91) * 200 - cam.camX * p;
        const s = lerp(0.85, 1.5, hash(i, 92));
        const sway = -wind * 11 + Math.sin(frame * 0.14 + i) * 4;
        return (
          <g key={i} transform={`translate(${x} 1995) scale(${s})`}>
            {Array.from({ length: 7 }, (__, b) => {
              const bx = (b - 3) * 34;
              const h = 140 + 100 * hash(i * 11 + b, 93);
              return (
                <path
                  key={b}
                  d={`M ${bx - 15} 0 Q ${bx + sway * 0.4} ${-h * 0.6} ${bx + sway} ${-h} Q ${bx + sway * 0.4 + 8} ${-h * 0.5} ${bx + 16} 0 Z`}
                  fill={P.fgDark}
                />
              );
            })}
            <ellipse cx={0} cy={0} rx={190} ry={65} fill={P.fgDark} />
          </g>
        );
      })}
    </g>
  );
};
