import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  isLocalAssetUri,
  type BrandLogoOverlay,
  type RemotionVideoProps,
  type VideoCameraEffect,
} from "@video-gen/shared";
import { resolveLocalAssetFsPath } from "@video-gen/shared/localMediaNode";
import { resolveFfmpegPath, resolveFfprobePath } from "./ffmpegPath.js";
import {
  detectNvencSupport,
  postProcessRenderedVideo,
} from "./renderer.js";

const execFileAsync = promisify(execFile);

export interface CustomMediaFilterSceneInput {
  inputIndex?: number;
  width?: number;
  height?: number;
  durationSec: number;
  isVideo: boolean;
  trimStartSec?: number;
  trimEndSec?: number;
  cameraEffect?: VideoCameraEffect;
  jumpCutZoom?: number;
  chapterTitle?: string;
  fallbackColor?: string;
  isFullCardScene?: boolean;
  preserveVideoAudio?: boolean;
  videoVolume?: number;
  hasAudio?: boolean;
  pipOverlayInputIndex?: number;
  pipIsVideo?: boolean;
  pipPosition?: "left" | "right" | "center";
  pipTitle?: string;
  pipCaption?: string;
}

function escapeDrawtext(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/;/g, "\\;")
    .replace(/%/g, "\\%")
    .replace(/[\r\n]+/g, " ")
    .trim();
}

async function probeVideoHasAudio(ffprobePath: string, filePath: string): Promise<boolean> {
  if (!ffprobePath || !existsSync(filePath)) return false;
  try {
    const { stdout } = await execFileAsync(ffprobePath, [
      "-v",
      "error",
      "-select_streams",
      "a",
      "-show_entries",
      "stream=index",
      "-of",
      "csv=p=0",
      filePath,
    ]);
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

function safeFfmpegHex(color: string | undefined, fallback = "#0f172a"): string {
  const clean = (color || "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean : fallback;
}

/**
 * Pure FFmpeg `filter_complex` graph builder for `"Video personalizado"` (`custom_media`):
 * trims uploaded clips, loops still images, scales/crops aspect-fill, applies subtle zoom
 * framing, renders chapter banners + PiP overlays + editorial cards + optional clip audio
 * + brand watermark without Chromium/Remotion.
 */
export function buildCustomMediaFilterGraph(params: {
  scenes: CustomMediaFilterSceneInput[];
  outWidth: number;
  outHeight: number;
  fps: number;
  includeClipAudio?: boolean;
  brandLogoInputIndex?: number;
  brandLogo?: BrandLogoOverlay;
}): { filterComplex: string; outVideoLabel: string; outAudioLabel?: string } {
  const W = Math.max(320, Math.round(params.outWidth));
  const H = Math.max(320, Math.round(params.outHeight));
  const fps = Math.max(24, Math.min(60, Math.round(params.fps || 30)));

  if (params.scenes.length === 0) {
    return {
      filterComplex: `color=c=#0f172a:s=${W}x${H}:d=3:r=${fps}[vout]`,
      outVideoLabel: "[vout]",
    };
  }

  const lines: string[] = [];
  const segmentLabels: string[] = [];
  const audioLabels: string[] = [];

  for (let i = 0; i < params.scenes.length; i++) {
    const sc = params.scenes[i]!;
    const dur = Math.max(0.3, Number(sc.durationSec.toFixed(3)));
    const zoomScale =
      sc.cameraEffect === "punch_in"
        ? Math.max(1.06, Math.min(1.18, sc.jumpCutZoom ?? 1.08))
        : sc.cameraEffect === "slow_zoom_in" || sc.cameraEffect === "slow_zoom_out"
          ? 1.06
          : sc.jumpCutZoom && sc.jumpCutZoom > 1.01
            ? Math.min(1.18, sc.jumpCutZoom)
            : 1;
    const preW = Math.round((W * zoomScale) / 2) * 2;
    const preH = Math.round((H * zoomScale) / 2) * 2;
    const cropExpr =
      zoomScale > 1.01
        ? `scale=${preW}:${preH}:force_original_aspect_ratio=increase,crop=${W}:${H}`
        : `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`;

    let curLabel = `vbase_${i}`;
    if (sc.inputIndex === undefined) {
      const hex = safeFfmpegHex(sc.fallbackColor, "#0f172a");
      lines.push(`color=c=${hex}:s=${W}x${H}:d=${dur}:r=${fps},setsar=1[${curLabel}]`);
    } else if (sc.isVideo) {
      const tStart = Math.max(0, Number((sc.trimStartSec ?? 0).toFixed(3)));
      const tEnd = Math.max(
        tStart + 0.3,
        Number((sc.trimEndSec ?? tStart + dur).toFixed(3)),
      );
      lines.push(
        `[${sc.inputIndex}:v]trim=start=${tStart}:end=${tEnd},setpts=PTS-STARTPTS,${cropExpr},fps=${fps},setsar=1[${curLabel}]`,
      );
    } else {
      lines.push(
        `[${sc.inputIndex}:v]loop=loop=-1:size=1:start=0,trim=duration=${dur},setpts=PTS-STARTPTS,${cropExpr},fps=${fps},setsar=1[${curLabel}]`,
      );
    }

    if (sc.pipOverlayInputIndex !== undefined) {
      const pipW = Math.max(120, Math.round(W * 0.28));
      const pipPrep = `pip_${i}`;
      const pipAfter = `vp_${i}`;
      const xPos =
        sc.pipPosition === "left"
          ? "36"
          : sc.pipPosition === "center"
            ? "(main_w-overlay_w)/2"
            : "main_w-overlay_w-36";
      if (sc.pipIsVideo) {
        lines.push(
          `[${sc.pipOverlayInputIndex}:v]trim=duration=${dur},setpts=PTS-STARTPTS,scale=${pipW}:-2,fps=${fps}[${pipPrep}]`,
        );
      } else {
        lines.push(
          `[${sc.pipOverlayInputIndex}:v]loop=loop=-1:size=1:start=0,trim=duration=${dur},setpts=PTS-STARTPTS,scale=${pipW}:-2,fps=${fps}[${pipPrep}]`,
        );
      }
      lines.push(`[${curLabel}][${pipPrep}]overlay=${xPos}:72:eof_action=pass[${pipAfter}]`);
      curLabel = pipAfter;
    } else if (sc.isFullCardScene && (sc.pipTitle || sc.pipCaption)) {
      const boxW = Math.round(W * 0.84);
      const boxH = Math.round(H * 0.36);
      const boxX = Math.round((W - boxW) / 2);
      const boxY = Math.round((H - boxH) / 2);
      const boxedLbl = `vcard_${i}`;
      lines.push(
        `[${curLabel}]drawbox=x=${boxX}:y=${boxY}:w=${boxW}:h=${boxH}:color=0x090f1d@0.92:t=fill,drawbox=x=${boxX}:y=${boxY}:w=${boxW}:h=6:color=0x38bdf8@0.95:t=fill[${boxedLbl}]`,
      );
      curLabel = boxedLbl;
      const titleTxt = escapeDrawtext((sc.pipTitle || "").slice(0, 56));
      if (titleTxt) {
        const nextLbl = `vct_${i}`;
        const fSz = Math.round(Math.min(W, H) * 0.042);
        lines.push(
          `[${curLabel}]drawtext=text='${titleTxt}':expansion=none:x=(w-text_w)/2:y=${boxY + Math.round(boxH * 0.28)}:fontsize=${fSz}:fontcolor=white[${nextLbl}]`,
        );
        curLabel = nextLbl;
      }
      const capTxt = escapeDrawtext((sc.pipCaption || "").slice(0, 74));
      if (capTxt) {
        const nextLbl = `vcc_${i}`;
        const fSz = Math.round(Math.min(W, H) * 0.026);
        lines.push(
          `[${curLabel}]drawtext=text='${capTxt}':expansion=none:x=(w-text_w)/2:y=${boxY + Math.round(boxH * 0.6)}:fontsize=${fSz}:fontcolor=0xcbd5e1[${nextLbl}]`,
        );
        curLabel = nextLbl;
      }
    } else if (sc.pipTitle || sc.pipCaption) {
      const txt = escapeDrawtext([sc.pipTitle, sc.pipCaption].filter(Boolean).join(" — ").slice(0, 68));
      if (txt) {
        const nextLbl = `vpt_${i}`;
        const fSz = Math.round(Math.min(W, H) * 0.026);
        const xExpr =
          sc.pipPosition === "left"
            ? "36"
            : sc.pipPosition === "center"
              ? "(w-text_w)/2"
              : "w-text_w-36";
        lines.push(
          `[${curLabel}]drawtext=text='${txt}':expansion=none:x=${xExpr}:y=68:fontsize=${fSz}:fontcolor=white:box=1:boxcolor=0x0f172a@0.86:boxborderw=16[${nextLbl}]`,
        );
        curLabel = nextLbl;
      }
    }

    if (sc.chapterTitle?.trim()) {
      const chapText = escapeDrawtext(sc.chapterTitle.trim().slice(0, 48));
      if (chapText) {
        const nextLbl = `vch_${i}`;
        const showDur = Math.min(2.4, dur).toFixed(2);
        const fSz = Math.round(Math.min(W, H) * 0.03);
        lines.push(
          `[${curLabel}]drawtext=text='${chapText}':expansion=none:x=48:y=${Math.round(H * 0.12)}:fontsize=${fSz}:fontcolor=white:box=1:boxcolor=0x090d16@0.72:boxborderw=16:enable='between(t,0,${showDur})'[${nextLbl}]`,
        );
        curLabel = nextLbl;
      }
    }

    const finLbl = `vs_${i}`;
    lines.push(`[${curLabel}]format=yuv420p[${finLbl}]`);
    segmentLabels.push(`[${finLbl}]`);

    if (params.includeClipAudio) {
      const aLbl = `as_${i}`;
      if (sc.preserveVideoAudio && sc.isVideo && sc.hasAudio && sc.inputIndex !== undefined) {
        const tStart = Math.max(0, Number((sc.trimStartSec ?? 0).toFixed(3)));
        const tEnd = Math.max(
          tStart + 0.3,
          Number((sc.trimEndSec ?? tStart + dur).toFixed(3)),
        );
        const vol = Math.max(0, Math.min(1.5, sc.videoVolume ?? 1)).toFixed(2);
        lines.push(
          `[${sc.inputIndex}:a]atrim=start=${tStart}:end=${tEnd},asetpts=PTS-STARTPTS,volume=${vol},aresample=48000,aformat=channel_layouts=stereo[${aLbl}]`,
        );
      } else {
        lines.push(
          `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${dur}[${aLbl}]`,
        );
      }
      audioLabels.push(`[${aLbl}]`);
    }
  }

  lines.push(`${segmentLabels.join("")}concat=n=${segmentLabels.length}:v=1:a=0[vconcat]`);
  let outAudioLabel: string | undefined;
  if (params.includeClipAudio && audioLabels.length === segmentLabels.length) {
    lines.push(`${audioLabels.join("")}concat=n=${audioLabels.length}:v=0:a=1[aconcat]`);
    outAudioLabel = "[aconcat]";
  }

  let outLabel = "[vconcat]";
  if (params.brandLogoInputIndex !== undefined && params.brandLogo) {
    const logoW = Math.max(48, Math.round(W * 0.13 * (params.brandLogo.scale ?? 1)));
    const alpha = Math.max(0.15, Math.min(1, params.brandLogo.opacity ?? 0.9)).toFixed(2);
    lines.push(
      `[${params.brandLogoInputIndex}:v]scale=${logoW}:-2,format=rgba,colorchannelmixer=aa=${alpha}[vlogo]`,
    );
    const pad = Math.round(Math.min(W, H) * 0.035);
    const posCoords: Record<BrandLogoOverlay["position"], string> = {
      top_right: `main_w-overlay_w-${pad}:${pad}`,
      top_left: `${pad}:${pad}`,
      bottom_right: `main_w-overlay_w-${pad}:main_h-overlay_h-${pad}`,
      bottom_left: `${pad}:main_h-overlay_h-${pad}`,
    };
    const coords = posCoords[params.brandLogo.position] ?? posCoords.top_right;
    lines.push(`[vconcat][vlogo]overlay=${coords}[vout]`);
    outLabel = "[vout]";
  } else {
    lines.push(`[vconcat]copy[vout]`);
    outLabel = "[vout]";
  }

  return {
    filterComplex: lines.join(";"),
    outVideoLabel: outLabel,
    ...(outAudioLabel ? { outAudioLabel } : {}),
  };
}

async function resolveAssetToLocalFile(
  uri: string | undefined,
  workDir: string,
  slug: string,
  cache: Map<string, string | null>,
): Promise<string | null> {
  if (!uri) return null;
  if (cache.has(uri)) return cache.get(uri) ?? null;

  let resolved: string | null = null;
  if (isLocalAssetUri(uri)) {
    const abs = resolveLocalAssetFsPath(uri);
    if (abs && existsSync(abs)) resolved = abs;
  } else if (/^https?:\/\//i.test(uri)) {
    try {
      const res = await fetch(uri, { signal: AbortSignal.timeout(25_000) });
      if (res.ok) {
        const cleanUrl = uri.split("?")[0] || "";
        const ext = path.extname(cleanUrl) || ".bin";
        const dest = path.join(workDir, `${slug}${ext}`);
        await writeFile(dest, Buffer.from(await res.arrayBuffer()));
        resolved = dest;
      }
    } catch {
      resolved = null;
    }
  } else if (existsSync(uri)) {
    resolved = uri;
  }

  cache.set(uri, resolved);
  return resolved;
}

/**
 * Direct FFmpeg compositor for `"Video personalizado"` (`custom_media`) projects up to
 * 30 minutes, avoiding headless Chromium/Remotion frame capture completely.
 */
export async function renderCustomMediaWithFfmpeg(params: {
  props: RemotionVideoProps;
  workDir: string;
  musicDb?: number;
  voicePolish?: boolean;
  cinemaFinish?: boolean;
  burnSubtitles?: boolean;
  shouldCancel?: () => Promise<boolean>;
  onProgress?: (pct: number) => void | Promise<void>;
}): Promise<{ finalVideoPath: string; thumbnailPath: string }> {
  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath) {
    throw new Error("No se encontró ffmpeg.exe para renderizar Video personalizado.");
  }

  const rawVideoPath = path.join(params.workDir, "raw-custom.mp4");
  const cache = new Map<string, string | null>();
  const ffInputs: string[] = [];
  const sceneFilterDefs: CustomMediaFilterSceneInput[] = [];
  const fps = Math.max(24, params.props.fps || 30);

  const ffprobePath = resolveFfprobePath(ffmpegPath);
  const needsClipAudio =
    !params.props.audioUrl && params.props.scenes.some((sc) => Boolean(sc.preserveVideoAudio));
  let prevChapter = "";
  let anyClipHasAudio = false;
  for (let i = 0; i < params.props.scenes.length; i++) {
    const sc = params.props.scenes[i]!;
    const dur = Math.max(0.35, Number(((sc.endFrame - sc.startFrame) / fps).toFixed(3)));
    const isMedia = sc.assetType === "video" || sc.assetType === "image";
    const localMedia = isMedia
      ? await resolveAssetToLocalFile(sc.assetUrl, params.workDir, `cm-sc-${i}`, cache)
      : null;

    let inputIndex: number | undefined;
    let hasAudio = false;
    if (localMedia) {
      inputIndex = ffInputs.length / 2;
      ffInputs.push("-i", localMedia);
      if (needsClipAudio && sc.preserveVideoAudio && sc.assetType === "video") {
        hasAudio = await probeVideoHasAudio(ffprobePath, localMedia);
        if (hasAudio) anyClipHasAudio = true;
      }
    }

    let pipOverlayInputIndex: number | undefined;
    let pipIsVideo = false;
    if (sc.pipCard && (sc.pipCard.kind === "image" || sc.pipCard.kind === "video") && sc.pipCard.mediaUrl) {
      const localPip = await resolveAssetToLocalFile(sc.pipCard.mediaUrl, params.workDir, `cm-pip-${i}`, cache);
      if (localPip) {
        pipOverlayInputIndex = ffInputs.length / 2;
        pipIsVideo = sc.pipCard.kind === "video";
        if (pipIsVideo) {
          ffInputs.push("-stream_loop", "-1", "-i", localPip);
        } else {
          ffInputs.push("-i", localPip);
        }
      }
    }

    const chapterBanner =
      sc.chapterTitle && sc.chapterTitle.trim() && sc.chapterTitle.trim() !== prevChapter
        ? sc.chapterTitle.trim()
        : undefined;
    if (sc.chapterTitle?.trim()) prevChapter = sc.chapterTitle.trim();

    const isFullCardScene = !localMedia && sc.assetType === "gradient";
    const fallbackCardTitle =
      sc.pipCard?.title ??
      (isFullCardScene ? (sc.overlayText || sc.chapterTitle || sc.spokenText)?.slice(0, 56) : undefined);
    const fallbackCardCaption =
      sc.pipCard?.caption ?? (isFullCardScene ? sc.spokenText?.slice(0, 74) : undefined);

    sceneFilterDefs.push({
      inputIndex,
      durationSec: dur,
      isVideo: sc.assetType === "video" && Boolean(localMedia),
      trimStartSec: sc.trimStartSec,
      trimEndSec: sc.trimEndSec,
      cameraEffect: sc.videoCameraEffect,
      jumpCutZoom: sc.jumpCutZoom,
      chapterTitle: chapterBanner,
      fallbackColor: sc.fallbackColors?.[0] ?? "#0f172a",
      isFullCardScene,
      preserveVideoAudio: sc.preserveVideoAudio,
      videoVolume: sc.videoVolume,
      hasAudio,
      pipOverlayInputIndex,
      pipIsVideo,
      pipPosition: sc.pipCard?.position ?? "right",
      pipTitle: pipOverlayInputIndex === undefined ? fallbackCardTitle : undefined,
      pipCaption: pipOverlayInputIndex === undefined ? fallbackCardCaption : undefined,
    });
  }

  let brandLogoInputIndex: number | undefined;
  if (params.props.brandLogo?.localUri) {
    const localLogo = await resolveAssetToLocalFile(
      params.props.brandLogo.localUri,
      params.workDir,
      "cm-logo",
      cache,
    );
    if (localLogo) {
      brandLogoInputIndex = ffInputs.length / 2;
      ffInputs.push("-i", localLogo);
    }
  }

  const graph = buildCustomMediaFilterGraph({
    scenes: sceneFilterDefs,
    outWidth: params.props.width || 1080,
    outHeight: params.props.height || 1920,
    fps,
    includeClipAudio: anyClipHasAudio,
    brandLogoInputIndex,
    brandLogo: brandLogoInputIndex !== undefined ? params.props.brandLogo : undefined,
  });

  const useNvenc = await detectNvencSupport(ffmpegPath);
  const videoCodecArgs = useNvenc
    ? ["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-cq", "20", "-b:v", "0", "-pix_fmt", "yuv420p"]
    : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p"];

  const ffArgs = [
    "-y",
    ...ffInputs,
    "-filter_complex",
    graph.filterComplex,
    "-map",
    graph.outVideoLabel,
    ...(graph.outAudioLabel
      ? ["-map", graph.outAudioLabel, "-c:a", "aac", "-b:a", "192k"]
      : ["-an"]),
    ...videoCodecArgs,
    rawVideoPath,
  ];

  const totalSec = Math.max(1, params.props.durationInFrames / fps);
  await params.onProgress?.(10);

  await new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpegPath, ffArgs, { stdio: ["ignore", "pipe", "pipe"] });
    let stderrTail = "";
    let cancelled = false;
    let lastPct = 10;

    child.stderr?.on("data", (chunk: Buffer) => {
      const txt = chunk.toString("utf8");
      stderrTail = `${stderrTail}${txt}`.slice(-2400);
      const m = txt.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (m && params.onProgress) {
        const curSec =
          Number(m[1]) * 3600 + Number(m[2]) * 60 + Number.parseFloat(m[3] || "0");
        const pct = Math.min(78, Math.max(12, Math.round((curSec / totalSec) * 76)));
        if (pct >= lastPct + 3) {
          lastPct = pct;
          void Promise.resolve(params.onProgress(pct)).catch(() => undefined);
        }
      }
    });

    const timer = params.shouldCancel
      ? setInterval(() => {
          if (cancelled) return;
          void params
            .shouldCancel!()
            .then((hit) => {
              if (hit && !cancelled) {
                cancelled = true;
                child.kill("SIGTERM");
              }
            })
            .catch(() => undefined);
        }, 2500)
      : null;

    child.on("error", (err) => {
      if (timer) clearInterval(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (timer) clearInterval(timer);
      if (cancelled) {
        reject(new Error("JOB_CANCELLED_BY_USER"));
        return;
      }
      if (code === 0 && existsSync(rawVideoPath)) {
        resolve();
        return;
      }
      reject(new Error(`FFmpeg custom compositor falló (exit=${code ?? "null"}): ${stderrTail.trim()}`));
    });
  });

  await params.onProgress?.(82);
  const overrideVoicePath = await resolveAssetToLocalFile(
    params.props.audioUrl,
    params.workDir,
    "cm-voice",
    cache,
  );

  return postProcessRenderedVideo({
    rawVideoPath,
    props: params.props,
    workDir: params.workDir,
    musicDb: params.musicDb,
    voicePolish: params.voicePolish,
    cinemaFinish: params.cinemaFinish,
    burnSubtitles: params.burnSubtitles,
    overrideVoicePath: overrideVoicePath ?? undefined,
    onProgress: params.onProgress,
  });
}

