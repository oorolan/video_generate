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

  const theme = process.argv[2] || "narrative_throne";
  const aspectRatio =
    process.argv[3] === "16:9" || process.argv[3] === "1:1" ? process.argv[3] : "9:16";
  const isNarrative = theme === "narrative_throne";
  const isStickman = isNarrative || theme === "stickman_mentality";
  const effectiveTheme = isNarrative ? "stickman_mentality" : theme;
  const script = isNarrative
    ? "El rey orgulloso levantó un muro de oro creyendo que nadie lo derribaría. Pero el anciano profeta entró al salón del trono y anunció el fin de su reino. En silencio, su corona cayó ante las estrellas del desierto."
    : isStickman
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
  const totalFrames = Math.max(90, Math.round(durationSec * fps));
  const third = Math.round(totalFrames / 3);
  const half = Math.round(totalFrames / 2);
  const config = ProjectConfigSchema.parse({
    aspectRatio,
    resolution: "1080p",
    hyperframesTheme: effectiveTheme,
    voicePolish: true,
    cinemaFinish: true,
  });

  const width = aspectRatio === "16:9" ? 1920 : aspectRatio === "1:1" ? 1080 : 1080;
  const height = aspectRatio === "16:9" ? 1080 : aspectRatio === "1:1" ? 1080 : 1920;

  const narrativeCast = isNarrative
    ? [
        {
          castId: "king",
          name: "Rey orgulloso",
          bodyColor: "#ffffff",
          accentColor: "#facc15",
          accessories: ["crown", "royal_robe"],
          scale: 1,
          defaultMood: "determined",
        },
        {
          castId: "prophet",
          name: "Anciano profeta",
          bodyColor: "#e2e8f0",
          accentColor: "#38bdf8",
          accessories: ["royal_robe", "staff"],
          scale: 1,
          defaultMood: "focused",
        },
      ]
    : undefined;

  const enriched = await enrichPropsForHyperframes({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: config.hyperframesTheme,
      animationLevel: "animated_v2",
      title: isNarrative
        ? "La caída del rey orgulloso"
        : isStickman
          ? "Iniciador vs Terminador"
          : "Prueba Local HyperFrames",
      width,
      height,
      fps,
      durationInFrames: totalFrames,
      audioUrl: tts.audioPath,
      musicVolume: 0.14,
      sfxVolume: 0.28,
      pixelIntensity: 0,
      crtEffect: false,
      subtitlesEnabled: true,
      subtitleStyle: config.subtitleStyle,
      stickmanCast: narrativeCast,
      words: aligned.words,
      scenes: isNarrative
        ? [
            {
              id: "scene-1",
              startFrame: 0,
              endFrame: third,
              assetType: "gradient",
              assetUrl: "",
              fallbackColors: ["#171006", "#3b2307"],
              transition: "fade",
              pixelEffect: false,
              spokenText: "El rey orgulloso levantó un muro de oro creyendo que nadie lo derribaría.",
              animation: {
                narratorVisible: false,
                character: "none",
                characterPose: "enthroned",
                stickmanActors: [
                  {
                    castId: "king",
                    x: width > height ? 780 : 450,
                    y: 740,
                    scale: 1,
                    flipX: false,
                    lookDir: 1,
                    startPose: "enthroned",
                    startMood: "determined",
                  },
                ],
                visualStyle: "editorial_stickman",
                celestialBody: "none",
                sceneProp: "throne",
                crowdCount: 0,
                svgMotif: "story_spark",
                infographicData: [],
                mood: "gold_glory",
                accentColor: "#FACC15",
                cameraMove: "parallax_float",
                sfxCue: "whoosh",
                visualFx: "light_burst",
                sceneBackgroundSvg: `<svg viewBox="0 0 900 1100"><g opacity="0.48"><path d="M120 820 L120 260 L240 260 L240 820 Z M660 820 L660 260 L780 260 L780 820 Z" fill="#facc15" opacity="0.22"/><path d="M160 820 L740 820 L700 760 L200 760 Z" fill="#92400e" opacity="0.45"/></g></svg>`,
                svgMarkup: `<svg viewBox="0 0 900 1100"><g data-role="object"><path d="M330 780 L570 780 L560 440 L340 440 Z" fill="#451a03" stroke="#facc15" stroke-width="6"/><polygon points="360,440 450,350 540,440" fill="#facc15" opacity="0.8"/></g></svg>`,
              },
            },
            {
              id: "scene-2",
              startFrame: third,
              endFrame: third * 2,
              assetType: "gradient",
              assetUrl: "",
              fallbackColors: ["#12090d", "#2c1118"],
              transition: "zoom_in",
              pixelEffect: false,
              spokenText: "Pero el anciano profeta entró al salón del trono y anunció el fin de su reino.",
              animation: {
                narratorVisible: false,
                character: "none",
                characterPose: "pointing",
                stickmanActors: [
                  {
                    castId: "prophet",
                    x: 270,
                    y: 740,
                    scale: 1,
                    flipX: false,
                    lookDir: 1,
                    startPose: "pointing",
                    startMood: "determined",
                  },
                  {
                    castId: "king",
                    x: 630,
                    y: 740,
                    scale: 1,
                    flipX: true,
                    lookDir: -1,
                    startPose: "crowned_standing",
                    startMood: "angry",
                  },
                ],
                visualStyle: "editorial_stickman",
                celestialBody: "none",
                sceneProp: "scroll",
                crowdCount: 0,
                svgMotif: "story_spark",
                infographicData: [],
                mood: "dark_conflict",
                accentColor: "#F97316",
                cameraMove: "punch_in",
                sfxCue: "impact_hit",
                visualFx: "shockwave_ring",
                sceneBackgroundSvg: `<svg viewBox="0 0 900 1100"><g opacity="0.45"><line x1="80" y1="820" x2="820" y2="820" stroke="#f97316" stroke-width="4" opacity="0.5"/><path d="M220 260 L220 820 M680 260 L680 820" stroke="#94a3b8" stroke-width="18" opacity="0.24"/></g></svg>`,
                svgMarkup: `<svg viewBox="0 0 900 1100"><g data-role="object" transform="translate(450,520)"><rect x="-46" y="-58" width="92" height="116" rx="10" fill="#fef3c7" stroke="#f59e0b" stroke-width="4"/><line x1="-26" y1="-22" x2="26" y2="-22" stroke="#78350f" stroke-width="4"/><line x1="-26" y1="4" x2="26" y2="4" stroke="#78350f" stroke-width="4"/><line x1="-26" y1="30" x2="14" y2="30" stroke="#78350f" stroke-width="4"/></g></svg>`,
              },
            },
            {
              id: "scene-3",
              startFrame: third * 2,
              endFrame: totalFrames,
              assetType: "gradient",
              assetUrl: "",
              fallbackColors: ["#060b16", "#111c33"],
              transition: "fade",
              pixelEffect: false,
              spokenText: "En silencio, su corona cayó ante las estrellas del desierto.",
              animation: {
                narratorVisible: false,
                character: "none",
                characterPose: "kneeling",
                stickmanActors: [
                  {
                    castId: "king",
                    x: 430,
                    y: 740,
                    scale: 1,
                    flipX: false,
                    lookDir: 1,
                    startPose: "kneeling",
                    startMood: "sorrow",
                  },
                ],
                visualStyle: "editorial_stickman",
                celestialBody: "moon",
                sceneProp: "desert",
                crowdCount: 0,
                svgMotif: "story_spark",
                infographicData: [],
                mood: "cold_mystery",
                accentColor: "#38BDF8",
                cameraMove: "zoom_out",
                sfxCue: "chime",
                visualFx: "floating_embers",
                sceneBackgroundSvg: `<svg viewBox="0 0 900 1100"><g opacity="0.7"><circle cx="190" cy="180" r="4" fill="#e0f2fe"/><circle cx="340" cy="130" r="3" fill="#bae6fd"/><circle cx="640" cy="160" r="5" fill="#e0f2fe"/><circle cx="760" cy="240" r="3" fill="#38bdf8"/><path d="M0 860 Q260 790 520 850 T900 830 L900 1100 L0 1100 Z" fill="#0f172a" opacity="0.7"/></g></svg>`,
                svgMarkup: `<svg viewBox="0 0 900 1100"><g data-role="object" transform="translate(560,860) rotate(22)"><polygon points="-28,12 -34,-12 -14,2 0,-18 14,2 34,-12 28,12" fill="#facc15" stroke="#fef08a" stroke-width="3"/></g></svg>`,
              },
            },
          ]
        : isStickman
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

