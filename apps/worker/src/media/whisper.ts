import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { WordTiming } from "@video-gen/shared";
import { resolveFfmpegPath } from "./ffmpegPath.js";
import { workerEnv } from "../env.js";
import { getActiveUserKeys } from "../userKeysContext.js";
import { alignWordsToScript } from "./captionAligner.js";

const execFileAsync = promisify(execFile);

export interface WhisperCppJsonPayload {
  transcription?: Array<{
    text?: string;
    tokens?: Array<{
      text?: string;
      offsets?: { from: number; to: number };
    }>;
  }>;
}

/**
 * Parses `whisper.cpp` `-ojf` JSON output into clean word timings, stripping
 * control tokens like `[_BEG_]` or `[BLANK_AUDIO]`.
 */
export function parseWhisperCppJsonTokens(
  parsed: WhisperCppJsonPayload,
  offsetMs = 0,
): WordTiming[] {
  const words: WordTiming[] = [];
  for (const seg of parsed.transcription ?? []) {
    for (const tok of seg.tokens ?? []) {
      const raw = typeof tok.text === "string" ? tok.text.trim() : "";
      if (!raw || raw.startsWith("[") || raw.endsWith("]") || !tok.offsets) continue;
      const startMs = offsetMs + Math.max(0, Math.round(tok.offsets.from));
      const endMs =
        offsetMs + Math.max(Math.round(tok.offsets.from) + 60, Math.round(tok.offsets.to));
      words.push({ word: raw, startMs, endMs });
    }
  }
  return words;
}

/**
 * Transcodes input audio to 16kHz mono PCM WAV via FFmpeg and runs offline
 * `whisper.cpp` (`whisper-cli.exe`) to extract exact millisecond word timings.
 */
export async function transcribeAudioWithWhisperCpp(params: {
  audioPath: string;
  language?: string;
  offsetMs?: number;
  binPath?: string;
  modelPath?: string;
}): Promise<{ text: string; words: WordTiming[] } | null> {
  const binPath = params.binPath?.trim() || workerEnv.whisperCppBin;
  const modelPath = params.modelPath?.trim() || workerEnv.whisperCppModel;
  if (!binPath || !modelPath || !existsSync(binPath) || !existsSync(modelPath)) {
    return null;
  }

  const ffmpegPath = resolveFfmpegPath();
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "vf-whisper-"));
  const wavPath = path.join(tmpDir, "audio16k.wav");
  const outBase = path.join(tmpDir, "out");
  const lang = (params.language || "es").slice(0, 2).toLowerCase() || "auto";

  try {
    await execFileAsync(
      ffmpegPath,
      ["-y", "-i", params.audioPath, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wavPath],
      { timeout: 60_000 },
    );

    await execFileAsync(
      binPath,
      ["-m", modelPath, "-f", wavPath, "-l", lang, "-ojf", "-of", outBase],
      { timeout: 120_000 },
    );

    const jsonRaw = await readFile(`${outBase}.json`, "utf8");
    const parsed = JSON.parse(jsonRaw) as WhisperCppJsonPayload;
    const words = parseWhisperCppJsonTokens(parsed, params.offsetMs ?? 0);
    if (words.length === 0) return null;

    const fullText =
      (parsed.transcription ?? [])
        .map((s) => (s.text || "").trim())
        .filter(Boolean)
        .join(" ")
        .trim() || words.map((w) => w.word).join(" ");

    return { text: fullText, words };
  } catch (err) {
    console.warn(
      "[whisper.cpp] Error al transcribir localmente, usando fallback:",
      err instanceof Error ? err.message : String(err),
    );
    return null;
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function measureAudioDurationSec(audioPath: string): Promise<number> {
  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath) return 30;
  try {
    // ffmpeg -i <file> prints "Duration: HH:MM:SS.xx" to stderr and exits non-zero when no output is given
    await execFileAsync(ffmpegPath, ["-i", audioPath]);
    return 30;
  } catch (err) {
    const stderr = String((err as { stderr?: string }).stderr || "");
    const match = stderr.match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/);
    if (match) {
      const hours = Number(match[1]);
      const mins = Number(match[2]);
      const secs = Number(match[3]);
      return Math.max(1, hours * 3600 + mins * 60 + secs);
    }
    return 30;
  }
}

export function estimateWordTimings(text: string, durationSec: number): WordTiming[] {
  const tokens = text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return [];

  const totalMs = Math.max(1000, Math.round(durationSec * 1000));
  const weights = tokens.map((w) => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, "").length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  let cursor = 0;
  return tokens.map((word, idx) => {
    const sliceMs = Math.round((weights[idx] / totalWeight) * totalMs);
    const startMs = cursor;
    const endMs = idx === tokens.length - 1 ? totalMs : Math.min(totalMs, cursor + sliceMs);
    cursor = endMs;
    return { word, startMs, endMs: Math.max(startMs + 60, endMs) };
  });
}

export async function alignAudioSubtitles(params: {
  audioPath: string;
  text: string;
  durationSec: number;
  wordBoundaries: WordTiming[];
  language?: string;
}): Promise<{
  alignmentMethod: "whisper_cpp" | "openai_whisper" | "estimated";
  words: WordTiming[];
}> {
  if (workerEnv.whisperMode === "local_whisper") {
    const localRes = await transcribeAudioWithWhisperCpp({
      audioPath: params.audioPath,
      language: params.language,
    });
    if (localRes && localRes.words.length > 0) {
      return {
        alignmentMethod: "whisper_cpp",
        words: alignWordsToScript(params.text, localRes.words, params.durationSec),
      };
    }
  }

  const openaiKey = getActiveUserKeys().openaiApiKey || workerEnv.openaiApiKey;
  if (openaiKey && (workerEnv.whisperMode === "openai_whisper" || workerEnv.whisperMode === "estimated")) {
    try {
      const audioBytes = await readFile(params.audioPath);
      if (audioBytes.byteLength < 24 * 1024 * 1024) {
        const form = new FormData();
        form.append("file", new Blob([audioBytes], { type: "audio/mpeg" }), "voiceover.mp3");
        form.append("model", "whisper-1");
        form.append("response_format", "verbose_json");
        form.append("timestamp_granularities[]", "word");

        const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
          method: "POST",
          headers: { Authorization: `Bearer ${openaiKey}` },
          body: form,
        });
        if (res.ok) {
          const json = (await res.json()) as {
            words?: Array<{ word: string; start: number; end: number }>;
          };
          if (json.words && json.words.length > 0) {
            const rawWords = json.words.map((w) => ({
              word: w.word,
              startMs: Math.round(w.start * 1000),
              endMs: Math.round(w.end * 1000),
            }));
            return {
              alignmentMethod: "openai_whisper",
              words: alignWordsToScript(params.text, rawWords, params.durationSec),
            };
          }
        }
      }
    } catch {
      // Fallback below
    }
  }

  if (params.wordBoundaries.length >= 3) {
    return {
      alignmentMethod: "estimated",
      words: alignWordsToScript(params.text, params.wordBoundaries, params.durationSec),
    };
  }

  return {
    alignmentMethod: "estimated",
    words: estimateWordTimings(params.text, params.durationSec),
  };
}
