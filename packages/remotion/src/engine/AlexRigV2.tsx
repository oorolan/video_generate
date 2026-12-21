import React from "react";
import type {
  CharacterArchetype,
  CharacterEmotion,
  CharacterHandProp,
  CharacterPose,
  WordTiming,
} from "@video-gen/shared";
import { DEG, clamp, lerp, mixColor } from "./math.js";

export const RIG_DIMS = {
  thigh: 130,
  shin: 130,
  heel: { x: -26, y: 30 },
  toe: { x: 64, y: 30 },
  upperArm: 94,
  foreArm: 88,
} as const;

export interface ExpressionSpec {
  browY: number;
  browTilt: number;
  eyeOpen: number;
  pupil: number;
  mouthOpen: number;
  mouthCurve: number;
  sweat: number;
  blush: number;
}

const EXPRESSIONS: Record<CharacterEmotion, ExpressionSpec> = {
  calm: { browY: 0, browTilt: 0, eyeOpen: 1, pupil: 1, mouthOpen: 0, mouthCurve: 0.7, sweat: 0, blush: 0.25 },
  happy: { browY: -4, browTilt: -4, eyeOpen: 1.04, pupil: 1.05, mouthOpen: 0.35, mouthCurve: 1.0, sweat: 0, blush: 0.42 },
  laugh: { browY: -7, browTilt: -5, eyeOpen: 0.22, pupil: 1.0, mouthOpen: 0.85, mouthCurve: 1.1, sweat: 0, blush: 0.55 },
  curious: { browY: -9, browTilt: -8, eyeOpen: 1.12, pupil: 1.06, mouthOpen: 0.08, mouthCurve: 0.25, sweat: 0, blush: 0.22 },
  surprised: { browY: -16, browTilt: 0, eyeOpen: 1.24, pupil: 0.62, mouthOpen: 0.85, mouthCurve: 0, sweat: 0, blush: 0.2 },
  fear: { browY: -11, browTilt: -16, eyeOpen: 1.18, pupil: 0.6, mouthOpen: 0.55, mouthCurve: -0.7, sweat: 1, blush: 0.12 },
  worried: { browY: -6, browTilt: -14, eyeOpen: 0.96, pupil: 0.88, mouthOpen: 0.15, mouthCurve: -0.55, sweat: 0.55, blush: 0.15 },
  sad: { browY: -4, browTilt: -18, eyeOpen: 0.78, pupil: 0.95, mouthOpen: 0.05, mouthCurve: -0.75, sweat: 0, blush: 0.1 },
  confused: { browY: -8, browTilt: -10, eyeOpen: 1.02, pupil: 0.9, mouthOpen: 0.1, mouthCurve: -0.25, sweat: 0.3, blush: 0.2 },
  angry: { browY: 7, browTilt: 20, eyeOpen: 0.85, pupil: 0.82, mouthOpen: 0.48, mouthCurve: -0.8, sweat: 0, blush: 0.35 },
  determined: { browY: 5, browTilt: 14, eyeOpen: 0.9, pupil: 0.95, mouthOpen: 0.2, mouthCurve: -0.35, sweat: 0.35, blush: 0.2 },
};

export interface AlexPalette {
  line: string;
  skin: string;
  skinShade: string;
  hair: string;
  hairHi: string;
  hood: string;
  hoodShade: string;
  hoodHi: string;
  tee: string;
  teeShade: string;
  pants: string;
  pantsShade: string;
  shoe: string;
  shoeShade: string;
  sole: string;
  farHood: string;
  farPants: string;
  farSkin: string;
}

interface ArchetypeTheme {
  hood: string;
  pants: string;
  hair: string;
  hairHi: string;
  skin?: string;
  tee?: string;
  accessories: "hoodie" | "lab" | "helmet" | "cape_armor" | "sage" | "hat" | "robot" | "suit" | "cloak" | "wings";
}

const ARCHETYPE_THEMES: Record<CharacterArchetype, ArchetypeTheme> = {
  alex: { hood: "#223a86", pants: "#232637", hair: "#261611", hairHi: "#5b382d", accessories: "hoodie" },
  narrator: { hood: "#223a86", pants: "#232637", hair: "#261611", hairHi: "#5b382d", accessories: "hoodie" },
  scientist: { hood: "#f8fafc", pants: "#334155", hair: "#4a372f", hairHi: "#94a3b8", tee: "#2563eb", accessories: "lab" },
  astronaut: { hood: "#f1f5f9", pants: "#e2e8f0", hair: "#3b2316", hairHi: "#714635", tee: "#ea580c", accessories: "helmet" },
  knight: { hood: "#94a3b8", pants: "#475569", hair: "#2c1b16", hairHi: "#64748b", tee: "#dc2626", accessories: "cape_armor" },
  sage: { hood: "#6d28d9", pants: "#3b0764", hair: "#e2e8f0", hairHi: "#ffffff", tee: "#facc15", accessories: "sage" },
  explorer: { hood: "#b45309", pants: "#3f2e21", hair: "#2d1a12", hairHi: "#6b422e", tee: "#15803d", accessories: "hat" },
  robot: { hood: "#64748b", pants: "#334155", hair: "#475569", hairHi: "#38bdf8", skin: "#cbd5e1", tee: "#38bdf8", accessories: "robot" },
  guardian: { hood: "#1e293b", pants: "#0f172a", hair: "#1e1b18", hairHi: "#475569", tee: "#38bdf8", accessories: "suit" },
  villain: { hood: "#7f1d1d", pants: "#18181b", hair: "#1c1917", hairHi: "#dc2626", tee: "#312e81", accessories: "cloak" },
  angel: { hood: "#fef3c7", pants: "#e2e8f0", hair: "#d97706", hairHi: "#fde68a", tee: "#f59e0b", accessories: "wings" },
  none: { hood: "#223a86", pants: "#232637", hair: "#261611", hairHi: "#5b382d", accessories: "hoodie" },
};

export function buildAlexPalette(
  mood: number,
  accentTint?: string,
  archetype: CharacterArchetype = "alex",
): AlexPalette {
  const theme = ARCHETYPE_THEMES[archetype] ?? ARCHETYPE_THEMES.alex;
  const warm = "#ff8a4a";
  const shadow = "#2a1642";
  const lit = (c: string) => mixColor(0.1 * mood, c, warm);
  const sh = (c: string) => mixColor(0.2 * mood, c, shadow);
  const baseHood = accentTint || theme.hood;
  const shadeHood = mixColor(0.42, baseHood, "#0b0f26");
  const hiHood = mixColor(0.35, baseHood, "#ffffff");
  const basePants = theme.pants;
  const shadePants = mixColor(0.45, basePants, "#090a14");
  const baseSkin = theme.skin || "#f2b88f";
  return {
    line: "#0d1230",
    skin: lit(baseSkin),
    skinShade: sh(mixColor(0.25, baseSkin, "#a16247")),
    hair: lit(theme.hair),
    hairHi: lit(theme.hairHi),
    hood: lit(baseHood),
    hoodShade: sh(shadeHood),
    hoodHi: lit(hiHood),
    tee: lit(theme.tee || "#f7f8fc"),
    teeShade: sh(mixColor(0.3, theme.tee || "#c3c9e0", "#64748b")),
    pants: lit(basePants),
    pantsShade: sh(shadePants),
    shoe: lit("#f6f7fc"),
    shoeShade: sh("#bcc3dc"),
    sole: "#14151f",
    farHood: sh(mixColor(0.25, baseHood, "#0e1538")),
    farPants: sh(shadePants),
    farSkin: sh(mixColor(0.18, baseSkin, "#b87b59")),
  };
}

/**
 * Compute voice lip-sync mouth openness [0..1] from actual word timestamps.
 */
export function computeLipSyncOpen(words: WordTiming[], currentMs: number): number {
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (currentMs >= w.startMs - 25 && currentMs <= w.endMs + 25) {
      const dur = Math.max(80, w.endMs - w.startMs);
      const t = clamp((currentMs - w.startMs) / dur);
      const syllables = Math.max(1, Math.min(4, Math.ceil(w.word.length / 3)));
      const env = Math.sin(Math.PI * t);
      const syll = 0.45 + 0.55 * Math.abs(Math.sin(t * Math.PI * syllables));
      return clamp(env * syll);
    }
  }
  return 0;
}

const rot = (c: number, x: number, y: number): [number, number] => [
  x * Math.cos(c) - y * Math.sin(c),
  x * Math.sin(c) + y * Math.cos(c),
];

export interface LegPose {
  thigh: number;
  knee: number;
  ankle: number;
  lowest: number;
}

export interface ArmPose {
  shoulder: number;
  elbow: number;
}

export function solveLegFk(thigh: number, knee: number, footWorld: number): LegPose {
  const c1 = -thigh * DEG;
  const [kx, ky] = rot(c1, 0, RIG_DIMS.thigh);
  const c2 = c1 + knee * DEG;
  const [sx, sy] = rot(c2, 0, RIG_DIMS.shin);
  const ay = ky + sy;
  const c3 = footWorld * DEG;
  const [, hy] = rot(c3, RIG_DIMS.heel.x, RIG_DIMS.heel.y);
  const [, ty] = rot(c3, RIG_DIMS.toe.x, RIG_DIMS.toe.y);
  return {
    thigh,
    knee,
    ankle: footWorld + thigh - knee,
    lowest: ay + Math.max(hy, ty),
  };
}

export interface ComputedRigPose {
  pelvisOffsetY: number;
  legNear: LegPose;
  legFar: LegPose;
  armNear: ArmPose;
  armFar: ArmPose;
  lean: number;
  headTilt: number;
  gazeX: number;
  gazeY: number;
  squashX: number;
  squashY: number;
  dragX: number;
  bounceY: number;
  showLaptop: boolean;
}

/**
 * Deterministic procedural kinematics for any of Alex's 12 story poses.
 */
export function computePoseKinematics(params: {
  pose: CharacterPose;
  frame: number;
  wind: number;
  speech: number;
  quake: number;
}): ComputedRigPose {
  const { pose, frame, wind, speech, quake } = params;
  const t = frame / 30;
  const breath = Math.sin(frame * 0.14);

  let thighN = 4;
  let kneeN = 4;
  let footN = 0;
  let thighF = -4;
  let kneeF = 6;
  let footF = 0;
  let shN = 8;
  let elN = 20;
  let shF = -6;
  let elF = 16;
  let lean = 0;
  let headTilt = speech * 2.5 * Math.sin(frame * 0.25);
  let gazeX = 5;
  let gazeY = 0;
  let flight = 0;
  let squashY = 1 + breath * 0.008;
  let dragX = -wind * 12;
  let bounceY = breath * 2.5;
  let showLaptop = false;

  if (pose === "walking") {
    const phi = frame * 0.24;
    const mk = (off: number) => {
      const p = phi + off;
      const th = 22 * Math.sin(p) + 2;
      const kn = 10 + 34 * Math.pow(Math.max(0, Math.cos(p + 0.15)), 1.3);
      const stance = clamp((0.35 - Math.cos(p)) / 0.7);
      return { th, kn, fw: 24 * (1 - stance) };
    };
    const n = mk(0);
    const fa = mk(Math.PI);
    thighN = n.th; kneeN = n.kn; footN = n.fw;
    thighF = fa.th; kneeF = fa.kn; footF = fa.fw;
    shN = -18 * Math.sin(phi + Math.PI) + 4;
    shF = -18 * Math.sin(phi) + 4;
    elN = 22 + 8 * Math.sin(phi + 1);
    elF = 20 + 8 * Math.sin(phi + Math.PI + 1);
    lean = 4;
    headTilt = -lean * 0.5 + 1.5 * Math.sin(phi * 2);
    flight = 3 * Math.pow(Math.sin(phi), 2);
    dragX -= 8;
    bounceY = -6 * Math.abs(Math.sin(phi));
  } else if (pose === "running") {
    const phi = frame * 0.42;
    const mk = (off: number) => {
      const p = phi + off;
      const th = 42 * Math.sin(p) + 9;
      const kn = 16 + 78 * Math.pow(Math.max(0, Math.cos(p + 0.15)), 1.3);
      const stance = clamp((0.35 - Math.cos(p)) / 0.7);
      return { th, kn, fw: 30 * (1 - stance) };
    };
    const n = mk(0);
    const fa = mk(Math.PI);
    thighN = n.th; kneeN = n.kn; footN = n.fw;
    thighF = fa.th; kneeF = fa.kn; footF = fa.fw;
    shN = -54 * Math.sin(phi + Math.PI);
    shF = -54 * Math.sin(phi);
    elN = 86 + 10 * Math.sin(phi + Math.PI + 1);
    elF = 84 + 10 * Math.sin(phi + 1);
    lean = 21;
    headTilt = -lean * 0.55 + 2.4 * Math.sin(phi * 2 + 0.6);
    gazeX = 10;
    flight = 18 * Math.pow(Math.sin(phi), 2);
    dragX -= 22;
    bounceY = -14 * Math.abs(Math.sin(phi));
  } else if (pose === "jumping" || pose === "celebrating") {
    const isCeleb = pose === "celebrating";
    const cycle = Math.abs(Math.sin(t * (isCeleb ? 5.2 : 3.4)));
    flight = (isCeleb ? 38 : 64) * cycle;
    thighN = 28 * cycle;
    kneeN = 58 * cycle;
    footN = 18 * cycle;
    thighF = 10 * cycle;
    kneeF = 44 * cycle;
    footF = 16 * cycle;
    shN = isCeleb ? 132 + 16 * Math.sin(t * 10) : 78 * cycle + 24;
    elN = isCeleb ? 24 : 38;
    shF = isCeleb ? 124 - 14 * Math.sin(t * 10) : 64 * cycle + 16;
    elF = isCeleb ? 28 : 42;
    lean = isCeleb ? -4 : 6;
    headTilt = isCeleb ? -8 : -4;
    squashY = 1 + 0.08 * (cycle - 0.5);
    bounceY = -cycle * 14;
  } else if (pose === "pointing") {
    lean = 5;
    shN = 76 + 5 * Math.sin(t * 4) + speech * 6;
    elN = 14 + 4 * Math.sin(t * 5);
    shF = -8;
    elF = 34;
    gazeX = 11;
    headTilt = -2 + speech * 3 * Math.sin(t * 6);
  } else if (pose === "explaining") {
    const g1 = Math.sin(t * 4.2 + 0.5);
    const g2 = Math.cos(t * 3.1);
    lean = 2 + speech * 2;
    shN = 32 + (14 + speech * 16) * Math.max(-0.4, g1);
    elN = 68 + 18 * g2;
    shF = 20 + (10 + speech * 12) * Math.max(-0.3, -g1);
    elF = 76 - 14 * g2;
    headTilt = -3 + speech * 4 * Math.sin(t * 5.2);
  } else if (pose === "thinking") {
    lean = -3;
    shN = 46;
    elN = 118 + 4 * Math.sin(t * 2.5);
    shF = -4;
    elF = 28;
    headTilt = -9 + 2 * Math.sin(t * 1.8);
    gazeX = 2;
    gazeY = -6;
  } else if (pose === "looking_up") {
    lean = -8;
    shN = 28 + quake * 12;
    elN = 48;
    shF = 18;
    elF = 60;
    headTilt = -26;
    gazeX = 6;
    gazeY = -9;
  } else if (pose === "sitting" || pose === "working") {
    showLaptop = pose === "working";
    thighN = 82;
    kneeN = 88;
    footN = 4;
    thighF = 76;
    kneeF = 84;
    footF = 4;
    shN = pose === "working" ? 36 + 6 * Math.sin(t * 14) : 14;
    elN = pose === "working" ? 72 + 8 * Math.cos(t * 16) : 34;
    shF = pose === "working" ? 34 + 6 * Math.cos(t * 13) : 10;
    elF = pose === "working" ? 68 : 30;
    lean = pose === "working" ? 10 : -4;
    headTilt = pose === "working" ? 8 + 2 * Math.sin(t * 4) : -4 + speech * 3 * Math.sin(t * 4);
    flight = -95;
  } else if (pose === "floating") {
    const hover = Math.sin(t * 2.6);
    flight = 38 + hover * 18;
    thighN = 16 + 10 * hover;
    kneeN = 28 + 12 * Math.cos(t * 2.2);
    footN = 22;
    thighF = -8 + 10 * Math.cos(t * 2.1);
    kneeF = 20 + 10 * hover;
    footF = 22;
    shN = 24 + 14 * Math.sin(t * 2.4);
    elN = 32;
    shF = -14 + 12 * Math.cos(t * 2.1);
    elF = 28;
    lean = 4 + 3 * hover;
    dragX -= 6;
    bounceY = hover * 8;
  }

  const legNear = solveLegFk(thighN, kneeN, footN);
  const legFar = solveLegFk(thighF, kneeF, footF);
  const maxLowest = Math.max(legNear.lowest, legFar.lowest);
  const pelvisOffsetY = -maxLowest - flight;
  const squashX = 1 / Math.sqrt(Math.max(0.75, squashY));

  return {
    pelvisOffsetY,
    legNear,
    legFar,
    armNear: { shoulder: shN, elbow: elN },
    armFar: { shoulder: shF, elbow: elF },
    lean,
    headTilt,
    gazeX,
    gazeY,
    squashX,
    squashY,
    dragX,
    bounceY,
    showLaptop,
  };
}

const L = 5.5;

const CelGrad: React.FC<{ id: string; base: string; shade: string; split?: number }> = ({
  id,
  base,
  shade,
  split = 0.42,
}) => (
  <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stopColor={shade} />
    <stop offset={split} stopColor={shade} />
    <stop offset={Math.min(0.99, split + 0.001)} stopColor={base} />
    <stop offset="1" stopColor={base} />
  </linearGradient>
);

const Shoe: React.FC<{ P: AlexPalette; far: boolean }> = ({ P, far }) => {
  const up = far ? P.shoeShade : P.shoe;
  return (
    <g>
      <path
        d="M -20 -18 L 16 -18 C 18 -2 32 5 50 9 C 66 13 70 18 66 23 L -27 23 C -30 10 -25 -6 -20 -18 Z"
        fill={up}
        stroke={P.line}
        strokeWidth={L}
        strokeLinejoin="round"
      />
      <path d="M 14 -6 L 30 2 M 8 2 L 24 9" stroke={P.line} strokeWidth={3} strokeLinecap="round" fill="none" opacity={0.75} />
      <path d="M -24 6 C -10 10 10 14 40 16" stroke={P.shoeShade} strokeWidth={5} fill="none" strokeLinecap="round" opacity={0.7} />
      <path
        d="M -27 22 L 66 22 Q 71 22 69 29 Q 67 33 60 33 L -22 33 Q -30 33 -28 26 Z"
        fill={P.sole}
        stroke={P.line}
        strokeWidth={L}
        strokeLinejoin="round"
      />
      <path d="M -22 27 L 60 27" stroke="#f1f3fa" strokeWidth={2.6} strokeLinecap="round" opacity={0.85} />
    </g>
  );
};

const Leg: React.FC<{ pose: LegPose; P: AlexPalette; far: boolean; idp: string }> = ({ pose, P, far, idp }) => {
  const pants = far ? P.farPants : P.pants;
  const k = 1.22;
  return (
    <g transform={`rotate(${-pose.thigh})`}>
      <defs>
        <CelGrad id={`${idp}-p`} base={pants} shade={P.pantsShade} split={0.4} />
      </defs>
      <path
        d={`M ${-32 * k} 0 A ${32 * k} ${32 * k} 0 0 1 ${32 * k} 0 C ${31 * k} 50, ${26 * k} 90, ${24 * k} ${RIG_DIMS.thigh} L ${-24 * k} ${RIG_DIMS.thigh} C ${-27 * k} 90, ${-33 * k} 50, ${-32 * k} 0 Z`}
        fill={`url(#${idp}-p)`}
        stroke={P.line}
        strokeWidth={L}
        strokeLinejoin="round"
      />
      <g transform={`translate(0 ${RIG_DIMS.thigh}) rotate(${pose.knee})`}>
        <g transform={`translate(0 ${RIG_DIMS.shin}) rotate(${pose.ankle})`}>
          <Shoe P={P} far={far} />
        </g>
        <path
          d={`M ${-25 * k} 0 A ${25 * k} ${25 * k} 0 0 1 ${25 * k} 0 C ${24 * k} 50, ${21 * k} 90, ${20 * k} ${RIG_DIMS.shin - 6} L ${-20 * k} ${RIG_DIMS.shin - 6} C ${-22 * k} 90, ${-25 * k} 50, ${-25 * k} 0 Z`}
          fill={`url(#${idp}-p)`}
          stroke={P.line}
          strokeWidth={L}
          strokeLinejoin="round"
        />
        <path d={`M ${-19 * k} ${RIG_DIMS.shin - 18} L ${19 * k} ${RIG_DIMS.shin - 18}`} stroke={P.pantsShade} strokeWidth={4} opacity={0.6} />
      </g>
    </g>
  );
};

const HandPropGraphic: React.FC<{ prop: CharacterHandProp; frame: number; line: string }> = ({
  prop,
  frame,
  line,
}) => {
  if (prop === "none") return null;
  const flicker = 0.85 + 0.15 * Math.sin(frame * 0.45);
  switch (prop) {
    case "torch":
      return (
        <g transform="translate(8 -10) rotate(-18)">
          <rect x={-7} y={-55} width={14} height={74} rx={4} fill="#78350f" stroke={line} strokeWidth={4} />
          <path
            d={`M -16 -54 C -18 -86, -4 -108, 0 -116 C 12 -98, 22 -78, 16 -54 Z`}
            fill="#f97316"
            stroke={line}
            strokeWidth={3.5}
            transform={`scale(${flicker})`}
          />
          <path d="M -8 -56 C -8 -74, 0 -92, 2 -96 C 9 -82, 11 -68, 8 -56 Z" fill="#fef08a" />
        </g>
      );
    case "sword":
      return (
        <g transform="translate(10 -12) rotate(-28)">
          <path d="M -7 -128 L 0 -150 L 7 -128 L 7 4 L -7 4 Z" fill="#e2e8f0" stroke={line} strokeWidth={4} />
          <rect x={-22} y={0} width={44} height={11} rx={4} fill="#f59e0b" stroke={line} strokeWidth={4} />
          <rect x={-6} y={11} width={12} height={24} rx={3} fill="#78350f" stroke={line} strokeWidth={3.5} />
        </g>
      );
    case "scroll":
    case "book":
      return (
        <g transform="translate(16 -8) rotate(-10)">
          <rect x={-24} y={-32} width={48} height={58} rx={6} fill={prop === "book" ? "#1e40af" : "#fef3c7"} stroke={line} strokeWidth={4} />
          <line x1={-12} y1={-14} x2={14} y2={-14} stroke={prop === "book" ? "#93c5fd" : "#92400e"} strokeWidth={4} strokeLinecap="round" />
          <line x1={-12} y1={2} x2={14} y2={2} stroke={prop === "book" ? "#93c5fd" : "#92400e"} strokeWidth={4} strokeLinecap="round" />
        </g>
      );
    case "staff":
      return (
        <g transform="translate(10 -20) rotate(-8)">
          <rect x={-5} y={-130} width={10} height={220} rx={4} fill="#78350f" stroke={line} strokeWidth={4} />
          <circle cx={0} cy={-138} r={16} fill="#38bdf8" stroke={line} strokeWidth={4} />
        </g>
      );
    case "shield":
      return (
        <g transform="translate(14 -4)">
          <path d="M -30 -44 L 30 -44 L 28 14 L 0 42 L -28 14 Z" fill="#1d4ed8" stroke={line} strokeWidth={5} />
          <path d="M -16 -28 L 16 -28 L 15 8 L 0 24 L -15 8 Z" fill="#facc15" />
        </g>
      );
    default:
      return null;
  }
};

const Arm: React.FC<{
  pose: ArmPose;
  P: AlexPalette;
  far: boolean;
  idp: string;
  handProp?: CharacterHandProp;
  frame: number;
}> = ({ pose, P, far, idp, handProp = "none", frame }) => {
  const hood = far ? P.farHood : P.hood;
  const skin = far ? P.farSkin : P.skin;
  const k = 1.18;
  return (
    <g transform={`rotate(${-pose.shoulder})`}>
      <defs>
        <CelGrad id={`${idp}-sl`} base={hood} shade={P.hoodShade} split={0.38} />
      </defs>
      <path
        d={`M ${-19 * k} 0 A ${19 * k} ${19 * k} 0 0 1 ${19 * k} 0 C ${20 * k} 40, ${17 * k} 70, ${16 * k} ${RIG_DIMS.upperArm} L ${-16 * k} ${RIG_DIMS.upperArm} C ${-18 * k} 70, ${-21 * k} 40, ${-19 * k} 0 Z`}
        fill={`url(#${idp}-sl)`}
        stroke={P.line}
        strokeWidth={L}
        strokeLinejoin="round"
      />
      <g transform={`translate(0 ${RIG_DIMS.upperArm}) rotate(${-pose.elbow})`}>
        <path
          d={`M ${-17 * k} 0 A ${17 * k} ${17 * k} 0 0 1 ${17 * k} 0 C ${18 * k} 34, ${16 * k} 60, ${15 * k} ${RIG_DIMS.foreArm - 12} L ${-15 * k} ${RIG_DIMS.foreArm - 12} C ${-16 * k} 60, ${-18 * k} 34, ${-17 * k} 0 Z`}
          fill={`url(#${idp}-sl)`}
          stroke={P.line}
          strokeWidth={L}
          strokeLinejoin="round"
        />
        <path
          d={`M ${-17 * k} ${RIG_DIMS.foreArm - 22} L ${17 * k} ${RIG_DIMS.foreArm - 22} L ${16 * k} ${RIG_DIMS.foreArm - 4} L ${-16 * k} ${RIG_DIMS.foreArm - 4} Z`}
          fill={P.hoodShade}
          stroke={P.line}
          strokeWidth={L - 1}
          strokeLinejoin="round"
        />
        <g transform={`translate(0 ${RIG_DIMS.foreArm + 12}) scale(1.12)`}>
          {!far && <HandPropGraphic prop={handProp} frame={frame} line={P.line} />}
          <ellipse cx={0} cy={0} rx={19} ry={21} fill={skin} stroke={P.line} strokeWidth={L} />
          <path d="M -7 -2 C 0 6, 9 6, 14 -2" stroke={P.line} strokeWidth={3} fill="none" strokeLinecap="round" opacity={0.6} />
          <ellipse cx={13} cy={-10} rx={7} ry={10} fill={skin} stroke={P.line} strokeWidth={4} transform="rotate(25 13 -10)" />
        </g>
      </g>
    </g>
  );
};

interface HairTuft {
  x: number;
  y: number;
  r: number;
  g: number;
  spikeDeg?: number;
}

const BACK_HAIR: HairTuft[] = [
  { x: -78, y: -26, r: 28, g: 1.0, spikeDeg: -145 },
  { x: -82, y: 12, r: 24, g: 1.0, spikeDeg: -175 },
  { x: -64, y: 28, r: 20, g: 0.7 },
  { x: -64, y: -62, r: 32, g: 0.8, spikeDeg: -120 },
  { x: -32, y: -88, r: 33, g: 0.55, spikeDeg: -85 },
  { x: 6, y: -98, r: 34, g: 0.4, spikeDeg: -45 },
  { x: 44, y: -90, r: 30, g: 0.35, spikeDeg: -18 },
  { x: 72, y: -68, r: 24, g: 0.3, spikeDeg: 10 },
  { x: -52, y: -30, r: 26, g: 0.7 },
];

const BANG_TUFTS: HairTuft[] = [
  { x: 64, y: -58, r: 20, g: 0.3, spikeDeg: 22 },
  { x: 40, y: -67, r: 23, g: 0.35, spikeDeg: 14 },
  { x: 14, y: -69, r: 22, g: 0.4, spikeDeg: 8 },
  { x: -12, y: -65, r: 23, g: 0.5, spikeDeg: -6 },
  { x: -34, y: -52, r: 22, g: 0.5, spikeDeg: -18 },
  { x: -48, y: -28, r: 21, g: 0.45 },
  { x: -50, y: -6, r: 18, g: 0.4 },
];

const Eye: React.FC<{
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  open: number;
  pupil: number;
  gx: number;
  gy: number;
  P: AlexPalette;
  idp: string;
  far?: boolean;
}> = ({ cx, cy, rx, ry, open, pupil, gx, gy, P, idp, far }) => {
  const h = Math.max(1.8, ry * open);
  const iris = rx * 0.78;
  const ir = far ? iris * 0.9 : iris;
  return (
    <g transform={`translate(${cx} ${cy})`}>
      <clipPath id={`${idp}-clip`}>
        <ellipse cx={0} cy={0} rx={rx} ry={h} />
      </clipPath>
      <ellipse cx={0} cy={0} rx={rx} ry={h} fill="#ffffff" />
      <g clipPath={`url(#${idp}-clip)`}>
        <g transform={`translate(${gx} ${gy})`}>
          <ellipse cx={0} cy={2} rx={ir} ry={ir * 1.28} fill="#6c3f25" />
          <ellipse cx={0} cy={ir * 0.55} rx={ir * 0.82} ry={ir * 0.7} fill="#b97a3f" opacity={0.85} />
          <ellipse cx={0} cy={1} rx={ir * 0.52 * pupil + 3} ry={ir * 0.7 * pupil + 4} fill="#1b0d09" />
          <circle cx={-ir * 0.32} cy={-ir * 0.5} r={ir * 0.3} fill="#ffffff" />
          <circle cx={ir * 0.34} cy={ir * 0.32} r={ir * 0.14} fill="#ffffff" opacity={0.9} />
        </g>
        <rect x={-rx} y={-h} width={rx * 2} height={h * 0.28} fill="#d8a583" opacity={0.28} />
      </g>
      <path
        d={`M ${-rx - 3} ${-h * 0.35} C ${-rx * 0.6} ${-h - 4}, ${rx * 0.6} ${-h - 4}, ${rx + 3} ${-h * 0.3}`}
        stroke={P.line}
        strokeWidth={far ? 5.5 : 7.5}
        fill="none"
        strokeLinecap="round"
      />
      <ellipse cx={0} cy={0} rx={rx} ry={h} fill="none" stroke={P.line} strokeWidth={2.4} opacity={0.55} />
    </g>
  );
};

export interface AlexRigV2Props {
  frame: number;
  x: number;
  groundY: number;
  archetype?: CharacterArchetype;
  pose: CharacterPose;
  emotion: CharacterEmotion;
  mood: number;
  wind?: number;
  quake?: number;
  speechOpen?: number;
  flipX?: boolean;
  scale?: number;
  handProp?: CharacterHandProp;
  accentTint?: string;
  idPrefix?: string;
}

/**
 * Modular multi-archetype cel-shaded character rig:
 * supports 11 archetypes (alex, scientist, astronaut, knight, sage, explorer, robot, guardian,
 * villain, angel, narrator), 12 full-body FK poses, 11 expressions, and real voice lip-sync.
 */
export const CharacterRigV2: React.FC<AlexRigV2Props> = ({
  frame,
  x,
  groundY,
  archetype = "alex",
  pose,
  emotion,
  mood,
  wind = 0.2,
  quake = 0,
  speechOpen = 0,
  flipX = false,
  scale = 1,
  handProp = "none",
  accentTint,
  idPrefix = "alx2",
}) => {
  const theme = ARCHETYPE_THEMES[archetype] ?? ARCHETYPE_THEMES.alex;
  const P = buildAlexPalette(mood, accentTint, archetype);
  const k = computePoseKinematics({ pose, frame, wind, speech: speechOpen, quake });
  const e = EXPRESSIONS[emotion] ?? EXPRESSIONS.calm;

  // Periodic natural blink every ~3.2s
  const blinkPhase = frame % 96;
  const blink = blinkPhase >= 88 && blinkPhase <= 92 ? 1 - Math.abs(blinkPhase - 90) / 2.2 : 0;
  const openEye = Math.max(0.06, e.eyeOpen * (1 - blink * 0.94));

  // Secondary spring-like lag curves (pure deterministic function of frame)
  const flutter = Math.sin(frame * 0.55) * (0.8 + wind * 2.5);
  const dragX = k.dragX + quake * 6 * Math.sin(frame * 1.8);
  const dragY = k.bounceY * 0.35 + flutter * 0.6;
  const hemLift = Math.max(-8, Math.min(14, -k.bounceY * 0.5 + wind * 8));

  const tuftPos = (cl: HairTuft, i: number) => ({
    x: cl.x + dragX * 0.42 * cl.g + Math.sin(frame * 0.29 + i * 1.8) * 1.5 * cl.g,
    y: cl.y + dragY * 0.38 * cl.g + Math.cos(frame * 0.25 + i * 2.1) * 1.1 * cl.g,
  });

  // Lip-sync combines real speech envelope + emotional base mouth
  const mouthOpen = clamp(Math.max(e.mouthOpen, speechOpen * 0.78));
  const mouthW = 15 + mouthOpen * 4;
  const curve = e.mouthCurve;

  const shoulderX = -2;
  const shoulderY = -182;
  const rim = 0.22 + 0.42 * mood;

  return (
    <g
      transform={`translate(${x} ${groundY}) scale(${(flipX ? -1 : 1) * scale * k.squashX} ${scale * k.squashY}) translate(0 ${k.pelvisOffsetY})`}
      style={{ filter: `drop-shadow(5px 0px 0px rgba(255,176,96,${rim}))` }}
    >
      {/* Far arm */}
      <g transform={`rotate(${k.lean})`}>
        <g transform={`translate(${shoulderX - 10} ${shoulderY + 4})`}>
          <Arm pose={k.armFar} P={P} far idp={`${idPrefix}-fa`} frame={frame} />
        </g>
      </g>

      {/* Far leg */}
      <Leg pose={k.legFar} P={P} far idp={`${idPrefix}-lf`} />

      {/* Hips */}
      <path
        d="M -38 -34 C -40 -14, -36 6, -30 14 L 34 14 C 40 6, 42 -14, 40 -34 Z"
        fill={P.pants}
        stroke={P.line}
        strokeWidth={L}
        strokeLinejoin="round"
      />

      {/* Near leg */}
      <Leg pose={k.legNear} P={P} far={false} idp={`${idPrefix}-ln`} />

      {/* Torso + Collar + Head + Near Arm */}
      <g transform={`rotate(${k.lean})`}>
        {/* Flowing cape / angel wings behind torso */}
        {(theme.accessories === "cape_armor" || theme.accessories === "cloak") && (
          <path
            d={`M -34 -222 C ${-82 + dragX * 0.45} -150, ${-110 + dragX * 0.7} -40, ${-88 + dragX * 0.85} ${32 + dragY * 0.6} L -28 8 Z`}
            fill={theme.accessories === "cape_armor" ? "#b91c1c" : "#31102f"}
            stroke={P.line}
            strokeWidth={L}
            strokeLinejoin="round"
          />
        )}
        {theme.accessories === "wings" && (
          <g transform={`translate(-36 -185) rotate(${Math.sin(frame * 0.28) * 14})`}>
            <path d="M 0 0 C -85 -90, -135 -40, -96 14 C -115 24, -75 56, -24 30 Z" fill="#fffbeb" stroke={P.line} strokeWidth={4.5} />
          </g>
        )}

        {/* Hood bunched behind neck (for hoodie / cloak) */}
        {(theme.accessories === "hoodie" || theme.accessories === "hat") && (
          <g transform={`translate(${-36 + dragX * 0.16} ${-216 + dragY * 0.25})`}>
            <path
              d="M -28 -8 C -32 -32, 10 -40, 24 -18 C 30 -6, 22 14, 2 18 C -16 18, -26 8, -28 -8 Z"
              fill={P.hoodShade}
              stroke={P.line}
              strokeWidth={L}
              strokeLinejoin="round"
            />
            <path d="M -14 -14 C -6 -24, 6 -24, 12 -14" stroke={P.hood} strokeWidth={5} fill="none" strokeLinecap="round" />
          </g>
        )}

        {/* Neck behind collar */}
        <path d="M -6 -256 L 22 -256 L 24 -202 L -10 -202 Z" fill={P.skinShade} stroke={P.line} strokeWidth={L} strokeLinejoin="round" />
        <path d="M -2 -254 L 20 -254 L 21 -216 L -4 -216 Z" fill={P.skin} />

        {/* Hoodie torso */}
        <g transform="scale(1.16 1)">
          <defs>
            <CelGrad id={`${idPrefix}-hd`} base={P.hood} shade={P.hoodShade} split={0.36} />
            <CelGrad id={`${idPrefix}-te`} base={P.tee} shade={P.teeShade} split={0.45} />
          </defs>
          <path
            d={`M -48 -176 C -56 -210, -30 -232, 4 -232 C 34 -232, 54 -214, 56 -178 C 60 -120, 54 -60, 58 ${6 + hemLift * 0.5} C 40 ${26 + hemLift}, 8 ${30 + hemLift * 0.8}, -20 ${26 + hemLift * 0.7} C -40 ${24 + hemLift}, -54 ${18 + hemLift}, -62 ${12 + hemLift * 0.6} C ${-62 + dragX * 0.25} 0, -58 -60, -48 -176 Z`}
            fill={`url(#${idPrefix}-hd)`}
            stroke={P.line}
            strokeWidth={L}
            strokeLinejoin="round"
          />
          <path
            d={`M 40 -214 C 50 -200, 52 -170, 52 -150 C 55 -110, 50 -60, 53 ${8 + hemLift * 0.4} L 40 ${12 + hemLift * 0.4} C 42 -50, 44 -110, 38 -150 C 34 -176, 30 -200, 26 -214 Z`}
            fill={`url(#${idPrefix}-te)`}
            stroke={P.line}
            strokeWidth={L - 1.5}
            strokeLinejoin="round"
          />
          <path d="M -24 -120 C -12 -104, -8 -80, -14 -56" stroke={P.hoodShade} strokeWidth={4.5} fill="none" strokeLinecap="round" opacity={0.85} />
          <path d="M 6 -150 C 14 -130, 12 -108, 6 -92" stroke={P.hoodHi} strokeWidth={4} fill="none" strokeLinecap="round" opacity={0.55} />
          {theme.accessories === "robot" && (
            <circle cx={14} cy={-146} r={18} fill="#0ea5e9" stroke={P.line} strokeWidth={4} opacity={0.75 + 0.25 * Math.sin(frame * 0.25)} />
          )}
          {theme.accessories === "helmet" && (
            <rect x={-16} y={-165} width={44} height={26} rx={6} fill="#ea580c" stroke={P.line} strokeWidth={3.5} />
          )}
          {(theme.accessories === "lab" || theme.accessories === "suit") && (
            <polygon points="32,-206 42,-206 39,-128 33,-114 28,-128" fill={P.tee} stroke={P.line} strokeWidth={3} />
          )}
        </g>

        {/* Collar wrap */}
        <path
          d="M -24 -226 C -6 -202, 24 -200, 44 -216 C 38 -230, 18 -236, -6 -236 C -18 -236, -26 -231, -24 -226 Z"
          fill={P.hoodShade}
          stroke={P.line}
          strokeWidth={L}
          strokeLinejoin="round"
        />

        {/* Head with anime spiky hair tufts */}
        <g transform={`translate(8 -230) rotate(${k.headTilt}) scale(1.14)`}>
          <g transform="translate(16 -92)">
            {/* Back hair + anime crown spikes */}
            <g>
              {BACK_HAIR.map((cl, i) => {
                const p = tuftPos(cl, i);
                return (
                  <g key={`bo${i}`}>
                    <circle cx={p.x} cy={p.y} r={cl.r + 5.5} fill={P.line} />
                    {cl.spikeDeg !== undefined && (
                      <polygon
                        points={`${p.x - 14},${p.y} ${p.x + 14},${p.y} ${p.x},${p.y - cl.r - 24}`}
                        fill={P.line}
                        stroke={P.line}
                        strokeWidth={5}
                        strokeLinejoin="round"
                        transform={`rotate(${cl.spikeDeg} ${p.x} ${p.y})`}
                      />
                    )}
                  </g>
                );
              })}
              {BACK_HAIR.map((cl, i) => {
                const p = tuftPos(cl, i);
                return (
                  <g key={`bf${i}`}>
                    <circle cx={p.x} cy={p.y} r={cl.r} fill={P.hair} />
                    {cl.spikeDeg !== undefined && (
                      <polygon
                        points={`${p.x - 11},${p.y} ${p.x + 11},${p.y} ${p.x},${p.y - cl.r - 20}`}
                        fill={P.hair}
                        transform={`rotate(${cl.spikeDeg} ${p.x} ${p.y})`}
                      />
                    )}
                    <path
                      d={`M ${p.x - cl.r * 0.55} ${p.y - cl.r * 0.2} A ${cl.r * 0.6} ${cl.r * 0.6} 0 0 1 ${p.x + cl.r * 0.1} ${p.y - cl.r * 0.62}`}
                      stroke={P.hairHi}
                      strokeWidth={4}
                      fill="none"
                      strokeLinecap="round"
                      opacity={0.85}
                    />
                  </g>
                );
              })}
            </g>

            {/* Ear */}
            <g transform="translate(-38 16)">
              <ellipse cx={0} cy={0} rx={14} ry={20} fill={P.skin} stroke={P.line} strokeWidth={L} />
              <path d="M -3 -8 C 5 -6, 6 6, -2 10" stroke={P.skinShade} strokeWidth={3.5} fill="none" strokeLinecap="round" />
            </g>

            {/* Face */}
            <clipPath id={`${idPrefix}-fc`}>
              <path d="M -70 -6 C -72 -62, -30 -92, 14 -92 C 54 -92, 80 -64, 82 -24 C 82 -14, 86 -8, 88 4 L 91 14 C 91 20, 85 22, 80 22 C 82 34, 82 44, 74 54 C 68 70, 48 80, 24 80 C -10 82, -50 62, -62 30 C -68 18, -70 6, -70 -6 Z" />
            </clipPath>
            <path
              d="M -70 -6 C -72 -62, -30 -92, 14 -92 C 54 -92, 80 -64, 82 -24 C 82 -14, 86 -8, 88 4 L 91 14 C 91 20, 85 22, 80 22 C 82 34, 82 44, 74 54 C 68 70, 48 80, 24 80 C -10 82, -50 62, -62 30 C -68 18, -70 6, -70 -6 Z"
              fill={P.skin}
              stroke={P.line}
              strokeWidth={L}
              strokeLinejoin="round"
            />
            <g clipPath={`url(#${idPrefix}-fc)`}>
              <path d="M -70 30 C -40 62, 0 78, 40 74 C 10 64, -20 50, -40 20 Z" fill={P.skinShade} opacity={0.85} />
              <ellipse cx={20} cy={-52} rx={70} ry={16} fill={P.skinShade} opacity={0.58} />
              <ellipse cx={2} cy={-78} rx={78} ry={28} fill={P.hair} />
            </g>

            {/* Blush & nose */}
            <ellipse cx={24} cy={30} rx={17} ry={9} fill="#ff6f78" opacity={e.blush} />
            <path d="M 82 6 C 85 8, 87 10, 86 13" stroke={P.skinShade} strokeWidth={3} fill="none" strokeLinecap="round" />

            {/* Eyes */}
            <Eye cx={67} cy={-10} rx={12} ry={27} open={openEye} pupil={e.pupil} gx={k.gazeX * 0.5 + 2} gy={k.gazeY} P={P} idp={`${idPrefix}-ef`} far />
            <Eye cx={27} cy={-9} rx={25} ry={31} open={openEye} pupil={e.pupil} gx={k.gazeX} gy={k.gazeY} P={P} idp={`${idPrefix}-en`} />

            {/* Eyebrows */}
            <g transform={`translate(38 ${-46 + e.browY * 0.9}) rotate(${e.browTilt})`}>
              <path d="M -26 3 C -8 -6, 14 -6, 28 2" stroke={P.hair} strokeWidth={8.5} fill="none" strokeLinecap="round" />
            </g>
            <g transform={`translate(70 ${-44 + e.browY * 0.9}) rotate(${e.browTilt * 0.8})`}>
              <path d="M -10 1 C -2 -4, 6 -4, 12 1" stroke={P.hair} strokeWidth={6.5} fill="none" strokeLinecap="round" />
            </g>

            {/* Mouth (emotion + real voice lip-sync) */}
            <g transform={`translate(58 47)`}>
              {mouthOpen > 0.1 ? (
                <g>
                  <path
                    d={`M ${-mouthW} 0 Q 0 ${-curve * 9 - 2} ${mouthW} 0 Q 0 ${mouthOpen * 30 + curve * 6 + 4} ${-mouthW} 0 Z`}
                    fill="#4c1420"
                    stroke={P.line}
                    strokeWidth={4.5}
                    strokeLinejoin="round"
                  />
                  <ellipse cx={0} cy={mouthOpen * 15 + 2} rx={mouthW * 0.5} ry={mouthOpen * 5 + 2} fill="#e5707a" />
                  {mouthOpen < 0.72 && <rect x={-mouthW * 0.6} y={-2} width={mouthW * 1.2} height={5} rx={2} fill="#ffffff" />}
                </g>
              ) : (
                <path d={`M ${-mouthW} 0 Q 0 ${curve * 15} ${mouthW} ${-curve * 2}`} stroke={P.line} strokeWidth={5} fill="none" strokeLinecap="round" />
              )}
            </g>

            {/* Bangs + spiky anime locks */}
            <g>
              {BANG_TUFTS.map((cl, i) => {
                const p = tuftPos(cl, i + 20);
                return (
                  <g key={`fo${i}`}>
                    <circle cx={p.x} cy={p.y} r={cl.r + 5.5} fill={P.line} />
                    {cl.spikeDeg !== undefined && (
                      <polygon
                        points={`${p.x - 10},${p.y} ${p.x + 10},${p.y} ${p.x + 4},${p.y + cl.r + 19}`}
                        fill={P.line}
                        stroke={P.line}
                        strokeWidth={4}
                        strokeLinejoin="round"
                        transform={`rotate(${cl.spikeDeg} ${p.x} ${p.y})`}
                      />
                    )}
                  </g>
                );
              })}
              {BANG_TUFTS.map((cl, i) => {
                const p = tuftPos(cl, i + 20);
                return (
                  <g key={`ff${i}`}>
                    <circle cx={p.x} cy={p.y} r={cl.r} fill={P.hair} />
                    {cl.spikeDeg !== undefined && (
                      <polygon
                        points={`${p.x - 8},${p.y} ${p.x + 8},${p.y} ${p.x + 4},${p.y + cl.r + 15}`}
                        fill={P.hair}
                        transform={`rotate(${cl.spikeDeg} ${p.x} ${p.y})`}
                      />
                    )}
                  </g>
                );
              })}
            </g>

            {/* Sweat drop when worried/scared */}
            {e.sweat > 0.25 && (
              <g
                opacity={Math.min(1, e.sweat)}
                transform={`translate(${-8 - ((frame * 2.1) % 28)} ${-14 + ((frame * 1.6) % 30)}) rotate(-25)`}
              >
                <path d="M 0 -14 C 8 -2, 9 6, 0 10 C -9 6, -8 -2, 0 -14 Z" fill="#9fe0ff" stroke="#ffffff" strokeWidth={2.5} />
              </g>
            )}

            {/* Archetype facial/headgear overlays */}
            {theme.accessories === "lab" && (
              <g fill="none" stroke="#0f172a" strokeWidth={5}>
                <circle cx={27} cy={-9} r={31} fill="#bae6fd" fillOpacity={0.2} />
                <circle cx={68} cy={-10} r={22} fill="#bae6fd" fillOpacity={0.2} />
                <line x1={-4} y1={-10} x2={-32} y2={-6} />
              </g>
            )}
            {theme.accessories === "sage" && (
              <path
                d="M 28 52 C 42 96, 80 104, 86 64 C 72 68, 50 62, 28 52 Z"
                fill={P.hair}
                stroke={P.line}
                strokeWidth={4.5}
              />
            )}
            {theme.accessories === "hat" && (
              <g transform="translate(8 -88) rotate(-8)">
                <ellipse cx={0} cy={14} rx={96} ry={16} fill="#92400e" stroke={P.line} strokeWidth={5} />
                <path d="M -52 12 L -38 -36 C -16 -46, 20 -46, 40 -36 L 52 12 Z" fill="#b45309" stroke={P.line} strokeWidth={5} />
                <rect x={-48} y={-4} width={96} height={12} rx={4} fill="#15803d" stroke={P.line} strokeWidth={3} />
              </g>
            )}
            {theme.accessories === "helmet" && (
              <g>
                <circle cx={10} cy={-14} r={104} fill="#bae6fd" fillOpacity={0.18} stroke="#e2e8f0" strokeWidth={9} />
                <path d="M -50 -74 C -24 -94, 20 -96, 54 -76" fill="none" stroke="#ffffff" strokeWidth={6} strokeLinecap="round" opacity={0.65} />
              </g>
            )}
            {theme.accessories === "robot" && (
              <g transform="translate(10 -108)">
                <line x1={0} y1={0} x2={0} y2={-30} stroke={P.line} strokeWidth={6} />
                <circle cx={0} cy={-36} r={11} fill="#38bdf8" stroke={P.line} strokeWidth={4} />
              </g>
            )}
          </g>
        </g>

        {/* Drawstrings (hoodie only) */}
        {theme.accessories === "hoodie" && (
          <g>
            <path d={`M 22 -206 Q ${24 + dragX * 0.2} -170 ${22 + dragX * 0.35} -142`} stroke="#e9eefc" strokeWidth={4.5} fill="none" strokeLinecap="round" />
            <circle cx={22 + dragX * 0.35} cy={-140} r={4.5} fill="#e9eefc" stroke={P.line} strokeWidth={2.5} />
            <path d={`M 34 -204 Q ${36 + dragX * 0.16} -176 ${34 + dragX * 0.28} -152`} stroke="#e9eefc" strokeWidth={4.5} fill="none" strokeLinecap="round" />
            <circle cx={34 + dragX * 0.28} cy={-150} r={4.5} fill="#e9eefc" stroke={P.line} strokeWidth={2.5} />
          </g>
        )}

        {/* Near arm + optional hand prop */}
        <g transform={`translate(${shoulderX + 6} ${shoulderY})`}>
          <Arm pose={k.armNear} P={P} far={false} idp={`${idPrefix}-na`} handProp={handProp} frame={frame} />
        </g>

        {/* Optional laptop when working */}
        {k.showLaptop && (
          <g transform="translate(88 -62)">
            <rect x={-16} y={-4} width={74} height={10} rx={4} fill="#94a3b8" stroke={P.line} strokeWidth={4} />
            <polygon points="36,-4 58,-54 68,-54 46,-4" fill="#cbd5e1" stroke={P.line} strokeWidth={4} />
            <rect x={44} y={-44} width={16} height={24} fill="#38bdf8" opacity={0.8} transform="skewX(-22)" />
          </g>
        )}
      </g>
    </g>
  );
};

export const AlexRigV2 = CharacterRigV2;
