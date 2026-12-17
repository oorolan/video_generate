import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { TtsProvider, WordTiming } from "@video-gen/shared";
import ffmpegStatic from "ffmpeg-static";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { getActiveUserKeys } from "../userKeysContext.js";
import { measureAudioDurationSec } from "./whisper.js";

const execFileAsync = promisify(execFile);

export interface TtsSynthesisResult {
  audioPath: string;
  wordBoundaries: WordTiming[];
}

/**
 * Split long narration scripts cleanly at sentence boundaries so Edge-TTS
 * WebSockets and OpenAI TTS endpoints never reject >3k-4k character payloads.
 */
export function splitTextIntoTtsChunks(text: string, maxChars = 2400): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const sentences = clean.split(/(?<=[.!?…])\s+/);
  const chunks: string[] = [];
  let current = "";

  const pushOversized = (part: string) => {
    let remaining = part.trim();
    while (remaining.length > maxChars) {
      let cut = remaining.lastIndexOf(" ", maxChars);
      if (cut < Math.floor(maxChars * 0.5)) cut = maxChars;
      chunks.push(remaining.slice(0, cut).trim());
      remaining = remaining.slice(cut).trim();
    }
    if (remaining) current = remaining;
  };

  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      pushOversized(sentence);
      continue;
    }
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length > maxChars) {
      if (current) chunks.push(current);
      current = sentence;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks.filter(Boolean);
}

async function concatAudioFiles(parts: string[], outPath: string): Promise<void> {
  const ffmpegPath = ffmpegStatic as unknown as string;
  if (!ffmpegPath || parts.length === 0) return;
  const ins: string[] = [];
  const streams: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    ins.push("-i", parts[i]);
    streams.push(`[${i}:a]`);
  }
  const filter = `${streams.join("")}concat=n=${parts.length}:v=0:a=1[aout]`;
  await execFileAsync(ffmpegPath, [
    "-y",
    ...ins,
    "-filter_complex",
    filter,
    "-map",
    "[aout]",
    "-c:a",
    "libmp3lame",
    "-b:a",
    "96k",
    outPath,
  ]);
}

export interface VoiceSynthesisOptions {
  speed?: number; // 0.75 - 1.35
  stability?: number; // ElevenLabs 0..1
  style?: number; // ElevenLabs 0..1
}

function toEdgeRate(speed?: number): string | undefined {
  if (!speed || Math.abs(speed - 1) < 0.02) return undefined;
  const pct = Math.round((speed - 1) * 100);
  const clamped = Math.max(-40, Math.min(50, pct));
  return `${clamped >= 0 ? "+" : ""}${clamped}%`;
}

export async function synthesizeVoice(params: {
  text: string;
  provider: TtsProvider;
  voiceId: string;
  outDir: string;
  options?: VoiceSynthesisOptions;
}): Promise<TtsSynthesisResult> {
  const keys = getActiveUserKeys();
  const opts = params.options ?? {};
  if (params.provider === "openai" && keys.openaiApiKey) {
    return synthesizeOpenAi(params.text, params.voiceId, params.outDir, keys.openaiApiKey, opts);
  }
  if (params.provider === "elevenlabs" && keys.elevenlabsApiKey) {
    return synthesizeElevenLabs(params.text, params.voiceId, params.outDir, keys.elevenlabsApiKey, opts);
  }
  return synthesizeEdgeTts(params.text, params.voiceId || "es-MX-DaliaNeural", params.outDir, opts);
}

async function synthesizeEdgeSingleChunk(
  text: string,
  voiceId: string,
  outPath: string,
  options?: VoiceSynthesisOptions,
): Promise<WordTiming[]> {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voiceId, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, {
    wordBoundaryEnabled: true,
  });

  const rate = toEdgeRate(options?.speed);
  const { audioStream, metadataStream } = tts.toStream(text, rate ? { rate } : undefined);
  const audioChunks: Buffer[] = [];
  const wordBoundaries: WordTiming[] = [];

  await new Promise<void>((resolve, reject) => {
    audioStream.on("data", (chunk: Buffer) => audioChunks.push(chunk));
    audioStream.on("error", reject);

    if (metadataStream) {
      metadataStream.on("data", (raw: Buffer | string) => {
        try {
          const parsed = JSON.parse(raw.toString()) as {
            Metadata?: Array<{
              Type?: string;
              Data?: { Offset?: number; Duration?: number; text?: { Text?: string } };
            }>;
          };
          for (const item of parsed.Metadata ?? []) {
            if (item.Type === "WordBoundary" && item.Data?.text?.Text) {
              const startMs = Math.round((item.Data.Offset ?? 0) / 10_000);
              const durMs = Math.round((item.Data.Duration ?? 250_000) / 10_000);
              wordBoundaries.push({
                word: item.Data.text.Text,
                startMs,
                endMs: startMs + Math.max(80, durMs),
              });
            }
          }
        } catch {
          // Ignore partial metadata frames
        }
      });
    }

    audioStream.on("end", () => resolve());
  });

  await writeFile(outPath, Buffer.concat(audioChunks));
  return wordBoundaries;
}

async function synthesizeEdgeTts(
  text: string,
  voiceId: string,
  outDir: string,
  options?: VoiceSynthesisOptions,
): Promise<TtsSynthesisResult> {
  const outPath = path.join(outDir, "voiceover.mp3");
  const chunks = splitTextIntoTtsChunks(text, 2400);

  if (chunks.length <= 1) {
    const wordBoundaries = await synthesizeEdgeSingleChunk(chunks[0] || text, voiceId, outPath, options);
    return { audioPath: outPath, wordBoundaries };
  }

  const partPaths: string[] = [];
  const allBoundaries: WordTiming[] = [];
  let offsetMs = 0;

  for (let i = 0; i < chunks.length; i++) {
    const partPath = path.join(outDir, `voiceover-part-${i}.mp3`);
    const boundaries = await synthesizeEdgeSingleChunk(chunks[i], voiceId, partPath, options);
    const durSec = await measureAudioDurationSec(partPath);
    for (const b of boundaries) {
      allBoundaries.push({
        word: b.word,
        startMs: b.startMs + offsetMs,
        endMs: b.endMs + offsetMs,
      });
    }
    offsetMs += Math.round(durSec * 1000);
    partPaths.push(partPath);
  }

  await concatAudioFiles(partPaths, outPath);
  return { audioPath: outPath, wordBoundaries: allBoundaries };
}

async function synthesizeOpenAi(
  text: string,
  voiceId: string,
  outDir: string,
  apiKey: string,
  options?: VoiceSynthesisOptions,
): Promise<TtsSynthesisResult> {
  const outPath = path.join(outDir, "voiceover.mp3");
  const chunks = splitTextIntoTtsChunks(text, 3500);
  const partPaths: string[] = [];
  const speed = options?.speed ? Math.max(0.75, Math.min(1.5, options.speed)) : 1;

  for (let i = 0; i < Math.max(1, chunks.length); i++) {
    const input = chunks[i] || text;
    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts",
        voice: voiceId || "alloy",
        input,
        speed,
        format: "mp3",
      }),
    });
    if (!res.ok) {
      throw new Error(`OpenAI TTS error (${res.status}): ${await res.text()}`);
    }
    const target = chunks.length <= 1 ? outPath : path.join(outDir, `voiceover-part-${i}.mp3`);
    const buf = Buffer.from(await res.arrayBuffer());
    await writeFile(target, buf);
    partPaths.push(target);
  }

  if (partPaths.length > 1) {
    await concatAudioFiles(partPaths, outPath);
  }
  return { audioPath: outPath, wordBoundaries: [] };
}

async function synthesizeElevenLabs(
  text: string,
  voiceId: string,
  outDir: string,
  apiKey: string,
  options?: VoiceSynthesisOptions,
): Promise<TtsSynthesisResult> {
  const targetVoice = voiceId || "21m00Tcm4TlvDq8ikWAM";
  const voiceSettings: Record<string, number> = {
    stability: typeof options?.stability === "number" ? Math.max(0, Math.min(1, options.stability)) : 0.5,
    similarity_boost: 0.75,
    style: typeof options?.style === "number" ? Math.max(0, Math.min(1, options.style)) : 0.15,
  };
  if (typeof options?.speed === "number") {
    voiceSettings.speed = Math.max(0.7, Math.min(1.2, options.speed));
  }

  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${targetVoice}`, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      text,
      model_id: "eleven_multilingual_v2",
      voice_settings: voiceSettings,
    }),
  });
  if (!res.ok) {
    throw new Error(`ElevenLabs TTS error (${res.status}): ${await res.text()}`);
  }
  const outPath = path.join(outDir, "voiceover.mp3");
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(outPath, buf);
  return { audioPath: outPath, wordBoundaries: [] };
}
