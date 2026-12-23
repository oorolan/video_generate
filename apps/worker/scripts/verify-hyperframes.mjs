import "../dist/env.js";
import { mkdirSync } from "node:fs";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { ProjectConfigSchema } from "@video-gen/shared";
import { enrichPropsForHyperframes } from "../dist/hyperframes/director.js";
import { resolveFfprobePath, resolveFfmpegPath } from "../dist/media/ffmpegPath.js";
import { renderHyperframesVideo } from "../dist/media/hyperframesRenderer.js";
import { synthesizeVoice } from "../dist/media/tts.js";
import { alignAudioSubtitles, measureAudioDurationSec } from "../dist/media/whisper.js";

const execFileAsync = promisify(execFile);

async function main() {
  const outRoot = path.resolve(process.cwd(), "renders/smoke-hyperframes");
  mkdirSync(outRoot, { recursive: true });

  const theme = process.argv[2] || "editorial_glass";
  const isStickman = theme === "stickman_mentality";
  const script = isStickman
    ? "Mientras el sobrepensador pospone la alarma con dolor creciente, el ejecutor se levanta al instante."
    : "Bienvenido a HyperFrames con Whisper y FFmpeg funcionando al cien por ciento en tu equipo.";
  console.log("[1/4] Generando narración Edge-TTS en español...");
  const tts = await synthesizeVoice({
    text: script,
    provider: "edge_tts",
    voiceId: "es-MX-DaliaNeural",
    outDir: outRoot,
  });

  const durationSec = await measureAudioDurationSec(tts.audioPath);
  console.log(`[2/4] Transcribiendo con whisper.cpp (duración=${durationSec.toFixed(2)}s)...`);
  const aligned = await alignAudioSubtitles({
    audioPath: tts.audioPath,
    text: script,
    durationSec,
    wordBoundaries: tts.wordBoundaries,
    language: "es",
  });
  console.log(
    `      alignmentMethod=${aligned.alignmentMethod}, words=${aligned.words.length}`,
  );

  const fps = 30;
  const totalFrames = Math.max(60, Math.round(durationSec * fps));
  const half = Math.round(totalFrames / 2);
  const config = ProjectConfigSchema.parse({
    aspectRatio: "9:16",
    resolution: "1080p",
    hyperframesTheme: theme,
    voicePolish: true,
    cinemaFinish: true,
  });

  const enriched = await enrichPropsForHyperframes({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: config.hyperframesTheme,
      animationLevel: "animated_v2",
      title: isStickman ? "Iniciador vs Terminador" : "Prueba Local HyperFrames",
      width: 1080,
      height: 1920,
      fps,
      durationInFrames: totalFrames,
      audioUrl: tts.audioPath,
      musicVolume: 0.14,
      sfxVolume: 0.28,
      pixelIntensity: 0,
      crtEffect: false,
      subtitlesEnabled: true,
      subtitleStyle: config.subtitleStyle,
      words: aligned.words,
      scenes: isStickman
        ? [
            {
              id: "scene-1",
              startFrame: 0,
              endFrame: half,
              assetType: "gradient",
              assetUrl: "",
              fallbackColors: ["#050608", "#111216"],
              transition: "fade",
              pixelEffect: false,
              spokenText: "Mientras el sobrepensador pospone la alarma con dolor creciente, el ejecutor se levanta al instante.",
            },
            {
              id: "scene-2",
              startFrame: half,
              endFrame: totalFrames,
              assetType: "gradient",
              assetUrl: "",
              fallbackColors: ["#050608", "#111216"],
              transition: "fade",
              pixelEffect: false,
              spokenText: "sino seguir construyendo raíces firmes cuando nadie mira",
            },
          ]
        : [
        {
          id: "scene-1",
          startFrame: 0,
          endFrame: half,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#0f172a", "#1e1b4b"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Bienvenido a HyperFrames con Whisper",
          animation: {
            narratorVisible: false,
            character: "none",
            characterPose: "explaining",
            actors: [],
            visualStyle: "motion_graphics",
            celestialBody: "none",
            sceneProp: "none",
            crowdCount: 0,
            svgMotif: "story_spark",
            infographicData: [],
            mood: "tech",
            accentColor: "#38BDF8",
            cameraMove: "parallax_float",
            sfxCue: "whoosh",
            visualFx: "none",
            svgMarkup: `<svg viewBox="0 0 800 800"><defs><linearGradient id="gw" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#818cf8"/></linearGradient><g id="wing"><path d="M0 0 C-110 -120 -250 -60 -230 60 C-210 150 -80 140 0 30 Z" fill="url(#gw)" stroke="#e0f2fe" stroke-width="3"/><path d="M-25 5 C-90 -55 -170 -20 -165 48" fill="none" stroke="#ffffff" opacity="0.35" stroke-width="4"/></g></defs><g data-object-id="crest" data-role="object" transform="translate(400,400)"><g data-role="part"><use href="#wing" transform="translate(-14,0)"/></g><g data-role="part"><use href="#wing" transform="translate(14,0) scale(-1,1)"/></g><ellipse cx="0" cy="10" rx="18" ry="85" fill="#facc15" stroke="#0f172a" stroke-width="4"/></g></svg>`,
          },
        },
        {
          id: "scene-2",
          startFrame: half,
          endFrame: totalFrames,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#064e3b", "#0f172a"],
          transition: "zoom_in",
          pixelEffect: false,
          spokenText: "FFmpeg funcionando al cien por ciento en tu equipo",
        },
      ],
    },
    config,
    scriptText: script,
  });

  console.log("[3/4] Renderizando MP4 con HyperFrames + FFmpeg post-proceso...");
  const result = await renderHyperframesVideo({
    props: enriched,
    workDir: outRoot,
    voicePolish: true,
    cinemaFinish: true,
    onProgress: (pct) => console.log(`      progreso: ${pct}%`),
  });

  const ffprobe = resolveFfprobePath(resolveFfmpegPath());
  const { stdout } = await execFileAsync(ffprobe, [
    "-v",
    "error",
    "-show_entries",
    "format=duration,size:stream=codec_type,codec_name,width,height",
    "-of",
    "json",
    result.finalVideoPath,
  ]);
  console.log("[4/4] Render listo:", result.finalVideoPath);
  console.log("      Thumbnail:", result.thumbnailPath);
  console.log("      FFprobe:", stdout.trim());
}

main().catch((err) => {
  console.error("Smoke render error:", err);
  process.exit(1);
});

