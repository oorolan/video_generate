import { execFile } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { promisify } from "node:util";
import { Type } from "@google/genai";
import {
  isLocalAssetUri,
  parseStructuredJsonResponse,
  type RemotionVideoProps,
  type WordTiming,
} from "@video-gen/shared";
import { resolveLocalAssetFsPath } from "@video-gen/shared/localMediaNode";
import { z } from "zod";
import { buildGeminiCandidateModels, getGeminiClient } from "../agents/geminiClient.js";
import { workerEnv } from "../env.js";
import { getActiveUserKeys } from "../userKeysContext.js";
import { resolveFfmpegPath } from "./ffmpegPath.js";
import { estimateWordTimings, measureAudioDurationSec } from "./whisper.js";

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
  const chunkSec = params.chunkSec ?? 480;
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

  const ai = getGeminiClient();
  const audioBase64 = (await readFile(chunk.path)).toString("base64");
  const models = buildGeminiCandidateModels(activeKeys.geminiModel, activeKeys.geminiAvailableModels);

  for (const model of models.slice(0, 4)) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [
              {
                inlineData: {
                  mimeType: "audio/mp3",
                  data: audioBase64,
                },
              },
              {
                text: `Transcribe literalmente todo lo hablado en este audio (idioma esperado: ${language}). Si hay música o silencio sin voz, devuelve segmentos vacíos. Devuelve segmentos cortos (3 a 8 segundos) con startSec, endSec exactos dentro del clip (0 a ${chunk.durationSec.toFixed(1)}s) y text.`,
              },
            ],
          },
        ],
        config: {
          temperature: 0.1,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              text: { type: Type.STRING },
              segments: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    startSec: { type: Type.NUMBER },
                    endSec: { type: Type.NUMBER },
                    text: { type: Type.STRING },
                  },
                  required: ["startSec", "endSec", "text"],
                },
              },
            },
            required: ["text", "segments"],
          },
          abortSignal: AbortSignal.timeout(90_000),
        },
      });

      const rawText = response.text;
      if (!rawText) continue;
      const parsed = parseStructuredJsonResponse(rawText, (val) =>
        GeminiTranscriptionChunkSchema.parse(val),
      );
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
    } catch {
      continue;
    }
  }
  return null;
}

export async function transcribeAudioChunksToWords(params: {
  chunks: SttAudioChunk[];
  language: string;
}): Promise<{
  text: string;
  words: WordTiming[];
  method: "openai_whisper" | "estimated";
}> {
  const activeKeys = getActiveUserKeys();
  const openaiKey = activeKeys.openaiApiKey || workerEnv.openaiApiKey;
  const fullTexts: string[] = [];
  const allWords: WordTiming[] = [];
  let usedOpenAi = false;

  for (const chunk of params.chunks) {
    let chunkResult: { text: string; words: WordTiming[] } | null = null;
    if (openaiKey) {
      chunkResult = await transcribeChunkWithOpenAi(chunk, params.language, openaiKey);
      if (chunkResult) usedOpenAi = true;
    }
    if (!chunkResult) {
      chunkResult = await transcribeChunkWithGemini(chunk, params.language);
    }
    if (chunkResult) {
      if (chunkResult.text) fullTexts.push(chunkResult.text);
      allWords.push(...chunkResult.words);
    }
  }

  return {
    text: fullTexts.join(" ").trim(),
    words: allWords,
    method: usedOpenAi ? "openai_whisper" : "estimated",
  };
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
