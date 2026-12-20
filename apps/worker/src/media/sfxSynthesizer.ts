import type { RemotionVideoProps } from "@video-gen/shared";

/**
 * Synthesizes a stereo 44.1 kHz PCM WAV SFX track locked to scene events:
 * ambient wind, footsteps for walking/running actors, camera whooshes, and quake impacts.
 */
export function synthesizeSceneSfxWav(props: RemotionVideoProps): Buffer {
  const sr = 22050;
  const fps = props.fps || 30;
  const dur = Math.max(1, props.durationInFrames / fps);
  const N = Math.floor(dur * sr);
  const L = new Float32Array(N);
  const R = new Float32Array(N);

  let seed = 4242;
  const noise = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 4294967296) * 2 - 1;
  };
  const add = (i: number, v: number, pan = 0) => {
    if (i < 0 || i >= N) return;
    const l = Math.cos(((pan + 1) * Math.PI) / 4);
    const r = Math.sin(((pan + 1) * Math.PI) / 4);
    L[i]! += v * l * 1.414;
    R[i]! += v * r * 1.414;
  };

  let lpWind = 0;
  const alphaWind = 1 - Math.exp((-2 * Math.PI * 520) / sr);

  // Per-scene ambient wind + footsteps + impacts + transitions
  for (let sIdx = 0; sIdx < props.scenes.length; sIdx++) {
    const sc = props.scenes[sIdx]!;
    const tStart = sc.startFrame / fps;
    const tEnd = sc.endFrame / fps;
    const anim = sc.animation;
    const wind = anim?.windIntensity ?? (anim?.weather === "windy" || anim?.weather === "leaves" ? 0.45 : 0.15);
    const quake = anim?.quakeIntensity ?? (anim?.cameraMove === "shake_impact" ? 0.85 : 0);
    const leadPose = anim?.actors?.[0]?.pose ?? anim?.characterPose ?? "explaining";
    const isRunning = leadPose === "running";
    const isWalking = leadPose === "walking" || anim?.svgMotion === "walk_bob";

    const i0 = Math.max(0, Math.floor(tStart * sr));
    const i1 = Math.min(N, Math.ceil(tEnd * sr));

    // Wind & optional quake bed
    for (let i = i0; i < i1; i++) {
      const n = noise();
      lpWind += alphaWind * (n - lpWind);
      const vWind = lpWind * (0.04 + 0.22 * wind * wind);
      const t = i / sr;
      const vQuake = quake > 0.2 ? Math.sin(2 * Math.PI * 44 * t) * 0.25 * quake * Math.exp(-(t - tStart) * 1.6) : 0;
      add(i, vWind + vQuake, 0);
    }

    // Scene cut / transition whoosh
    if (sIdx > 0) {
      const wLen = Math.floor(0.24 * sr);
      const wStart = Math.max(0, i0 - Math.floor(0.08 * sr));
      for (let j = 0; j < wLen; j++) {
        const u = j / wLen;
        const env = Math.sin(Math.PI * u) ** 1.5;
        add(wStart + j, noise() * env * 0.18, (u * 2 - 1) * 0.5);
      }
    }

    // Quake impact boom
    if (quake > 0.45) {
      const bLen = Math.floor(0.65 * sr);
      for (let j = 0; j < bLen; j++) {
        const t = j / sr;
        const env = Math.exp(-t * 4.5);
        const freq = 42 + 65 * Math.exp(-t * 14);
        add(i0 + j, (Math.sin(2 * Math.PI * freq * t) * env * 0.55 + noise() * Math.exp(-t * 20) * 0.2) * quake, 0);
      }
    }

    // Footstep pulses synced to walking / running cadence
    if (isRunning || isWalking) {
      const stepPeriod = isRunning ? 0.26 : 0.48;
      const gain = isRunning ? 0.36 : 0.18;
      for (let ts = tStart + 0.08, stepNum = 0; ts < tEnd - 0.05; ts += stepPeriod, stepNum++) {
        const s0 = Math.floor(ts * sr);
        const sLen = Math.floor(0.11 * sr);
        const pan = stepNum % 2 === 0 ? 0.12 : -0.12;
        for (let j = 0; j < sLen; j++) {
          const t = j / sr;
          const thud = Math.sin(2 * Math.PI * (125 - 520 * t) * t) * Math.exp(-t * 36);
          const grit = noise() * Math.exp(-t * 65) * 0.22;
          add(s0 + j, (thud * 0.75 + grit) * gain, pan);
        }
      }
    }
  }

  // Soft limit & WAV encode
  let peak = 0;
  for (let i = 0; i < N; i++) {
    L[i] = Math.tanh(L[i]! * 0.9);
    R[i] = Math.tanh(R[i]! * 0.9);
    peak = Math.max(peak, Math.abs(L[i]!), Math.abs(R[i]!));
  }
  const norm = peak > 0.85 ? 0.85 / peak : 1;

  const dataSize = N * 4;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < N; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i]! * norm)) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i]! * norm)) * 32767), 46 + i * 4);
  }
  return buf;
}
