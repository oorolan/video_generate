// Procedural SFX for the prototype (no external assets, no network, no cost).
// Reads the real timeline (foot strikes, wind, quakes) from the compiled prototype so that
// every sound is locked to what is happening on screen.
// Usage: node scripts/make-prototype-sfx.mjs   (requires `npm run build` of this package first)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const tl = await import("../dist/prototype/timeline.js");
const { PROTO_FPS, PROTO_FRAMES, getSim, windAt, quakeEnergy, moodAt, speedAt } = tl;

const SR = 44100;
const DUR = PROTO_FRAMES / PROTO_FPS;
const N = Math.floor(DUR * SR);
const L = new Float32Array(N);
const R = new Float32Array(N);

let seed = 1337;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const noise = () => rnd() * 2 - 1;
const fr = (f) => (f / PROTO_FPS) * SR; // frame -> sample
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const add = (i, v, pan = 0) => {
  if (i < 0 || i >= N) return;
  const l = Math.cos(((pan + 1) * Math.PI) / 4);
  const r = Math.sin(((pan + 1) * Math.PI) / 4);
  L[i] += v * l * 1.414;
  R[i] += v * r * 1.414;
};

// biquad band-pass (RBJ), coefficients recomputed on the fly
const makeBP = () => {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x, f0, q) => {
    const w0 = (2 * Math.PI * Math.min(f0, SR * 0.45)) / SR;
    const alpha = Math.sin(w0) / (2 * q);
    const b0 = alpha, b1 = 0, b2 = -alpha;
    const a0 = 1 + alpha, a1 = -2 * Math.cos(w0), a2 = 1 - alpha;
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
};
const makeLP = () => {
  let y = 0;
  return (x, f0) => {
    const a = 1 - Math.exp((-2 * Math.PI * f0) / SR);
    y += a * (x - y);
    return y;
  };
};

/* 1. wind bed + howl ------------------------------------------------ */
{
  const bpA = makeBP();
  const bpB = makeBP();
  const lp = makeLP();
  for (let i = 0; i < N; i++) {
    const f = (i / SR) * PROTO_FPS;
    const w = windAt(f);
    const gust = 0.5 + 0.5 * Math.sin(i / SR * 2.1 + 1.3) * Math.sin(i / SR * 0.7);
    const n = noise();
    const bed = lp(n, 500 + 700 * w) * (0.10 + 0.55 * w * w);
    const howl = bpA(n, 380 + 900 * w * (0.8 + 0.4 * gust), 5) * (0.06 + 0.45 * Math.max(0, w - 0.25));
    const hiss = bpB(n, 2800 + 1800 * w, 1.2) * (0.01 + 0.07 * w * w);
    const v = (bed + howl + hiss) * 0.9;
    add(i, v * 0.5, -0.35);
    add(i, (bed * 0.9 + bpA(noise(), 420 + 800 * w, 5) * 0.2 + hiss) * 0.5, 0.35);
  }
}

/* 2. birds before the tremor --------------------------------------- */
{
  const chirps = [0.12, 0.31, 0.44, 0.62, 0.78, 0.9, 1.02];
  chirps.forEach((t0, k) => {
    const n0 = Math.floor(t0 * SR);
    const len = Math.floor(0.11 * SR);
    const base = 2600 + 700 * ((k * 37) % 5) / 5;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const f = base * (1 + 0.5 * Math.sin(t * Math.PI) + 0.2 * t) + 180 * Math.sin(t * 60);
      const env = Math.sin(Math.PI * t) ** 1.5;
      add(n0 + i, Math.sin((2 * Math.PI * f * i) / SR) * env * 0.05, -0.6 + 1.2 * (k % 3) / 2);
    }
  });
  // frantic flutter when they scatter (frame 34)
  const n0 = Math.floor(fr(35));
  const len = Math.floor(0.9 * SR);
  const bp = makeBP();
  for (let i = 0; i < len; i++) {
    const t = i / len;
    const flap = 0.5 + 0.5 * Math.sin((2 * Math.PI * 17 * i) / SR);
    add(n0 + i, bp(noise(), 3200, 0.9) * flap * (1 - t) * 0.16, 0.5 * Math.sin(t * 6));
  }
}

/* 3. quakes: rumble + impacts -------------------------------------- */
{
  const lp = makeLP();
  const lp2 = makeLP();
  for (let i = 0; i < N; i++) {
    const f = (i / SR) * PROTO_FPS;
    const q = quakeEnergy(f);
    if (q < 0.002) continue;
    const t = i / SR;
    const rumble = lp(noise(), 95) * 6 + Math.sin(2 * Math.PI * 41 * t + Math.sin(t * 9) * 2) * 0.6 + Math.sin(2 * Math.PI * 63 * t) * 0.25;
    const crack = lp2(noise(), 700) * 0.4 * (q > 0.5 ? 1 : 0.3);
    add(i, (rumble * 0.5 + crack * 0.2) * q * 0.95, 0);
  }
  for (const qf of [34, 140, 214]) {
    const n0 = Math.floor(fr(qf));
    const len = Math.floor(0.9 * SR);
    const big = qf === 214 ? 1.25 : 1;
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      const env = Math.exp(-t * 4.2);
      const f = 38 + 70 * Math.exp(-t * 14);
      add(n0 + i, (Math.sin(2 * Math.PI * f * t) * env * 0.95 + noise() * Math.exp(-t * 22) * 0.35) * big, 0);
    }
  }
}

/* 4. foot strikes (locked to the real stride) ----------------------- */
{
  const sim = getSim();
  const bp = makeBP();
  for (const s of sim.strikes) {
    const n0 = Math.floor(fr(s.f));
    const len = Math.floor(0.16 * SR);
    const amp = 0.18 + 0.62 * s.strength;
    const pan = (s.foot === "near" ? 0.1 : -0.1);
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      const thud = Math.sin(2 * Math.PI * (130 - 600 * t) * t) * Math.exp(-t * 38);
      const gravel = bp(noise(), 2200 + 1500 * s.strength, 0.8) * Math.exp(-t * 55) * 0.9;
      const scuff = noise() * Math.exp(-t * 90) * 0.25;
      add(n0 + i, (thud * 0.85 + gravel * 0.55 + scuff) * amp * 0.6, pan);
    }
    // cloth/sleeve rustle while running
    if (s.strength > 0.5) {
      const rl = Math.floor(0.09 * SR);
      for (let i = 0; i < rl; i++) {
        const t = i / rl;
        add(n0 + i, bp(noise(), 5200, 0.7) * Math.sin(Math.PI * t) * 0.05 * s.strength, -pan);
      }
    }
  }
}

/* 5. whooshes (camera & action) ------------------------------------ */
const whoosh = (f0, durF, from, to, gain, pan = 0) => {
  const n0 = Math.floor(fr(f0));
  const len = Math.floor((durF / PROTO_FPS) * SR);
  const bp = makeBP();
  for (let i = 0; i < len; i++) {
    const t = i / len;
    const env = Math.sin(Math.PI * t) ** 1.6;
    const f = from * Math.pow(to / from, t);
    add(n0 + i, bp(noise(), f, 1.3) * env * gain, pan * (2 * t - 1));
  }
};
whoosh(72, 9, 600, 2800, 0.5, 0.8); // whip back down from the sky
whoosh(97, 18, 300, 3400, 0.7, -0.6); // burst into the run
whoosh(150, 10, 500, 2400, 0.3, 0.5); // dolly
whoosh(184, 18, 2600, 380, 0.5, 0.4); // pull wide
whoosh(212, 6, 800, 3800, 0.45, 0); // flash approach

/* 6. surprise sting + "!" pop + gasp ------------------------------- */
{
  const n0 = Math.floor(fr(35));
  const len = Math.floor(0.38 * SR);
  const bp = makeBP();
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const gasp = bp(noise(), 1400 + 900 * Math.min(1, t * 5), 1.4) * Math.sin(Math.PI * Math.min(1, t / 0.28)) * 0.42 * (t < 0.28 ? 1 : 0);
    const pop = Math.sin(2 * Math.PI * (1318 + 700 * t) * t) * Math.exp(-t * 18) * 0.34;
    add(n0 + i, gasp + pop, 0);
  }
}

/* 7. tension drone + heartbeat ------------------------------------- */
{
  const lp = makeLP();
  for (let i = 0; i < N; i++) {
    const f = (i / SR) * PROTO_FPS;
    const a = smooth(46, 92, f) * (1 - smooth(96, 118, f));
    if (a < 0.001) continue;
    const t = i / SR;
    const fq = 55 + 55 * smooth(46, 96, f);
    let s = 0;
    for (let h = 1; h <= 5; h++) s += Math.sin(2 * Math.PI * fq * h * t + h) / h;
    const shimmer = Math.sin(2 * Math.PI * (880 + 320 * smooth(46, 96, f)) * t) * 0.04 * smooth(70, 96, f);
    add(i, (lp(s, 900) * 0.32 + shimmer) * a, 0);
  }
  for (const hf of [78, 85, 91]) {
    for (const off of [0, 3.3]) {
      const n0 = Math.floor(fr(hf + off));
      const len = Math.floor(0.2 * SR);
      for (let i = 0; i < len; i++) {
        const t = i / SR;
        add(n0 + i, Math.sin(2 * Math.PI * (70 - 120 * t) * t) * Math.exp(-t * 17) * (off ? 0.5 : 0.75), 0);
      }
    }
  }
}

/* 8. ending shimmer (solar flash) ----------------------------------- */
{
  const n0 = Math.floor(fr(214));
  const len = Math.floor(1.2 * SR);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const env = Math.exp(-t * 2.6);
    const f = 1800 + 900 * Math.sin(t * 3);
    add(n0 + i, (Math.sin(2 * Math.PI * f * t) + 0.6 * Math.sin(2 * Math.PI * f * 1.5 * t)) * env * 0.05, 0);
  }
}

// master: soft clip, fade-out, normalize
let peak = 0;
for (let i = 0; i < N; i++) {
  const fade = Math.min(1, (N - i) / (0.25 * SR));
  L[i] = Math.tanh(L[i] * 0.95) * fade;
  R[i] = Math.tanh(R[i] * 0.95) * fade;
  peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
}
const norm = 0.89 / Math.max(peak, 1e-6);

const buf = Buffer.alloc(44 + N * 4);
buf.write("RIFF", 0);
buf.writeUInt32LE(36 + N * 4, 4);
buf.write("WAVE", 8);
buf.write("fmt ", 12);
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28);
buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34);
buf.write("data", 36);
buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * norm)) * 32767), 44 + i * 4);
  buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * norm)) * 32767), 46 + i * 4);
}
const out = path.resolve(here, "../prototype-public/alex-run-sfx.wav");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, buf);
console.log(`[sfx] ${DUR}s stereo ${SR}Hz -> ${out} (strikes=${getSim().strikes.length}, peak before norm=${peak.toFixed(3)})`);
