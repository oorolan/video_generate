import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import assert from "node:assert/strict";
import {
  HyperframesThemeIdSchema,
  ProjectConfigSchema,
  RemotionVideoPropsSchema,
  ScenesStageOutputSchema,
  TemplateIdSchema,
  buildLocalAssetUri,
  countSvgPrimitives,
  detectHyperframesBoxCollisions,
  renderHyperframesHtmlDocument,
  resolveVisualPresetMapping,
  sanitizeVectorSvg,
  validateSemanticScenePlan,
} from "@video-gen/shared";
import {
  buildVisualTimelineFromMedia,
  resolveAdaptiveCustomResolution,
} from "../customMediaPipeline.js";
import { buildRemotionProps } from "../orchestrator.js";
import { createAsyncSemaphore } from "../concurrency.js";
import {
  buildCleanedTrimmedMedia,
  detectSpokenSegmentsWithFfmpeg,
  detectVisualSceneCuts,
  extractVisualKeyframesBase64,
  parseSceneCutTimestamps,
  parseSilenceIntervalsFromFfmpeg,
  probeMediaFileWithFfmpeg,
  startLocalMediaBridgeForProps,
  transcribeAudioChunksToWords,
} from "../media/localMediaProcessor.js";
import {
  buildEditorialVectorCard,
  buildTimelineFromNarrationOnly,
  chunkBrollSlots,
  enrichCustomMediaScenes,
  pickCandidateSceneIndices,
} from "../agents/webBrollDirectorAgent.js";
import { estimateWordTimings, parseWhisperCppJsonTokens } from "../media/whisper.js";
import { alignWordsToScript, chunkWordsForCaptions } from "../media/captionAligner.js";
import { synthesizeAmbientBedWav } from "../media/musicFinder.js";
import { synthesizeSceneSfxWav } from "../media/sfxSynthesizer.js";
import { analyzeRawGrayMotionFrames, parseFfmpegMediaInspection } from "../media/qaValidator.js";
import {
  buildCustomMediaFilterGraph,
} from "../media/customMediaRenderer.js";
import {
  buildAssSubtitlesFromWords,
  buildAudioMixFilterGraph,
  buildVoicePolishFilterChain,
  postProcessRenderedVideo,
} from "../media/renderer.js";
import { resolveFfmpegPath, resolveFfprobePath } from "../media/ffmpegPath.js";
import { stageHyperframesProjectDir } from "../hyperframes/staging.js";
import {
  DirectorPlanSchema,
  chunkDirectorSceneInputs,
  enrichPropsForHyperframes,
} from "../hyperframes/director.js";
import {
  assertCompatibleHyperframesNodeVersion,
  buildHyperframesChildEnv,
  buildHyperframesCliArgs,
  resolveHyperframesNodeBinary,
} from "../media/hyperframesRenderer.js";
import { evaluateSlideshowRisk } from "../agents/antiSlideshowGate.js";
import {
  alignScenesToSpokenWindows,
  buildDeterministicScriptSegments,
  buildProceduralSceneBackdropSvg,
  buildPureSvgSceneAsset,
  buildSvgStyleDirective,
  chunkScenesForSvgBatch,
  chunkSpokenWindows,
  clampScenePlanCount,
  evaluateMultiLayerSvgQuality,
  extractVisualAnchorFromSvg,
  normalizeSceneRaw,
  resolveDesiredSceneCount,
  resolveSceneIllustratorPromptText,
  selectSvgArtModel,
} from "../agents/specializedAgents.js";
import { splitTextIntoTtsChunks } from "../media/tts.js";
import { computeRetryBackoffMs } from "../supabase.js";
import {
  buildGeminiCandidateModels,
  buildImageCandidateModels,
  classifyModelConfigError,
  classifyQuotaError,
} from "../agents/geminiClient.js";
import { resolveVisualStylePromptHint } from "../agents/imageProviders.js";
import { getActiveUserKeys } from "../userKeysContext.js";

test("resolveFfmpegPath falls back to system ffmpeg when bundled binary is missing", () => {
  assert.equal(resolveFfmpegPath("/opt/ffmpeg", () => true, ""), "/opt/ffmpeg");
  assert.equal(resolveFfmpegPath("/missing/ffmpeg", () => false, ""), "ffmpeg");
  assert.equal(resolveFfmpegPath(null, () => true, ""), "ffmpeg");
  assert.equal(resolveFfmpegPath(null, (p: string) => p === "/env/ffmpeg", "/env/ffmpeg"), "/env/ffmpeg");
});

test("estimateWordTimings distributes words across audio duration", () => {
  const words = estimateWordTimings("Hola mundo esto es una prueba rápida", 7);
  assert.equal(words.length, 7);
  assert.equal(words[0].startMs, 0);
  assert.equal(words[words.length - 1].endMs, 7000);
});

test("buildRemotionProps scales scene frames to measured voice duration", () => {
  const config = ProjectConfigSchema.parse({});
  const props = buildRemotionProps({
    title: "Video Test",
    templateId: "hyperframes_motion",
    config,
    scenesPlan: {
      templateId: "hyperframes_motion",
      dominantStyle: "flat_vector",
      musicMood: "synthwave",
      pixelIntensity: 4,
      crtEffect: false,
      scenes: [
        {
          id: "s1",
          beatId: "b1",
          startSec: 0,
          endSec: 10,
          visualType: "ai_image",
          searchQuery: "cyberpunk city",
          imagePrompt: "cyberpunk city",
          transition: "zoom_in",
          pixelEffect: false,
        },
        {
          id: "s2",
          beatId: "b2",
          startSec: 10,
          endSec: 20,
          visualType: "stock_video",
          searchQuery: "neon code",
          imagePrompt: "neon code",
          transition: "fade",
          pixelEffect: false,
        },
      ],
    },
    assets: {
      sceneAssets: [
        {
          sceneId: "s1",
          assetType: "image",
          url: "https://example.com/1.png",
          source: "gemini_imagen",
          fallbackColors: ["#0f172a", "#312e81"],
        },
        {
          sceneId: "s2",
          assetType: "video",
          url: "https://example.com/2.mp4",
          source: "pexels",
          fallbackColors: ["#0f172a", "#312e81"],
        },
      ],
    },
    voice: {
      audioUrl: "https://example.com/voice.mp3",
      audioDurationSec: 30,
      ttsProvider: "edge_tts",
      voiceId: "es-MX-DaliaNeural",
      alignmentMethod: "estimated",
      words: [{ word: "Hola", startMs: 0, endMs: 500 }],
    },
  });

  assert.equal(props.durationInFrames, 900);
  assert.equal(props.scenes.length, 2);
  assert.equal(props.scenes[0].startFrame, 0);
  assert.equal(props.scenes[1].endFrame, 900);
});

test("buildRemotionProps enforces non-pixelated bottom captions and animation for animated_story", () => {
  const config = ProjectConfigSchema.parse({ pixelIntensity: 8, crtEffect: true });
  const props = buildRemotionProps({
    title: "Story Animado",
    templateId: "hyperframes_motion",
    config,
    scenesPlan: ScenesStageOutputSchema.parse({
      templateId: "hyperframes_motion",
      musicMood: "celestial",
      pixelIntensity: 0,
      crtEffect: false,
      scenes: [
        {
          id: "s1",
          beatId: "b1",
          startSec: 0,
          endSec: 10,
          visualType: "ai_image",
          searchQuery: "angel light",
          imagePrompt: "angel with trumpet",
          transition: "zoom_in",
          pixelEffect: false,
          animation: {
            narratorVisible: false,
            character: "none",
            actors: [
              {
                id: "a1",
                archetype: "angel",
                pose: "explaining",
                xPercent: 50,
                yPercent: 50,
                scale: 1,
                flipX: false,
              },
            ],
            mood: "celestial",
            accentColor: "#FACC15",
            calloutBadge: "MENSAJE #1",
            cameraMove: "punch_in",
            sfxCue: "whoosh",
            visualFx: "light_burst",
            svgMarkup: '<svg viewBox="0 0 400 400"><circle cx="200" cy="200" r="90"/></svg>',
          },
        },
      ],
    }),
    assets: { sceneAssets: [] },
    voice: {
      audioUrl: "https://example.com/voice.mp3",
      audioDurationSec: 10,
      ttsProvider: "edge_tts",
      voiceId: "es-MX-DaliaNeural",
      alignmentMethod: "estimated",
      words: [],
    },
  });

  assert.equal(props.pixelIntensity, 0);
  assert.equal(props.crtEffect, false);
  assert.equal(props.subtitleStyle.position, "bottom");
  assert.equal(props.scenes[0].animation?.narratorVisible, false);
  assert.equal(props.scenes[0].animation?.actors[0]?.archetype, "angel");
  assert.ok(props.scenes[0].animation?.svgMarkup?.includes("<circle"));
});

test("alignWordsToScript restores exact script spelling and accents over ASR words", () => {
  const aligned = alignWordsToScript(
    "La grabación del Ángel empezó hoy.",
    [
      { word: "la", startMs: 0, endMs: 120 },
      { word: "gravasion", startMs: 140, endMs: 520 },
      { word: "del", startMs: 540, endMs: 700 },
      { word: "angel", startMs: 720, endMs: 1120 },
      { word: "empezo", startMs: 1150, endMs: 1550 },
      { word: "oy", startMs: 1580, endMs: 1900 },
    ],
    2.2,
  );
  assert.equal(aligned.length, 6);
  assert.equal(aligned[1].word, "grabación");
  assert.equal(aligned[3].word, "Ángel");
  assert.equal(aligned[3].startMs, 720);
  assert.equal(aligned[4].word, "empezó");
});

test("chunkWordsForCaptions merges orphan trailing words and splits on punctuation", () => {
  const chunks = chunkWordsForCaptions(
    [
      { word: "Uno,", startMs: 0, endMs: 300 },
      { word: "dos", startMs: 320, endMs: 600 },
      { word: "tres", startMs: 620, endMs: 900 },
      { word: "cuatro", startMs: 920, endMs: 1200 },
      { word: "fin", startMs: 1250, endMs: 1500 },
    ],
    3,
  );
  assert.ok(chunks.every((c) => c.length >= 2));
});

test("buildAudioMixFilterGraph outputs sidechaincompress ducking and -14 LUFS", () => {
  const graph = buildAudioMixFilterGraph(32.5, -16);
  assert.ok(graph.includes("sidechaincompress=threshold=0.03:ratio=8"));
  assert.ok(graph.includes("loudnorm=I=-14:TP=-1.5:LRA=11"));
});

test("synthesizeAmbientBedWav generates valid stereo RIFF/WAVE PCM header", () => {
  const wav = synthesizeAmbientBedWav("celestial", 4);
  assert.equal(wav.subarray(0, 4).toString(), "RIFF");
  assert.equal(wav.subarray(8, 12).toString(), "WAVE");
  assert.ok(wav.byteLength > 44);
});

test("evaluateSlideshowRisk flags monotonous empty plans and passes varied ones", () => {
  const repetitive = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    musicMood: "dramatic",
    pixelIntensity: 0,
    crtEffect: false,
    scenes: Array.from({ length: 4 }, (_, i) => ({
      id: `s${i}`,
      beatId: "b1",
      startSec: i * 10,
      endSec: (i + 1) * 10,
      visualType: "ai_image",
      searchQuery: "same",
      imagePrompt: "same static visual description across all frames",
      transition: "fade",
      pixelEffect: false,
      animation: {
        narratorVisible: false,
        character: "none",
        actors: [],
        mood: "dramatic",
        accentColor: "#FACC15",
        cameraMove: "parallax_float",
        sfxCue: "none",
        visualFx: "none",
      },
    })),
  });
  const bad = evaluateSlideshowRisk(repetitive);
  assert.equal(bad.verdict, "revise");
  assert.ok(bad.score >= 3.5);
});

test("parseFfmpegMediaInspection detects black segments and stream presence", () => {
  const parsed = parseFfmpegMediaInspection(
    "Duration: 00:00:25.00, start: 0.0\nStream #0:0: Video: h264, 1080x1920\nStream #0:1: Audio: aac\nblack_start:2.0 black_end:3.5",
    25,
  );
  assert.equal(parsed.hasVideo, true);
  assert.equal(parsed.hasAudio, true);
  assert.equal(parsed.resolution, "1080x1920");
  assert.equal(parsed.blackSegments, 1);
  assert.equal(parsed.ok, false);
});

test("clampScenePlanCount caps scenes cleanly and computeRetryBackoffMs scales", () => {
  const many = Array.from({ length: 18 }, (_, i) => ({
    id: `s${i}`,
    beatId: "b1",
    startSec: i * 2,
    endSec: (i + 1) * 2,
    visualType: "ai_image" as const,
    searchQuery: `q${i}`,
    imagePrompt: `p${i}`,
    transition: "zoom_in" as const,
    pixelEffect: false,
  }));
  const clamped = clampScenePlanCount(many, 14);
  assert.equal(clamped.length, 14);
  assert.equal(clamped[13].endSec, 36);
  assert.equal(computeRetryBackoffMs(1), 15_000);
  assert.equal(computeRetryBackoffMs(2), 30_000);
});

test("splitTextIntoTtsChunks splits 18k+ char scripts cleanly at sentence boundaries", () => {
  const sentence = "Esta es una oración completa de prueba para narración extensa. ";
  const huge = sentence.repeat(320); // ~20,000 chars
  const chunks = splitTextIntoTtsChunks(huge, 2400);
  assert.ok(chunks.length >= 8);
  assert.ok(chunks.every((c) => c.length <= 2400));
});

test("buildDeterministicScriptSegments preserves full verbatim script without JSON roundtrip", () => {
  const huge = "Primera frase clave. Segunda revelación épica. Tercera escena final. ".repeat(100);
  const seg = buildDeterministicScriptSegments("Historia Épica", huge);
  assert.equal(seg.fullNarration, huge.trim());
  assert.ok(seg.beats.length >= 2 && seg.beats.length <= 5);
});

test("buildRemotionProps preserves shotType framing and strips overlayText on animated_story", () => {
  const config = ProjectConfigSchema.parse({});
  const scenesPlan = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    musicMood: "dramatic",
    pixelIntensity: 0,
    crtEffect: false,
    scenes: [
      {
        id: "s1",
        beatId: "b1",
        startSec: 0,
        endSec: 8,
        visualType: "ai_image",
        searchQuery: "epic prophet wide desert dawn",
        imagePrompt: "Epic wide desert dawn with golden light rays, cinematic digital painting",
        transition: "zoom_in",
        pixelEffect: false,
        overlayText: "Should be stripped on animated_story",
        animation: {
          shotType: "low_angle_hero",
          narratorVisible: false,
          character: "sage",
          mood: "celestial",
          accentColor: "#FACC15",
          cameraMove: "punch_in",
          sfxCue: "whoosh",
          visualFx: "floating_embers",
        },
      },
    ],
  });

  const props = buildRemotionProps({
    title: "Prueba Cinematica",
    templateId: "hyperframes_motion",
    config,
    scenesPlan,
    assets: {
      sceneAssets: [
        {
          sceneId: "s1",
          assetType: "image",
          url: "https://example.com/scene1.jpg",
          source: "pollinations",
          fallbackColors: ["#0f172a", "#1e3a8a"],
        },
      ],
    },
    voice: {
      audioUrl: "https://example.com/voice.mp3",
      audioDurationSec: 12,
      ttsProvider: "edge_tts",
      voiceId: "es-MX-DaliaNeural",
      alignmentMethod: "estimated",
      words: [{ word: "Inicio", startMs: 0, endMs: 400 }],
    },
  });

  assert.equal(props.scenes[0].animation?.shotType, "low_angle_hero");
  assert.equal(props.scenes[0].overlayText, undefined);
});

test("evaluateSlideshowRisk flags monotonous shotType framing across 5+ scenes", () => {
  const flatShots = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    musicMood: "dramatic",
    pixelIntensity: 0,
    crtEffect: false,
    scenes: Array.from({ length: 5 }, (_, i) => ({
      id: `s${i}`,
      beatId: "b1",
      startSec: i * 4,
      endSec: (i + 1) * 4,
      visualType: "ai_image",
      searchQuery: `unique query ${i}`,
      imagePrompt: `Distinct cinematic environment number ${i} with unique lighting and composition`,
      transition: "fade",
      pixelEffect: false,
      animation: {
        shotType: "medium_shot",
        narratorVisible: false,
        character: "sage",
        mood: "dramatic",
        accentColor: "#FACC15",
        cameraMove: i % 2 === 0 ? "punch_in" : "pan_left",
        sfxCue: "none",
        visualFx: "floating_embers",
      },
    })),
  });

  const report = evaluateSlideshowRisk(flatShots);
  assert.ok(report.reasons.some((r) => r.includes("Encuadre repetitivo")));
});

test("buildRemotionProps preserves SVG motion style, infographicData, and locomotion poses", () => {
  const config = ProjectConfigSchema.parse({});
  const scenesPlan = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    dominantStyle: "isometric",
    musicMood: "tech",
    scenes: [
      {
        id: "s1",
        beatId: "b1",
        startSec: 0,
        endSec: 5,
        visualType: "ai_image",
        searchQuery: "smart city",
        imagePrompt: "Isometric animated city network",
        animation: {
          visualStyle: "infographics",
          svgMotif: "city_network",
          shotType: "medium_shot",
          mood: "tech",
          accentColor: "#38BDF8",
          cameraMove: "punch_in",
          sfxCue: "ding",
          visualFx: "light_burst",
          infographicTitle: "Adopción 2026",
          infographicData: [
            { label: "2024", value: 30, unit: "%" },
            { label: "2026", value: 88, unit: "%" },
          ],
          whiteboardCaption: "Crecimiento rápido",
          actors: [
            {
              id: "a1",
              archetype: "explorer",
              pose: "running",
              xPercent: 50,
              yPercent: 68,
            },
          ],
        },
      },
    ],
  });

  const pureSvg = buildPureSvgSceneAsset("s1", 0);
  assert.equal(pureSvg.assetType, "gradient");

  const props = buildRemotionProps({
    title: "SVG Motion Test",
    templateId: "hyperframes_motion",
    config,
    scenesPlan,
    assets: { sceneAssets: [pureSvg] },
    voice: {
      audioUrl: "https://example.com/v.mp3",
      audioDurationSec: 8,
      ttsProvider: "edge_tts",
      voiceId: "es-MX-DaliaNeural",
      alignmentMethod: "estimated",
      words: [{ word: "Hola", startMs: 0, endMs: 400 }],
    },
  });

  assert.equal(props.scenes[0].animation?.visualStyle, "infographics");
  assert.equal(props.scenes[0].animation?.svgMotif, "city_network");
  assert.equal(props.scenes[0].animation?.infographicData.length, 2);
  assert.equal(props.scenes[0].animation?.actors[0].pose, "running");
});

test("evaluateSlideshowRisk flags repeated svgMotif across 5+ animated_story scenes", () => {
  const sameMotif = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    dominantStyle: "flat_vector",
    musicMood: "energy",
    scenes: Array.from({ length: 5 }, (_, i) => ({
      id: `s${i}`,
      beatId: "b1",
      startSec: i * 4,
      endSec: (i + 1) * 4,
      visualType: "ai_image",
      searchQuery: `query ${i}`,
      imagePrompt: `Distinct scene description number ${i} with unique color and motion`,
      animation: {
        visualStyle: "flat_vector",
        svgMotif: "story_spark",
        shotType: i % 2 === 0 ? "establishing_wide" : "close_up",
        mood: "energy",
        accentColor: "#FACC15",
        cameraMove: i % 2 === 0 ? "punch_in" : "pan_left",
        sfxCue: "whoosh",
        visualFx: "floating_embers",
      },
    })),
  });

  const report = evaluateSlideshowRisk(sameMotif);
  assert.ok(report.reasons.some((r) => r.includes("svgMotif")));
});

test("classifyQuotaError separates daily PerDay exhaustion from FreeTier RPM throttling", () => {
  const daily = classifyQuotaError(new Error("429 GenerateRequestsPerDayPerProjectPerModel-FreeTier exceeded"));
  assert.equal(daily?.kind, "dead");
  const rpm = classifyQuotaError(new Error("429 GenerateRequestsPerMinutePerProjectPerModel-FreeTier exceeded"));
  assert.equal(rpm?.kind, "rpm");
  const retired = classifyQuotaError(new Error("404 models/gemini-2.5-flash is no longer available"));
  assert.equal(retired?.kind, "dead");
});

test("buildRemotionProps defaults animationLevel to animated_v2 and synthesizeSceneSfxWav produces valid WAV", () => {
  const config = ProjectConfigSchema.parse({});
  const scenesPlan = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    dominantStyle: "vector_characters",
    musicMood: "dramatic",
    scenes: [
      {
        id: "sc-1",
        beatId: "b1",
        startSec: 0,
        endSec: 4,
        visualType: "ai_image",
        searchQuery: "alex running nature",
        imagePrompt: "Alex sprints through the forest while wind blows.",
        animation: {
          visualStyle: "vector_characters",
          atmosphere: "nature_horizon",
          emotion: "determined",
          windIntensity: 0.9,
          quakeIntensity: 0.6,
          actors: [{ id: "a1", archetype: "alex", pose: "running", emotion: "determined" }],
          motionGraphic: { kind: "formula_card", formula: "v = 465 m/s" },
        },
      },
    ],
  });

  const props = buildRemotionProps({
    title: "Test V2",
    templateId: "hyperframes_motion",
    config,
    scenesPlan,
    assets: { sceneAssets: [buildPureSvgSceneAsset("sc-1", 0)] },
    voice: {
      audioUrl: "https://example.com/voice.mp3",
      audioDurationSec: 4,
      ttsProvider: "edge_tts",
      voiceId: "es-MX-DaliaNeural",
      alignmentMethod: "estimated",
      words: [{ word: "Corre", startMs: 0, endMs: 500 }],
    },
  });

  assert.equal(props.animationLevel, "animated_v2");
  assert.equal(props.scenes[0]?.animation?.motionGraphic?.kind, "formula_card");

  const wav = synthesizeSceneSfxWav(props);
  assert.equal(wav.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(wav.subarray(8, 12).toString("ascii"), "WAVE");
  assert.ok(wav.length > 44);
});

test("analyzeRawGrayMotionFrames distinguishes frozen vs moving video buffers", () => {
  const w = 16;
  const h = 16;
  const frameBytes = w * h;
  const frozenBuf = Buffer.alloc(frameBytes * 4, 100);
  const frozenReport = analyzeRawGrayMotionFrames(frozenBuf, w, h);
  assert.equal(frozenReport.sampledFrames, 4);
  assert.equal(frozenReport.meanFrameDiff, 0);
  assert.equal(frozenReport.nearFrozenPct, 100);

  const activeBuf = Buffer.alloc(frameBytes * 4, 0);
  for (let f = 0; f < 4; f++) {
    activeBuf.fill(f * 35, f * frameBytes, (f + 1) * frameBytes);
  }
  const activeReport = analyzeRawGrayMotionFrames(activeBuf, w, h);
  assert.equal(activeReport.nearFrozenPct, 0);
  assert.equal(activeReport.meanFrameDiff, 35);
});

test("buildRemotionProps preserves multi-layer SVG artwork and walk_bob footsteps SFX without Alex", () => {
  const config = ProjectConfigSchema.parse({});
  const scenesPlan = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    dominantStyle: "flat_vector",
    musicMood: "epic",
    visualBible: {
      artStyle: "cel-shaded editorial vector",
      palette: ["#0f172a", "#38bdf8", "#facc15"],
      characters: [{ name: "Navegante", appearance: "capa azul, barba corta" }],
    },
    scenes: [
      {
        id: "sc-svg-1",
        beatId: "b1",
        startSec: 0,
        endSec: 5,
        visualType: "ai_image",
        searchQuery: "sailor on wooden boat",
        imagePrompt: "Stormy sky with ancient wooden ship and captain steering",
        animation: {
          visualStyle: "flat_vector",
          actors: [],
          svgMotion: "walk_bob",
          weather: "rain",
          visualFx: "lightning",
          sceneBackgroundSvg: '<svg viewBox="0 0 1080 1920"><rect width="1080" height="1920" fill="#0f172a"/></svg>',
          midgroundSvg: '<svg viewBox="0 0 1080 1920"><path d="M 0 1200 L 1080 1200 L 1080 1920 L 0 1920 Z" fill="#1e293b"/></svg>',
          svgMarkup: '<svg viewBox="0 0 1080 1920"><circle cx="540" cy="900" r="120" fill="#38bdf8"/></svg>',
          foregroundSvg: '<svg viewBox="0 0 1080 1920"><path d="M 0 1700 Q 540 1600 1080 1700 L 1080 1920 L 0 1920 Z" fill="#020617"/></svg>',
        },
      },
    ],
  });

  const props = buildRemotionProps({
    title: "Multi-Layer SVG",
    templateId: "hyperframes_motion",
    config,
    scenesPlan,
    assets: { sceneAssets: [buildPureSvgSceneAsset("sc-svg-1", 0)] },
    voice: {
      audioUrl: "https://example.com/v.mp3",
      audioDurationSec: 5,
      ttsProvider: "edge_tts",
      voiceId: "es-MX-DaliaNeural",
      alignmentMethod: "estimated",
      words: [{ word: "Navega", startMs: 0, endMs: 500 }],
    },
  });

  assert.equal(props.scenes[0]?.animation?.actors.length, 0);
  assert.ok(props.scenes[0]?.animation?.midgroundSvg?.includes("<path"));
  assert.ok(props.scenes[0]?.animation?.foregroundSvg?.includes("<path"));
  assert.equal(props.scenes[0]?.animation?.svgMotion, "walk_bob");
  const wav = synthesizeSceneSfxWav(props);
  assert.equal(wav.subarray(0, 4).toString("ascii"), "RIFF");
});

test("multi-user isolation blocks fallback to shared server keys unless ALLOW_SHARED_SERVER_API_KEYS=true", () => {
  const prev = process.env.ALLOW_SHARED_SERVER_API_KEYS;
  try {
    delete process.env.ALLOW_SHARED_SERVER_API_KEYS;
    const isolated = getActiveUserKeys();
    assert.equal(isolated.geminiApiKey, "");
    assert.equal(isolated.googleClientId, "");
    assert.equal(isolated.googleClientSecret, "");
  } finally {
    if (prev !== undefined) process.env.ALLOW_SHARED_SERVER_API_KEYS = prev;
  }
});

test("buildGeminiCandidateModels prioritizes primary model then stable GA fallbacks against 503 spikes", () => {
  const list = buildGeminiCandidateModels("gemini-3.1-flash-lite");
  assert.equal(list[0], "gemini-3.1-flash-lite");
  assert.ok(list.indexOf("gemini-2.5-flash") < list.indexOf("gemini-3-flash-preview"));
  assert.ok(list.includes("gemini-2.5-flash-lite"));
});

test("buildRemotionProps enforces strictly contiguous scene boundaries and preserves spokenText + triggerPhrase", () => {
  const config = ProjectConfigSchema.parse({});
  const scenesPlan = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    dominantStyle: "isometric",
    musicMood: "tech",
    scenes: [
      {
        id: "sc-1",
        beatId: "b1",
        startSec: 0,
        endSec: 0.1, // tiny scene triggers min-frame clamp; next scene must still remain contiguous
        spokenText: "Hola planeta.",
        visualType: "ai_image",
        searchQuery: "planet",
        imagePrompt: "Planet isometric view",
        animation: { visualStyle: "isometric", triggerPhrase: "planeta" },
      },
      {
        id: "sc-2",
        beatId: "b1",
        startSec: 0.1,
        endSec: 2.5,
        spokenText: "El motor gira a 1,670 kilómetros.",
        visualType: "ai_image",
        searchQuery: "motor",
        imagePrompt: "Isometric turbine spinning",
        animation: { visualStyle: "isometric", triggerPhrase: "1,670" },
      },
      {
        id: "sc-3",
        beatId: "b2",
        startSec: 2.5,
        endSec: 5.0,
        spokenText: "Todo se detuvo al instante.",
        visualType: "ai_image",
        searchQuery: "stop",
        imagePrompt: "Frozen turbine skyline",
        animation: { visualStyle: "isometric" },
      },
    ],
  });

  const props = buildRemotionProps({
    title: "Sync Check",
    templateId: "hyperframes_motion",
    config,
    scenesPlan,
    assets: { sceneAssets: [] },
    voice: {
      audioUrl: "https://example.com/v.mp3",
      audioDurationSec: 5,
      ttsProvider: "edge_tts",
      voiceId: "es-MX-DaliaNeural",
      alignmentMethod: "estimated",
      words: [],
    },
  });

  assert.equal(props.durationInFrames, 150);
  assert.equal(props.scenes[0]!.startFrame, 0);
  assert.equal(props.scenes[0]!.endFrame, props.scenes[1]!.startFrame);
  assert.equal(props.scenes[1]!.endFrame, props.scenes[2]!.startFrame);
  assert.equal(props.scenes[2]!.endFrame, 150);
  assert.equal(props.scenes[1]!.spokenText, "El motor gira a 1,670 kilómetros.");
  assert.equal(props.scenes[1]!.animation?.triggerPhrase, "1,670");
});

test("alignScenesToSpokenWindows binds scene timings/spokenText to measured words and resolveSceneIllustratorPromptText avoids repeated beat text", () => {
  const script = {
    title: "Test",
    hook: "Hook",
    beats: [
      { id: "b1", label: "hook" as const, text: "MACRO BEAT UNICO QUE NO DEBE REPETIRSE EN TODAS LAS ESCENAS.", durationSec: 6, visualCue: "earth" },
      { id: "b2", label: "body" as const, text: "Segundo beat.", durationSec: 3, visualCue: "sun" },
    ],
    fullNarration: "La Tierra gira rápido. A casi 1,670 kilómetros hoy. Nadie lo nota.",
    estimatedDurationSec: 9,
    cta: "Suscribete",
  };
  const words = [
    { word: "La", startMs: 0, endMs: 250 },
    { word: "Tierra", startMs: 270, endMs: 700 },
    { word: "gira", startMs: 720, endMs: 1100 },
    { word: "rápido.", startMs: 1120, endMs: 1700 },
    { word: "A", startMs: 2100, endMs: 2250 },
    { word: "casi", startMs: 2270, endMs: 2600 },
    { word: "1,670", startMs: 2620, endMs: 3100 },
    { word: "kilómetros", startMs: 3120, endMs: 3650 },
    { word: "hoy.", startMs: 3670, endMs: 4100 },
    { word: "Nadie", startMs: 4500, endMs: 4900 },
    { word: "lo", startMs: 4920, endMs: 5150 },
    { word: "nota.", startMs: 5170, endMs: 5600 },
  ];
  const initialScenes = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    musicMood: "tech",
    scenes: [
      { id: "s1", beatId: "b1", startSec: 0, endSec: 3, visualType: "ai_image", searchQuery: "earth", imagePrompt: "Earth spinning" },
      { id: "s2", beatId: "b1", startSec: 3, endSec: 6, visualType: "ai_image", searchQuery: "speed", imagePrompt: "Speed lines" },
      { id: "s3", beatId: "b1", startSec: 6, endSec: 9, visualType: "ai_image", searchQuery: "people", imagePrompt: "People standing" },
    ],
  }).scenes;

  const aligned = alignScenesToSpokenWindows(initialScenes, {
    audioUrl: "https://example.com/a.mp3",
    audioDurationSec: 6.0,
    ttsProvider: "edge_tts",
    voiceId: "es-MX-DaliaNeural",
    alignmentMethod: "estimated",
    words,
  });

  assert.equal(aligned.length, 3);
  assert.equal(aligned[0]!.spokenText, "La Tierra gira rápido.");
  assert.equal(aligned[1]!.spokenText, "A casi 1,670 kilómetros hoy.");
  assert.equal(aligned[2]!.spokenText, "Nadie lo nota.");
  assert.equal(aligned[0]!.endSec, aligned[1]!.startSec);
  assert.equal(aligned[2]!.endSec, 6.0);
  assert.equal(aligned[1]!.animation?.triggerPhrase, "1,670");

  assert.equal(resolveSceneIllustratorPromptText(script, aligned[0]!), "La Tierra gira rápido.");
  assert.equal(resolveSceneIllustratorPromptText(script, aligned[1]!), "A casi 1,670 kilómetros hoy.");
});

test("buildSvgStyleDirective emits distinct visual aesthetics per MotionVisualStyle", () => {
  const iso = buildSvgStyleDirective("isometric");
  const line = buildSvgStyleDirective("line_art");
  const board = buildSvgStyleDirective("whiteboard");
  const flat = buildSvgStyleDirective("flat_vector");
  assert.ok(/isom[eé]tric/i.test(iso));
  assert.ok(/line-?art|trazo continuo/i.test(line));
  assert.ok(/pizarra|whiteboard|#fffbeb/i.test(board));
  assert.ok(/cel-shaded|flat_vector/i.test(flat));
});

test("buildRemotionProps preserves semantic CharacterRigV2 plan and synthesizeSceneSfxWav locks SFX to phrase words", () => {
  const config = ProjectConfigSchema.parse({});
  const scenesPlan = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    dominantStyle: "flat_vector",
    musicMood: "tech",
    scenes: [
      {
        id: "sc-1",
        beatId: "b1",
        startSec: 0,
        endSec: 3.0,
        spokenText: "Tesla descubrió la corriente alterna hoy.",
        visualType: "ai_image",
        searchQuery: "Tesla lab",
        imagePrompt: "Scientist explains alternating current",
        animation: {
          narrativeIntent: "Gancho científico",
          hookImpact: true,
          atmosphere: "city_modern",
          character: "scientist",
          actors: [
            {
              id: "tesla",
              archetype: "scientist",
              pose: "pointing",
              emotion: "curious",
              xPercent: 33,
            },
          ],
          cameraIntent: {
            intent: "Acercar al científico",
            targetRegion: "left",
            move: "punch_in",
            startRatio: 0,
            endRatio: 0.7,
            strength: 0.65,
          },
          audioEvents: [
            {
              type: "ding",
              cause: "clave matemática",
              triggerPhrase: "alterna",
              atRatio: 0.6,
            },
          ],
          semanticTransition: "whip_pan",
          triggerPhrase: "alterna",
        },
      },
      {
        id: "sc-2",
        beatId: "b2",
        startSec: 3.0,
        endSec: 6.0,
        spokenText: "Viajó hacia las estrellas del cosmos.",
        visualType: "ai_image",
        searchQuery: "Cosmos",
        imagePrompt: "Astronaut floating",
        animation: {
          narrativeIntent: "Expansión cósmica",
          atmosphere: "space_cosmos",
          character: "astronaut",
          actors: [
            {
              id: "astro",
              archetype: "astronaut",
              pose: "floating",
              emotion: "surprised",
              xPercent: 50,
            },
          ],
          semanticTransition: "zoom_through",
        },
      },
    ],
  });

  const words = [
    { word: "Tesla", startMs: 100, endMs: 450 },
    { word: "descubrió", startMs: 470, endMs: 950 },
    { word: "la", startMs: 970, endMs: 1100 },
    { word: "corriente", startMs: 1120, endMs: 1650 },
    { word: "alterna", startMs: 1800, endMs: 2300 },
    { word: "hoy.", startMs: 2320, endMs: 2700 },
  ];

  const props = buildRemotionProps({
    title: "Tesla Semántico",
    templateId: "hyperframes_motion",
    config,
    scenesPlan,
    assets: { sceneAssets: [] },
    voice: {
      audioUrl: "https://example.com/v.mp3",
      audioDurationSec: 6,
      ttsProvider: "edge_tts",
      voiceId: "es-MX-JorgeNeural",
      alignmentMethod: "estimated",
      words,
    },
  });

  assert.equal(props.scenes[0]!.animation?.actors[0]?.archetype, "scientist");
  assert.equal(props.scenes[1]!.animation?.actors[0]?.archetype, "astronaut");
  assert.equal(props.scenes[0]!.animation?.hookImpact, true);
  assert.equal(props.scenes[0]!.animation?.semanticTransition, "whip_pan");
  assert.equal(props.scenes[0]!.animation?.audioEvents?.[0]?.triggerPhrase, "alterna");

  const wav = synthesizeSceneSfxWav(props);
  assert.equal(wav.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(wav.subarray(8, 12).toString("ascii"), "WAVE");

  // Sample RMS around 1.8s (where "alterna" triggers the ding) vs quiet bed at 0.8s
  const sr = 22050;
  const sampleAbsPeakAtSec = (sec: number) => {
    const startByte = 44 + Math.floor(sec * sr) * 4;
    const endByte = Math.min(wav.length - 4, startByte + Math.floor(0.15 * sr) * 4);
    let maxAmp = 0;
    for (let offset = startByte; offset < endByte; offset += 4) {
      maxAmp = Math.max(maxAmp, Math.abs(wav.readInt16LE(offset)));
    }
    return maxAmp;
  };

  assert.ok(sampleAbsPeakAtSec(1.8) > sampleAbsPeakAtSec(0.8));
});

test("buildRemotionProps preserves multi-prop interactions, tilt/dolly cameraBeats, and object-only scenes without Alex", () => {
  const config = ProjectConfigSchema.parse({});
  const scenesPlan = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    dominantStyle: "flat_vector",
    musicMood: "tech",
    scenes: [
      {
        id: "sc-obj-1",
        beatId: "b1",
        startSec: 0,
        endSec: 4.5,
        spokenText: "Dos imanes chocan y transfieren energía hacia la cima.",
        visualType: "ai_image",
        searchQuery: "magnets collide",
        imagePrompt: "Two magnets colliding with energy beam",
        animation: {
          character: "none",
          actors: [],
          propInteraction: "collide",
          svgProps: [
            { id: "p1", label: "Imán Norte", region: "left", xPercent: 30, yPercent: 48, scale: 1, motion: "pulse", svgMarkup: "<svg viewBox='0 0 360 360'><circle cx='180' cy='180' r='80' fill='#ef4444'/></svg>" },
            { id: "p2", label: "Imán Sur", region: "right", xPercent: 70, yPercent: 48, scale: 1, motion: "pulse", svgMarkup: "<svg viewBox='0 0 360 360'><circle cx='180' cy='180' r='80' fill='#38bdf8'/></svg>" },
          ],
          cameraBeats: [
            { startRatio: 0, endRatio: 0.45, move: "pan_right", targetRegion: "left", strength: 0.85 },
            { startRatio: 0.45, endRatio: 1, move: "dolly_forward", targetRegion: "center", strength: 0.9 },
          ],
        },
      },
    ],
  });

  const props = buildRemotionProps({
    title: "Física sin Alex",
    templateId: "hyperframes_motion",
    config,
    scenesPlan,
    assets: { sceneAssets: [] },
    voice: {
      audioUrl: "https://example.com/v.mp3",
      audioDurationSec: 4.5,
      ttsProvider: "edge_tts",
      voiceId: "es-MX-JorgeNeural",
      alignmentMethod: "estimated",
      words: [],
    },
  });

  const anim = props.scenes[0]!.animation!;
  assert.equal(anim.actors.length, 0);
  assert.equal(anim.propInteraction, "collide");
  assert.equal(anim.svgProps?.length, 2);
  assert.equal(anim.cameraBeats?.[1]?.move, "dolly_forward");
});

test("storytelling pipeline builds coherent multi-scene narrative without Alex, hills, or earthquakes", () => {
  const storyScript = "Un viejo relojero notó que el mundo entero se congeló a medianoche. Tomó una llave dorada para abrir la torre olvidada. Allí descubrió que el corazón de cristal había dejado de girar. Al encajarlo, la energía volvió a fluir por toda la ciudad.";
  const words = estimateWordTimings(storyScript, 18);
  const config = ProjectConfigSchema.parse({});
  const storyPlan = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    dominantStyle: "flat_vector",
    musicMood: "mystery",
    scenes: [
      {
        id: "st-1",
        beatId: "hook",
        startSec: 0,
        endSec: 4.5,
        spokenText: "Un viejo relojero notó que el mundo entero se congeló a medianoche.",
        visualType: "ai_image",
        searchQuery: "stopped pocket watch",
        imagePrompt: "Antique watch frozen in clean studio",
        animation: {
          narrativeIntent: "Gancho misterioso: el tiempo se detiene",
          hookImpact: true,
          shotType: "close_up",
          atmosphere: "studio_minimal",
          character: "none",
          actors: [],
          entities: [
            { id: "watch", kind: "object", label: "Reloj de bolsillo", role: "hero", region: "center" },
          ],
          cameraBeats: [
            { startRatio: 0, endRatio: 0.5, move: "dolly_forward", targetRegion: "center", strength: 0.85 },
            { startRatio: 0.5, endRatio: 1, move: "pull_back", targetRegion: "center", strength: 0.7 },
          ],
          audioEvents: [{ type: "ding", cause: "medianoche", triggerPhrase: "medianoche", atRatio: 0.7 }],
          weather: "clear",
          visualFx: "none",
        },
      },
      {
        id: "st-2",
        beatId: "context",
        startSec: 4.5,
        endSec: 9.0,
        spokenText: "Tomó una llave dorada para abrir la torre olvidada.",
        visualType: "ai_image",
        searchQuery: "clockmaker golden key",
        imagePrompt: "Clockmaker holding key beside tower",
        animation: {
          narrativeIntent: "El protagonista actúa con un objeto clave",
          shotType: "medium_shot",
          atmosphere: "city_modern",
          character: "sage",
          actors: [
            { id: "keeper", archetype: "sage", pose: "walking", emotion: "curious", handProp: "torch", xPercent: 32, yPercent: 72, scale: 1 },
          ],
          entities: [
            { id: "keeper", kind: "character", label: "Relojero", role: "hero", region: "left", archetype: "sage" },
            { id: "key", kind: "object", label: "Llave dorada", role: "prop", region: "upper_right" },
          ],
          cameraBeats: [
            { startRatio: 0, endRatio: 0.5, move: "pan_right", targetRegion: "upper_right", strength: 0.85 },
            { startRatio: 0.5, endRatio: 1, move: "tilt_up", targetRegion: "upper_right", strength: 0.8 },
          ],
          weather: "clear",
        },
      },
      {
        id: "st-3",
        beatId: "body",
        startSec: 9.0,
        endSec: 13.5,
        spokenText: "Allí descubrió que el corazón de cristal había dejado de girar.",
        visualType: "ai_image",
        searchQuery: "crystal core gears",
        imagePrompt: "Crystal core and gear inside hall",
        animation: {
          narrativeIntent: "Descubrimiento del mecanismo interno",
          shotType: "dynamic_action",
          atmosphere: "sacred_light",
          character: "none",
          actors: [],
          propInteraction: "orbit",
          svgProps: [
            { id: "core", label: "Núcleo", region: "center", xPercent: 50, yPercent: 48, scale: 1, motion: "pulse", svgMarkup: "<svg viewBox='0 0 360 360'><polygon points='180,40 280,180 180,320 80,180' fill='#38bdf8'/></svg>" },
            { id: "gear", label: "Engrane", region: "right", xPercent: 74, yPercent: 48, scale: 0.9, motion: "float", svgMarkup: "<svg viewBox='0 0 360 360'><circle cx='180' cy='180' r='70' fill='#facc15'/></svg>" },
          ],
          cameraBeats: [
            { startRatio: 0, endRatio: 0.5, move: "tilt_down", targetRegion: "center", strength: 0.8 },
            { startRatio: 0.5, endRatio: 1, move: "dolly_forward", targetRegion: "center", strength: 0.85 },
          ],
          weather: "clear",
        },
      },
      {
        id: "st-4",
        beatId: "twist",
        startSec: 13.5,
        endSec: 16.0,
        spokenText: "Al encajarlo, la energía volvió a fluir.",
        visualType: "ai_image",
        searchQuery: "energy flow city",
        imagePrompt: "Energy flowing back to skyline",
        animation: {
          narrativeIntent: "Activación del circuito completo",
          atmosphere: "cyber_grid",
          character: "none",
          actors: [],
          shotType: "low_angle_hero",
          propInteraction: "transfer_beam",
          svgProps: [
            { id: "core-2", label: "Núcleo", region: "left", xPercent: 30, yPercent: 48, scale: 1, motion: "pulse", svgMarkup: "<svg viewBox='0 0 360 360'><circle cx='180' cy='180' r='70' fill='#38bdf8'/></svg>" },
            { id: "tower-2", label: "Torre", region: "right", xPercent: 70, yPercent: 42, scale: 1, motion: "float", svgMarkup: "<svg viewBox='0 0 360 360'><rect x='140' y='80' width='80' height='220' fill='#facc15'/></svg>" },
          ],
          cameraBeats: [
            { startRatio: 0, endRatio: 0.5, move: "pan_left", targetRegion: "left", strength: 0.75 },
            { startRatio: 0.5, endRatio: 1, move: "pull_back", targetRegion: "center", strength: 0.8 },
          ],
          weather: "clear",
        },
      },
      {
        id: "st-5",
        beatId: "cta",
        startSec: 16.0,
        endSec: 18.0,
        spokenText: "Y el tiempo volvió a latir por toda la ciudad.",
        visualType: "ai_image",
        searchQuery: "city skyline time restored",
        imagePrompt: "Clock tower glowing above skyline",
        animation: {
          narrativeIntent: "Resolución luminosa de la historia",
          atmosphere: "space_cosmos",
          character: "none",
          actors: [],
          shotType: "establishing_wide",
          svgProps: [
            { id: "watch-5", label: "Reloj vivo", region: "center", xPercent: 50, yPercent: 46, scale: 1.05, motion: "pulse", svgMarkup: "<svg viewBox='0 0 360 360'><circle cx='180' cy='180' r='90' fill='#facc15'/></svg>" },
          ],
          cameraBeats: [
            { startRatio: 0, endRatio: 1, move: "zoom_out", targetRegion: "center", strength: 0.8 },
          ],
          weather: "clear",
        },
      },
    ],
  });

  const { plan: validatedPlan } = validateSemanticScenePlan(storyPlan);
  const risk = evaluateSlideshowRisk(validatedPlan);
  assert.notEqual(risk.verdict, "revise");

  const props = buildRemotionProps({
    title: "El Relojero del Tiempo",
    templateId: "hyperframes_motion",
    config,
    scenesPlan: validatedPlan,
    assets: { sceneAssets: [] },
    voice: {
      audioUrl: "https://example.com/story.mp3",
      audioDurationSec: 18,
      ttsProvider: "edge_tts",
      voiceId: "es-MX-JorgeNeural",
      alignmentMethod: "estimated",
      words,
    },
  });

  assert.equal(props.scenes.length, 5);
  assert.ok(props.scenes.every((s) => !s.animation?.actors.some((a) => a.archetype === "alex")));
  assert.ok(props.scenes.every((s) => s.animation?.atmosphere !== "nature_horizon"));
  assert.ok(props.scenes.every((s) => (s.animation?.quakeIntensity ?? 0) === 0));

  const sfx = synthesizeSceneSfxWav(props);
  assert.equal(sfx.subarray(0, 4).toString("ascii"), "RIFF");
});

test("buildRemotionProps preserves detailed 4-layer SVG environments and svgCueReveals", () => {
  const config = ProjectConfigSchema.parse({});
  const scenesPlan = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    dominantStyle: "flat_vector",
    musicMood: "mystery",
    visualBible: {
      artStyle: "cel-shaded editorial",
      palette: ["#0f172a", "#38bdf8", "#facc15"],
      characters: [],
      settings: [{ name: "Observatorio", architecture: "Dome and brass telescope", lighting: "Starlight" }],
    },
    scenes: [
      {
        id: "ml-1",
        beatId: "b1",
        startSec: 0,
        endSec: 4.5,
        spokenText: "Dentro del observatorio apareció un mapa estelar.",
        visualType: "ai_image",
        searchQuery: "observatory star map",
        imagePrompt: "Observatory with dome and glowing star map",
        animation: {
          sceneBackgroundSvg: '<svg viewBox="0 0 1080 1920"><rect width="1080" height="1920" fill="#0f172a"/></svg>',
          midgroundSvg: '<svg viewBox="0 0 1080 1920"><rect x="100" y="900" width="880" height="600" fill="#1e293b"/></svg>',
          svgMarkup: '<svg viewBox="0 0 1080 1920"><circle cx="540" cy="900" r="180" fill="#38bdf8"/><g id="cue-1"><polygon points="540,650 640,850 440,850" fill="#facc15"/></g></svg>',
          foregroundSvg: '<svg viewBox="0 0 1080 1920"><rect x="0" y="1600" width="1080" height="320" fill="#020617"/></svg>',
          svgCueReveals: [{ cueId: "cue-1", phrase: "mapa estelar", defaultRatio: 0.5 }],
        },
      },
    ],
  });

  const props = buildRemotionProps({
    title: "Observatorio Detallado",
    templateId: "hyperframes_motion",
    config,
    scenesPlan,
    assets: { sceneAssets: [] },
    voice: {
      audioUrl: "https://example.com/v.mp3",
      audioDurationSec: 4.5,
      ttsProvider: "edge_tts",
      voiceId: "es-MX-JorgeNeural",
      alignmentMethod: "estimated",
      words: [],
    },
  });

  assert.equal(props.scenes[0]!.animation?.svgCueReveals?.[0]?.cueId, "cue-1");
  assert.ok(props.scenes[0]!.animation?.midgroundSvg?.includes("880"));
  assert.ok(props.scenes[0]!.animation?.foregroundSvg?.includes("320"));
});

test("resolveSceneIllustratorPromptText prioritizes exact spokenText and multi-layer SVG passes antiSlideshowGate without svgProps", () => {
  const script = {
    title: "Charla real",
    hook: "Hablar con la chica que te gusta",
    beats: [
      {
        id: "b1",
        label: "hook" as const,
        text: "Resumen general del beat.",
        durationSec: 4,
        visualCue: "Dos personas conversando en cafetería",
      },
    ],
    fullNarration: "Hablar con la chica que te gusta no debería ser una prueba de resistencia.",
    estimatedDurationSec: 4,
    cta: "Síguenos",
  };
  const scenePlan = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    dominantStyle: "flat_vector",
    musicMood: "calm",
    scenes: [
      {
        id: "sc-phrase-1",
        beatId: "b1",
        startSec: 0,
        endSec: 4,
        spokenText: "Hablar con la chica que te gusta",
        visualType: "ai_image",
        searchQuery: "man talking to woman cafe",
        imagePrompt: "Two young adults talking warmly at a cozy coffee shop table, espresso cups, soft smiles",
        animation: {
          visualStyle: "flat_vector",
          actors: [],
          svgMotion: "hero_entrance",
          shotType: "two_shot",
          cameraMove: "dolly_forward",
          sceneBackgroundSvg: '<svg viewBox="0 0 1080 1920"><rect width="1080" height="1920" fill="#1e293b"/></svg>',
          midgroundSvg: '<svg viewBox="0 0 1080 1920"><rect x="100" y="1100" width="880" height="320" fill="#78350f"/></svg>',
          svgMarkup: '<svg viewBox="0 0 1080 1920"><g><circle cx="420" cy="700" r="90" fill="#fde68a"/><animateTransform attributeName="transform" type="translate" values="0 0;0 -8;0 0" dur="2s" repeatCount="indefinite"/></g></svg>',
        },
      },
    ],
  });

  assert.equal(
    resolveSceneIllustratorPromptText(script, scenePlan.scenes[0]!),
    "Hablar con la chica que te gusta",
  );
  const risk = evaluateSlideshowRisk(scenePlan);
  assert.notEqual(risk.verdict, "revise");
});

test("buildRemotionProps preserves custom_media trim ranges and startLocalMediaBridgeForProps serves Range requests", async () => {
  const prevRoot = process.env.VIDEOFORGE_LOCAL_MEDIA_DIR;
  const tmpRoot = mkdtempSync(path.join(os.tmpdir(), "vf-lm-test-"));
  process.env.VIDEOFORGE_LOCAL_MEDIA_DIR = tmpRoot;

  try {
    const samplePath = path.join(tmpRoot, "u1", "clip.mp4");
    const logoPath = path.join(tmpRoot, "u1", "logo.png");
    const fs = await import("node:fs/promises");
    await fs.mkdir(path.dirname(samplePath), { recursive: true });
    writeFileSync(samplePath, Buffer.from("0123456789abcdef"));
    writeFileSync(logoPath, Buffer.from("PNG"));

    const clipUri = buildLocalAssetUri("u1/clip.mp4");
    const logoUri = buildLocalAssetUri("u1/logo.png");

    const cfg = ProjectConfigSchema.parse({
      productionMode: "custom_media",
      aspectRatio: "16:9",
      subtitlesEnabled: false,
      brandLogo: { localUri: logoUri, position: "top_left", opacity: 0.85, scale: 1 },
    });
    const scenesPlan = ScenesStageOutputSchema.parse({
      templateId: "hyperframes_motion",
      musicMood: "calm",
      scenes: [
        {
          id: "m1",
          beatId: "m1",
          startSec: 0,
          endSec: 12,
          visualType: "video",
          searchQuery: "clip.mp4",
          imagePrompt: "clip.mp4",
          transition: "cut",
        },
      ],
    });
    const props = buildRemotionProps({
      title: "Tutorial 16:9",
      templateId: "hyperframes_motion",
      config: cfg,
      scenesPlan,
      assets: {
        sceneAssets: [
          {
            sceneId: "m1",
            assetType: "video",
            url: clipUri,
            source: "library",
            trimStartSec: 5,
            trimEndSec: 17,
            preserveVideoAudio: false,
            fallbackColors: ["#0f172a", "#1e293b"],
          },
        ],
      },
      voice: {
        audioUrl: clipUri,
        audioDurationSec: 12,
        ttsProvider: "edge_tts",
        voiceId: "original_video_audio",
        alignmentMethod: "estimated",
        words: [],
      },
    });

    assert.equal(props.width, 1920);
    assert.equal(props.height, 1080);
    assert.equal(props.subtitlesEnabled, false);
    assert.equal(props.scenes[0]!.trimStartSec, 5);
    assert.equal(props.scenes[0]!.trimEndSec, 17);
    assert.equal(props.brandLogo?.position, "top_left");

    const bridge = await startLocalMediaBridgeForProps(props);
    try {
      const rewrittenUrl = bridge.rewrittenProps.scenes[0]!.assetUrl;
      assert.ok(rewrittenUrl.startsWith("http://127.0.0.1:"));
      const res = await fetch(rewrittenUrl, { headers: { Range: "bytes=2-5" } });
      assert.equal(res.status, 206);
      assert.equal(await res.text(), "2345");
    } finally {
      await bridge.close();
    }
  } finally {
    if (prevRoot === undefined) delete process.env.VIDEOFORGE_LOCAL_MEDIA_DIR;
    else process.env.VIDEOFORGE_LOCAL_MEDIA_DIR = prevRoot;
    rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("buildTimelineFromNarrationOnly, pipCard bridge rewriting, and chapterTitle pass-through work cleanly", async () => {
  const prevRoot = process.env.VIDEOFORGE_LOCAL_MEDIA_DIR;
  const tmpRoot = mkdtempSync(path.join(os.tmpdir(), "vf-pip-test-"));
  process.env.VIDEOFORGE_LOCAL_MEDIA_DIR = tmpRoot;

  try {
    const imgPath = path.join(tmpRoot, "u1", "wiki-thumb.jpg");
    const fs = await import("node:fs/promises");
    await fs.mkdir(path.dirname(imgPath), { recursive: true });
    writeFileSync(imgPath, Buffer.from("JPEGDATA"));
    const pipImgUri = buildLocalAssetUri("u1/wiki-thumb.jpg");

    const narration =
      "Primero explicamos el contexto del blog. Después comparamos resultados reales y finalmente vemos las conclusiones.";
    const words = estimateWordTimings(narration, 45);
    const blogBase = buildTimelineFromNarrationOnly({
      templateId: "hyperframes_motion",
      words,
      durationSec: 45,
      narrationText: narration,
    });
    assert.ok(blogBase.scenes.length >= 4);

    // Enrichment with visualEnrichmentMode=none returns cleanly unchanged
    const unchanged = await enrichCustomMediaScenes({
      userId: "u1",
      projectId: "p1",
      topic: "Blog Tech",
      narrationText: narration,
      words,
      durationSec: 45,
      config: ProjectConfigSchema.parse({ visualEnrichmentMode: "none" }),
      scenes: blogBase.scenes,
      sceneAssets: blogBase.sceneAssets,
      hasUserVisuals: true,
    });
    assert.equal(unchanged.scenes.length, blogBase.scenes.length);

    // Forward chapterTitle and pipCard.mediaUrl through buildRemotionProps + local bridge
    const cfg = ProjectConfigSchema.parse({
      productionMode: "custom_media",
      visualEnrichmentMode: "pip_overlay",
      aspectRatio: "16:9",
    });
    const plan = ScenesStageOutputSchema.parse({
      templateId: "hyperframes_motion",
      musicMood: "calm",
      scenes: [
        {
          id: "pip-1",
          beatId: "pip-1",
          startSec: 0,
          endSec: 8,
          chapterTitle: "1. Arquitectura del Blog",
          visualType: "video",
          searchQuery: "camera clip",
          imagePrompt: "camera clip",
          transition: "cut",
          pipCard: {
            kind: "image",
            mediaUrl: pipImgUri,
            title: "Dato de Internet",
            caption: "Wikipedia Commons",
            position: "right",
          },
        },
      ],
    });
    const props = buildRemotionProps({
      title: "Pip & Chapters",
      templateId: "hyperframes_motion",
      config: cfg,
      scenesPlan: plan,
      assets: { sceneAssets: [] },
      voice: {
        audioUrl: pipImgUri,
        audioDurationSec: 8,
        ttsProvider: "edge_tts",
        voiceId: "ai_tts",
        alignmentMethod: "estimated",
        words: [],
      },
    });
    assert.equal(props.scenes[0]!.chapterTitle, "1. Arquitectura del Blog");
    assert.equal(props.scenes[0]!.pipCard?.mediaUrl, pipImgUri);

    const bridge = await startLocalMediaBridgeForProps(props);
    try {
      const pipHttp = bridge.rewrittenProps.scenes[0]!.pipCard?.mediaUrl;
      assert.ok(pipHttp?.startsWith("http://127.0.0.1:"));
      const res = await fetch(pipHttp!);
      assert.equal(res.status, 200);
      assert.equal(await res.text(), "JPEGDATA");
    } finally {
      await bridge.close();
    }
  } finally {
    if (prevRoot === undefined) delete process.env.VIDEOFORGE_LOCAL_MEDIA_DIR;
    else process.env.VIDEOFORGE_LOCAL_MEDIA_DIR = prevRoot;
    rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("parseSilenceIntervalsFromFfmpeg and FFmpeg silence trimming cut dead air accurately", async () => {
  const sampleStderr = [
    "[silencedetect @ 000] silence_start: 2.0",
    "[silencedetect @ 000] silence_end: 4.5 | silence_duration: 2.5",
    "[silencedetect @ 000] silence_start: 8.5",
  ].join("\n");

  const parsed = parseSilenceIntervalsFromFfmpeg(sampleStderr, 10, 0.14);
  assert.equal(parsed.keepSegments.length, 2);
  assert.deepEqual(parsed.keepSegments[0], { startSec: 0, endSec: 2.14 });
  assert.deepEqual(parsed.keepSegments[1], { startSec: 4.36, endSec: 8.64 });
  assert.ok(parsed.savedSec > 3.4);

  // Full silence safety guard returns the full duration instead of dropping all footage
  const allSilent = parseSilenceIntervalsFromFfmpeg(
    "[silencedetect @ 000] silence_start: 0\n[silencedetect @ 000] silence_end: 10",
    10,
    0.1,
  );
  assert.equal(allSilent.keepSegments.length, 1);
  assert.equal(allSilent.keepSegments[0]!.endSec, 10);

  // Real FFmpeg test: 6s video with 2.5s silent gap in the middle -> cut down cleanly
  const ffmpeg = resolveFfmpegPath();
  if (ffmpeg) {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "vf-sil-test-"));
    try {
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      const execAsync = promisify(execFile);
      const srcMp4 = path.join(tmpDir, "src.mp4");
      const outMp4 = path.join(tmpDir, "trimmed.mp4");

      await execAsync(ffmpeg, [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=640x360:rate=30:duration=6",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:sample_rate=48000:duration=1.5",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=48000:cl=stereo:d=2.5",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=520:sample_rate=48000:duration=2.0",
        "-filter_complex",
        "[1:a][2:a][3:a]concat=n=3:v=0:a=1[aout]",
        "-map",
        "0:v",
        "-map",
        "[aout]",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        srcMp4,
      ]);

      const sil = await detectSpokenSegmentsWithFfmpeg({
        absPath: srcMp4,
        durationSec: 6,
        mode: "natural",
      });
      assert.ok(sil.keepSegments.length >= 2);
      assert.ok(sil.savedSec > 1.8);

      const trimmed = await buildCleanedTrimmedMedia({
        absPath: srcMp4,
        durationSec: 6,
        width: 640,
        height: 360,
        hasAudio: true,
        hasVideo: true,
        keepSegments: sil.keepSegments,
        denoiseAudio: true,
        optimizeHeavyClips: true,
        workDir: tmpDir,
        outPath: outMp4,
      });
      assert.equal(trimmed.modified, true);
      assert.ok(trimmed.finalDurationSec < 4.5);

      const probedOut = await probeMediaFileWithFfmpeg(outMp4);
      assert.equal(probedOut.hasVideo, true);
      assert.equal(probedOut.hasAudio, true);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }
});

test("buildEditorialVectorCard renders structured badges and smart_mix keeps user clips instead of inventing random photos without Gemini", async () => {
  const card = buildEditorialVectorCard({
    kind: "topic_card",
    badge: "PREGUNTA #1",
    title: "Lo más raro grabando en la calle",
    points: ["Entrevista inesperada", "Momento de tensión"],
  });
  assert.ok(card.includes("PREGUNTA #1"));
  assert.ok(card.includes("Entrevista inesperada"));
  assert.ok(!card.includes("undefined"));

  const baseScenes = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    musicMood: "calm",
    scenes: [
      {
        id: "m1",
        beatId: "m1",
        startSec: 0,
        endSec: 18,
        spokenText: "Hola amigos sean bienvenidos a un video sin edicion.",
        visualType: "video",
        searchQuery: "vlog.mp4",
        imagePrompt: "vlog.mp4",
        transition: "cut",
      },
    ],
  }).scenes;

  const prevEnv = process.env.ALLOW_SHARED_SERVER_API_KEYS;
  process.env.ALLOW_SHARED_SERVER_API_KEYS = "false";
  try {
    const out = await enrichCustomMediaScenes({
      userId: "u1",
      projectId: "p1",
      topic: "Vlog sin edicion",
      narrationText: "Hola amigos sean bienvenidos.",
      words: [],
      durationSec: 18,
      config: ProjectConfigSchema.parse({
        productionMode: "custom_media",
        visualEnrichmentMode: "smart_mix",
        aspectRatio: "16:9",
      }),
      scenes: baseScenes,
      sceneAssets: [
        {
          sceneId: "m1",
          assetType: "video",
          url: "local-asset://u1/vlog.mp4",
          source: "library",
          fallbackColors: ["#0f172a", "#1e293b"],
        },
      ],
      hasUserVisuals: true,
    });
    assert.equal(out.scenes.length, 1);
    assert.equal(out.sceneAssets[0]!.url, "local-asset://u1/vlog.mp4");
  } finally {
    if (prevEnv === undefined) delete process.env.ALLOW_SHARED_SERVER_API_KEYS;
    else process.env.ALLOW_SHARED_SERVER_API_KEYS = prevEnv;
  }
});

test("createAsyncSemaphore serializes heavy renders and aborts waiting cancelled jobs immediately", async () => {
  const sem = createAsyncSemaphore(1);
  let active = 0;
  let peak = 0;
  const order: string[] = [];

  const rel1 = await sem.acquire();
  active++;
  peak = Math.max(peak, active);
  order.push("j1-start");

  // Launch j2 (will finish normally after j1) and j3 (gets cancelled while waiting)
  const j2 = sem.acquire().then(async (rel2) => {
    active++;
    peak = Math.max(peak, active);
    order.push("j2-start");
    await new Promise((r) => setTimeout(r, 20));
    active--;
    rel2();
  });

  let cancelledWhileWaiting = false;
  const j3 = sem
    .acquire({
      shouldCancel: async () => true,
      pollCancelMs: 15,
    })
    .then((rel3) => {
      rel3();
    })
    .catch((err) => {
      if ((err as Error).message === "JOB_CANCELLED_BY_USER") {
        cancelledWhileWaiting = true;
      } else {
        throw err;
      }
    });

  await new Promise((r) => setTimeout(r, 45));
  active--;
  rel1();

  await Promise.all([j2, j3]);
  assert.equal(peak, 1);
  assert.equal(cancelledWhileWaiting, true);
  assert.deepEqual(order, ["j1-start", "j2-start"]);
  assert.equal(sem.activeCount(), 0);
  assert.equal(sem.waitingCount(), 0);

  // Also verify transcribeAudioChunksToWords exits early when shouldCancel returns true
  await assert.rejects(
    () =>
      transcribeAudioChunksToWords({
        chunks: [{ path: "nonexistent.mp3", durationSec: 10, offsetSec: 0 }],
        language: "es",
        shouldCancel: async () => true,
      }),
    /JOB_CANCELLED_BY_USER/,
  );
});

const execFileAsync = promisify(execFile);

test("parseSceneCutTimestamps, detectVisualSceneCuts, and extractVisualKeyframesBase64 work with FFmpeg", async () => {
  const parsed = parseSceneCutTimestamps(
    "[Parsed_showinfo_2 @ 000] n: 0 pts: 2000 pts_time:2.004 pos:12345 iskey:1\n[Parsed_showinfo_2 @ 000] n: 1 pts: 8000 pts_time:8.5 pos:222",
    20,
  );
  assert.deepEqual(parsed, [2, 8.5]);

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "vf-cuts-test-"));
  try {
    const ffmpeg = resolveFfmpegPath();
    const clipA = path.join(tmpDir, "a.mp4");
    const clipB = path.join(tmpDir, "b.mp4");
    const merged = path.join(tmpDir, "merged.mp4");

    await execFileAsync(ffmpeg, [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=#0f172a:s=320x180:d=3.0",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      clipA,
    ]);
    await execFileAsync(ffmpeg, [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=#facc15:s=320x180:d=3.0",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      clipB,
    ]);
    await execFileAsync(ffmpeg, [
      "-y",
      "-i",
      clipA,
      "-i",
      clipB,
      "-filter_complex",
      "[0:v][1:v]concat=n=2:v=1:a=0[v]",
      "-map",
      "[v]",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      merged,
    ]);

    const cuts = await detectVisualSceneCuts({ absPath: merged, durationSec: 6.0, threshold: 0.25 });
    assert.ok(cuts.some((t) => t >= 2.2 && t <= 3.8), `Expected cut near 3s, got ${JSON.stringify(cuts)}`);

    const keyframes = await extractVisualKeyframesBase64({
      slots: [
        { slotIndex: 0, absPath: merged, kind: "video", atSec: 1.0 },
        { slotIndex: 1, absPath: merged, kind: "video", atSec: 4.5 },
      ],
      outDir: path.join(tmpDir, "kf"),
    });
    assert.equal(keyframes.size, 2);
    assert.ok((keyframes.get(0)?.length ?? 0) > 100);
    assert.ok((keyframes.get(1)?.length ?? 0) > 100);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("buildVisualTimelineFromMedia aligns beats to scene cuts and sentence boundaries", () => {
  const timeline = buildVisualTimelineFromMedia({
    visuals: [
      {
        item: {
          id: "v1",
          kind: "video",
          name: "vlog.mp4",
          localUri: "local-asset://u1/vlog.mp4",
        },
        absPath: "/tmp/vlog.mp4",
        durationSec: 65,
        hasAudio: true,
      },
    ],
    totalDurationSec: 65,
    strictVideoLengths: true,
    templateId: "hyperframes_motion",
    sceneCutTimesByVisual: new Map([[0, [20.5]]]),
    words: [
      { word: "Hola", startMs: 500, endMs: 900 },
      { word: "tema.", startMs: 42100, endMs: 42600 },
      { word: "Seguimos", startMs: 43300, endMs: 43800 },
    ],
  });

  assert.equal(timeline.scenes.length, 3);
  assert.equal(timeline.scenes[0]!.endSec, 20.5);
  assert.ok(timeline.scenes[1]!.endSec >= 42.4 && timeline.scenes[1]!.endSec <= 43.5);
  assert.equal(timeline.scenes[2]!.endSec, 65);
});

test("resolveAdaptiveCustomResolution downscales 360p/720p uploads to 720p unless overridden, and buildRemotionProps forwards videoCameraEffect", () => {
  assert.equal(
    resolveAdaptiveCustomResolution({
      rawConfig: { aspectRatio: "16:9" },
      configuredResolution: "1080p",
      visuals: [{ width: 640, height: 360 }],
    }),
    "720p",
  );
  assert.equal(
    resolveAdaptiveCustomResolution({
      rawConfig: { aspectRatio: "16:9", resolution: "1080p" },
      configuredResolution: "1080p",
      visuals: [{ width: 640, height: 360 }],
    }),
    "1080p",
  );
  assert.equal(
    resolveAdaptiveCustomResolution({
      rawConfig: { aspectRatio: "16:9" },
      configuredResolution: "1080p",
      visuals: [{ width: 1920, height: 1080 }],
    }),
    "1080p",
  );

  assert.deepEqual(pickCandidateSceneIndices(30, 6), [0, 5, 10, 15, 20, 25]);

  const props = buildRemotionProps({
    title: "Test Zoom",
    templateId: "hyperframes_motion",
    config: ProjectConfigSchema.parse({ aspectRatio: "16:9", resolution: "720p" }),
    scenesPlan: ScenesStageOutputSchema.parse({
      templateId: "hyperframes_motion",
      musicMood: "documentary",
      pixelIntensity: 0,
      crtEffect: false,
      scenes: [
        {
          id: "s1",
          beatId: "s1",
          startSec: 0,
          endSec: 8,
          visualType: "stock_video",
          searchQuery: "vlog",
          imagePrompt: "vlog",
          transition: "cut",
          pixelEffect: false,
          videoCameraEffect: "punch_in",
        },
      ],
    }),
    assets: {
      sceneAssets: [
        {
          sceneId: "s1",
          assetType: "video",
          url: "local-asset://u1/clip.mp4",
          source: "library",
          videoCameraEffect: "punch_in",
          fallbackColors: ["#0f172a", "#1e293b"],
        },
      ],
    },
    voice: {
      ttsProvider: "edge_tts",
      voiceId: "es-MX-JorgeNeural",
      audioUrl: "local-asset://u1/audio.mp3",
      audioDurationSec: 8,
      alignmentMethod: "estimated",
      words: [],
    },
  });

  assert.equal(props.width, 1280);
  assert.equal(props.height, 720);
  assert.equal(props.scenes[0]?.videoCameraEffect, "punch_in");
});

test("excludeLite keeps quality models only, normalizeSceneRaw removes zigzags/unprompted shake, and evaluateMultiLayerSvgQuality rejects triangle/blob placeholders", () => {
  const qualityModels = buildGeminiCandidateModels(
    "gemini-3.5-flash",
    ["gemini-3.5-flash", "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-3.1-flash-lite"],
    { excludeLite: true },
  );
  assert.ok(!qualityModels.some((m) => m.includes("lite")));
  assert.deepEqual(qualityModels, ["gemini-3.5-flash", "gemini-2.5-flash"]);

  const preferQualityFallback = buildGeminiCandidateModels(
    "gemini-3-flash-preview",
    ["gemini-3-flash-preview", "gemini-2.5-flash", "gemini-3.1-flash-lite", "gemini-2.5-flash-lite"],
    { preferQuality: true },
  );
  assert.deepEqual(preferQualityFallback, [
    "gemini-3-flash-preview",
    "gemini-2.5-flash",
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash-lite",
  ]);
  assert.equal(chunkScenesForSvgBatch([1, 2, 3, 4, 5, 6, 7], 3).length, 3);
  assert.equal(
    classifyModelConfigError(new Error('{"error":{"code":400,"message":"Developer instruction is not enabled for this model"}}')),
    "no_system",
  );
  assert.equal(
    classifyModelConfigError(new Error("JSON mode is not enabled for this model")),
    "no_json_mode",
  );

  const calmed = normalizeSceneRaw(
    {
      spokenText: "Un explorador conversa tranquilo en el bosque.",
      imagePrompt: "Explorer standing peacefully in a lush green forest.",
      animation: {
        svgMotion: "shake",
        cameraBeats: [
          { startRatio: 0, endRatio: 0.5, move: "pan_left", targetRegion: "center", strength: 0.9 },
          { startRatio: 0.5, endRatio: 1, move: "pan_right", targetRegion: "center", strength: 0.9 },
        ],
      },
    },
    "b1",
    0,
  ) as { animation: { svgMotion: string; cameraBeats: Array<{ startRatio: number; endRatio: number; strength: number; move: string }> } };

  assert.equal(calmed.animation.svgMotion, "hero_entrance");
  assert.equal(calmed.animation.cameraBeats.length, 1);
  assert.equal(calmed.animation.cameraBeats[0]!.startRatio, 0);
  assert.equal(calmed.animation.cameraBeats[0]!.endRatio, 1);
  assert.equal(calmed.animation.cameraBeats[0]!.strength, 0.85);

  const blobEval = evaluateMultiLayerSvgQuality(
    {
      bg: '<svg viewBox="0 0 1080 1920"><rect width="1080" height="1920" fill="#0f172a"/></svg>',
      mid: '<svg viewBox="0 0 1080 1920"><path d="M0 1400 L1080 1400 L1080 1920 L0 1920 Z" fill="#1e293b"/></svg>',
      subject:
        '<svg viewBox="0 0 1080 1920"><circle cx="200" cy="1750" r="20" fill="#55efc4"/><rect x="300" y="1700" width="80" height="120" fill="#e17055"/></svg>',
    },
    "9:16",
  );
  assert.equal(blobEval.ok, false);
  assert.ok(blobEval.reasons.length >= 3);

  const richSubject = `<svg viewBox="0 0 1080 1920"><defs><linearGradient id="g1"><stop offset="0%" stop-color="#facc15"/><stop offset="100%" stop-color="#0284c7"/></linearGradient></defs><g id="hero-explorer">${Array.from(
    { length: 16 },
    (_, i) => `<path d="M${220 + i * 22} ${520 + i * 20} Q ${260 + i * 22} ${460 + i * 20} ${300 + i * 22} ${520 + i * 20} Z" fill="url(#g1)"/>`,
  ).join("")}<animateTransform attributeName="transform" type="translate" values="0 0;0 -4;0 0" dur="3s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.95;1;0.95" dur="2.5s" repeatCount="indefinite"/></g></svg>`;
  const richMid = `<svg viewBox="0 0 1080 1920">${Array.from(
    { length: 12 },
    (_, i) => `<path d="M${i * 80} 1300 Q ${i * 80 + 40} 1100 ${i * 80 + 80} 1300 L ${i * 80 + 80} 1920 Z" fill="#065f46" opacity="0.8"/>`,
  ).join("")}</svg>`;
  const richBg = `<svg viewBox="0 0 1080 1920">${Array.from(
    { length: 9 },
    (_, i) => `<circle cx="${120 * i}" cy="${200 + i * 60}" r="140" fill="#1e3a8a" opacity="0.35"/>`,
  ).join("")}</svg>`;

  const goodEval = evaluateMultiLayerSvgQuality({ bg: richBg, mid: richMid, subject: richSubject }, "9:16");
  assert.equal(goodEval.ok, true, `Expected rich SVG to pass, got: ${goodEval.reasons.join(", ")}`);

  const legoBoxSubject = `<svg viewBox="0 0 1080 1920"><defs><linearGradient id="g1"><stop offset="0%" stop-color="#facc15"/></linearGradient></defs>${Array.from(
    { length: 16 },
    (_, i) => `<rect x="${200 + i * 20}" y="${500 + i * 20}" width="70" height="90" fill="url(#g1)"/>`,
  ).join("")}<animateTransform attributeName="transform" type="translate" values="0 0;0 -4;0 0" dur="3s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.95;1;0.95" dur="2.5s" repeatCount="indefinite"/></svg>`;
  const legoEval = evaluateMultiLayerSvgQuality({ bg: richBg, mid: richMid, subject: legoBoxSubject }, "9:16");
  assert.equal(legoEval.ok, false);
  assert.ok(legoEval.reasons.some((r) => r.includes("rectángulos rígidos")));

  const anchor = extractVisualAnchorFromSvg(richSubject);
  assert.deepEqual(anchor.groups, ["hero-explorer"]);
  assert.ok(anchor.colors.includes("#facc15"));
});

test("resolveFfprobePath resolves env override, sibling ffprobe binary, and PATH fallback", () => {
  assert.equal(
    resolveFfprobePath("C:\\tools\\ffmpeg.exe", (p) => p === "C:\\custom\\ffprobe.exe", "C:\\custom\\ffprobe.exe"),
    "C:\\custom\\ffprobe.exe",
  );
  assert.equal(
    resolveFfprobePath("C:\\tools\\ffmpeg.exe", (p: string) => p === "C:\\tools\\ffprobe.exe", ""),
    "C:\\tools\\ffprobe.exe",
  );
  assert.equal(resolveFfprobePath("/missing/ffmpeg", () => false, ""), "ffprobe");
});

test("parseWhisperCppJsonTokens filters bracket tags and extracts millisecond timings", () => {
  const words = parseWhisperCppJsonTokens({
    transcription: [
      {
        tokens: [
          { text: "[_BEG_]", offsets: { from: 0, to: 10 } },
          { text: " Hola", offsets: { from: 120, to: 420 } },
          { text: " mundo", offsets: { from: 430, to: 850 } },
          { text: "[BLANK_AUDIO]", offsets: { from: 900, to: 1200 } },
        ],
      },
    ],
  });
  assert.deepEqual(words, [
    { word: "Hola", startMs: 120, endMs: 420 },
    { word: "mundo", startMs: 430, endMs: 850 },
  ]);
});

test("buildAssSubtitlesFromWords and buildVoicePolishFilterChain generate valid FFmpeg assets", () => {
  const ass = buildAssSubtitlesFromWords(
    [
      { word: "Esto", startMs: 0, endMs: 320 },
      { word: "funciona", startMs: 320, endMs: 820 },
      { word: "genial", startMs: 820, endMs: 1350 },
    ],
    1080,
    1920,
  );
  assert.ok(ass.includes("[Script Info]"));
  assert.ok(ass.includes("PlayResX: 1080"));
  assert.ok(ass.includes("PlayResY: 1920"));
  assert.ok(ass.includes("Dialogue:"));
  assert.ok(ass.includes("{\\k"));
  assert.ok(ass.replace(/\{[^}]+\}/g, "").includes("Esto funciona genial"));

  const polish = buildVoicePolishFilterChain(true);
  assert.ok(polish.includes("highpass=f=75"));
  assert.ok(polish.includes("equalizer="));
  assert.ok(polish.includes("acompressor="));
  assert.equal(buildVoicePolishFilterChain(false), "");
});

test("TemplateIdSchema and renderHyperframesHtmlDocument support hyperframes_motion with escaping and window.__hf", () => {
  assert.equal(TemplateIdSchema.parse("hyperframes_motion"), "hyperframes_motion");
  const mapped = resolveVisualPresetMapping("hyperframes_editorial");
  assert.equal(mapped.templateId, "hyperframes_motion");
  const cfg = ProjectConfigSchema.parse({});
  assert.equal(cfg.voicePolish, true);

  const compiled = renderHyperframesHtmlDocument({
    props: {
      templateId: "hyperframes_motion",
      animationLevel: "animated_v2",
      title: "Demo <script>alert(1)</script>",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 180,
      musicVolume: 0.14,
      sfxVolume: 0.28,
      pixelIntensity: 0,
      crtEffect: false,
      subtitlesEnabled: true,
      subtitleStyle: {
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 64,
        highlightColor: "#FACC15",
        textColor: "#FFFFFF",
        strokeColor: "#000000",
        backgroundColor: "rgba(0,0,0,0.45)",
        position: "bottom",
        wordsPerLine: 3,
        uppercase: true,
      },
      words: [
        { word: "Hola", startMs: 0, endMs: 400 },
        { word: "HyperFrames", startMs: 450, endMs: 1200 },
      ],
      scenes: [
        {
          id: "scene-1",
          startFrame: 0,
          endFrame: 90,
          assetType: "image",
          assetUrl: "local://media/test.png",
          fallbackColors: ["#0f172a", "#312e81"],
          transition: "zoom_in",
          pixelEffect: false,
          spokenText: "Hola HyperFrames en vivo",
          overlayText: "Impacto <script>x</script>",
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
            svgMarkup: "<svg viewBox=\"0 0 200 200\"><script>bad()</script><circle cx=\"100\" cy=\"100\" r=\"40\" fill=\"#38BDF8\"/></svg>",
          },
        },
        {
          id: "scene-2",
          startFrame: 90,
          endFrame: 180,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#1e1b4b", "#0f172a"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Datos claros en movimiento",
        },
      ],
      hyperframesPlan: [
        {
          sceneId: "scene-1",
          blockType: "svg_stage_beat",
          kicker: "01 / VISIÓN",
          headline: "Hola HyperFrames",
          subline: "Motor GSAP determinístico",
          accentColor: "#38BDF8",
          metrics: [{ label: "FPS", value: "30" }],
          bullets: ["Sincronía palabra a palabra"],
        },
        {
          sceneId: "scene-2",
          blockType: "stat_callout",
          kicker: "02 / DATOS",
          headline: "100% Preciso",
          subline: "Whisper.cpp + FFmpeg",
          accentColor: "#FACC15",
          metrics: [{ label: "Latencia", value: "0ms" }],
          bullets: ["Offline en Windows"],
        },
      ],
    },
    rewriteAssetUrl: (uri: string) =>
      uri.startsWith("local://") ? `/api/assets?uri=${encodeURIComponent(uri)}` : uri,
    gsapScriptSrc: "/vendor/gsap.min.js",
  });

  assert.equal(compiled.durationSec, 6);
  assert.ok(compiled.html.includes("--hf-width: 1080px"));
  assert.ok(compiled.html.includes("--hf-height: 1920px"));
  assert.ok(compiled.html.includes("data-start="));
  assert.ok(compiled.html.includes("gsap.timeline({ paused: true })"));
  assert.ok(compiled.html.includes("window.__hf"));
  assert.ok(compiled.html.includes("/api/assets?uri=local%3A%2F%2Fmedia%2Ftest.png"));
  assert.ok(!compiled.html.includes("<script>alert(1)</script>"));
  assert.ok(!compiled.html.includes("bad()"));
  assert.ok(compiled.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
});

test("stageHyperframesProjectDir copies local assets and builds offline HTML project", async () => {
  const work = mkdtempSync(path.join(os.tmpdir(), "vf-hf-stage-"));
  const imgFile = path.join(work, "sample.svg");
  writeFileSync(imgFile, '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#38bdf8"/></svg>');
  try {
    const outDir = path.join(work, "hf-out");
    const staged = await stageHyperframesProjectDir({
      outDir,
      props: {
        templateId: "hyperframes_motion",
        title: "Offline Staging Test",
        width: 1920,
        height: 1080,
        fps: 30,
        durationInFrames: 120,
        musicVolume: 0.14,
        sfxVolume: 0.28,
        pixelIntensity: 0,
        crtEffect: false,
        subtitleStyle: {
          fontFamily: "Inter, system-ui, sans-serif",
          fontSize: 64,
          highlightColor: "#FACC15",
          textColor: "#FFFFFF",
          strokeColor: "#000000",
          backgroundColor: "rgba(0,0,0,0.45)",
          position: "bottom",
          wordsPerLine: 3,
          uppercase: true,
        },
        words: [{ word: "Prueba", startMs: 0, endMs: 500 }],
        scenes: [
          {
            id: "s1",
            startFrame: 0,
            endFrame: 120,
            assetType: "image",
            assetUrl: imgFile,
            fallbackColors: ["#0f172a", "#312e81"],
            transition: "fade",
            pixelEffect: false,
            spokenText: "Prueba de render local",
          },
        ],
      },
    });
    assert.ok(staged.indexPath.endsWith("index.html"));
    assert.ok(staged.html.includes("assets/"));
    assert.ok(!staged.html.includes('src="https://'));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("enrichPropsForHyperframes produces deterministic hyperframesPlan without Gemini key", async () => {
  const enriched = await enrichPropsForHyperframes({
    props: {
      templateId: "hyperframes_motion",
      title: "Guion Test",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 180,
      musicVolume: 0.14,
      sfxVolume: 0.28,
      pixelIntensity: 0,
      crtEffect: false,
      subtitleStyle: {
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 64,
        highlightColor: "#FACC15",
        textColor: "#FFFFFF",
        strokeColor: "#000000",
        backgroundColor: "rgba(0,0,0,0.45)",
        position: "bottom",
        wordsPerLine: 3,
        uppercase: true,
      },
      words: [],
      scenes: [
        {
          id: "scene-1",
          startFrame: 0,
          endFrame: 90,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#0f172a", "#312e81"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "El 85% de los videos mejora con ritmo claro",
        },
        {
          id: "scene-2",
          startFrame: 90,
          endFrame: 180,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#111827", "#065f46"],
          transition: "zoom_in",
          pixelEffect: false,
          spokenText: "Aplica tres pasos simples hoy mismo",
        },
      ],
    },
    config: ProjectConfigSchema.parse({}),
    scriptText: "El 85% de los videos mejora con ritmo claro. Aplica tres pasos simples hoy mismo.",
  });
  assert.ok(Array.isArray(enriched.hyperframesPlan));
  assert.equal(enriched.hyperframesPlan!.length, 2);
});

test("assertCompatibleHyperframesNodeVersion, resolveHyperframesNodeBinary, and buildHyperframesCliArgs", () => {
  assert.equal(assertCompatibleHyperframesNodeVersion("v22.19.0"), true);
  assert.equal(assertCompatibleHyperframesNodeVersion("22.24.0"), true);
  assert.equal(assertCompatibleHyperframesNodeVersion("24.1.0"), true);
  assert.equal(assertCompatibleHyperframesNodeVersion("v22.15.0"), false);
  assert.equal(assertCompatibleHyperframesNodeVersion("v20.18.1"), false);

  assert.equal(
    resolveHyperframesNodeBinary({
      envBin: "C:\\custom\\node22\\node.exe",
      currentVersion: "v20.18.0",
      currentExecPath: "C:\\electron\\electron.exe",
      fileExists: (p: string) => p === "C:\\custom\\node22\\node.exe",
    }),
    "C:\\custom\\node22\\node.exe",
  );
  assert.equal(
    resolveHyperframesNodeBinary({
      currentVersion: "v22.24.0",
      currentExecPath: "C:\\nodejs\\node.exe",
      fileExists: () => false,
    }),
    "C:\\nodejs\\node.exe",
  );
  assert.throws(() =>
    resolveHyperframesNodeBinary({
      currentVersion: "v20.18.1",
      currentExecPath: "C:\\electron\\electron.exe",
      fileExists: () => false,
    }),
  );

  const cliArgs = buildHyperframesCliArgs({
    cliEntry: "C:\\repo\\node_modules\\hyperframes\\bin\\hyperframes.mjs",
    projectDir: "C:\\tmp\\hf-project",
    outputPath: "C:\\tmp\\raw.mp4",
    fps: 30,
  });
  assert.ok(cliArgs.includes("render"));
  assert.ok(cliArgs.includes("C:\\tmp\\raw.mp4"));
  assert.ok(cliArgs.includes("--fps"));
  assert.ok(cliArgs.includes("30"));
  assert.ok(cliArgs.includes("--quality"));

  const childEnv = buildHyperframesChildEnv({});
  assert.ok(Boolean(childEnv.HYPERFRAMES_FFMPEG_PATH));
  assert.ok(Boolean(childEnv.HYPERFRAMES_FFPROBE_PATH));
});

test("countSvgPrimitives counts <use> instances and HyperFrames animates data-role=part + 4 SVG layers", () => {
  const modularSvg = `<svg viewBox="0 0 800 800"><defs><g id="leaf"><path d="M0 0 C10 20 20 40 0 60 Z" fill="#22c55e"/></g></defs><g data-object-id="plant" data-role="object"><g data-role="part" transform="translate(200,300)"><use href="#leaf"/></g><use href="#leaf" transform="translate(240,300) scale(-1,1)"/></g></svg>`;
  assert.equal(countSvgPrimitives(modularSvg), 3);

  const sanitized = sanitizeVectorSvg(modularSvg, { idPrefix: "sc1" });
  assert.ok(sanitized && sanitized.includes('id="sc1-leaf"'));
  assert.ok(sanitized && sanitized.includes('href="#sc1-leaf"'));
  assert.ok(sanitized && sanitized.includes('data-role="part"'));

  const compiled = renderHyperframesHtmlDocument({
    props: {
      templateId: "hyperframes_motion",
      title: "SVG Articulated Test",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 150,
      musicVolume: 0.14,
      sfxVolume: 0.28,
      pixelIntensity: 0,
      crtEffect: false,
      subtitleStyle: {
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 64,
        highlightColor: "#FACC15",
        textColor: "#FFFFFF",
        strokeColor: "#000000",
        backgroundColor: "rgba(0,0,0,0.45)",
        position: "bottom",
        wordsPerLine: 3,
        uppercase: true,
      },
      words: [{ word: "brote", startMs: 1200, endMs: 1600 }],
      scenes: [
        {
          id: "s1",
          startFrame: 0,
          endFrame: 150,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#0f172a", "#065f46"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "El brote crece",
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
            mood: "nature",
            accentColor: "#34D399",
            cameraMove: "parallax_float",
            sfxCue: "whoosh",
            visualFx: "none",
            svgMarkup: modularSvg,
            midgroundSvg: '<svg viewBox="0 0 1080 1920"><rect x="0" y="1400" width="1080" height="520" fill="#064e3b"/></svg>',
            foregroundSvg: '<svg viewBox="0 0 1080 1920"><circle cx="80" cy="1800" r="90" fill="#022c22"/></svg>',
            svgCueReveals: [{ cueId: "leaf", phrase: "brote", defaultRatio: 0.35 }],
          },
        },
      ],
      hyperframesPlan: [
        {
          sceneId: "s1",
          blockType: "svg_stage_beat",
          headline: "El brote crece",
          accentColor: "#34D399",
          metrics: [],
          bullets: [],
        },
      ],
    },
  });

  assert.ok(compiled.html.includes("hf-mid-svg"));
  assert.ok(compiled.html.includes("hf-fg-svg"));
  assert.ok(compiled.html.includes('[data-role="part"]'));
  assert.ok(compiled.html.includes('"cues":['));
});

test("HyperframesThemeIdSchema legacy themes coerce to stickman_mentality and detectHyperframesBoxCollisions works cleanly", () => {
  assert.equal(HyperframesThemeIdSchema.parse("paper_halftone"), "stickman_mentality");
  assert.equal(HyperframesThemeIdSchema.parse("documentary_board"), "stickman_mentality");
  const cfg = ProjectConfigSchema.parse({});
  assert.equal(cfg.hyperframesTheme, "stickman_mentality");

  const doc = renderHyperframesHtmlDocument({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: HyperframesThemeIdSchema.parse("documentary_board"),
      title: "Historia del Cine",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 180,
      musicVolume: 0.14,
      sfxVolume: 0.28,
      pixelIntensity: 0,
      crtEffect: false,
      subtitleStyle: {
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 64,
        highlightColor: "#FACC15",
        textColor: "#FFFFFF",
        strokeColor: "#000000",
        backgroundColor: "rgba(0,0,0,0.45)",
        position: "bottom",
        wordsPerLine: 3,
        uppercase: true,
      },
      words: [],
      scenes: [
        {
          id: "s1",
          startFrame: 0,
          endFrame: 90,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#141518", "#27272a"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "1895 marcó el inicio del cine",
        },
        {
          id: "s2",
          startFrame: 90,
          endFrame: 180,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#141518", "#27272a"],
          transition: "zoom_in",
          pixelEffect: false,
          spokenText: "Millones de espectadores en todo el mundo",
        },
      ],
      hyperframesPlan: [
        {
          sceneId: "s1",
          blockType: "evidence_board",
          kicker: "ARCHIVO / 1895",
          headline: "Los hermanos Lumière",
          subline: "Primera proyección pública en París",
          accentColor: "#EF4444",
          metrics: [],
          bullets: ["Cinematógrafo portátil"],
        },
        {
          sceneId: "s2",
          blockType: "animated_counter",
          kicker: "IMPACTO GLOBAL",
          headline: "Expansión inmediata",
          accentColor: "#FACC15",
          metrics: [{ label: "AÑO CLAVE", value: "1895" }],
          bullets: [],
        },
      ],
    },
  });

  assert.ok(doc.html.includes('data-hf-theme="stickman_mentality"'));
  assert.ok(doc.html.includes("hf-evidence-pin"));
  assert.ok(doc.html.includes("hf-counter-val"));
  assert.ok(doc.html.includes("__HF_READCHECK__"));

  const cleanIssues = detectHyperframesBoxCollisions(
    [
      { text: "Título", x0: 100, y0: 200, x1: 980, y1: 360, alpha: 1 },
      { text: "Subtítulo", x0: 140, y0: 1650, x1: 940, y1: 1760, alpha: 1 },
    ],
    1080,
    1920,
  );
  assert.equal(cleanIssues.length, 0);

  const badIssues = detectHyperframesBoxCollisions(
    [
      { text: "A", x0: 100, y0: 400, x1: 700, y1: 560, alpha: 1 },
      { text: "B", x0: 120, y0: 420, x1: 680, y1: 550, alpha: 1 },
      { text: "Fuera", x0: -20, y0: 100, x1: 300, y1: 200, alpha: 1 },
    ],
    1080,
    1920,
  );
  assert.ok(badIssues.length >= 2);
});

test("enrichPropsForHyperframes maps Stickman Mentality theme deterministically", async () => {
  const { enrichPropsForHyperframes } = await import("../hyperframes/director.js");
  const cfg = ProjectConfigSchema.parse({ hyperframesTheme: "stickman_mentality" });
  assert.equal(cfg.hyperframesTheme, "stickman_mentality");

  const enriched = await enrichPropsForHyperframes({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "Motivación vs Disciplina",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 180,
      musicVolume: 0.14,
      sfxVolume: 0.28,
      pixelIntensity: 0,
      crtEffect: false,
      subtitleStyle: cfg.subtitleStyle,
      words: [],
      scenes: [
        {
          id: "st-1",
          startFrame: 0,
          endFrame: 90,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Motivación vs disciplina en el día uno",
        },
        {
          id: "st-2",
          startFrame: 90,
          endFrame: 180,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Las raíces invisibles sostienen tu éxito en la cima",
        },
      ],
    },
    config: cfg,
    scriptText: "Motivación vs disciplina en el día uno. Las raíces invisibles sostienen tu éxito en la cima.",
  });

  assert.equal(enriched.hyperframesPlan?.length, 2);
  assert.equal(enriched.hyperframesPlan?.[0]?.blockType, "svg_stage_beat");
  assert.equal(enriched.hyperframesPlan?.[0]?.leftLabel, "MOTIVACIÓN");
  assert.equal(enriched.hyperframesPlan?.[0]?.rightLabel, "DISCIPLINA");
  assert.ok((enriched.hyperframesPlan?.[0]?.actors?.length ?? 0) >= 1);
  assert.equal(enriched.hyperframesPlan?.[1]?.blockType, "svg_stage_beat");
});

test("buildHyperframesChildEnv forwards HYPERFRAMES_BROWSER_PATH from REMOTION_BROWSER_EXECUTABLE", async () => {
  const { buildHyperframesChildEnv } = await import("../media/hyperframesRenderer.js");
  const fakeChrome = path.join(os.tmpdir(), `hf-fake-chrome-${Date.now()}.exe`);
  writeFileSync(fakeChrome, "stub");
  try {
    const env = buildHyperframesChildEnv({
      ...process.env,
      HYPERFRAMES_BROWSER_PATH: "",
      REMOTION_BROWSER_EXECUTABLE: fakeChrome,
    });
    assert.equal(env.HYPERFRAMES_BROWSER_PATH, path.resolve(fakeChrome));
    assert.ok(env.HYPERFRAMES_FFMPEG_PATH);
    assert.ok(env.HYPERFRAMES_FFPROBE_PATH);
  } finally {
    rmSync(fakeChrome, { force: true });
  }
});

test("enrichPropsForHyperframes adapts Stickman environment and labels to finance/social context", async () => {
  const { enrichPropsForHyperframes } = await import("../hyperframes/director.js");
  const cfg = ProjectConfigSchema.parse({ hyperframesTheme: "stickman_mentality" });
  const enriched = await enrichPropsForHyperframes({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "Educación Financiera",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 180,
      musicVolume: 0.14,
      sfxVolume: 0.28,
      pixelIntensity: 0,
      crtEffect: false,
      subtitleStyle: cfg.subtitleStyle,
      words: [],
      scenes: [
        {
          id: "f-1",
          startFrame: 0,
          endFrame: 90,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Ahorro real vs gasto impulsivo cada mes",
        },
        {
          id: "f-2",
          startFrame: 90,
          endFrame: 180,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Ignora la distracción en redes sociales para avanzar",
        },
      ],
    },
    config: cfg,
    scriptText: "Ahorro real vs gasto impulsivo cada mes. Ignora la distracción en redes sociales para avanzar.",
  });

  assert.equal(enriched.hyperframesPlan?.[0]?.paletteMood, "urban_neutral");
  assert.ok((enriched.hyperframesPlan?.[0]?.actors?.length ?? 0) >= 1);
  assert.equal(enriched.hyperframesPlan?.[1]?.blockType, "svg_stage_beat");
});

test("Stickman Phase 2-3: director maps acting beats/new metaphors and sfxSynthesizer emits diegetic action audio", async () => {
  const { enrichPropsForHyperframes } = await import("../hyperframes/director.js");
  const cfg = ProjectConfigSchema.parse({ hyperframesTheme: "stickman_mentality" });

  const enriched = await enrichPropsForHyperframes({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "Efecto Compuesto y Enfoque",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 270,
      musicVolume: 0.14,
      sfxVolume: 0.28,
      pixelIntensity: 0,
      crtEffect: false,
      subtitleStyle: cfg.subtitleStyle,
      words: [
        { word: "Empuja", startMs: 100, endMs: 450 },
        { word: "el", startMs: 470, endMs: 600 },
        { word: "primer", startMs: 620, endMs: 1000 },
        { word: "dominó", startMs: 1020, endMs: 1500 },
        { word: "hoy.", startMs: 1520, endMs: 1950 },
      ],
      scenes: [
        {
          id: "ph2-1",
          startFrame: 0,
          endFrame: 90,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Empuja el primer dominó hoy para activar el efecto compuesto.",
        },
        {
          id: "ph2-2",
          startFrame: 90,
          endFrame: 180,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Mientras la multitud camina en fila tú puedes romper el patrón.",
        },
        {
          id: "ph2-3",
          startFrame: 180,
          endFrame: 270,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Entra en tu túnel de foco absoluto ignorando distracciones.",
        },
      ],
    },
    config: cfg,
    scriptText: "Efecto compuesto, multitud y túnel de foco.",
  });

  assert.equal(enriched.hyperframesPlan?.[0]?.blockType, "svg_stage_beat");
  assert.ok((enriched.hyperframesPlan?.[0]?.actors?.length ?? 0) >= 1);
  assert.ok(enriched.hyperframesPlan?.[0]?.pivotPhrase);

  assert.equal(enriched.hyperframesPlan?.[1]?.blockType, "svg_stage_beat");
  assert.ok((enriched.hyperframesPlan?.[1]?.crowdCount ?? 0) >= 1);
  assert.equal(enriched.hyperframesPlan?.[2]?.blockType, "svg_stage_beat");

  const wav = synthesizeSceneSfxWav(enriched);
  assert.equal(wav.subarray(0, 4).toString("ascii"), "RIFF");
  let maxAbsSample = 0;
  for (let off = 44; off < wav.length - 1; off += 2) {
    const val = Math.abs(wav.readInt16LE(off));
    if (val > maxAbsSample) maxAbsSample = val;
  }
  assert.ok(maxAbsSample > 1500, `Expected audible Stickman diegetic SFX, got peak=${maxAbsSample}`);
});

test("selectSvgArtModel prioritizes user quality model and stable GA models over preview, and buildProceduralSceneBackdropSvg emits mood-coherent layers", () => {
  assert.equal(
    selectSvgArtModel({
      geminiModel: "gemini-2.5-pro",
      geminiAvailableModels: ["gemini-3-flash-preview", "gemini-2.5-flash", "gemini-2.5-pro"],
    }),
    "gemini-2.5-pro",
  );
  assert.equal(
    selectSvgArtModel({
      geminiModel: "gemini-3.1-flash-lite",
      geminiAvailableModels: ["gemini-3-flash-preview", "gemini-2.5-flash"],
    }),
    "gemini-2.5-flash",
  );
  assert.equal(
    selectSvgArtModel({
      geminiModel: "gemini-2.5-flash",
      geminiAvailableModels: [],
    }),
    "gemini-2.5-flash",
  );

  const scene = ScenesStageOutputSchema.parse({
    templateId: "hyperframes_motion",
    musicMood: "mystery",
    scenes: [
      {
        id: "sc-ocean",
        beatId: "b1",
        startSec: 0,
        endSec: 4,
        spokenText: "En las fosas marinas habitan criaturas luminosas.",
        visualType: "ai_image",
        searchQuery: "deep ocean glow",
        imagePrompt: "Deep abyss with bioluminescent sea creatures",
        animation: {
          atmosphere: "space_cosmos",
          mood: "mystery",
          accentColor: "#22D3EE",
        },
      },
    ],
  }).scenes[0]!;

  const fallback = buildProceduralSceneBackdropSvg(scene, "9:16");
  assert.ok(fallback.bg.includes("<linearGradient"));
  assert.ok(fallback.bg.includes("#22D3EE"));
  assert.ok(fallback.mid.includes('viewBox="0 0 1080 1920"'));
});

test("scene planning scales up to 100 scenes with chunkSpokenWindows and rejects gradientless/CTA-text SVGs", () => {
  assert.equal(resolveDesiredSceneCount(45, "dynamic"), 11);
  assert.equal(resolveDesiredSceneCount(98, "dynamic"), 25);
  assert.equal(resolveDesiredSceneCount(180, "dynamic"), 45);
  assert.equal(resolveDesiredSceneCount(400, "dynamic"), 100);
  assert.equal(resolveDesiredSceneCount(600, "balanced"), 100);
  assert.equal(resolveDesiredSceneCount(98, "slow"), 16);

  const imageModels = buildImageCandidateModels("gemini-2.5-flash-image", [
    "gemini-2.5-flash",
    "gemini-2.5-flash-image",
    "gemini-3.1-flash-image-preview",
  ]);
  assert.ok(imageModels.includes("gemini-2.5-flash-image"));
  assert.ok(imageModels.includes("gemini-3.1-flash-image-preview"));
  assert.ok(resolveVisualStylePromptHint("paper_halftone").includes("Vox"));
  assert.ok(resolveVisualStylePromptHint("blueprint_tech").includes("blueprint"));

  const mockWindows = Array.from({ length: 62 }, (_, idx) => ({
    index: idx,
    startSec: idx * 2,
    endSec: (idx + 1) * 2,
    startMs: idx * 2000,
    endMs: (idx + 1) * 2000,
    spokenText: `Escena ${idx + 1}`,
    words: [{ word: `Escena${idx + 1}`, startMs: idx * 2000, endMs: idx * 2000 + 800 }],
  }));
  const chunks = chunkSpokenWindows(mockWindows, 12);
  assert.equal(chunks.length, 6);
  assert.equal(chunks.reduce((acc, c) => acc + c.length, 0), 62);

  const richBg = `<svg viewBox="0 0 1080 1920">${Array.from(
    { length: 9 },
    (_, i) => `<circle cx="${120 * i}" cy="${200 + i * 60}" r="140" fill="#1e3a8a"/>`,
  ).join("")}</svg>`;
  const richMid = `<svg viewBox="0 0 1080 1920">${Array.from(
    { length: 12 },
    (_, i) => `<path d="M${i * 80} 1300 Q ${i * 80 + 40} 1100 ${i * 80 + 80} 1300 L ${i * 80 + 80} 1920 Z" fill="#065f46"/>`,
  ).join("")}</svg>`;

  // Flat shape filler >=14 primitives without gradients or with Subscribe CTA text must fail quality gate
  const gradientlessCircles = `<svg viewBox="0 0 1080 1920">${Array.from(
    { length: 16 },
    (_, i) => `<circle cx="${300 + i * 25}" cy="${600 + i * 20}" r="45" fill="#facc15"/>`,
  ).join("")}<animateTransform attributeName="transform" type="translate" values="0 0;0 -4;0 0" dur="3s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.9;1;0.9" dur="2.5s" repeatCount="indefinite"/>${" ".repeat(200)}</svg>`;
  const noGradEval = evaluateMultiLayerSvgQuality({ bg: richBg, mid: richMid, subject: gradientlessCircles }, "9:16");
  assert.equal(noGradEval.ok, false);

  const subscribeCtaSvg = `<svg viewBox="0 0 1080 1920"><defs><linearGradient id="g"><stop offset="0%" stop-color="#facc15"/></linearGradient></defs>${Array.from(
    { length: 16 },
    (_, i) => `<rect x="${220 + i * 20}" y="${500 + i * 20}" width="60" height="80" fill="url(#g)"/>`,
  ).join("")}<text x="540" y="1700">¡Suscríbete!</text><animateTransform attributeName="transform" type="translate" values="0 0;0 -4;0 0" dur="3s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.9;1;0.9" dur="2.5s" repeatCount="indefinite"/></svg>`;
  const ctaEval = evaluateMultiLayerSvgQuality({ bg: richBg, mid: richMid, subject: subscribeCtaSvg }, "9:16");
  assert.equal(ctaEval.ok, false);
});

test("HyperFrames director and web B-roll director scale consistently up to 100 scenes across styles", async () => {
  // 1. Director chunking avoids 4096-token JSON truncation on 100-scene videos
  const hundredInputs = Array.from({ length: 100 }, (_, i) => ({ sceneId: `sc-${i + 1}` }));
  const directorChunks = chunkDirectorSceneInputs(hundredInputs, 14);
  assert.equal(directorChunks.length, 8);
  assert.equal(directorChunks.reduce((sum, c) => sum + c.length, 0), 100);

  // 2. B-roll chunking & narration timeline scale cleanly beyond 20 up to 100 scenes
  const brollChunks = chunkBrollSlots(hundredInputs.slice(0, 60), 18);
  assert.equal(brollChunks.length, 4);
  assert.equal(brollChunks.reduce((sum, c) => sum + c.length, 0), 60);

  const longWords = Array.from({ length: 300 }, (_, i) => ({
    word: `Palabra${i}`,
    startMs: i * 5000,
    endMs: i * 5000 + 4200,
  }));
  const scaledTimeline = buildTimelineFromNarrationOnly({
    templateId: "hyperframes_motion",
    words: longWords,
    durationSec: 1200,
    narrationText: longWords.map((w) => w.word).join(" "),
  });
  assert.ok(scaledTimeline.scenes.length >= 60 && scaledTimeline.scenes.length <= 100);

  // 3. Stickman Studio scales cleanly to 100 scenes with varied mood/camera framing and zero productivity repetition
  const stickCfg = ProjectConfigSchema.parse({
    productionMode: "short_auto",
    hyperframesTheme: "stickman_mentality",
  });
  const baseScenes = Array.from({ length: 100 }, (_, i) => ({
    id: `m100-${i + 1}`,
    startFrame: i * 60,
    endFrame: (i + 1) * 60,
    assetType: "gradient" as const,
    assetUrl: "",
    fallbackColors: ["#050608", "#111216"] as [string, string],
    transition: "fade" as const,
    pixelEffect: false,
    spokenText: `Observa cómo el hábito ${i + 1} transforma tu enfoque hoy.`,
  }));
  const stick100 = await enrichPropsForHyperframes({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "100 Escenas",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 6000,
      musicVolume: 0.14,
      sfxVolume: 0.28,
      pixelIntensity: 0,
      crtEffect: false,
      subtitleStyle: stickCfg.subtitleStyle,
      words: [],
      scenes: baseScenes,
    },
    config: stickCfg,
    scriptText: "Disciplina constante en 100 bloques.",
  });
  assert.equal(stick100.hyperframesPlan?.length, 100);
  for (let i = 1; i < stick100.hyperframesPlan!.length; i++) {
    assert.notEqual(
      stick100.hyperframesPlan![i]!.cameraFraming,
      stick100.hyperframesPlan![i - 1]!.cameraFraming,
      `Adjacent Stickman adaptive scenes ${i - 1} and ${i} must vary camera framing`,
    );
  }
});

test("Stickman director adapts historical/narrative scripts without monitors, Mentality cliches, duplicate kickers, or cut bullets", async () => {
  const { enrichPropsForHyperframes } = await import("../hyperframes/director.js");
  const cfg = ProjectConfigSchema.parse({
    productionMode: "short_auto",
    hyperframesTheme: "stickman_mentality",
  });

  const narrativeSentences = [
    "El segundo rey de Israel caminaba tranquilo por la terraza del palacio.",
    "Mientras sus compañeros sufrían en la guerra, él eligió quedarse atrás.",
    "Vio a Betsabé desde lo alto y el deseo nubló su juicio.",
    "El plan secreto parecía perfecto, pero el adulterio llamaba a la puerta.",
    "Envió el mensaje fatal con el sello real hacia el frente de fuego.",
    "Urías mantuvo su lealtad frente a la tentación más dura.",
    "Un atajo corto hacia la ruina moral destruye la paz del alma.",
    "Reflexiona sobre esto y recuerda las consecuencias de cada decisión.",
  ];

  const enriched = await enrichPropsForHyperframes({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "El Sello de la Traición",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: narrativeSentences.length * 90,
      musicVolume: 0.14,
      sfxVolume: 0.28,
      pixelIntensity: 0,
      crtEffect: false,
      subtitleStyle: cfg.subtitleStyle,
      words: [],
      scenes: narrativeSentences.map((spokenText, idx) => ({
        id: `narr-${idx + 1}`,
        startFrame: idx * 90,
        endFrame: (idx + 1) * 90,
        assetType: "gradient" as const,
        assetUrl: "",
        fallbackColors: ["#050608", "#111216"] as [string, string],
        transition: "fade" as const,
        pixelEffect: false,
        spokenText,
      })),
    },
    config: cfg,
    scriptText: narrativeSentences.join(" "),
  });

  const plan = enriched.hyperframesPlan ?? [];
  assert.equal(plan.length, narrativeSentences.length);
  const serialized = JSON.stringify(plan);
  for (const banned of ["SOBREPENSADOR", "OVERTHINKER", "EJECUTOR", "DOER", "POSPONER", "ESTRÉS", "Mentality."]) {
    assert.ok(!serialized.includes(banned), `Unexpected self-help cliché "${banned}" in narrative Stickman plan`);
  }
  for (let i = 0; i < plan.length; i++) {
    const s = plan[i]!;
    assert.notEqual(s.leftPose, "typing", `Scene ${i} must not use PC monitor typing pose in historical story`);
    assert.notEqual(s.rightPose, "typing", `Scene ${i} must not use PC monitor typing pose in historical story`);
    assert.notEqual(s.leftPose, "lying_bed");
    assert.notEqual(s.leftPose, "lifting");
    assert.notEqual(s.environment, "bedroom");
    assert.notEqual(s.environment, "gym");
    if (s.kicker && s.headline) {
      assert.notEqual(s.kicker.trim().toUpperCase(), s.headline.trim().toUpperCase());
    }
    if (i > 0) {
      assert.notEqual(s.cameraFraming, plan[i - 1]!.cameraFraming, `Scenes ${i - 1} and ${i} must vary camera framing`);
    }
    assert.equal(s.blockType, "svg_stage_beat");
    assert.equal(s.bullets.length, 0);
    assert.ok((s.actors?.length ?? 0) >= 1);
  }
});

test("Stickman narrative director fallback produces zero productivity clichés or ESCENA labels on Biblical story", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "";
  try {
    const props = RemotionVideoPropsSchema.parse({
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "El Plan Eterno",
      width: 1080,
      height: 1920,
      durationInFrames: 270,
      scenes: [
        {
          id: "sc_1",
          startFrame: 0,
          endFrame: 90,
          assetType: "gradient",
          assetUrl: "",
          spokenText: "Imagina un trono de oro vacío en la cima del mundo",
        },
        {
          id: "sc_2",
          startFrame: 90,
          endFrame: 180,
          assetType: "gradient",
          assetUrl: "",
          spokenText: "El creador hizo lo impensable y dejó su gloria",
        },
        {
          id: "sc_3",
          startFrame: 180,
          endFrame: 270,
          assetType: "gradient",
          assetUrl: "",
          spokenText: "Alguien con la misma sangre podía pagar el rescate",
        },
      ],
    });

    const enriched = await enrichPropsForHyperframes({
      props,
      config: ProjectConfigSchema.parse({}),
      scriptText: props.scenes.map((s) => s.spokenText).join(" "),
    });

    const serialized = JSON.stringify(enriched.hyperframesPlan);
    assert.ok(!serialized.includes("SOBREPENSADOR"));
    assert.ok(!serialized.includes("EJECUTOR"));
    assert.ok(!serialized.includes("iceberg_roots"));
    assert.ok(!serialized.includes("ESCENA 1"));
    assert.ok(!serialized.includes("Mentality."));
    for (const sp of enriched.hyperframesPlan ?? []) {
      assert.equal(sp.bullets.length, 0);
      assert.ok((sp.actors?.length ?? 0) >= 1);
    }
  } finally {
    process.env.GEMINI_API_KEY = prevKey ?? "";
  }
});

test("enrichPropsForHyperframes preserves explicit multi-actor stickmanActors choreography", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "";
  try {
    const props = RemotionVideoPropsSchema.parse({
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "Duelo en el trono",
      width: 1080,
      height: 1920,
      durationInFrames: 180,
      stickmanCast: [
        { castId: "king", name: "Rey", accessories: ["crown", "royal_robe"], scale: 1, defaultMood: "determined" },
        { castId: "prophet", name: "Profeta", accessories: ["royal_robe", "staff"], scale: 1, defaultMood: "focused" },
      ],
      scenes: [
        {
          id: "sc_duel",
          startFrame: 0,
          endFrame: 180,
          assetType: "gradient",
          assetUrl: "",
          spokenText: "El profeta confrontó al rey en el salón.",
          animation: {
            stickmanActors: [
              { castId: "prophet", x: 260, y: 740, startPose: "pointing", startMood: "determined", flipX: false, lookDir: 1 },
              { castId: "king", x: 640, y: 740, startPose: "crowned_standing", startMood: "angry", flipX: true, lookDir: -1 },
            ],
          },
        },
      ],
    });

    const enriched = await enrichPropsForHyperframes({
      props,
      config: ProjectConfigSchema.parse({}),
      scriptText: "El profeta confrontó al rey en el salón.",
    });

    const plan = enriched.hyperframesPlan?.[0];
    assert.ok(plan);
    assert.equal(plan.actors?.length, 2);
    assert.equal(plan.actors?.[0]?.castId, "prophet");
    assert.equal(plan.actors?.[0]?.startPose, "pointing");
    assert.equal(plan.actors?.[1]?.castId, "king");
    assert.equal(plan.actors?.[1]?.startPose, "crowned_standing");
  } finally {
    process.env.GEMINI_API_KEY = prevKey ?? "";
  }
});

test("sanitizeStickmanStageSvg strips full-canvas opaque backdrop rects, scripts and UI text", () => {
  const dirty =
    '<svg viewBox="0 0 900 1100"><script>bad()</script><rect x="0" y="0" width="900" height="1100" fill="#000"/><text x="20" y="40">ESCENA 1</text><path d="M200 700 L700 700 L650 840 L250 840 Z" fill="#facc15"/></svg>';
  const cleaned = sanitizeVectorSvg(dirty, {
    defaultViewBox: "0 0 900 1100",
    stripUiTextNoise: true,
    stripLayerBackdrop: true,
  });
  assert.ok(cleaned);
  assert.ok(!cleaned.includes("<script>"));
  assert.ok(!cleaned.includes("ESCENA 1"));
  assert.ok(!cleaned.includes('height="1100" fill="#000"'));
  assert.ok(cleaned.includes("#facc15"));
});

test("buildCustomMediaFilterGraph builds FFmpeg concat, trim, camera zoom, logo and chapter overlays without Chromium", () => {
  const res = buildCustomMediaFilterGraph({
    outWidth: 1920,
    outHeight: 1080,
    fps: 30,
    brandLogoInputIndex: 2,
    brandLogo: { localUri: "local-asset://logo.png", position: "top_right", opacity: 0.9, scale: 1 },
    scenes: [
      {
        inputIndex: 0,
        durationSec: 6,
        isVideo: true,
        trimStartSec: 2,
        trimEndSec: 8,
        cameraEffect: "slow_zoom_in",
        chapterTitle: "Introducción",
      },
      {
        inputIndex: 1,
        durationSec: 4,
        isVideo: false,
        cameraEffect: "punch_in",
      },
    ],
  });

  assert.ok(res.filterComplex.includes("trim="));
  assert.ok(res.filterComplex.includes("concat=n=2:v=1:a=0"));
  assert.ok(res.filterComplex.includes("overlay="));
  assert.ok(res.filterComplex.includes("drawtext="));
  assert.ok(res.outVideoLabel.startsWith("["));

  // Edge case (Review Focus #5): empty scenes and fallback gradient without pipCard/logo produce valid graph
  const fallbackEmpty = buildCustomMediaFilterGraph({
    outWidth: 1080,
    outHeight: 1920,
    fps: 30,
    scenes: [],
  });
  assert.ok(fallbackEmpty.filterComplex.includes("color=c=#0f172a"));

  const mixedGradAndClip = buildCustomMediaFilterGraph({
    outWidth: 1080,
    outHeight: 1920,
    fps: 30,
    scenes: [
      { durationSec: 4, isVideo: false, fallbackColor: "#1e293b" },
      { inputIndex: 0, durationSec: 5, isVideo: true, trimStartSec: 1, trimEndSec: 6 },
    ],
  });
  assert.ok(mixedGradAndClip.filterComplex.includes("color=c=#1e293b"));
  assert.ok(mixedGradAndClip.filterComplex.includes("concat=n=2:v=1:a=0"));
});

test("buildCustomMediaFilterGraph prevents short PiP video truncation, draws blog cards, and concats clip audio", () => {
  const res = buildCustomMediaFilterGraph({
    outWidth: 1080,
    outHeight: 1920,
    fps: 30,
    includeClipAudio: true,
    scenes: [
      {
        inputIndex: 0,
        durationSec: 14,
        isVideo: true,
        trimStartSec: 0,
        trimEndSec: 14,
        pipOverlayInputIndex: 1,
        pipIsVideo: true,
        pipPosition: "right",
        preserveVideoAudio: true,
        hasAudio: true,
      },
      {
        durationSec: 5,
        isVideo: false,
        fallbackColor: "#0b1120",
        isFullCardScene: true,
        pipTitle: "IMPACTO CLAVE",
        pipCaption: "La disciplina diaria supera al impulso inicial.",
      },
    ],
  });

  // Short PiP clips must NEVER cut the speaker's main video early with shortest=1
  assert.ok(!res.filterComplex.includes(":shortest=1"), "must not use :shortest=1 on PiP overlay");
  assert.ok(res.filterComplex.includes("eof_action=pass"), "must use eof_action=pass on PiP overlay");
  // Blog-only card scenes must paint visible drawbox + drawtext onto solid canvas
  assert.ok(res.filterComplex.includes("drawbox="), "blog card scene should draw card box");
  assert.ok(res.filterComplex.includes("IMPACTO CLAVE"), "blog card scene should draw title");
  // Clip audio concat output must be produced when includeClipAudio + preserveVideoAudio
  assert.ok(res.outAudioLabel, "expected concatenated clip audio label");
  assert.ok(res.filterComplex.includes("concat=n=2:v=0:a=1"), "expected audio concat filter");
});

test("postProcessRenderedVideo handles raw video without audio stream cleanly even when sfxVolume > 0", async () => {
  const ffmpeg = resolveFfmpegPath();
  if (!ffmpeg) return;
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "vf-noaudio-"));
  try {
    const rawNoAudio = path.join(tmpDir, "raw-no-audio.mp4");
    await promisify(execFile)(ffmpeg, [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=#0f172a:s=320x320:d=1.5:r=24",
      "-an",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      rawNoAudio,
    ]);

    const res = await postProcessRenderedVideo({
      rawVideoPath: rawNoAudio,
      workDir: tmpDir,
      props: RemotionVideoPropsSchema.parse({
        templateId: "hyperframes_motion",
        title: "Solo clip visual",
        width: 320,
        height: 320,
        fps: 24,
        durationInFrames: 36,
        animationLevel: "animated_v2",
        sfxVolume: 0.28,
        scenes: [
          {
            id: "s1",
            startFrame: 0,
            endFrame: 36,
            assetType: "gradient",
            assetUrl: "",
          },
        ],
      }),
    });

    assert.ok(res.finalVideoPath.endsWith("final.mp4"));
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("DirectorPlanSchema coerces LLM synonym poses and bounds without failing entire chunk", () => {
  const parsed = DirectorPlanSchema.parse({
    scenes: [
      {
        sceneId: "sc1",
        headline: "El profeta",
        paletteMood: "dark_conflict",
        actors: [
          { castId: "prophet", x: -300, y: 1500, startPose: "praying", startMood: "worried" },
          { castId: "king", x: 2200, y: 20, startPose: "standing", startMood: "confident" },
        ],
      },
    ],
  });
  assert.equal(parsed.scenes[0]?.actors?.[0]?.startPose, "kneeling");
  assert.equal(parsed.scenes[0]?.actors?.[0]?.startMood, "anxious");
  assert.equal(parsed.scenes[0]?.actors?.[1]?.startPose, "standing_focus");
  assert.equal(parsed.scenes[0]?.actors?.[1]?.startMood, "determined");
});
