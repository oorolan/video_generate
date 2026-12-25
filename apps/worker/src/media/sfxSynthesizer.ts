import { resolvePhraseTriggerFrame, type RemotionVideoProps } from "@video-gen/shared";

/**
 * Synthesizes a stereo 22.05 kHz PCM WAV SFX track locked to scene transitions,
 * locomotion cadence, and semantic audioEvents synced via word timestamps.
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

  const emitWhoosh = (startSample: number, panDir = 1, gain = 0.22) => {
    const wLen = Math.floor(0.24 * sr);
    for (let j = 0; j < wLen; j++) {
      const u = j / wLen;
      const env = Math.sin(Math.PI * u) ** 1.5;
      add(startSample + j, noise() * env * gain, (u * 2 - 1) * 0.55 * panDir);
    }
  };

  const emitWhip = (startSample: number, gain = 0.28) => {
    const len = Math.floor(0.14 * sr);
    for (let j = 0; j < len; j++) {
      const u = j / len;
      const t = j / sr;
      const env = Math.sin(Math.PI * u) * Math.exp(-t * 8);
      const tone = Math.sin(2 * Math.PI * (340 + 1600 * u) * t) * 0.35;
      add(startSample + j, (noise() * 0.65 + tone) * env * gain, u * 1.4 - 0.7);
    }
  };

  const emitRiser = (endSample: number, durSec = 0.55, gain = 0.24) => {
    const len = Math.floor(durSec * sr);
    const s0 = endSample - len;
    let lp = 0;
    for (let j = 0; j < len; j++) {
      const u = j / len;
      const cutoff = 180 + u * u * 2400;
      const alpha = 1 - Math.exp((-2 * Math.PI * cutoff) / sr);
      lp += alpha * (noise() - lp);
      const env = Math.pow(u, 1.8) * (1 - Math.pow(Math.max(0, u - 0.94) / 0.06, 2));
      const pitch = Math.sin(2 * Math.PI * (110 + 420 * u * u) * (j / sr)) * 0.22;
      add(s0 + j, (lp * 0.7 + pitch) * env * gain, 0);
    }
  };

  const emitBoom = (startSample: number, strength = 0.85) => {
    const bLen = Math.floor(0.65 * sr);
    for (let j = 0; j < bLen; j++) {
      const t = j / sr;
      const env = Math.exp(-t * 4.5);
      const freq = 42 + 68 * Math.exp(-t * 14);
      add(
        startSample + j,
        (Math.sin(2 * Math.PI * freq * t) * env * 0.55 + noise() * Math.exp(-t * 20) * 0.22) * strength,
        0,
      );
    }
  };

  const emitDing = (startSample: number, bright = false, gain = 0.24) => {
    const dLen = Math.floor(0.45 * sr);
    const f1 = bright ? 1046.5 : 880;
    const f2 = bright ? 1567.98 : 1318.5;
    for (let j = 0; j < dLen; j++) {
      const t = j / sr;
      const env = Math.exp(-t * (bright ? 6.5 : 8.5));
      const val =
        Math.sin(2 * Math.PI * f1 * t) * 0.65 +
        Math.sin(2 * Math.PI * f2 * t) * 0.35;
      add(startSample + j, val * env * gain, bright ? 0.15 : -0.15);
    }
  };

  const emitGasp = (startSample: number, gain = 0.2) => {
    const gLen = Math.floor(0.28 * sr);
    let bpPrev = 0;
    for (let j = 0; j < gLen; j++) {
      const u = j / gLen;
      const env = Math.sin(Math.PI * u) ** 1.4;
      const n = noise();
      bpPrev += 0.28 * (n - bpPrev);
      add(startSample + j, (n - bpPrev) * env * gain, 0);
    }
  };

  const emitSteps = (startSec: number, endSec: number, periodSec: number, gain: number) => {
    for (let ts = startSec, stepNum = 0; ts < endSec; ts += periodSec, stepNum++) {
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
  };

  const emitShovelDig = (startSample: number, gain = 0.22) => {
    const len = Math.floor(0.18 * sr);
    for (let j = 0; j < len; j++) {
      const t = j / sr;
      const crunch = noise() * Math.exp(-t * 24) * 0.7;
      const thud = Math.sin(2 * Math.PI * (140 - 420 * t) * t) * Math.exp(-t * 28) * 0.55;
      add(startSample + j, (crunch + thud) * gain, 0);
    }
  };

  const emitKeystrokeBursts = (startSec: number, endSec: number, gain = 0.12) => {
    for (let ts = startSec + 0.18; ts < endSec - 0.12; ts += 0.16) {
      const s0 = Math.floor(ts * sr);
      const len = Math.floor(0.032 * sr);
      const pan = ((Math.round(ts * 10) % 5) - 2) * 0.12;
      for (let j = 0; j < len; j++) {
        const t = j / sr;
        const click = Math.sin(2 * Math.PI * 1850 * t) * Math.exp(-t * 140) * 0.45 + noise() * Math.exp(-t * 110) * 0.55;
        add(s0 + j, click * gain, pan);
      }
    }
  };

  const emitAlarmRing = (startSec: number, stopSec: number, gain = 0.16) => {
    for (let ts = startSec + 0.08; ts < stopSec; ts += 0.34) {
      const s0 = Math.floor(ts * sr);
      const len = Math.floor(0.18 * sr);
      for (let j = 0; j < len; j++) {
        const t = j / sr;
        const ring =
          (Math.sin(2 * Math.PI * 1560 * t) + 0.7 * Math.sin(2 * Math.PI * 2093 * t)) *
          Math.exp(-t * 12) *
          (0.65 + 0.35 * Math.sin(2 * Math.PI * 26 * t));
        add(s0 + j, ring * gain, -0.25);
      }
    }
  };

  const emitWaterDrop = (startSample: number, gain = 0.15) => {
    const len = Math.floor(0.09 * sr);
    for (let j = 0; j < len; j++) {
      const t = j / sr;
      const freq = 580 + 780 * Math.min(1, t * 14);
      add(startSample + j, Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 42) * gain, 0.12);
    }
  };

  const emitDominoCascades = (startSec: number, count = 5, gain = 0.22) => {
    for (let d = 0; d < count; d++) {
      const s0 = Math.floor((startSec + d * 0.22) * sr);
      const len = Math.floor(0.075 * sr);
      const f = 520 + d * 95;
      for (let j = 0; j < len; j++) {
        const t = j / sr;
        const tap = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 68) + noise() * Math.exp(-t * 95) * 0.35;
        add(s0 + j, tap * gain, -0.35 + d * 0.18);
      }
    }
  };

  let lpWind = 0;
  const alphaWind = 1 - Math.exp((-2 * Math.PI * 520) / sr);

  // Per-scene ambient wind + footsteps + impacts + semantic audioEvents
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

    // Minimal ambient floor (zero unwanted quake rumble or stormy wind hiss)
    for (let i = i0; i < i1; i++) {
      const n = noise();
      lpWind += alphaWind * (n - lpWind);
      const roomGain = anim?.weather === "rain" ? 0.045 : 0.008;
      add(i, lpWind * roomGain, 0);
    }

    // Scene transition SFX matched to semanticTransition
    if (sIdx > 0) {
      const tr = anim?.semanticTransition ?? sc.transition;
      const wStart = Math.max(0, i0 - Math.floor(0.08 * sr));
      if (tr === "whip_pan") {
        emitWhip(wStart);
      } else if (tr === "zoom_through") {
        emitWhoosh(wStart, -1, 0.22);
      } else {
        emitWhoosh(wStart, 1, 0.16);
      }
    }

    // Crisp opening cue on scene 0 (smooth riser + chime, no earthquake boom)
    if (sIdx === 0 && anim?.hookImpact) {
      emitRiser(Math.min(N - 1, i0 + Math.floor(0.28 * sr)), 0.26, 0.16);
      emitDing(i0 + Math.floor(0.28 * sr), true, 0.2);
    }

    // Footstep pulses synced to walking / running cadence
    if (isRunning || isWalking) {
      emitSteps(
        tStart + 0.08,
        tEnd - 0.05,
        isRunning ? 0.26 : 0.48,
        isRunning ? 0.36 : 0.18,
      );
    }

    // Semantic phrase-synced audioEvents
    const sceneStartMs = Math.round(tStart * 1000);
    const sceneEndMs = Math.max(sceneStartMs + 100, Math.round(tEnd * 1000));
    const sceneFrames = Math.max(1, sc.endFrame - sc.startFrame);

    if (anim?.audioEvents && anim.audioEvents.length > 0) {
      for (const ev of anim.audioEvents) {
        const defaultDelayFrames = Math.round(sceneFrames * (ev.atRatio ?? 0.25));
        const localFrame = resolvePhraseTriggerFrame({
          words: props.words ?? [],
          sceneStartMs,
          sceneEndMs,
          triggerPhrase: ev.triggerPhrase ?? anim.triggerPhrase,
          fps,
          defaultDelayFrames,
        });
        const frame = sc.startFrame + localFrame;
        const evSample = Math.max(0, Math.min(N - 1, Math.round((frame / fps) * sr)));
        switch (ev.type) {
          case "riser":
            emitRiser(evSample, 0.5, 0.24);
            break;
          case "boom":
            emitBoom(evSample, 0.85);
            break;
          case "ding":
            emitDing(evSample, false, 0.24);
            break;
          case "chime":
            emitDing(evSample, true, 0.24);
            break;
          case "gasp":
            emitGasp(evSample, 0.22);
            break;
          case "whip":
            emitWhip(evSample, 0.26);
            break;
          case "footsteps":
            emitSteps(frame / fps, Math.min(tEnd, frame / fps + 1.0), 0.34, 0.22);
            break;
          case "whoosh":
          default:
            emitWhoosh(evSample, 1, 0.22);
            break;
        }
      }
    } else if (anim?.triggerPhrase && anim?.sfxCue && anim.sfxCue !== "none") {
      const localFrame = resolvePhraseTriggerFrame({
        words: props.words ?? [],
        sceneStartMs,
        sceneEndMs,
        triggerPhrase: anim.triggerPhrase,
        fps,
        defaultDelayFrames: Math.round(sceneFrames * 0.25),
      });
      const cueSample = Math.max(0, Math.min(N - 1, Math.round(((sc.startFrame + localFrame) / fps) * sr)));
      if (anim.sfxCue === "ding") emitDing(cueSample, true, 0.22);
      else if (anim.sfxCue === "vineBoom") emitBoom(cueSample, 0.72);
      else if (anim.sfxCue === "whip") emitWhip(cueSample, 0.24);
      else emitWhoosh(cueSample, 1, 0.18);
    }

    // Phase 3: Diegetic Stickman Mentality SFX aligned with pose cycles & spoken pivotPhrase
    if (props.hyperframesTheme === "stickman_mentality") {
      const planSpec = props.hyperframesPlan?.find((p) => p.sceneId === sc.id);
      if (planSpec) {
        const pivotLocalFrame = resolvePhraseTriggerFrame({
          words: props.words ?? [],
          sceneStartMs,
          sceneEndMs,
          triggerPhrase: planSpec.pivotPhrase ?? anim?.triggerPhrase,
          fps,
          defaultDelayFrames: Math.round(sceneFrames * 0.42),
        });
        const pivotSec = tStart + pivotLocalFrame / fps;
        const pivotSample = Math.max(0, Math.min(N - 1, Math.round(pivotSec * sr)));

        const poses = [
          planSpec.leftPose,
          planSpec.rightPose,
          planSpec.endLeftPose,
          planSpec.endRightPose,
          ...(planSpec.actors ?? []).flatMap((a) => [a.startPose, a.endPose]),
        ].filter(Boolean);

        if (planSpec.blockType === "domino_chain") {
          emitDominoCascades(tStart + Math.max(0.15, (pivotSec - tStart) * 0.45), 5, 0.22);
        }
        if (planSpec.blockType === "iceberg_roots") {
          for (let tw = tStart + 0.2; tw < tEnd - 0.15; tw += 0.48) {
            emitWaterDrop(Math.floor(tw * sr), 0.14);
          }
          emitDing(pivotSample, true, 0.2);
        }
        if (planSpec.environment === "bedroom" && (poses.includes("lying_bed") || poses.includes("reaching_alarm"))) {
          emitAlarmRing(tStart, Math.min(tEnd - 0.1, pivotSec), 0.14);
        }
        if (poses.includes("digging")) {
          for (let td = tStart + 0.22; td < tEnd - 0.2; td += 0.85) {
            emitShovelDig(Math.floor(td * sr), 0.2);
          }
        }
        if (poses.includes("typing")) {
          emitKeystrokeBursts(tStart, tEnd, 0.11);
        }
        if (
          poses.includes("sprinting") ||
          poses.includes("walking") ||
          planSpec.blockType === "crowd_breakout" ||
          (planSpec.crowdCount ?? 0) > 0
        ) {
          const fast = poses.includes("sprinting");
          emitSteps(tStart + 0.1, tEnd - 0.08, fast ? 0.28 : 0.48, fast ? 0.24 : 0.15);
        }
        if (poses.includes("lifting") || poses.includes("falling")) {
          emitBoom(Math.min(N - 1, i0 + Math.floor(0.45 * sr)), 0.35);
          emitDing(pivotSample, true, 0.18);
        }
        if (poses.includes("kneeling") || poses.includes("chained_hunched")) {
          emitGasp(Math.min(N - 1, i0 + Math.floor(0.25 * sr)), 0.16);
        }
        if (planSpec.pivotPhrase) {
          if (planSpec.endLeftPose === "celebrating" || planSpec.endRightPose === "sprinting" || planSpec.rightMood === "triumph") {
            emitDing(pivotSample, true, 0.2);
          } else {
            emitWhoosh(pivotSample, 1, 0.16);
          }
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
