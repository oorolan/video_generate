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

const MOOD_ROOT_HZ: Record<string, number[]> = {
  dramatic: [110.0, 130.81, 164.81, 220.0], // A minor pad
  mystery: [98.0, 116.54, 146.83, 196.0], // G minor pad
  celestial: [130.81, 164.81, 196.0, 261.63], // C major open
  energy: [146.83, 185.0, 220.0, 293.66], // D major bright
  tech: [123.47, 146.83, 185.0, 246.94], // B minor
  nature: [130.81, 155.56, 196.0, 233.08], // C soft pad
};

/**
 * Cleanroom procedural stereo WAV synthesizer producing a gentle, looping
 * ambient chord bed so Shorts always have non-fatiguing background music
 * even when no external stock music API key is configured.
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

  const chord = MOOD_ROOT_HZ[mood.toLowerCase()] ?? MOOD_ROOT_HZ.dramatic;
  const fadeSamples = sampleRate * 1.5;

  let offset = 44;
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const lfo = 0.72 + 0.28 * Math.sin(2 * Math.PI * 0.12 * t);
    const pulse = 0.85 + 0.15 * Math.sin(2 * Math.PI * 0.5 * t);

    let env = 1.0;
    if (i < fadeSamples) env = i / fadeSamples;
    else if (i > totalSamples - fadeSamples) env = (totalSamples - i) / fadeSamples;

    let left = 0;
    let right = 0;
    for (let c = 0; c < chord.length; c++) {
      const freq = chord[c];
      const partial =
        Math.sin(2 * Math.PI * freq * t) * 0.55 +
        Math.sin(2 * Math.PI * freq * 2 * t) * 0.15;
      const panL = c % 2 === 0 ? 0.65 : 0.35;
      const panR = 1 - panL;
      left += partial * panL;
      right += partial * panR;
    }

    const gain = 0.16 * env * lfo * pulse;
    const sL = Math.max(-1, Math.min(1, (left / chord.length) * gain));
    const sR = Math.max(-1, Math.min(1, (right / chord.length) * gain));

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
