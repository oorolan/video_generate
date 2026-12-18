import { noise2D } from "@remotion/noise";
import {
  DEG,
  clamp,
  easeInOut,
  easeOut,
  kf,
  lerp,
  smoothstep,
} from "./math.js";

/* ------------------------------------------------------------------ */
/* Global constants of the prototype                                   */
/* ------------------------------------------------------------------ */
export const PROTO_FPS = 30;
export const PROTO_FRAMES = 240;
export const PROTO_W = 1080;
export const PROTO_H = 1920;
/** Screen Y (before camera) where the soles of Alex's shoes touch the trail. */
export const GROUND_Y = 1430;

/** Rig dimensions (px). */
export const RIG = {
  thigh: 130,
  shin: 130,
  heel: { x: -26, y: 30 },
  toe: { x: 64, y: 30 },
  torso: 196,
  upperArm: 94,
  foreArm: 88,
} as const;

/* ------------------------------------------------------------------ */
/* Story timeline (frames @30fps). 240 frames = 8s.                     */
/* ------------------------------------------------------------------ */
export const BEATS = {
  calmWalkEnd: 32,
  tremor1: 34,
  stopped: 48,
  lookUpStart: 48,
  whipBack: 74,
  closeUp: 82,
  anticipation: 88,
  burst: 96,
  fullRun: 124,
  tremor2: 140,
  tracking: 152,
  pullWide: 186,
  tremor3: 214,
} as const;

export const speedAt = (f: number): number => {
  if (f < 30) return 13;
  if (f < 48) return kf(f, [30, 48], [13, 0], easeInOut);
  if (f < 96) return 0;
  const ramp = kf(f, [96, 126], [0, 50], easeInOut);
  const jitter = f > 126 ? 2.2 * Math.sin(f * 0.23) : 0;
  const tail = f > 205 ? kf(f, [205, 240], [0, -4], easeInOut) : 0;
  return ramp + jitter + tail;
};

export const windAt = (f: number): number =>
  kf(f, [0, 34, 62, 104, 140, 240], [0.1, 0.18, 0.55, 1, 1.05, 1.15], easeInOut) +
  0.1 * Math.sin(f * 0.11) * smoothstep(30, 90, f);

/** 0 = calm blue afternoon, 1 = apocalyptic crimson dusk. */
export const moodAt = (f: number): number =>
  kf(f, [0, 36, 72, 112, 190, 240], [0, 0, 0.35, 0.78, 1, 1], easeInOut);

export interface Quake {
  f: number;
  amp: number;
  tau: number;
}
export const QUAKES: Quake[] = [
  { f: BEATS.tremor1, amp: 1, tau: 22 },
  { f: BEATS.tremor2, amp: 0.8, tau: 26 },
  { f: BEATS.tremor3, amp: 1, tau: 34 },
];

export const quakeEnergy = (f: number): number => {
  let e = 0;
  for (const q of QUAKES) {
    if (f >= q.f) e = Math.max(e, q.amp * Math.exp(-(f - q.f) / q.tau));
  }
  return clamp(e);
};

export const flashAt = (f: number): number => {
  let a = 0;
  if (f >= 140) a = Math.max(a, 0.5 * Math.exp(-(f - 140) / 6));
  if (f >= 214) a = Math.max(a, 0.85 * Math.exp(-(f - 214) / 9));
  return a;
};

/* ------------------------------------------------------------------ */
/* Expression & emotes                                                 */
/* ------------------------------------------------------------------ */
export interface Expression {
  browY: number;
  browTilt: number;
  eyeOpen: number;
  pupil: number;
  mouthOpen: number;
  mouthCurve: number;
  sweat: number;
  pant: number;
}

const EXPR_CALM: Expression = { browY: 0, browTilt: 0, eyeOpen: 1, pupil: 1, mouthOpen: 0, mouthCurve: 0.7, sweat: 0, pant: 0 };
const EXPR_SURPRISE: Expression = { browY: -16, browTilt: 0, eyeOpen: 1.22, pupil: 0.62, mouthOpen: 0.85, mouthCurve: 0, sweat: 0, pant: 0 };
const EXPR_FEAR: Expression = { browY: -11, browTilt: -16, eyeOpen: 1.18, pupil: 0.6, mouthOpen: 0.55, mouthCurve: -0.7, sweat: 1, pant: 0 };
const EXPR_DETERMINED: Expression = { browY: 5, browTilt: 14, eyeOpen: 0.9, pupil: 0.95, mouthOpen: 0.5, mouthCurve: -0.5, sweat: 0.6, pant: 1 };

export const emoteWeights = (f: number): { surprise: number; fear: number; determined: number; calm: number } => {
  const surprise = kf(f, [32, 36, 46, 60, 74], [0, 1, 1, 0.55, 0], easeOut);
  const fear = Math.max(
    kf(f, [50, 62, 74, 98, 126], [0, 0.35, 1, 1, 0.3], easeInOut),
    kf(f, [136, 142, 160], [0, 0.75, 0.15], easeOut),
    kf(f, [210, 216, 232], [0, 0.9, 0.4], easeOut),
  );
  const determined = kf(f, [90, 104, 126, 240], [0, 0.6, 1, 1], easeInOut);
  const sum = surprise + fear + determined;
  const k = sum > 1 ? 1 / sum : 1;
  const s = surprise * k;
  const fe = fear * k;
  const d = determined * k;
  return { surprise: s, fear: fe, determined: d, calm: clamp(1 - s - fe - d) };
};

export const blendExpression = (f: number): Expression => {
  const w = emoteWeights(f);
  const out: Record<string, number> = {};
  (Object.keys(EXPR_CALM) as (keyof Expression)[]).forEach((key) => {
    out[key] =
      EXPR_CALM[key] * w.calm +
      EXPR_SURPRISE[key] * w.surprise +
      EXPR_FEAR[key] * w.fear +
      EXPR_DETERMINED[key] * w.determined;
  });
  return out as unknown as Expression;
};

/* ------------------------------------------------------------------ */
/* Leg forward kinematics                                              */
/* ------------------------------------------------------------------ */
const rot = (c: number, x: number, y: number): [number, number] => [
  x * Math.cos(c) - y * Math.sin(c),
  x * Math.sin(c) + y * Math.cos(c),
];

export interface LegPose {
  /** forward-positive hip angle (deg) */
  thigh: number;
  /** knee flexion (deg) */
  knee: number;
  /** ankle rotation relative to shin, clockwise (deg) */
  ankle: number;
  /** world angle of foot (deg, clockwise positive) */
  footWorld: number;
  /** lowest point of the sole relative to the hip (px, y down) */
  lowest: number;
  /** ankle position relative to the hip */
  ankleX: number;
  ankleY: number;
}

export const legFk = (thigh: number, knee: number, footWorld: number): LegPose => {
  const c1 = -thigh * DEG;
  const [kx, ky] = rot(c1, 0, RIG.thigh);
  const c2 = c1 + knee * DEG;
  const [sx, sy] = rot(c2, 0, RIG.shin);
  const ax = kx + sx;
  const ay = ky + sy;
  const c3 = footWorld * DEG;
  const [hx, hy] = rot(c3, RIG.heel.x, RIG.heel.y);
  const [tx, ty] = rot(c3, RIG.toe.x, RIG.toe.y);
  return {
    thigh,
    knee,
    footWorld,
    ankle: footWorld + thigh - knee,
    lowest: ay + Math.max(hy, ty),
    ankleX: ax,
    ankleY: ay,
  };
};

/* ------------------------------------------------------------------ */
/* Core pose (pure function of the frame)                              */
/* ------------------------------------------------------------------ */
export interface ArmPose {
  shoulder: number; // forward-positive deg
  elbow: number; // flexion deg
}

export interface AlexCore {
  f: number;
  v: number;
  r: number;
  w: number;
  run: number;
  phase: number;
  pelvisY: number;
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
  hop: number;
  crouch: number;
  expr: Expression;
  blink: number;
  breath: number;
}

let phaseCache: number[] | null = null;
let distCache: number[] | null = null;

const buildKinematics = (): void => {
  const phase: number[] = [0.6];
  const dist: number[] = [0];
  for (let f = 1; f <= PROTO_FRAMES + 2; f++) {
    const v = speedAt(f);
    const r = v / 50;
    const stride = 560 + 440 * smoothstep(0.2, 0.9, r);
    phase.push(phase[f - 1]! + (2 * Math.PI * Math.max(0, v)) / stride);
    dist.push(dist[f - 1]! + Math.max(0, v));
  }
  phaseCache = phase;
  distCache = dist;
};

export const phaseAt = (f: number): number => {
  if (!phaseCache) buildKinematics();
  const i = clamp(Math.floor(f), 0, PROTO_FRAMES + 1);
  return phaseCache![i]!;
};
export const distAt = (f: number): number => {
  if (!distCache) buildKinematics();
  const i = clamp(Math.floor(f), 0, PROTO_FRAMES + 1);
  return distCache![i]!;
};

export const hopHeight = (f: number): number => {
  if (f < 36 || f > 47) return 0;
  return 56 * Math.sin((Math.PI * (f - 36)) / 11);
};
export const crouchAt = (f: number): number =>
  kf(f, [84, 90, 94, 99], [0, 1, 1, 0], easeInOut);

const BLINKS = [18, 58, 71, 109, 150, 188, 226];
export const blinkAt = (f: number): number => {
  let b = 0;
  for (const bf of BLINKS) {
    const d = Math.abs(f - bf);
    if (d < 2.5) b = Math.max(b, 1 - d / 2.5);
  }
  return b;
};

export const computeCore = (f: number): AlexCore => {
  const v = speedAt(f);
  const r = clamp(v / 50, 0, 1.1);
  const w = smoothstep(0, 0.18, r);
  const run = smoothstep(0.35, 0.9, r);
  const phase = phaseAt(f);
  const crouch = crouchAt(f);
  const hop = hopHeight(f);
  const hopT = hop > 0 ? clamp(hop / 56) : 0;
  const emote = emoteWeights(f);

  const hipAmp = w * (20 + 21 * run);
  const kneeBase = w * (8 + 8 * run);
  const kneeSwing = w * (26 + 56 * run);

  const mkLeg = (offset: number, sideBias: number): LegPose => {
    const phi = phase + offset;
    let thigh = hipAmp * Math.sin(phi) + run * 9 + sideBias * (1 - w) * 3;
    const pulse = Math.pow(Math.max(0, Math.cos(phi + 0.15)), 1.3);
    let knee = kneeBase + kneeSwing * pulse;
    const stance = smoothstep(0.35, -0.35, Math.cos(phi));
    let footWorld = 30 * (1 - stance) * w;
    // anticipation crouch
    thigh += crouch * 36;
    knee += crouch * 72;
    // startle hop: tuck legs
    thigh += hopT * (sideBias > 0 ? 24 : 6);
    knee += hopT * 58;
    footWorld = lerp(footWorld, 18 * hopT, hopT);
    footWorld = lerp(footWorld, 0, crouch);
    return legFk(thigh, knee, footWorld);
  };

  const legNear = mkLeg(0, 1);
  const legFar = mkLeg(Math.PI, -1);

  const flight = (2 + 16 * run) * w * Math.pow(Math.sin(phase), 2);
  const pelvisY = GROUND_Y - Math.max(legNear.lowest, legFar.lowest) - flight - hop;

  // torso lean
  const dv = speedAt(f) - speedAt(f - 1);
  const accelLean = clamp(dv * 1.15, -6, 12);
  const lookBack = kf(f, [34, 40, 48, 60, 74], [0, -9, -7, -10, -2], easeOut);
  const lean = w * (2 + 19 * run) + accelLean - crouch * 9 + lookBack + kf(f, [94, 102], [0, 6], easeInOut) * (f < 110 ? 1 : 0);

  // arms
  const armAmp = w * (16 + 40 * run);
  const armSwing = (off: number): number => -armAmp * Math.sin(phase + off);
  const elbowBase = 12 + w * (8 + 66 * run);
  const surprise = emote.surprise;
  const fear = emote.fear * (1 - run * 0.5);
  const mk = (off: number, nearSide: boolean): ArmPose => {
    let shoulder = armSwing(off) + 4 * (1 - w);
    let elbow = elbowBase + 8 * Math.sin(phase + off + 1) * w;
    // surprise: arms thrown out
    shoulder = lerp(shoulder, nearSide ? 42 : 24, surprise);
    elbow = lerp(elbow, nearSide ? 36 : 52, surprise);
    // fear: hands raised to chest/chin
    shoulder = lerp(shoulder, nearSide ? 34 : 18, fear);
    elbow = lerp(elbow, nearSide ? 112 : 96, fear);
    // anticipation: arms drawn back
    shoulder = lerp(shoulder, nearSide ? -42 : -30, crouch);
    elbow = lerp(elbow, 28, crouch);
    return { shoulder, elbow };
  };
  const armNear = mk(Math.PI, true);
  const armFar = mk(0, false);

  // head
  const lookUp = kf(f, [44, 54, 72, 80], [0, -30, -30, 0], easeInOut);
  const headTilt =
    -lean * 0.55 + lookUp + 2.4 * Math.sin(phase * 2 + 0.6) * run + kf(f, [76, 84], [0, 5], easeOut) * (f < 100 ? 1 : 0);
  const gazeUp = kf(f, [46, 56, 72, 78], [0, -9, -9, 0], easeInOut);
  const dart = f > 76 && f < 96 ? 4 * Math.sin((f - 76) * 1.4) : 0;
  const gazeX = lerp(4, 10, run) + dart;
  const gazeY = gazeUp;

  // squash & stretch
  const sy1 = kf(f, [36, 38, 43, 47, 50], [1, 1.07, 1.03, 0.9, 1], easeOut);
  const sy2 = kf(f, [86, 91, 96, 100, 106], [1, 0.93, 0.93, 1.06, 1], easeInOut);
  const sy3 = f >= 214 ? 1 - 0.05 * Math.exp(-(f - 214) / 4) * Math.sin((f - 214) * 0.9) : 1;
  const squashY = sy1 * sy2 * sy3;
  const squashX = 1 / Math.sqrt(squashY);

  return {
    f,
    v,
    r,
    w,
    run,
    phase,
    pelvisY,
    legNear,
    legFar,
    armNear,
    armFar,
    lean,
    headTilt,
    gazeX,
    gazeY,
    squashX,
    squashY,
    hop,
    crouch,
    expr: blendExpression(f),
    blink: blinkAt(f),
    breath: Math.sin(f * 0.17) * (1 - w),
  };
};

/* ------------------------------------------------------------------ */
/* Secondary-motion simulation (hair, hood, hoodie hem, drawstrings)   */
/* ------------------------------------------------------------------ */
export interface Strike {
  f: number;
  worldX: number;
  strength: number;
  foot: "near" | "far";
}

export interface Sim {
  hairX: number[];
  hairY: number[];
  hairFastX: number[];
  hairFastY: number[];
  hoodY: number[];
  hoodX: number[];
  hem: number[][];
  hemX: number[][];
  strings: number[][];
  cloudDrift: number[];
  strikes: Strike[];
  pelvisY: number[];
  distance: number[];
  phase: number[];
  speed: number[];
}

let simCache: Sim | null = null;

interface Spring {
  x: number;
  vx: number;
  k: number;
  c: number;
}
const stepSpring = (s: Spring, target: number): number => {
  s.vx += -s.k * (s.x - target) - s.c * s.vx;
  s.x += s.vx;
  return s.x;
};
const mkSpring = (k: number, c: number): Spring => ({ x: 0, vx: 0, k, c });

export const getSim = (): Sim => {
  if (simCache) return simCache;
  buildKinematics();
  const N = PROTO_FRAMES + 1;
  const hairX = mkSpring(0.17, 0.11);
  const hairY = mkSpring(0.2, 0.12);
  const hairFX = mkSpring(0.34, 0.14);
  const hairFY = mkSpring(0.4, 0.15);
  const hoodY = mkSpring(0.22, 0.16);
  const hoodX = mkSpring(0.16, 0.14);
  const hemY = [mkSpring(0.24, 0.12), mkSpring(0.2, 0.1), mkSpring(0.28, 0.13)];
  const hemX = [mkSpring(0.18, 0.1), mkSpring(0.15, 0.09), mkSpring(0.22, 0.11)];
  const str = [mkSpring(0.3, 0.1), mkSpring(0.26, 0.09)];
  const strX = [mkSpring(0.3, 0.1), mkSpring(0.26, 0.09)];

  const out: Sim = {
    hairX: [],
    hairY: [],
    hairFastX: [],
    hairFastY: [],
    hoodY: [],
    hoodX: [],
    hem: [[], [], []],
    hemX: [[], [], []],
    strings: [[], []],
    cloudDrift: [],
    strikes: [],
    pelvisY: [],
    distance: [],
    phase: [],
    speed: [],
  };

  const cores: AlexCore[] = [];
  for (let f = 0; f <= N; f++) cores.push(computeCore(f));
  let drift = 0;

  for (let f = 0; f <= N; f++) {
    const c = cores[f]!;
    const p1 = cores[Math.max(0, f - 1)]!;
    const p2 = cores[Math.max(0, f - 2)]!;
    const accY = c.pelvisY - 2 * p1.pelvisY + p2.pelvisY;
    const ax = c.v - p1.v;
    const wind = windAt(f);
    const quake = quakeEnergy(f);
    const flutter = Math.sin(f * 0.9) * (0.5 + c.r * 2.5 + wind * 2) * (c.w > 0.3 ? 1 : 0.4);
    const drag = -(c.r * 16 + wind * 15);

    const hx = stepSpring(hairX, drag - ax * 1.6 + quake * 3 * Math.sin(f * 1.7));
    const hy = stepSpring(hairY, -accY * 1.1 + flutter * 0.7 - 2 * c.r);
    const hfx = stepSpring(hairFX, drag * 1.2 - ax * 2 + flutter);
    const hfy = stepSpring(hairFY, -accY * 1.6 - flutter);
    const hdY = stepSpring(hoodY, -accY * 1.8);
    const hdX = stepSpring(hoodX, drag * 0.8 - ax * 1.4);

    out.hairX.push(hx);
    out.hairY.push(hy);
    out.hairFastX.push(hfx);
    out.hairFastY.push(hfy);
    out.hoodY.push(hdY);
    out.hoodX.push(hdX);
    for (let i = 0; i < 3; i++) {
      out.hem[i]!.push(stepSpring(hemY[i]!, -accY * (1.4 + i * 0.3) + flutter * (1 + i * 0.4) + 6 * c.r));
      out.hemX[i]!.push(stepSpring(hemX[i]!, drag * (0.8 + i * 0.25) - ax * 1.5));
    }
    for (let i = 0; i < 2; i++) {
      out.strings[i]!.push(stepSpring(str[i]!, drag * 0.9 - ax * 2 + flutter * 1.2 + quake * 5 * Math.sin(f * 1.3 + i)));
      stepSpring(strX[i]!, 0);
    }
    out.pelvisY.push(c.pelvisY);
    out.speed.push(c.v);
    out.distance.push(distAt(f));
    out.phase.push(c.phase);

    // clouds rush leftwards as the rotation fails
    drift += 0.55 + 20 * smoothstep(54, 110, f) + 6 * quake;
    out.cloudDrift.push(drift);
  }

  // foot strikes (dust + footstep audio)
  for (let f = 1; f <= N; f++) {
    const a = phaseAt(f - 1);
    const b = phaseAt(f);
    const ka = Math.floor((a - Math.PI / 2) / Math.PI);
    const kb = Math.floor((b - Math.PI / 2) / Math.PI);
    if (kb > ka && cores[f]!.r > 0.1) {
      out.strikes.push({
        f: f,
        worldX: distAt(f) + 40 + 90 * cores[f]!.run,
        strength: clamp(cores[f]!.r),
        foot: kb % 2 === 0 ? "near" : "far",
      });
    }
  }
  simCache = out;
  return out;
};

/* ------------------------------------------------------------------ */
/* Camera                                                              */
/* ------------------------------------------------------------------ */
export interface CameraState {
  /** world scroll offset (px) at parallax 1 */
  camX: number;
  /** tilt (px, positive pushes the scene down, revealing sky) */
  camY: number;
  zoom: number;
  /** world-space focus point (screen space before camera transform) */
  focusX: number;
  focusY: number;
  /** where the focus lands on the output frame */
  outX: number;
  outY: number;
  shakeX: number;
  shakeY: number;
  roll: number;
  /** screen X of Alex's pelvis before camera transform */
  alexX: number;
  /** close-up weight (0..1) */
  closeUp: number;
}

/** Approximate screen position of the centre of Alex's head. */
export const headCenter = (c: AlexCore, alexX: number): { x: number; y: number } => {
  const t = c.headTilt * DEG;
  const a = c.lean * DEG;
  const lx = 8 + 18.2 * Math.cos(t) + 104.9 * Math.sin(t);
  const ly = -222 + 18.2 * Math.sin(t) - 104.9 * Math.cos(t);
  return {
    x: alexX + lx * Math.cos(a) - ly * Math.sin(a),
    y: c.pelvisY + lx * Math.sin(a) + ly * Math.cos(a),
  };
};

export const cameraAt = (f: number): CameraState => {
  const alexX = kf(f, [0, 40, 96, 126, 152, 176, 200, 240], [330, 400, 410, 300, 372, 322, 300, 244], easeInOut);
  const camX = distAt(f) - alexX;

  const zoom = kf(
    f,
    [0, 30, 33, 36, 40, 50, 66, 74, 82, 99, 120, 140, 143, 152, 172, 186, 204, 214, 217, 240],
    [1.0, 1.04, 1.2, 1.14, 1.04, 1.0, 0.92, 1.0, 2.3, 2.3, 1.05, 1.04, 1.16, 1.28, 1.25, 0.92, 0.84, 0.84, 0.95, 0.9],
    easeInOut,
  );

  const closeUp = kf(f, [72, 82, 99, 112], [0, 1, 1, 0], easeInOut);
  const mid = kf(f, [146, 154, 176, 186], [0, 1, 1, 0], easeInOut);
  const camY = kf(f, [44, 62, 68, 72, 78, 84, 186, 206], [0, 250, 250, 230, -10, 0, 0, 90], easeInOut) + 0;

  const core = computeCore(f);
  const pelvis = core.pelvisY;
  const hc = headCenter(core, alexX);
  const headX = hc.x;
  const headY = hc.y;
  const focusX = lerp(lerp(540, alexX + 140, 0.5), headX, closeUp);
  const focusY = lerp(lerp(1150, pelvis - 120, mid), headY, closeUp);
  const outX = lerp(540, 560, closeUp);
  const outY = lerp(1150, 900, closeUp) + lerp(0, -30, mid);

  const q = quakeEnergy(f);
  const baseSway = 2.2;
  const shakeX = q * 30 * noise2D("sx", f * 0.8, 1) + baseSway * Math.sin(f * 0.07);
  const shakeY = q * 34 * noise2D("sy", f * 0.8, 2) + baseSway * Math.cos(f * 0.09);
  const roll = q * 1.8 * noise2D("sr", f * 0.55, 3) + (kf(f, [140, 150], [0, 1.6], easeOut) * (f < 168 ? 1 : 0.6) * 0.0);

  return { camX, camY, zoom, focusX, focusY, outX, outY, shakeX, shakeY, roll, alexX, closeUp };
};
