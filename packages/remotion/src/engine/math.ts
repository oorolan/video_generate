import { Easing, interpolate, interpolateColors } from "remotion";

export const DEG = Math.PI / 180;

export const clamp = (v: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const mod = (a: number, n: number): number => ((a % n) + n) % n;

export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

/** Deterministic hash in [0, 1). */
export const hash = (n: number, salt = 0): number => {
  const s = Math.sin(n * 127.1 + salt * 311.7 + 74.7) * 43758.5453123;
  return s - Math.floor(s);
};

export const easeInOut = Easing.inOut(Easing.cubic);
export const easeOut = Easing.out(Easing.cubic);
export const easeIn = Easing.in(Easing.cubic);

/** Clamped keyframe interpolation helper. */
export const kf = (
  frame: number,
  inputs: number[],
  outputs: number[],
  easing: ((t: number) => number) | null = easeInOut,
): number =>
  interpolate(frame, inputs, outputs, {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    ...(easing ? { easing } : {}),
  });

export const mixColor = (t: number, a: string, b: string): string =>
  interpolateColors(clamp(t), [0, 1], [a, b]);

/** Smooth 1D value noise in [-1, 1]. */
export const noise1 = (x: number, salt = 0): number => {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(hash(i, salt), hash(i + 1, salt), u) * 2 - 1;
};

/** 3-octave deterministic fractal noise in [-1, 1]. */
export const fbm1 = (x: number, salt = 0): number =>
  noise1(x, salt) * 0.56 + noise1(x * 2.13, salt + 7) * 0.29 + noise1(x * 4.7, salt + 13) * 0.15;
