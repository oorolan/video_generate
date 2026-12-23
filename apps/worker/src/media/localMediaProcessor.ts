import { execFile } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { promisify } from "node:util";
import {
  isLocalAssetUri,
  type RemotionVideoProps,
  type SilenceTrimMode,
  type WordTiming,
} from "@video-gen/shared";
import { resolveLocalAssetFsPath } from "@video-gen/shared/localMediaNode";
import { z } from "zod";
import { generateStructuredJson } from "../agents/geminiClient.js";
import { workerEnv } from "../env.js";
import { getActiveUserKeys } from "../userKeysContext.js";
import { resolveFfmpegPath } from "./ffmpegPath.js";
import {
  estimateWordTimings,
  measureAudioDurationSec,
  transcribeAudioWithWhisperCpp,
} from "./whisper.js";

const execFileAsync = promisify(execFile);

export interface ProbedMediaInfo {
  durationSec: number;
  width?: number;
  height?: number;
  hasAudio: boolean;
  hasVideo: boolean;
}

export interface SttAudioChunk {
  path: string;
  durationSec: number;
  offsetSec: number;
}

export interface KeepSegment {
  startSec: number;
  endSec: number;
}

export interface SilenceAnalysisResult {
  keepSegments: KeepSegment[];
  originalSec: number;
  keptSec: number;
  savedSec: number;
}

/**
 * Parses FFmpeg `silencedetect` stderr lines into contiguous spoken segments,
 * expanding slightly around each cut (`paddingSec`) so speech transitions feel natural.
 */
export function parseSilenceIntervalsFromFfmpeg(
  stderr: string,
  totalDurationSec: number,
  paddingSec = 0.14,
): SilenceAnalysisResult {
  const safeTotal = Math.max(0.5, totalDurationSec);
  const silences: Array<{ start: number; end: number }> = [];
  let pendingStart: number | null = null;

  for (const line of stderr.split(/\r?\n/)) {
    const startM = line.match(/silence_start:\s*([\d.]+)/);
    if (startM) {
      pendingStart = Math.max(0, Math.min(safeTotal, Number(startM[1])));
      continue;
    }
    const endM = line.match(/silence_end:\s*([\d.]+)/);
    if (endM) {
      const endVal = Math.max(0, Math.min(safeTotal, Number(endM[1])));
      const s = pendingStart !== null ? Math.min(pendingStart, endVal) : 0;
      silences.push({ start: s, end: endVal });
      pendingStart = null;
    }
  }
  if (pendingStart !== null && pendingStart < safeTotal) {
    silences.push({ start: pendingStart, end: safeTotal });
  }

  if (silences.length === 0) {
    return {
      keepSegments: [{ startSec: 0, endSec: Number(safeTotal.toFixed(3)) }],
      originalSec: safeTotal,
      keptSec: safeTotal,
      savedSec: 0,
    };
  }

  const rawKept: KeepSegment[] = [];
  let cursor = 0;
  for (const sil of silences) {
    if (sil.start > cursor + 0.05) {
      rawKept.push({ startSec: cursor, endSec: sil.start });
    }
    cursor = Math.max(cursor, sil.end);
  }
  if (cursor < safeTotal - 0.05) {
    rawKept.push({ startSec: cursor, endSec: safeTotal });
  }

  const padded = rawKept
    .map((seg) => ({
      startSec: Number(Math.max(0, seg.startSec - paddingSec).toFixed(3)),
      endSec: Number(Math.min(safeTotal, seg.endSec + paddingSec).toFixed(3)),
    }))
    .filter((seg) => seg.endSec - seg.startSec >= 0.25);

  const merged: KeepSegment[] = [];
  for (const seg of padded) {
    const last = merged[merged.length - 1];
    if (last && seg.startSec <= last.endSec + 0.08) {
      last.endSec = Math.max(last.endSec, seg.endSec);
    } else {
      merged.push({ ...seg });
    }
  }

  const keptSec = merged.reduce((sum, s) => sum + (s.endSec - s.startSec), 0);
  if (merged.length === 0 || keptSec < Math.min(1.0, safeTotal * 0.08)) {
    return {
      keepSegments: [{ startSec: 0, endSec: Number(safeTotal.toFixed(3)) }],
      originalSec: safeTotal,
      keptSec: safeTotal,
      savedSec: 0,
    };
  }

  return {
    keepSegments: merged,
    originalSec: safeTotal,
    keptSec: Number(keptSec.toFixed(3)),
    savedSec: Number(Math.max(0, safeTotal - keptSec).toFixed(3)),
  };
}

export async function detectSpokenSegmentsWithFfmpeg(params: {
  absPath: string;
  durationSec: number;
  mode: SilenceTrimMode;
}): Promise<SilenceAnalysisResult> {
  if (params.mode === "off") {
    return {
      keepSegments: [{ startSec: 0, endSec: Number(params.durationSec.toFixed(3)) }],
      originalSec: params.durationSec,
      keptSec: params.durationSec,
      savedSec: 0,
    };
  }
  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath) {
    return {
      keepSegments: [{ startSec: 0, endSec: Number(params.durationSec.toFixed(3)) }],
      originalSec: params.durationSec,
      keptSec: params.durationSec,
      savedSec: 0,
    };
  }

  const noiseDb = params.mode === "dynamic" ? -30 : -32;
  const minSilenceSec = params.mode === "dynamic" ? 0.5 : 0.8;
  const paddingSec = params.mode === "dynamic" ? 0.1 : 0.14;

  let stderr = "";
  try {
    const res = await execFileAsync(ffmpegPath, [
      "-v",
      "info",
      "-i",
      params.absPath,
      "-af",
      `silencedetect=noise=${noiseDb}dB:d=${minSilenceSec}`,
      "-vn",
      "-f",
      "null",
      "-",
    ]);
    stderr = res.stderr || "";
  } catch (err) {
    stderr = String((err as { stderr?: string }).stderr || "");
  }

  return parseSilenceIntervalsFromFfmpeg(stderr, params.durationSec, paddingSec);
}

/**
 * Trims silence intervals, optionally denoises mic audio (`highpass` + `afftdn`),
 * and downscales >1080p/VFR video to clean 30fps H.264 proxies in batched passes
 * so Chromium/OffthreadVideo renders long 15-30 min timelines cleanly and fast.
 */
export async function buildCleanedTrimmedMedia(params: {
  absPath: string;
  durationSec: number;
  width?: number;
  height?: number;
  hasAudio: boolean;
  hasVideo: boolean;
  keepSegments: KeepSegment[];
  targetMaxDim?: number;
  denoiseAudio: boolean;
  optimizeHeavyClips: boolean;
  workDir: string;
  outPath: string;
  shouldCancel?: () => Promise<boolean>;
}): Promise<{ outPath: string; modified: boolean; finalDurationSec: number }> {
  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath || params.keepSegments.length === 0) {
    return { outPath: params.absPath, modified: false, finalDurationSec: params.durationSec };
  }

  const first = params.keepSegments[0]!;
  const last = params.keepSegments[params.keepSegments.length - 1]!;
  const hasSilenceCuts =
    params.keepSegments.length > 1 ||
    first.startSec > 0.25 ||
    params.durationSec - last.endSec > 0.25;

  const maxDim = params.targetMaxDim ?? 1920;
  const needsProxyScale =
    params.optimizeHeavyClips &&
    params.hasVideo &&
    ((params.width ?? 0) > maxDim || (params.height ?? 0) > maxDim);

  const shouldProcess =
    hasSilenceCuts || needsProxyScale || (params.denoiseAudio && params.hasAudio);

  if (!shouldProcess) {
    return { outPath: params.absPath, modified: false, finalDurationSec: params.durationSec };
  }

  const encodeBatch = async (batch: KeepSegment[], destPath: string) => {
    const filterParts: string[] = [];
    const concatInputs: string[] = [];
    const audioCleanChain = params.denoiseAudio
      ? "highpass=f=85,afftdn=nf=-25,"
      : "";
    const videoScale = needsProxyScale
      ? `scale='if(gt(iw,ih),min(iw,${maxDim}),-2)':'if(gt(iw,ih),-2,min(ih,${maxDim}))':flags=lanczos,`
      : "";

    for (let i = 0; i < batch.length; i++) {
      const seg = batch[i]!;
      const segDur = Math.max(0.15, seg.endSec - seg.startSec);
      const fadeOutStart = Math.max(0.02, Number((segDur - 0.018).toFixed(3)));
      if (params.hasVideo) {
        filterParts.push(
          `[0:v]trim=start=${seg.startSec.toFixed(3)}:end=${seg.endSec.toFixed(3)},setpts=PTS-STARTPTS,${videoScale}scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=30,format=yuv420p[v${i}]`,
        );
        concatInputs.push(`[v${i}]`);
      }
      if (params.hasAudio) {
        filterParts.push(
          `[0:a]atrim=start=${seg.startSec.toFixed(3)}:end=${seg.endSec.toFixed(3)},asetpts=PTS-STARTPTS,${audioCleanChain}aresample=48000,aformat=channel_layouts=stereo,afade=t=in:st=0:d=0.015,afade=t=out:st=${fadeOutStart}:d=0.015[a${i}]`,
        );
        concatInputs.push(`[a${i}]`);
      }
    }

    const vFlag = params.hasVideo ? 1 : 0;
    const aFlag = params.hasAudio ? 1 : 0;
    const mapOutputs = `${vFlag ? "[vout]" : ""}${aFlag ? "[aout]" : ""}`;
    filterParts.push(`${concatInputs.join("")}concat=n=${batch.length}:v=${vFlag}:a=${aFlag}${mapOutputs}`);

    const args = ["-y", "-i", params.absPath, "-filter_complex", filterParts.join(";")];
    if (params.hasVideo) {
      args.push("-map", "[vout]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p");
    }
    if (params.hasAudio) {
      args.push("-map", "[aout]");
      if (params.hasVideo) {
        args.push("-c:a", "aac", "-b:a", "192k");
      } else {
        args.push("-c:a", "libmp3lame", "-b:a", "192k");
      }
    }
    if (params.hasVideo) {
      args.push("-movflags", "+faststart");
    }
    args.push(destPath);
    await execFileAsync(ffmpegPath, args);
  };

  const BATCH_SIZE = 14;
  if (params.keepSegments.length <= BATCH_SIZE) {
    if (params.shouldCancel && (await params.shouldCancel())) {
      throw new Error("JOB_CANCELLED_BY_USER");
    }
    await encodeBatch(params.keepSegments, params.outPath);
  } else {
    const ext = params.hasVideo ? ".mp4" : ".mp3";
    const batchFiles: string[] = [];
    for (let start = 0; start < params.keepSegments.length; start += BATCH_SIZE) {
      if (params.shouldCancel && (await params.shouldCancel())) {
        throw new Error("JOB_CANCELLED_BY_USER");
      }
      const slice = params.keepSegments.slice(start, start + BATCH_SIZE);
      const partOut = path.join(params.workDir, `trim-part-${String(batchFiles.length).padStart(3, "0")}${ext}`);
      await encodeBatch(slice, partOut);
      batchFiles.push(partOut);
    }
    const listFile = path.join(params.workDir, `trim-concat-${Date.now()}.txt`);
    await writeFile(
      listFile,
      batchFiles.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n"),
      "utf8",
    );
    await execFileAsync(ffmpegPath, [
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listFile,
      "-c",
      "copy",
      params.outPath,
    ]);
  }

  const finalDur = await measureAudioDurationSec(params.outPath).catch(() =>
    params.keepSegments.reduce((s, seg) => s + (seg.endSec - seg.startSec), 0),
  );
  return {
    outPath: params.outPath,
    modified: true,
    finalDurationSec: Math.max(0.5, finalDur),
  };
}

const GeminiTranscriptionChunkSchema = z.object({
  text: z.string().default(""),
  segments: z
    .array(
      z.object({
        startSec: z.number().min(0),
        endSec: z.number().min(0),
        text: z.string(),
      }),
    )
    .default([]),
});

function mimeTypeFromExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".mp4":
    case ".m4v":
      return "video/mp4";
    case ".mov":
      return "video/quicktime";
    case ".webm":
      return "video/webm";
    case ".mkv":
      return "video/x-matroska";
    case ".mp3":
      return "audio/mpeg";
    case ".wav":
      return "audio/wav";
    case ".m4a":
      return "audio/mp4";
    case ".ogg":
    case ".opus":
      return "audio/ogg";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".svg":
      return "image/svg+xml";
    default:
      return "application/octet-stream";
  }
}

export async function probeMediaFileWithFfmpeg(absPath: string): Promise<ProbedMediaInfo> {
  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath) {
    return { durationSec: 8, hasAudio: false, hasVideo: true };
  }
  let stderr = "";
  try {
    await execFileAsync(ffmpegPath, ["-i", absPath]);
  } catch (err) {
    stderr = String((err as { stderr?: string }).stderr || "");
  }

  const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/);
  const durationSec = durMatch
    ? Math.max(0.5, Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]))
    : 8;

  const hasAudio = /Stream\s+#\d+:\d+[^:]*:\s*Audio:/i.test(stderr);
  const hasVideo = /Stream\s+#\d+:\d+[^:]*:\s*Video:/i.test(stderr);
  const resMatch = stderr.match(/Video:[^\n]*?(\d{2,5})x(\d{2,5})/);
  const width = resMatch ? Number(resMatch[1]) : undefined;
  const height = resMatch ? Number(resMatch[2]) : undefined;

  return { durationSec, width, height, hasAudio, hasVideo };
}

/**
 * Extracts and concatenates audio from a list of clips (preserving exact clip duration
 * with silence when a visual clip is muted) so master audio never drifts from video cuts.
 */
export async function buildMasterAudioFromClips(params: {
  clips: Array<{ absPath: string; durationSec: number; hasAudio: boolean }>;
  outPath: string;
  workDir: string;
}): Promise<string> {
  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath) {
    throw new Error("FFmpeg no está disponible para extraer audio de los videos subidos.");
  }

  const segmentPaths: string[] = [];
  for (let i = 0; i < params.clips.length; i++) {
    const clip = params.clips[i]!;
    const segOut = path.join(params.workDir, `seg-${String(i).padStart(3, "0")}.wav`);
    const safeDur = Math.max(0.5, Number(clip.durationSec.toFixed(3)));
    if (clip.hasAudio) {
      await execFileAsync(ffmpegPath, [
        "-y",
        "-i",
        clip.absPath,
        "-vn",
        "-af",
        `apad,atrim=duration=${safeDur},aresample=48000,aformat=channel_layouts=stereo`,
        "-c:a",
        "pcm_s16le",
        segOut,
      ]);
    } else {
      await execFileAsync(ffmpegPath, [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=48000:cl=stereo",
        "-t",
        String(safeDur),
        "-c:a",
        "pcm_s16le",
        segOut,
      ]);
    }
    segmentPaths.push(segOut);
  }

  if (segmentPaths.length === 1) {
    await execFileAsync(ffmpegPath, [
      "-y",
      "-i",
      segmentPaths[0]!,
      "-c:a",
      "libmp3lame",
      "-b:a",
      "192k",
      params.outPath,
    ]);
    return params.outPath;
  }

  const listFile = path.join(params.workDir, "concat-audio.txt");
  const { writeFile } = await import("node:fs/promises");
  await writeFile(
    listFile,
    segmentPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"),
    "utf8",
  );
  await execFileAsync(ffmpegPath, [
    "-y",
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    listFile,
    "-c:a",
    "libmp3lame",
    "-b:a",
    "192k",
    params.outPath,
  ]);
  return params.outPath;
}

/**
 * Normalizes any uploaded audio file (or splits a master audio file) into <= 8-min mono 16kHz MP3 chunks
 * so OpenAI Whisper (25 MB limit) and Gemini inline audio handle up to 30-min videos reliably.
 */
export async function extractAudioChunksForStt(params: {
  inputPath: string;
  outDir: string;
  chunkSec?: number;
}): Promise<SttAudioChunk[]> {
  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath) return [];
  await mkdir(params.outDir, { recursive: true });
  const activeKeys = getActiveUserKeys();
  const hasOpenAi = Boolean(activeKeys.openaiApiKey || workerEnv.openaiApiKey);
  const chunkSec = params.chunkSec ?? (hasOpenAi ? 420 : 120);
  const pattern = path.join(params.outDir, "chunk-%03d.mp3");

  await execFileAsync(ffmpegPath, [
    "-y",
    "-i",
    params.inputPath,
    "-vn",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-b:a",
    "48k",
    "-f",
    "segment",
    "-segment_time",
    String(chunkSec),
    "-reset_timestamps",
    "1",
    pattern,
  ]);

  const files = (await readdir(params.outDir))
    .filter((f) => f.startsWith("chunk-") && f.endsWith(".mp3"))
    .sort();

  const chunks: SttAudioChunk[] = [];
  let offsetSec = 0;
  for (const file of files) {
    const full = path.join(params.outDir, file);
    const dur = await measureAudioDurationSec(full);
    chunks.push({ path: full, durationSec: dur, offsetSec });
    offsetSec += dur;
  }
  return chunks;
}

async function transcribeChunkWithOpenAi(
  chunk: SttAudioChunk,
  language: string,
  apiKey: string,
): Promise<{ text: string; words: WordTiming[] } | null> {
  try {
    const audioBytes = await readFile(chunk.path);
    const form = new FormData();
    form.append("file", new Blob([audioBytes], { type: "audio/mpeg" }), path.basename(chunk.path));
    form.append("model", "whisper-1");
    form.append("language", language.slice(0, 2));
    form.append("response_format", "verbose_json");
    form.append("timestamp_granularities[]", "word");

    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      text?: string;
      words?: Array<{ word: string; start: number; end: number }>;
    };
    const offsetMs = Math.round(chunk.offsetSec * 1000);
    const words: WordTiming[] = (json.words ?? [])
      .map((w) => {
        const startMs = offsetMs + Math.max(0, Math.round(w.start * 1000));
        const endMs = offsetMs + Math.max(Math.round(w.start * 1000) + 60, Math.round(w.end * 1000));
        return { word: w.word.trim(), startMs, endMs };
      })
      .filter((w) => w.word.length > 0);
    return { text: (json.text || "").trim(), words };
  } catch {
    return null;
  }
}

async function transcribeChunkWithGemini(
  chunk: SttAudioChunk,
  language: string,
): Promise<{ text: string; words: WordTiming[] } | null> {
  const activeKeys = getActiveUserKeys();
  if (!activeKeys.geminiApiKey) return null;

  const audioBase64 = (await readFile(chunk.path)).toString("base64");
  try {
    const { data: parsed } = await generateStructuredJson({
      systemPrompt:
        "Eres un transcriptor preciso palabra por palabra. Devuelve estrictamente JSON con 'text' y 'segments' ({startSec, endSec, text}).",
      userPrompt: `Transcribe literalmente todo lo hablado en este tramo de ${chunk.durationSec.toFixed(1)}s (idioma esperado: ${language}). Si hay silencio o ruido sin voz, devuelve segmentos vacíos. Divide la transcripción en frases cortas de 1.5 a 3.5 segundos con startSec y endSec precisos (entre 0 y ${chunk.durationSec.toFixed(1)}) respecto al instante real en que se habla cada frase (sin incluir silencios largos).`,
      schema: GeminiTranscriptionChunkSchema,
      inlineParts: [{ mimeType: "audio/mp3", data: audioBase64 }],
      temperature: 0.1,
      maxOutputTokens: 8192,
      timeoutMs: 90_000,
    });

    const offsetMs = Math.round(chunk.offsetSec * 1000);
    const words: WordTiming[] = [];

    if (parsed.segments.length > 0) {
      for (const seg of parsed.segments) {
        const clean = seg.text.trim();
        if (!clean) continue;
        const clampedStart = Math.max(0, Math.min(chunk.durationSec, seg.startSec));
        const clampedEnd = Math.max(clampedStart + 0.35, Math.min(chunk.durationSec, seg.endSec));
        const localWords = estimateWordTimings(clean, clampedEnd - clampedStart);
        const segBaseMs = offsetMs + Math.round(clampedStart * 1000);
        for (const lw of localWords) {
          words.push({
            word: lw.word,
            startMs: segBaseMs + lw.startMs,
            endMs: segBaseMs + lw.endMs,
          });
        }
      }
    } else if (parsed.text.trim()) {
      const localWords = estimateWordTimings(parsed.text.trim(), chunk.durationSec);
      for (const lw of localWords) {
        words.push({
          word: lw.word,
          startMs: offsetMs + lw.startMs,
          endMs: offsetMs + lw.endMs,
        });
      }
    }

    return { text: parsed.text.trim(), words };
  } catch (err) {
    console.warn(
      "[stt] Chunk Gemini omitido tras reintentos:",
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

export async function transcribeAudioChunksToWords(params: {
  chunks: SttAudioChunk[];
  language: string;
  shouldCancel?: () => Promise<boolean>;
}): Promise<{
  text: string;
  words: WordTiming[];
  method: "whisper_cpp" | "openai_whisper" | "estimated";
}> {
  const activeKeys = getActiveUserKeys();
  const openaiKey = activeKeys.openaiApiKey || workerEnv.openaiApiKey;
  const fullTexts: string[] = [];
  const allWords: WordTiming[] = [];
  let usedWhisperCpp = false;
  let usedOpenAi = false;

  const results: Array<{
    text: string;
    words: WordTiming[];
    usedWhisperCpp?: boolean;
    usedOpenAi: boolean;
  } | null> = new Array(params.chunks.length).fill(null);

  const useLocalWhisper =
    workerEnv.whisperMode === "local_whisper" &&
    Boolean(workerEnv.whisperCppBin && workerEnv.whisperCppModel && existsSync(workerEnv.whisperCppBin) && existsSync(workerEnv.whisperCppModel));

  const CONCURRENCY = 2;
  for (let start = 0; start < params.chunks.length; start += CONCURRENCY) {
    if (params.shouldCancel && (await params.shouldCancel())) {
      throw new Error("JOB_CANCELLED_BY_USER");
    }
    if (start > 0 && !openaiKey && !useLocalWhisper) {
      await new Promise((r) => setTimeout(r, 700));
    }
    const slice = params.chunks.slice(start, start + CONCURRENCY);
    await Promise.all(
      slice.map(async (chunk, idx) => {
        const slot = start + idx;
        if (useLocalWhisper) {
          const wh = await transcribeAudioWithWhisperCpp({
            audioPath: chunk.path,
            language: params.language,
            offsetMs: Math.round(chunk.offsetSec * 1000),
          });
          if (wh && wh.words.length > 0) {
            results[slot] = { ...wh, usedWhisperCpp: true, usedOpenAi: false };
            return;
          }
        }
        if (openaiKey) {
          const oa = await transcribeChunkWithOpenAi(chunk, params.language, openaiKey);
          if (oa) {
            results[slot] = { ...oa, usedOpenAi: true };
            return;
          }
        }
        const gm = await transcribeChunkWithGemini(chunk, params.language);
        if (gm) {
          results[slot] = { ...gm, usedOpenAi: false };
        }
      }),
    );
  }

  for (const r of results) {
    if (!r) continue;
    if (r.usedWhisperCpp) usedWhisperCpp = true;
    if (r.usedOpenAi) usedOpenAi = true;
    if (r.text) fullTexts.push(r.text);
    allWords.push(...r.words);
  }

  return {
    text: fullTexts.join(" ").trim(),
    words: allWords,
    method: usedWhisperCpp ? "whisper_cpp" : usedOpenAi ? "openai_whisper" : "estimated",
  };
}

/**
 * Parses `showinfo` pts_time entries emitted after FFmpeg's `select='gt(scene,...)'`
 * filter into clean sorted visual cut timestamps in seconds.
 */
export function parseSceneCutTimestamps(stderr: string, durationSec: number): number[] {
  const raw: number[] = [];
  for (const line of stderr.split(/\r?\n/)) {
    const m = line.match(/pts_time:\s*([\d.]+)/);
    if (m) {
      const t = Number(m[1]);
      if (Number.isFinite(t) && t > 1.5 && t < durationSec - 1.5) {
        raw.push(Number(t.toFixed(2)));
      }
    }
  }
  const deduped: number[] = [];
  for (const t of raw.sort((a, b) => a - b)) {
    const prev = deduped[deduped.length - 1];
    if (prev === undefined || t - prev >= 3.5) {
      deduped.push(t);
    }
  }
  return deduped;
}

export async function detectVisualSceneCuts(params: {
  absPath: string;
  durationSec: number;
  threshold?: number;
}): Promise<number[]> {
  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath || params.durationSec < 5) return [];
  const thr = params.threshold ?? 0.34;
  let stderr = "";
  try {
    const res = await execFileAsync(ffmpegPath, [
      "-v",
      "info",
      "-i",
      params.absPath,
      "-vf",
      `fps=2,scale=320:-2,select='gt(scene,${thr})',showinfo`,
      "-an",
      "-f",
      "null",
      "-",
    ]);
    stderr = res.stderr || "";
  } catch (err) {
    stderr = String((err as { stderr?: string }).stderr || "");
  }
  return parseSceneCutTimestamps(stderr, params.durationSec);
}

/**
 * Extracts lightweight 480px JPEG keyframes (`~20-35 KB` each) from local clips/images
 * at target timeline timestamps so Gemini Vision actually SEES every video moment.
 */
export async function extractVisualKeyframesBase64(params: {
  slots: Array<{ slotIndex: number; absPath: string; kind: "video" | "image"; atSec: number }>;
  outDir: string;
}): Promise<Map<number, string>> {
  const outMap = new Map<number, string>();
  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath || params.slots.length === 0) return outMap;
  await mkdir(params.outDir, { recursive: true });

  const CONCURRENCY = 4;
  for (let start = 0; start < params.slots.length; start += CONCURRENCY) {
    const batch = params.slots.slice(start, start + CONCURRENCY);
    await Promise.all(
      batch.map(async (slot) => {
        const dest = path.join(params.outDir, `kf-${slot.slotIndex}.jpg`);
        try {
          const args =
            slot.kind === "video"
              ? [
                  "-y",
                  "-ss",
                  Math.max(0, slot.atSec).toFixed(2),
                  "-i",
                  slot.absPath,
                  "-vframes",
                  "1",
                  "-vf",
                  "scale=480:-2",
                  "-q:v",
                  "6",
                  dest,
                ]
              : ["-y", "-i", slot.absPath, "-vframes", "1", "-vf", "scale=480:-2", "-q:v", "6", dest];
          await execFileAsync(ffmpegPath, args);
          const buf = await readFile(dest);
          if (buf.byteLength > 500) {
            outMap.set(slot.slotIndex, buf.toString("base64"));
          }
        } catch {
          // Non-fatal: continue with remaining keyframes
        }
      }),
    );
  }
  return outMap;
}

export async function startLocalMediaBridgeForProps(props: RemotionVideoProps): Promise<{
  rewrittenProps: RemotionVideoProps;
  close: () => Promise<void>;
}> {
  const pathByToken = new Map<string, string>();
  const tokenByUri = new Map<string, string>();
  let seq = 0;

  const registerUri = (uri?: string): string | undefined => {
    if (!uri) return uri;
    if (!isLocalAssetUri(uri)) return uri;
    const existing = tokenByUri.get(uri);
    if (existing) return existing;
    const absPath = resolveLocalAssetFsPath(uri);
    if (!absPath || !existsSync(absPath)) return uri;
    const ext = path.extname(absPath) || ".bin";
    const token = `asset-${++seq}${ext}`;
    pathByToken.set(token, absPath);
    tokenByUri.set(uri, token);
    return token;
  };

  registerUri(props.audioUrl);
  registerUri(props.musicUrl);
  registerUri(props.backgroundLoopUrl);
  registerUri(props.brandLogo?.localUri);
  for (const s of props.scenes) {
    registerUri(s.assetUrl);
    registerUri(s.pipCard?.mediaUrl);
  }

  if (pathByToken.size === 0) {
    return {
      rewrittenProps: props,
      close: async () => undefined,
    };
  }

  const server = http.createServer(async (req, res) => {
    try {
      const urlPath = (req.url || "").split("?")[0] || "";
      const token = urlPath.replace(/^\/media\//, "");
      const absPath = pathByToken.get(token);
      if (!absPath) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const st = await stat(absPath);
      const total = st.size;
      const mime = mimeTypeFromExt(absPath);
      const range = req.headers.range;
      if (range) {
        const m = range.match(/bytes=(\d*)-(\d*)/);
        if (m) {
          const start = m[1] ? Number(m[1]) : 0;
          const end = m[2] ? Math.min(total - 1, Number(m[2])) : total - 1;
          if (start >= total || start > end) {
            res.writeHead(416, { "Content-Range": `bytes */${total}` });
            res.end();
            return;
          }
          res.writeHead(206, {
            "Content-Range": `bytes ${start}-${end}/${total}`,
            "Accept-Ranges": "bytes",
            "Content-Length": String(end - start + 1),
            "Content-Type": mime,
          });
          if (req.method === "HEAD") {
            res.end();
            return;
          }
          createReadStream(absPath, { start, end }).pipe(res);
          return;
        }
      }
      res.writeHead(200, {
        "Accept-Ranges": "bytes",
        "Content-Length": String(total),
        "Content-Type": mime,
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      createReadStream(absPath).pipe(res);
    } catch {
      res.writeHead(500);
      res.end("Error");
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const toHttp = (uri?: string): string | undefined => {
    if (!uri) return uri;
    const token = tokenByUri.get(uri);
    return token ? `http://127.0.0.1:${port}/media/${token}` : uri;
  };

  const rewrittenProps: RemotionVideoProps = {
    ...props,
    audioUrl: toHttp(props.audioUrl),
    musicUrl: toHttp(props.musicUrl),
    backgroundLoopUrl: toHttp(props.backgroundLoopUrl),
    brandLogo: props.brandLogo
      ? {
          ...props.brandLogo,
          localUri: toHttp(props.brandLogo.localUri) || props.brandLogo.localUri,
        }
      : undefined,
    scenes: props.scenes.map((s) => ({
      ...s,
      assetUrl: toHttp(s.assetUrl) || s.assetUrl,
      pipCard: s.pipCard
        ? {
            ...s.pipCard,
            mediaUrl: s.pipCard.mediaUrl ? toHttp(s.pipCard.mediaUrl) : undefined,
          }
        : undefined,
    })),
  };

  return {
    rewrittenProps,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}
