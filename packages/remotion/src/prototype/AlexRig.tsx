import React from "react";
import { GROUND_Y, RIG, computeCore, getSim, type AlexCore, type ArmPose, type LegPose } from "./timeline.js";
import { mixColor } from "./math.js";

/* ------------------------------------------------------------------ */
/* Palette (tinted by the scene mood so Alex belongs to the lighting)  */
/* ------------------------------------------------------------------ */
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

export const alexPalette = (mood: number): AlexPalette => {
  const warm = "#ff8a4a";
  const shadow = "#2a1642";
  const lit = (c: string) => mixColor(0.09 * mood, c, warm);
  const sh = (c: string) => mixColor(0.2 * mood, c, shadow);
  return {
    line: "#0d1230",
    skin: lit("#f2b88f"),
    skinShade: sh("#d98f69"),
    hair: lit("#2c1b16"),
    hairHi: lit("#5f3c31"),
    hood: lit("#223a86"),
    hoodShade: sh("#121f52"),
    hoodHi: lit("#3b5fc0"),
    tee: lit("#f7f8fc"),
    teeShade: sh("#c3c9e0"),
    pants: lit("#232637"),
    pantsShade: sh("#12131f"),
    shoe: lit("#f6f7fc"),
    shoeShade: sh("#bcc3dc"),
    sole: "#14151f",
    farHood: sh("#182b6a"),
    farPants: sh("#171926"),
    farSkin: sh("#dc9b73"),
  };
};

const L = 5.5; // outline width

const Grad: React.FC<{ id: string; base: string; shade: string; split?: number; vertical?: boolean }> = ({
  id,
  base,
  shade,
  split = 0.42,
  vertical = false,
}) => (
  <linearGradient id={id} x1="0" y1="0" x2={vertical ? "0" : "1"} y2={vertical ? "1" : "0"}>
    <stop offset="0" stopColor={shade} />
    <stop offset={split} stopColor={shade} />
    <stop offset={split + 0.001} stopColor={base} />
    <stop offset="1" stopColor={base} />
  </linearGradient>
);

/* ------------------------------------------------------------------ */
/* Legs                                                                */
/* ------------------------------------------------------------------ */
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
      <path
        d={`M ${-32 * k} 0 A ${32 * k} ${32 * k} 0 0 1 ${32 * k} 0 C ${31 * k} 50, ${26 * k} 90, ${24 * k} ${RIG.thigh} L ${-24 * k} ${RIG.thigh} C ${-27 * k} 90, ${-33 * k} 50, ${-32 * k} 0 Z`}
        fill={`url(#${idp}-pants)`}
        stroke={P.line}
        strokeWidth={L}
        strokeLinejoin="round"
      />
      <g transform={`translate(0 ${RIG.thigh}) rotate(${pose.knee})`}>
        {/* shoe first so the trouser hem overlaps it */}
        <g transform={`translate(0 ${RIG.shin}) rotate(${pose.ankle})`}>
          <Shoe P={P} far={far} />
        </g>
        <path
          d={`M ${-25 * k} 0 A ${25 * k} ${25 * k} 0 0 1 ${25 * k} 0 C ${24 * k} 50, ${21 * k} 90, ${20 * k} ${RIG.shin - 6} L ${-20 * k} ${RIG.shin - 6} C ${-22 * k} 90, ${-25 * k} 50, ${-25 * k} 0 Z`}
          fill={`url(#${idp}-pants)`}
          stroke={P.line}
          strokeWidth={L}
          strokeLinejoin="round"
        />
        <path d={`M ${-19 * k} ${RIG.shin - 18} L ${19 * k} ${RIG.shin - 18}`} stroke={P.pantsShade} strokeWidth={4} opacity={0.6} />
        <path d="M 8 26 C 12 50, 10 80, 8 100" stroke={far ? P.farPants : "#3c4166"} strokeWidth={3.5} fill="none" strokeLinecap="round" opacity={0.7} />
      </g>
      <defs>
        <Grad id={`${idp}-pants`} base={pants} shade={far ? P.pantsShade : P.pantsShade} split={0.4} />
      </defs>
    </g>
  );
};

/* ------------------------------------------------------------------ */
/* Arms                                                                */
/* ------------------------------------------------------------------ */
const Arm: React.FC<{ pose: ArmPose; P: AlexPalette; far: boolean; idp: string }> = ({ pose, P, far, idp }) => {
  const hood = far ? P.farHood : P.hood;
  const skin = far ? P.farSkin : P.skin;
  const k = 1.18;
  return (
    <g transform={`rotate(${-pose.shoulder})`}>
      <path
        d={`M ${-19 * k} 0 A ${19 * k} ${19 * k} 0 0 1 ${19 * k} 0 C ${20 * k} 40, ${17 * k} 70, ${16 * k} ${RIG.upperArm} L ${-16 * k} ${RIG.upperArm} C ${-18 * k} 70, ${-21 * k} 40, ${-19 * k} 0 Z`}
        fill={`url(#${idp}-sleeve)`}
        stroke={P.line}
        strokeWidth={L}
        strokeLinejoin="round"
      />
      <g transform={`translate(0 ${RIG.upperArm}) rotate(${-pose.elbow})`}>
        <path
          d={`M ${-17 * k} 0 A ${17 * k} ${17 * k} 0 0 1 ${17 * k} 0 C ${18 * k} 34, ${16 * k} 60, ${15 * k} ${RIG.foreArm - 12} L ${-15 * k} ${RIG.foreArm - 12} C ${-16 * k} 60, ${-18 * k} 34, ${-17 * k} 0 Z`}
          fill={`url(#${idp}-sleeve)`}
          stroke={P.line}
          strokeWidth={L}
          strokeLinejoin="round"
        />
        {/* ribbed cuff */}
        <path
          d={`M ${-17 * k} ${RIG.foreArm - 22} L ${17 * k} ${RIG.foreArm - 22} L ${16 * k} ${RIG.foreArm - 4} L ${-16 * k} ${RIG.foreArm - 4} Z`}
          fill={P.hoodShade}
          stroke={P.line}
          strokeWidth={L - 1}
          strokeLinejoin="round"
        />
        {/* fist */}
        <g transform={`translate(0 ${RIG.foreArm + 12}) scale(1.12)`}>
          <ellipse cx={0} cy={0} rx={19} ry={21} fill={skin} stroke={P.line} strokeWidth={L} />
          <path d="M -7 -2 C 0 6, 9 6, 14 -2" stroke={P.line} strokeWidth={3} fill="none" strokeLinecap="round" opacity={0.6} />
          <ellipse cx={13} cy={-10} rx={7} ry={10} fill={skin} stroke={P.line} strokeWidth={4} transform="rotate(25 13 -10)" />
        </g>
      </g>
      <defs>
        <Grad id={`${idp}-sleeve`} base={hood} shade={P.hoodShade} split={0.38} />
      </defs>
    </g>
  );
};

/* ------------------------------------------------------------------ */
/* Head                                                                */
/* ------------------------------------------------------------------ */
interface Curl {
  x: number;
  y: number;
  r: number;
  g: number; // mobility 0..1
  front?: boolean;
}

const CURLS: Curl[] = [
  { x: -78, y: -26, r: 30, g: 1 },
  { x: -84, y: 12, r: 26, g: 1 },
  { x: -66, y: 30, r: 20, g: 0.7 },
  { x: -64, y: -62, r: 34, g: 0.8 },
  { x: -32, y: -88, r: 34, g: 0.55 },
  { x: 6, y: -98, r: 36, g: 0.4 },
  { x: 44, y: -90, r: 32, g: 0.35 },
  { x: 72, y: -68, r: 26, g: 0.3 },
  { x: -52, y: -30, r: 28, g: 0.7 },
];
const BANGS: Curl[] = [
  { x: 64, y: -60, r: 21, g: 0.3, front: true },
  { x: 40, y: -68, r: 24, g: 0.35, front: true },
  { x: 14, y: -70, r: 23, g: 0.4, front: true },
  { x: -12, y: -66, r: 24, g: 0.5, front: true },
  { x: -34, y: -54, r: 22, g: 0.5, front: true },
  { x: -48, y: -30, r: 22, g: 0.45, front: true },
  { x: -50, y: -6, r: 19, g: 0.4, front: true },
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
  const h = Math.max(1.5, ry * open);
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
        {/* upper lid shadow */}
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

const Head: React.FC<{ c: AlexCore; f: number; P: AlexPalette; idp: string }> = ({ c, f, P, idp }) => {
  const sim = getSim();
  const hx = sim.hairX[f] ?? 0;
  const hy = sim.hairY[f] ?? 0;
  const hfx = sim.hairFastX[f] ?? 0;
  const hfy = sim.hairFastY[f] ?? 0;
  const e = c.expr;
  const openEye = Math.max(0.06, e.eyeOpen * (1 - c.blink * 0.94));
  const gx = c.gazeX * (0.6 + 0.4 * e.pupil);
  const gy = c.gazeY;

  const curlPos = (cl: Curl, i: number) => {
    const wob = Math.sin(f * 0.31 + i * 1.9) * 1.6 * cl.g;
    return {
      x: cl.x + (hx * 0.34 + hfx * 0.42) * cl.g + wob,
      y: cl.y + (hy * 0.42 + hfy * 0.5) * cl.g + Math.cos(f * 0.27 + i * 2.3) * 1.2 * cl.g,
    };
  };

  const mouthOpen = Math.max(0, e.mouthOpen + e.pant * 0.14 * Math.sin(c.phase * 2));
  const curve = e.mouthCurve;
  const mouthY = 47;
  const mouthW = 15 + mouthOpen * 4;

  const showGloom = f >= 74 && f <= 100;
  const bangT = f >= 34 && f <= 50 ? (f - 34) / 16 : -1;

  return (
    <g>
      {/* back hair silhouette (outline first, fills after) */}
      <g>
        {CURLS.map((cl, i) => {
          const p = curlPos(cl, i);
          return <circle key={`bo${i}`} cx={p.x} cy={p.y} r={cl.r + 5.5} fill={P.line} />;
        })}
        {CURLS.map((cl, i) => {
          const p = curlPos(cl, i);
          return <circle key={`bf${i}`} cx={p.x} cy={p.y} r={cl.r} fill={P.hair} />;
        })}
        {CURLS.map((cl, i) => {
          const p = curlPos(cl, i);
          return (
            <path
              key={`bh${i}`}
              d={`M ${p.x - cl.r * 0.55} ${p.y - cl.r * 0.2} A ${cl.r * 0.6} ${cl.r * 0.6} 0 0 1 ${p.x + cl.r * 0.1} ${p.y - cl.r * 0.62}`}
              stroke={P.hairHi}
              strokeWidth={4.5}
              fill="none"
              strokeLinecap="round"
              opacity={0.9}
            />
          );
        })}
      </g>

      {/* ear */}
      <g transform="translate(-38 16)">
        <ellipse cx={0} cy={0} rx={14} ry={20} fill={P.skin} stroke={P.line} strokeWidth={L} />
        <path d="M -3 -8 C 5 -6, 6 6, -2 10" stroke={P.skinShade} strokeWidth={3.5} fill="none" strokeLinecap="round" />
      </g>

      {/* face */}
      <clipPath id={`${idp}-face`}>
        <path d="M -70 -6 C -72 -62, -30 -92, 14 -92 C 54 -92, 80 -64, 82 -24 C 82 -14, 86 -8, 88 4 L 91 14 C 91 20, 85 22, 80 22 C 82 34, 82 44, 74 54 C 68 70, 48 80, 24 80 C -10 82, -50 62, -62 30 C -68 18, -70 6, -70 -6 Z" />
      </clipPath>
      <path
        d="M -70 -6 C -72 -62, -30 -92, 14 -92 C 54 -92, 80 -64, 82 -24 C 82 -14, 86 -8, 88 4 L 91 14 C 91 20, 85 22, 80 22 C 82 34, 82 44, 74 54 C 68 70, 48 80, 24 80 C -10 82, -50 62, -62 30 C -68 18, -70 6, -70 -6 Z"
        fill={P.skin}
        stroke={P.line}
        strokeWidth={L}
        strokeLinejoin="round"
      />
      <g clipPath={`url(#${idp}-face)`}>
        {/* cel shadow along the jaw & under the bangs */}
        <path d="M -70 30 C -40 62, 0 78, 40 74 C 10 64, -20 50, -40 20 Z" fill={P.skinShade} opacity={0.85} />
        <ellipse cx={20} cy={-52} rx={70} ry={16} fill={P.skinShade} opacity={0.6} />
        {/* dark hair cap inside skull so bouncy curls never expose skin forehead above bangs */}
        <ellipse cx={2} cy={-78} rx={78} ry={28} fill={P.hair} />
        {showGloom && (
          <g stroke="#5b6cc4" strokeWidth={4} strokeLinecap="round" opacity={0.7}>
            <path d="M 16 -58 L 16 -26" />
            <path d="M 34 -60 L 34 -22" />
            <path d="M 52 -58 L 52 -24" />
            <path d="M 70 -52 L 70 -24" />
          </g>
        )}
      </g>
      {/* blush */}
      <ellipse cx={24} cy={30} rx={17} ry={9} fill="#ff6f78" opacity={0.28 + e.sweat * 0.0} />
      {/* nose hint */}
      <path d="M 82 6 C 85 8, 87 10, 86 13" stroke={P.skinShade} strokeWidth={3} fill="none" strokeLinecap="round" />

      {/* eyes */}
      <Eye cx={67} cy={-10} rx={12} ry={27} open={openEye} pupil={e.pupil} gx={gx * 0.5 + 2} gy={gy} P={P} idp={`${idp}-eF`} far />
      <Eye cx={27} cy={-9} rx={25} ry={31} open={openEye} pupil={e.pupil} gx={gx} gy={gy} P={P} idp={`${idp}-eN`} />

      {/* eyebrows */}
      <g transform={`translate(38 ${-46 + e.browY * 0.9}) rotate(${e.browTilt})`}>
        <path d="M -26 3 C -8 -6, 14 -6, 28 2" stroke={P.hair} strokeWidth={8.5} fill="none" strokeLinecap="round" />
      </g>
      <g transform={`translate(70 ${-44 + e.browY * 0.9}) rotate(${e.browTilt * 0.8})`}>
        <path d="M -10 1 C -2 -4, 6 -4, 12 1" stroke={P.hair} strokeWidth={6.5} fill="none" strokeLinecap="round" />
      </g>

      {/* mouth */}
      <g transform={`translate(58 ${mouthY})`}>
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
            {mouthOpen < 0.7 && <rect x={-mouthW * 0.6} y={-2} width={mouthW * 1.2} height={5} rx={2} fill="#ffffff" />}
          </g>
        ) : (
          <path d={`M ${-mouthW} 0 Q 0 ${curve * 15} ${mouthW} ${-curve * 2}`} stroke={P.line} strokeWidth={5} fill="none" strokeLinecap="round" />
        )}
      </g>

      {/* bangs (over the face) */}
      <g>
        {BANGS.map((cl, i) => {
          const p = curlPos(cl, i + 20);
          return <circle key={`fo${i}`} cx={p.x} cy={p.y} r={cl.r + 5.5} fill={P.line} />;
        })}
        {BANGS.map((cl, i) => {
          const p = curlPos(cl, i + 20);
          return <circle key={`ff${i}`} cx={p.x} cy={p.y} r={cl.r} fill={P.hair} />;
        })}
        {BANGS.map((cl, i) => {
          const p = curlPos(cl, i + 20);
          return (
            <path
              key={`fh${i}`}
              d={`M ${p.x - cl.r * 0.5} ${p.y - cl.r * 0.1} A ${cl.r * 0.55} ${cl.r * 0.55} 0 0 1 ${p.x + cl.r * 0.1} ${p.y - cl.r * 0.55}`}
              stroke={P.hairHi}
              strokeWidth={4}
              fill="none"
              strokeLinecap="round"
              opacity={0.9}
            />
          );
        })}
      </g>

      {/* sweat drop */}
      {e.sweat > 0.25 && (
        <g
          opacity={Math.min(1, e.sweat)}
          transform={`translate(${-8 - ((f * 2.2) % 34)} ${-16 + ((f * 1.8) % 36)}) rotate(-25)`}
        >
          <path d="M 0 -14 C 8 -2, 9 6, 0 10 C -9 6, -8 -2, 0 -14 Z" fill="#9fe0ff" stroke="#ffffff" strokeWidth={2.5} />
        </g>
      )}

      {/* surprise "!" pop */}
      {bangT >= 0 && (
        <g transform={`translate(28 ${-150 - Math.sin(bangT * Math.PI) * 8}) scale(${0.4 + Math.min(1, bangT * 3) * 0.9})`} opacity={1 - Math.max(0, bangT - 0.7) / 0.3}>
          <path d="M -12 -44 L 12 -44 L 8 10 L -8 10 Z" fill="#ffd23f" stroke={P.line} strokeWidth={5.5} strokeLinejoin="round" />
          <circle cx={0} cy={28} r={11} fill="#ffd23f" stroke={P.line} strokeWidth={5.5} />
        </g>
      )}
    </g>
  );
};

/* ------------------------------------------------------------------ */
/* Torso                                                               */
/* ------------------------------------------------------------------ */
const Torso: React.FC<{ P: AlexPalette; f: number; idp: string }> = ({ P, f, idp }) => {
  const sim = getSim();
  const h0 = sim.hem[0]![f] ?? 0;
  const h1 = sim.hem[1]![f] ?? 0;
  const h2 = sim.hem[2]![f] ?? 0;
  const x0 = sim.hemX[0]![f] ?? 0;
  const x1 = sim.hemX[1]![f] ?? 0;
  const x2 = sim.hemX[2]![f] ?? 0;
  const body = `M -48 -176 C -56 -210, -30 -232, 4 -232 C 34 -232, 54 -214, 56 -178 C 60 -120, 54 -60, 58 ${6 + h0 * 0.6} C 40 ${26 + h0} , 8 ${30 + h1}, -20 ${26 + h1 * 0.8} C -40 ${24 + h2}, -54 ${18 + h2}, -62 ${12 + h2 * 0.6 + 0} C ${-62 + x2} 0, -58 -60, -48 -176 Z`;
  return (
    <g>
      <defs>
        <Grad id={`${idp}-hood`} base={P.hood} shade={P.hoodShade} split={0.36} />
      </defs>
      <path d={body} fill={`url(#${idp}-hood)`} stroke={P.line} strokeWidth={L} strokeLinejoin="round" />
      {/* white tee peeking at the open front */}
      <path
        d={`M 40 -214 C 50 -200, 52 -170, 52 -150 C 55 -110, 50 -60, 53 ${8 + h0 * 0.5} L 40 ${12 + h0 * 0.5} C 42 -50, 44 -110, 38 -150 C 34 -176, 30 -200, 26 -214 Z`}
        fill={`url(#${idp}-tee)`}
        stroke={P.line}
        strokeWidth={L - 1.5}
        strokeLinejoin="round"
      />
      <defs>
        <Grad id={`${idp}-tee`} base={P.tee} shade={P.teeShade} split={0.45} />
      </defs>
      {/* fold lines */}
      <path d="M -24 -120 C -12 -104, -8 -80, -14 -56" stroke={P.hoodShade} strokeWidth={4.5} fill="none" strokeLinecap="round" opacity={0.85} />
      <path d="M 6 -150 C 14 -130, 12 -108, 6 -92" stroke={P.hoodHi} strokeWidth={4} fill="none" strokeLinecap="round" opacity={0.55} />
      <path d="M -46 -176 C -42 -140, -44 -90, -42 -50" stroke={P.hoodHi} strokeWidth={3} fill="none" strokeLinecap="round" opacity={0.0} />
      {/* hem band */}
      <path
        d={`M -61 ${10 + h2 * 0.6} C -40 ${22 + h2}, -10 ${26 + h1}, 20 ${27 + h1} C 36 ${26 + h0}, 50 ${20 + h0 * 0.8}, 58 ${6 + h0 * 0.6}`}
        stroke={P.hoodShade}
        strokeWidth={9}
        fill="none"
        strokeLinecap="round"
        opacity={0.8}
      />
    </g>
  );
};

/* ------------------------------------------------------------------ */
/* Full Alex                                                           */
/* ------------------------------------------------------------------ */
export const AlexRig: React.FC<{ frame: number; screenX: number; mood: number }> = ({ frame, screenX, mood }) => {
  const c = computeCore(frame);
  const sim = getSim();
  const P = alexPalette(mood);
  const idp = "alx";
  const hoodY = sim.hoodY[frame] ?? 0;
  const hoodX = sim.hoodX[frame] ?? 0;
  const s0 = sim.strings[0]![frame] ?? 0;
  const s1 = sim.strings[1]![frame] ?? 0;

  const shoulderX = -2;
  const shoulderY = -182;
  const rim = 0.25 + 0.45 * mood;

  return (
    <g
      transform={`translate(${screenX} ${GROUND_Y}) scale(${c.squashX} ${c.squashY}) translate(0 ${c.pelvisY - GROUND_Y})`}
      style={{ filter: `drop-shadow(6px 0px 0px rgba(255,176,96,${rim}))` }}
    >
      {/* far arm, behind everything (rides on the torso) */}
      <g transform={`rotate(${c.lean})`}>
        <g transform={`translate(${shoulderX - 10} ${shoulderY + 4})`}>
          <Arm pose={c.armFar} P={P} far idp={`${idp}-fa`} />
        </g>
      </g>
      <Leg pose={c.legFar} P={P} far idp={`${idp}-lf`} />
      {/* hips */}
      <path
        d="M -38 -34 C -40 -14, -36 6, -30 14 L 34 14 C 40 6, 42 -14, 40 -34 Z"
        fill={P.pants}
        stroke={P.line}
        strokeWidth={L}
        strokeLinejoin="round"
      />
      <Leg pose={c.legNear} P={P} far={false} idp={`${idp}-ln`} />

      <g transform={`rotate(${c.lean}) scale(1 ${1 + c.breath * 0.012})`}>
        {/* hood bunched behind the neck */}
        <g transform={`translate(${-36 + hoodX * 0.5} ${-216 + hoodY * 0.7})`}>
          <path
            d="M -28 -8 C -32 -32, 10 -40, 24 -18 C 30 -6, 22 14, 2 18 C -16 18, -26 8, -28 -8 Z"
            fill={P.hoodShade}
            stroke={P.line}
            strokeWidth={L}
            strokeLinejoin="round"
          />
          <path d="M -14 -14 C -6 -24, 6 -24, 12 -14" stroke={P.hood} strokeWidth={5} fill="none" strokeLinecap="round" />
        </g>
        {/* neck behind collar */}
        <path d="M -6 -256 L 22 -256 L 24 -202 L -10 -202 Z" fill={P.skinShade} stroke={P.line} strokeWidth={L} strokeLinejoin="round" />
        <path d="M -2 -254 L 20 -254 L 21 -216 L -4 -216 Z" fill={P.skin} />
        <g transform="scale(1.16 1)">
          <Torso P={P} f={frame} idp={idp} />
        </g>
        {/* hoodie collar wrap */}
        <path
          d="M -24 -226 C -6 -202, 24 -200, 44 -216 C 38 -230, 18 -236, -6 -236 C -18 -236, -26 -231, -24 -226 Z"
          fill={P.hoodShade}
          stroke={P.line}
          strokeWidth={L}
          strokeLinejoin="round"
        />
        {/* head */}
        <g transform={`translate(8 -230) rotate(${c.headTilt}) scale(1.14)`}>
          <g transform="translate(16 -92)">
            <Head c={c} f={frame} P={P} idp={`${idp}-h`} />
          </g>
        </g>
        {/* drawstrings */}
        <g>
          <path d={`M 22 -206 Q ${24 + s0 * 0.5} -170 ${22 + s0} -142`} stroke="#e9eefc" strokeWidth={4.5} fill="none" strokeLinecap="round" />
          <circle cx={22 + s0} cy={-140} r={4.5} fill="#e9eefc" stroke={P.line} strokeWidth={2.5} />
          <path d={`M 34 -204 Q ${36 + s1 * 0.5} -176 ${34 + s1} -152`} stroke="#e9eefc" strokeWidth={4.5} fill="none" strokeLinecap="round" />
          <circle cx={34 + s1} cy={-150} r={4.5} fill="#e9eefc" stroke={P.line} strokeWidth={2.5} />
        </g>
        {/* near arm */}
        <g transform={`translate(${shoulderX + 6} ${shoulderY})`}>
          <Arm pose={c.armNear} P={P} far={false} idp={`${idp}-na`} />
        </g>
      </g>
    </g>
  );
};
