import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { bundle } from "@remotion/bundler";
import { makeCancelSignal, renderMedia, selectComposition } from "@remotion/renderer";
import { COMPOSITION_ID } from "@video-gen/remotion";
import {
  isLocalAssetUri,
  type RemotionVideoProps,
  type SubtitleStyle,
  type WordTiming,
} from "@video-gen/shared";
import { resolveLocalAssetFsPath } from "@video-gen/shared/localMediaNode";
import { resolveFfmpegPath } from "./ffmpegPath.js";
import { startLocalMediaBridgeForProps } from "./localMediaProcessor.js";
import { synthesizeSceneSfxWav } from "./sfxSynthesizer.js";

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

let cachedBundleUrl: string | null = null;

type ChromiumGl = "angle" | "swangle" | "angle-egl" | "egl" | "swiftshader" | "vulkan";
const CHROMIUM_GL_VALUES: ChromiumGl[] = ["angle", "swangle", "angle-egl", "egl", "swiftshader", "vulkan"];

/**
 * Linux servers (Docker/Railway) have no GPU: Remotion recommends `swangle` there.
 * Desktop (Windows/macOS) keeps `angle`. Override with REMOTION_GL.
 */
export function resolveChromiumGl(
  envValue = process.env.REMOTION_GL,
  platform: NodeJS.Platform = process.platform,
): ChromiumGl {
  const wanted = envValue?.trim() as ChromiumGl | undefined;
  if (wanted && CHROMIUM_GL_VALUES.includes(wanted)) return wanted;
  return platform === "linux" ? "swangle" : "angle";
}
let cachedNvencSupport: boolean | null = null;

function resolveRemotionPublicDir(entryPath: string): string | undefined {
  const fromEnv = process.env.REMOTION_PUBLIC_DIR?.trim();
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const candidate = path.resolve(path.dirname(entryPath), "../public");
  if (existsSync(candidate)) return candidate;
  return undefined;
}

async function getRemotionBundle(): Promise<string> {
  if (cachedBundleUrl) return cachedBundleUrl;
  const prebuiltDir = process.env.REMOTION_SERVE_URL?.trim();
  if (prebuiltDir && existsSync(prebuiltDir)) {
    cachedBundleUrl = prebuiltDir;
    return cachedBundleUrl;
  }
  const entryPath = require.resolve("@video-gen/remotion/entry");
  cachedBundleUrl = await bundle({
    entryPoint: entryPath,
    publicDir: resolveRemotionPublicDir(entryPath),
  });
  return cachedBundleUrl;
}

function resolveBrowserExecutable(): string | undefined {
  const configured = process.env.REMOTION_BROWSER_EXECUTABLE?.trim();
  if (configured && existsSync(configured)) {
    return configured;
  }
  return undefined;
}

/**
 * Probe real NVENC encoder usability (not only banner listing), adapted from
 * MIT-licensed `06pratyush/ai-video-pipeline` (`ffmpeg_tools.py`).
 */
export async function detectNvencSupport(ffmpegPath: string): Promise<boolean> {
  if (cachedNvencSupport !== null) return cachedNvencSupport;
  try {
    const listed = await execFileAsync(ffmpegPath, ["-hide_banner", "-encoders"]);
    if (!listed.stdout.includes("h264_nvenc")) {
      cachedNvencSupport = false;
      return false;
    }
    await execFileAsync(ffmpegPath, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=s=256x256:d=0.1",
      "-c:v",
      "h264_nvenc",
      "-f",
      "null",
      "-",
    ]);
    cachedNvencSupport = true;
  } catch {
    cachedNvencSupport = false;
  }
  return cachedNvencSupport;
}

/**
 * Optional voice clarity EQ + gentle broadcast compression before loudness normalization.
 */
export function buildVoicePolishFilterChain(enabled: boolean): string {
  if (!enabled) return "";
  return "highpass=f=75,equalizer=f=3200:t=q:w=1.2:g=2,acompressor=threshold=-18dB:ratio=3:attack=10:release=120";
}

function hexToAssBgr(hex: string | undefined, fallbackBgr = "&H00FFFFFF"): string {
  const clean = (hex || "").trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallbackBgr;
  const r = clean.slice(0, 2).toUpperCase();
  const g = clean.slice(2, 4).toUpperCase();
  const b = clean.slice(4, 6).toUpperCase();
  return `&H00${b}${g}${r}`;
}

function formatAssTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const h = Math.floor(safe / 3_600_000);
  const m = Math.floor((safe % 3_600_000) / 60_000);
  const s = Math.floor((safe % 60_000) / 1000);
  const cs = Math.floor((safe % 1000) / 10);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

/**
 * Generates an ASS subtitle script with per-word karaoke timing (`{\\k...}`)
 * formatted for FFmpeg `subtitles=` burn-in.
 */
export function buildAssSubtitlesFromWords(
  words: WordTiming[],
  width: number,
  height: number,
  style?: Partial<SubtitleStyle>,
): string {
  const fontSize = Math.round(style?.fontSize ?? (width > height ? 54 : 62));
  const wordsPerLine = Math.max(1, Math.min(6, style?.wordsPerLine ?? 3));
  const position = style?.position ?? "bottom";
  const alignment = position === "top" ? 8 : position === "center" ? 5 : 2;
  const marginV = position === "center" ? 20 : Math.round(height * 0.08);
  const primary = hexToAssBgr(style?.highlightColor, "&H0015CCFA");
  const secondary = hexToAssBgr(style?.textColor, "&H00FFFFFF");
  const outline = hexToAssBgr(style?.strokeColor, "&H00000000");

  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,Arial,${fontSize},${primary},${secondary},${outline},&H80000000,-1,0,0,0,100,100,0,0,1,4,1.5,${alignment},48,48,${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const lines: string[] = [];
  for (let i = 0; i < words.length; i += wordsPerLine) {
    const chunk = words.slice(i, i + wordsPerLine);
    if (chunk.length === 0) continue;
    const startMs = chunk[0]!.startMs;
    const endMs = Math.max(startMs + 250, chunk[chunk.length - 1]!.endMs);
    const karaokeBody = chunk
      .map((w) => {
        const durCs = Math.max(8, Math.round((w.endMs - w.startMs) / 10));
        const txt = w.word.replace(/[{}\\]/g, "");
        return `{\\k${durCs}}${txt}`;
      })
      .join(" ");
    lines.push(
      `Dialogue: 0,${formatAssTime(startMs)},${formatAssTime(endMs)},Default,,0,0,0,,${karaokeBody}`,
    );
  }

  return [...header, ...lines].join("\n");
}

/**
 * Build FFmpeg audio filter_complex mixing voice + looped background music
 * with sidechain ducking and -14 LUFS loudness normalization, adapted from MIT-licensed
 * `06pratyush/ai-video-pipeline` (`story_edit.py:mix_filter`).
 */
export function buildAudioMixFilterGraph(
  totalDurationSec: number,
  musicDb = -16,
  voicePolish = false,
): string {
  const safeTotal = Math.max(1, Number(totalDurationSec.toFixed(3)));
  const fadeOutAt = Math.max(0, Number((safeTotal - 2.0).toFixed(3)));
  const polish = buildVoicePolishFilterChain(voicePolish);
  const voicePrep = polish ? `${polish},` : "";
  return [
    `[0:a]${voicePrep}aresample=48000,aformat=channel_layouts=stereo,asplit=2[vkey][vmix]`,
    `[1:a]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${safeTotal},volume=${musicDb}dB,afade=t=in:d=1.2,afade=t=out:st=${fadeOutAt}:d=2.0[m]`,
    "[m][vkey]sidechaincompress=threshold=0.03:ratio=8:attack=30:release=500[duck]",
    "[vmix][duck]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[aout]",
  ].join(";");
}

async function downloadMusicToTemp(musicUrl: string, workDir: string): Promise<string | null> {
  if (isLocalAssetUri(musicUrl)) {
    const abs = resolveLocalAssetFsPath(musicUrl);
    return abs && existsSync(abs) ? abs : null;
  }
  if (!/^https?:\/\//i.test(musicUrl)) return null;
  try {
    const res = await fetch(musicUrl, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const ext = musicUrl.toLowerCase().includes(".wav") ? "wav" : "mp3";
    const dest = path.join(workDir, `bgm.${ext}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.byteLength < 1024) return null;
    await writeFile(dest, bytes);
    return dest;
  } catch {
    return null;
  }
}

export async function postProcessRenderedVideo(params: {
  rawVideoPath: string;
  finalVideoPath?: string;
  thumbnailPath?: string;
  props: RemotionVideoProps;
  workDir: string;
  musicDb?: number;
  voicePolish?: boolean;
  cinemaFinish?: boolean;
  burnSubtitles?: boolean;
  overrideVoicePath?: string;
  onProgress?: (pct: number) => void | Promise<void>;
}): Promise<{ finalVideoPath: string; thumbnailPath: string }> {
  const finalVideoPath = params.finalVideoPath ?? path.join(params.workDir, "final.mp4");
  const thumbnailPath = params.thumbnailPath ?? path.join(params.workDir, "thumb.jpg");
  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath) {
    return { finalVideoPath: params.rawVideoPath, thumbnailPath };
  }

  const localMusicPath =
    params.props.musicUrl && (params.props.audioUrl || params.overrideVoicePath)
      ? await downloadMusicToTemp(params.props.musicUrl, params.workDir)
      : null;

  const videoFilters: string[] = [];
  if (params.props.templateId === "gameplay_pixelated" && params.props.pixelIntensity >= 4) {
    const factor = Math.max(2, Math.min(8, Math.round(params.props.pixelIntensity / 2)));
    videoFilters.push(
      `scale=iw/${factor}:ih/${factor}:flags=neighbor,scale=${params.props.width}:${params.props.height}:flags=neighbor`,
    );
  }
  if (params.cinemaFinish) {
    videoFilters.push("eq=contrast=1.03:saturation=1.05");
  }
  if (params.burnSubtitles && params.props.words.length > 0 && params.props.subtitlesEnabled !== false) {
    const assPath = path.join(params.workDir, "captions.ass");
    await writeFile(
      assPath,
      buildAssSubtitlesFromWords(
        params.props.words,
        params.props.width,
        params.props.height,
        params.props.subtitleStyle,
      ),
      "utf8",
    );
    const escapedAss = assPath.replace(/\\/g, "/").replace(/^([A-Za-z]):/, "$1\\:");
    videoFilters.push(`subtitles='${escapedAss}'`);
  }

  const useNvenc = await detectNvencSupport(ffmpegPath);
  const videoCodecArgs = useNvenc
    ? ["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-cq", "20", "-b:v", "0", "-pix_fmt", "yuv420p"]
    : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p"];

  const durationSec = Math.max(1, params.props.durationInFrames / (params.props.fps || 30));

  let localSfxPath: string | null = null;
  if (
    params.props.animationLevel === "animated_v2" &&
    (params.props.sfxVolume ?? 0.28) > 0 &&
    (params.props.audioUrl || params.overrideVoicePath) &&
    params.props.scenes.length > 0
  ) {
    localSfxPath = path.join(params.workDir, "sfx-bed.wav");
    await writeFile(localSfxPath, synthesizeSceneSfxWav(params.props));
  }

  const ffArgs = ["-y", "-i", params.rawVideoPath];
  let nextInputIdx = 1;
  let voiceInputLabel = "0:a";
  if (params.overrideVoicePath && existsSync(params.overrideVoicePath)) {
    ffArgs.push("-i", params.overrideVoicePath);
    voiceInputLabel = `${nextInputIdx}:a`;
    nextInputIdx += 1;
  }
  const polishChain = buildVoicePolishFilterChain(Boolean(params.voicePolish));
  const voicePrep = polishChain ? `${polishChain},` : "";

  if (localMusicPath && localSfxPath) {
    const musicIdx = nextInputIdx++;
    const sfxIdx = nextInputIdx++;
    ffArgs.push("-stream_loop", "-1", "-i", localMusicPath, "-i", localSfxPath);
    const musicDb = typeof params.musicDb === "number" ? Math.max(-34, Math.min(-6, params.musicDb)) : -16;
    const sfxGain = Math.max(0.08, Math.min(0.6, params.props.sfxVolume ?? 0.28));
    const safeTotal = Math.max(1, Number(durationSec.toFixed(3)));
    const fadeOutAt = Math.max(0, Number((safeTotal - 2.0).toFixed(3)));
    const audioGraph = [
      `[${voiceInputLabel}]${voicePrep}aresample=48000,aformat=channel_layouts=stereo,asplit=2[vkey][vmix]`,
      `[${musicIdx}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${safeTotal},volume=${musicDb}dB,afade=t=in:d=1.2,afade=t=out:st=${fadeOutAt}:d=2.0[m]`,
      "[m][vkey]sidechaincompress=threshold=0.03:ratio=8:attack=30:release=500[duck]",
      `[${sfxIdx}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${safeTotal},volume=${sfxGain.toFixed(2)}[sfx]`,
      "[vmix][duck][sfx]amix=inputs=3:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[aout]",
    ].join(";");
    if (videoFilters.length > 0) {
      ffArgs.push(
        "-filter_complex",
        `[0:v]${videoFilters.join(",")}[vout];${audioGraph}`,
        "-map",
        "[vout]",
        "-map",
        "[aout]",
      );
    } else {
      ffArgs.push("-filter_complex", audioGraph, "-map", "0:v", "-map", "[aout]");
    }
  } else if (localMusicPath) {
    const musicIdx = nextInputIdx++;
    ffArgs.push("-stream_loop", "-1", "-i", localMusicPath);
    const musicDb = typeof params.musicDb === "number" ? Math.max(-34, Math.min(-6, params.musicDb)) : -16;
    const safeTotal = Math.max(1, Number(durationSec.toFixed(3)));
    const fadeOutAt = Math.max(0, Number((safeTotal - 2.0).toFixed(3)));
    const audioGraph = [
      `[${voiceInputLabel}]${voicePrep}aresample=48000,aformat=channel_layouts=stereo,asplit=2[vkey][vmix]`,
      `[${musicIdx}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${safeTotal},volume=${musicDb}dB,afade=t=in:d=1.2,afade=t=out:st=${fadeOutAt}:d=2.0[m]`,
      "[m][vkey]sidechaincompress=threshold=0.03:ratio=8:attack=30:release=500[duck]",
      "[vmix][duck]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[aout]",
    ].join(";");
    if (videoFilters.length > 0) {
      ffArgs.push(
        "-filter_complex",
        `[0:v]${videoFilters.join(",")}[vout];${audioGraph}`,
        "-map",
        "[vout]",
        "-map",
        "[aout]",
      );
    } else {
      ffArgs.push("-filter_complex", audioGraph, "-map", "0:v", "-map", "[aout]");
    }
  } else if (localSfxPath) {
    const sfxIdx = nextInputIdx++;
    ffArgs.push("-i", localSfxPath);
    const sfxGain = Math.max(0.08, Math.min(0.6, params.props.sfxVolume ?? 0.28));
    const safeTotal = Math.max(1, Number(durationSec.toFixed(3)));
    const audioGraph = [
      `[${voiceInputLabel}]${voicePrep}aresample=48000,aformat=channel_layouts=stereo[vmix]`,
      `[${sfxIdx}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${safeTotal},volume=${sfxGain.toFixed(2)}[sfx]`,
      "[vmix][sfx]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[aout]",
    ].join(";");
    if (videoFilters.length > 0) {
      ffArgs.push(
        "-filter_complex",
        `[0:v]${videoFilters.join(",")}[vout];${audioGraph}`,
        "-map",
        "[vout]",
        "-map",
        "[aout]",
      );
    } else {
      ffArgs.push("-filter_complex", audioGraph, "-map", "0:v", "-map", "[aout]");
    }
  } else {
    if (videoFilters.length > 0) {
      ffArgs.push("-vf", videoFilters.join(","));
    }
    if (voiceInputLabel !== "0:a") {
      ffArgs.push("-map", "0:v", "-map", voiceInputLabel);
    }
    ffArgs.push("-af", `${voicePrep}loudnorm=I=-14:TP=-1.5:LRA=11`);
  }

  ffArgs.push(
    ...videoCodecArgs,
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-shortest",
    "-movflags",
    "+faststart",
    finalVideoPath,
  );

  await execFileAsync(ffmpegPath, ffArgs);
  params.onProgress?.(95);

  await execFileAsync(ffmpegPath, [
    "-y",
    "-ss",
    "1.0",
    "-i",
    finalVideoPath,
    "-vframes",
    "1",
    "-q:v",
    "3",
    thumbnailPath,
  ]);
  params.onProgress?.(100);

  return { finalVideoPath, thumbnailPath };
}

export async function renderAndPostProcessVideo(params: {
  props: RemotionVideoProps;
  workDir: string;
  musicDb?: number;
  voicePolish?: boolean;
  cinemaFinish?: boolean;
  burnSubtitles?: boolean;
  shouldCancel?: () => Promise<boolean>;
  onProgress?: (pct: number) => void | Promise<void>;
}): Promise<{ finalVideoPath: string; thumbnailPath: string }> {
  const serveUrl = await getRemotionBundle();
  const rawVideoPath = path.join(params.workDir, "raw.mp4");
  const finalVideoPath = path.join(params.workDir, "final.mp4");
  const thumbnailPath = path.join(params.workDir, "thumb.jpg");

  const localMusicPath =
    params.props.musicUrl && params.props.audioUrl
      ? await downloadMusicToTemp(params.props.musicUrl, params.workDir)
      : null;

  // When FFmpeg handles sidechain music mixing, omit musicUrl inside Remotion to avoid double playback.
  const baseRenderProps: RemotionVideoProps = localMusicPath
    ? { ...params.props, musicUrl: undefined }
    : params.props;

  const mediaBridge = await startLocalMediaBridgeForProps(baseRenderProps);
  const renderProps = mediaBridge.rewrittenProps;

  const browserExecutable = resolveBrowserExecutable();
  try {
    const composition = await selectComposition({
      serveUrl,
      id: COMPOSITION_ID,
      inputProps: renderProps as unknown as Record<string, unknown>,
      browserExecutable,
    });

    const { cancelSignal, cancel } = makeCancelSignal();
    let cancelled = false;
    const cancelTimer = params.shouldCancel
      ? setInterval(() => {
          if (cancelled) return;
          void params
            .shouldCancel!()
            .then((hit) => {
              if (hit && !cancelled) {
                cancelled = true;
                cancel();
              }
            })
            .catch(() => undefined);
        }, 2500)
      : null;

    try {
      await renderMedia({
        composition,
        serveUrl,
        codec: "h264",
        outputLocation: rawVideoPath,
        inputProps: renderProps as unknown as Record<string, unknown>,
        browserExecutable,
        offthreadVideoCacheSizeInBytes: 512 * 1024 * 1024,
        concurrency: Math.max(2, Math.min(6, Math.floor(os.cpus().length / 2) || 2)),
        chromiumOptions: {
          gl: resolveChromiumGl(),
        },
        cancelSignal,
        onProgress: ({ progress }) => {
          if (!params.onProgress || cancelled) return;
          void Promise.resolve(params.onProgress(Math.round(progress * 80))).catch(() => undefined);
        },
      });
    } catch (err) {
      if (cancelled) {
        throw new Error("JOB_CANCELLED_BY_USER");
      }
      throw err;
    } finally {
      if (cancelTimer) clearInterval(cancelTimer);
    }

    if (cancelled) {
      throw new Error("JOB_CANCELLED_BY_USER");
    }
  } finally {
    await mediaBridge.close();
  }

  return postProcessRenderedVideo({
    rawVideoPath,
    finalVideoPath,
    thumbnailPath,
    props: params.props,
    workDir: params.workDir,
    musicDb: params.musicDb,
    voicePolish: params.voicePolish,
    cinemaFinish: params.cinemaFinish,
    burnSubtitles: params.burnSubtitles,
    onProgress: params.onProgress,
  });
}
