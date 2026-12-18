import { workerEnv } from "../env.js";
import { uploadRenderAsset } from "../supabase.js";

const MOOD_TO_FREESOUND_QUERY: Record<string, string> = {
  dramatic: "cinematic orchestral dark ambient",
  mystery: "mysterious suspense ambient drone",
  celestial: "ethereal choir warm pad ambient",
  energy: "upbeat electronic energetic synth",
  tech: "futuristic cyber synth ambient",
  nature: "calm acoustic ambient atmospheric",
};

const MOOD_PROGRESSIONS: Record<string, number[][]> = {
  dramatic: [
    [110.0, 130.81, 164.81, 220.0], // Am
    [87.31, 130.81, 174.61, 220.0], // F
    [130.81, 164.81, 196.0, 261.63], // C
    [98.0, 146.83, 196.0, 246.94], // G
  ],
  mystery: [
    [98.0, 116.54, 146.83, 196.0], // Gm
    [77.78, 116.54, 155.56, 196.0], // Eb
    [130.81, 155.56, 196.0, 261.63], // Cm
    [73.42, 110.0, 146.83, 185.0], // D
  ],
  celestial: [
    [130.81, 164.81, 196.0, 261.63], // C
    [98.0, 146.83, 196.0, 246.94], // G
    [110.0, 130.81, 164.81, 220.0], // Am
    [87.31, 130.81, 174.61, 220.0], // F
  ],
  energy: [
    [146.83, 174.61, 220.0, 293.66], // Dm
    [116.54, 174.61, 233.08, 293.66], // Bb
    [87.31, 130.81, 174.61, 261.63], // F
    [130.81, 164.81, 196.0, 261.63], // C
  ],
  tech: [
    [123.47, 146.83, 185.0, 246.94], // Bm
    [98.0, 146.83, 196.0, 246.94], // G
    [146.83, 185.0, 220.0, 293.66], // D
    [110.0, 138.59, 164.81, 220.0], // A
  ],
  nature: [
    [130.81, 164.81, 196.0, 261.63], // C
    [110.0, 130.81, 164.81, 220.0], // Am
    [87.31, 130.81, 174.61, 220.0], // F
    [98.0, 146.83, 196.0, 246.94], // G
  ],
};

/**
 * Procedural 4-bar stereo soundtrack synthesizer producing warm chord progressions,
 * deep bass pulses, and soft kalimba-like arpeggios synchronized at 120 BPM so Shorts
 * feel lively without external stock music keys.
 */
export function synthesizeAmbientBedWav(mood: string, durationSec = 24): Buffer {
  const sampleRate = 22050;
  const numChannels = 2;
  const bitsPerSample = 16;
  const totalSamples = Math.max(sampleRate * 4, Math.round(sampleRate * durationSec));
  const dataSize = totalSamples * numChannels * (bitsPerSample / 8);
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE((sampleRate * numChannels * bitsPerSample) / 8, 28);
  buffer.writeUInt16LE((numChannels * bitsPerSample) / 8, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  const prog = MOOD_PROGRESSIONS[mood.toLowerCase()] ?? MOOD_PROGRESSIONS.dramatic;
  const fadeSamples = Math.min(totalSamples * 0.15, sampleRate * 1.0);
  const barSec = Math.max(2, durationSec / prog.length);
  const eighthSec = 0.25; // 120 BPM 8th-note grid

  let offset = 44;
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const barIdx = Math.floor(t / barSec) % prog.length;
    const chord = prog[barIdx];
    const barTime = t % barSec;

    // Crossfade smoothly at bar boundaries
    const barEnv =
      barTime < 0.08
        ? barTime / 0.08
        : barTime > barSec - 0.08
          ? (barSec - barTime) / 0.08
          : 1.0;

    let env = 1.0;
    if (i < fadeSamples) env = i / fadeSamples;
    else if (i > totalSamples - fadeSamples) env = (totalSamples - i) / fadeSamples;

    // 1. Warm bass root pulsing gently per beat (0.5s)
    const beatPhase = t % 0.5;
    const bassFreq = chord[0] * 0.5;
    const bassEnv = Math.exp(-beatPhase * 4.2);
    const bass = Math.sin(2 * Math.PI * bassFreq * t) * 0.34 * bassEnv;

    // 2. Soft stereo pad chord
    let padL = 0;
    let padR = 0;
    for (let c = 0; c < chord.length; c++) {
      const f = chord[c];
      const w = Math.sin(2 * Math.PI * f * t) * 0.5 + Math.sin(2 * Math.PI * (f * 1.003) * t) * 0.18;
      const panL = c % 2 === 0 ? 0.64 : 0.36;
      padL += w * panL;
      padR += w * (1 - panL);
    }
    padL = (padL / chord.length) * 0.28 * barEnv;
    padR = (padR / chord.length) * 0.28 * barEnv;

    // 3. Gentle marimba/kalimba arpeggio pluck on 8th-notes (2x octave)
    const stepIdx = Math.floor(t / eighthSec);
    const stepTime = t % eighthSec;
    const noteOrder = [0, 1, 2, 3, 2, 1, 3, 0];
    const arpFreq = chord[noteOrder[stepIdx % noteOrder.length]] * 2;
    const pluckEnv = Math.exp(-stepTime * 9.5);
    const arp =
      (Math.sin(2 * Math.PI * arpFreq * t) * 0.72 +
        Math.sin(2 * Math.PI * arpFreq * 2 * t) * 0.16) *
      pluckEnv *
      0.22;
    const arpPanL = stepIdx % 2 === 0 ? 0.62 : 0.38;

    const mixGain = 0.42 * env;
    const sL = Math.max(-1, Math.min(1, (bass + padL + arp * arpPanL) * mixGain));
    const sR = Math.max(-1, Math.min(1, (bass + padR + arp * (1 - arpPanL)) * mixGain));

    buffer.writeInt16LE(Math.round(sL * 32767), offset);
    buffer.writeInt16LE(Math.round(sR * 32767), offset + 2);
    offset += 4;
  }

  return buffer;
}

async function searchFreesoundCc0(mood: string): Promise<string | null> {
  if (!workerEnv.freesoundApiKey) return null;
  const query = MOOD_TO_FREESOUND_QUERY[mood.toLowerCase()] || mood || "ambient cinematic";
  try {
    const url = new URL("https://freesound.org/apiv2/search/text/");
    url.searchParams.set("query", query);
    url.searchParams.set("filter", 'duration:[20 TO 240] license:"Creative Commons 0"');
    url.searchParams.set("sort", "rating_desc");
    url.searchParams.set("fields", "id,name,duration,previews");
    url.searchParams.set("page_size", "5");

    const res = await fetch(url.toString(), {
      headers: { Authorization: `Token ${workerEnv.freesoundApiKey}` },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      results?: Array<{ previews?: { "preview-hq-mp3"?: string; "preview-lq-mp3"?: string } }>;
    };
    const hit = json.results?.[0];
    return hit?.previews?.["preview-hq-mp3"] || hit?.previews?.["preview-lq-mp3"] || null;
  } catch {
    return null;
  }
}

export async function resolveBackgroundMusicUrl(params: {
  userId: string;
  projectId: string;
  mood: string;
  existingLibraryMusicUrl?: string;
}): Promise<{ url: string; source: "library" | "freesound" | "synthesized" }> {
  if (params.existingLibraryMusicUrl) {
    return { url: params.existingLibraryMusicUrl, source: "library" };
  }

  const freesoundUrl = await searchFreesoundCc0(params.mood);
  if (freesoundUrl) {
    return { url: freesoundUrl, source: "freesound" };
  }

  const wavBuf = synthesizeAmbientBedWav(params.mood, 20);
  const uploaded = await uploadRenderAsset({
    userId: params.userId,
    projectId: params.projectId,
    filename: `ambient-${params.mood.toLowerCase().replace(/[^a-z0-9_-]/g, "") || "bed"}.wav`,
    filePathOrBuffer: wavBuf,
    contentType: "audio/wav",
  });
  return { url: uploaded.publicUrl, source: "synthesized" };
}
