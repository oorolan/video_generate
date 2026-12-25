import test from "node:test";
import assert from "node:assert/strict";
import {
  BulkProjectsActionSchema,
  CURATED_VOICES,
  CreateBatchInputSchema,
  CreateFromPromptInputSchema,
  EnhancePromptOutputSchema,
  HyperframesSceneSpecSchema,
  HyperframesThemeIdSchema,
  ProjectConfigSchema,
  RemotionVideoPropsSchema,
  ResearchStageOutputSchema,
  STAGE_ORDER,
  ScenesStageOutputSchema,
  StudioPreferencesSchema,
  SubtitleStyleSchema,
  TemplateIdSchema,
  VisualBibleSchema,
  type StickmanCastMember,
  analyzeTextLength,
  buildLocalAssetUri,
  buildSpokenSentenceWindows,
  countSvgInternalAnimations,
  countSvgPrimitives,
  detectExplicitVerbatimIntent,
  extractUrlsFromText,
  findCuratedVoice,
  formatDurationLabel,
  getDownstreamStages,
  isDisallowedIp,
  parseLocalAssetUri,
  parseStructuredJsonResponse,
  parseYoutubeVideoId,
  regionToXPercent,
  renderAdaptiveStickmanStageHtml,
  renderHyperframesHtmlDocument,
  renderStickmanActorV2Svg,
  resolvePhraseTriggerFrame,
  resolveStickmanStageDimensions,
  sanitizeSourceTextForPrompt,
  sanitizeVectorSvg,
  splitScriptIntoContinuousParts,
  toBrowserLocalMediaUrl,
  validateSemanticScenePlan,
} from "../index.js";
import { resolveLocalAssetFsPath } from "../localMediaNode.js";
import { buildCachedAssetTag, computeAssetFingerprintKey } from "../cacheKey.js";
import { decryptSecret, encryptSecret } from "../crypto.js";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

test("encryptSecret and decryptSecret roundtrip", () => {
  const raw = "ya29.a0AfH6SMBx-secret-oauth-token";
  const encrypted = encryptSecret(raw, TEST_KEY);
  assert.notEqual(encrypted, raw);
  assert.equal(encrypted.split(".").length, 3);
  assert.equal(decryptSecret(encrypted, TEST_KEY), raw);
});

test("RemotionVideoPropsSchema applies 9:16 defaults", () => {
  const parsed = RemotionVideoPropsSchema.parse({
    templateId: "gameplay_pixelated",
    title: "Test Short",
  });
  assert.equal(parsed.width, 1080);
  assert.equal(parsed.height, 1920);
  assert.equal(parsed.fps, 30);
  assert.equal(parsed.subtitleStyle.wordsPerLine, 3);
});

test("CreateBatchInputSchema clamps batch size to 2-5", () => {
  assert.throws(() =>
    CreateBatchInputSchema.parse({ prompt: "Curiosidades del espacio", count: 8 }),
  );
  const ok = CreateBatchInputSchema.parse({ prompt: "Curiosidades del espacio", count: 4 });
  assert.equal(ok.count, 4);
});

test("getDownstreamStages reflects Voice-before-Scenes order", () => {
  assert.ok(STAGE_ORDER.indexOf("voice_subtitles") < STAGE_ORDER.indexOf("scenes"));
  assert.deepEqual(getDownstreamStages("script"), [
    "voice_subtitles",
    "scenes",
    "assets",
    "render",
    "copy_qa",
  ]);
  assert.deepEqual(getDownstreamStages("voice_subtitles"), [
    "scenes",
    "assets",
    "render",
    "copy_qa",
  ]);
});

test("sanitizeVectorSvg strips scripts/events and preserves clean shapes", () => {
  const dirty =
    'Here is SVG: ```xml <svg onclick="alert(1)"><script>evil()</script><defs><linearGradient id="sky"><stop offset="0%" stop-color="#000"/></linearGradient></defs><circle cx="200" cy="200" r="80" fill="url(#sky)" /></svg> ```';
  const clean = sanitizeVectorSvg(dirty, {
    defaultViewBox: "0 0 1080 1920",
    preserveAspectRatio: "xMidYMid slice",
    idPrefix: "sc1-bg",
  });
  assert.ok(clean);
  assert.ok(!clean.includes("<script>"));
  assert.ok(!clean.includes("onclick"));
  assert.ok(clean.includes('viewBox="0 0 1080 1920"'));
  assert.ok(clean.includes('preserveAspectRatio="xMidYMid slice"'));
  assert.ok(clean.includes('id="sc1-bg-sky"'));
  assert.ok(clean.includes('url(#sc1-bg-sky)'));
  assert.ok(clean.includes("<circle"));
});

test("sanitizeVectorSvg rejects empty or non-svg strings", () => {
  assert.equal(sanitizeVectorSvg("no svg here"), null);
  assert.equal(sanitizeVectorSvg("<svg></svg>"), null);
});

test("sanitizeVectorSvg preserves SMIL animations and counts primitives accurately", () => {
  const animatedSvg = `<svg viewBox="0 0 1080 1920"><defs><linearGradient id="g"><stop offset="0%" stop-color="#fff"/></linearGradient></defs><g id="arm"><rect x="100" y="200" width="80" height="220" fill="url(#g)"/><circle cx="140" cy="180" r="45"/><animateTransform attributeName="transform" type="rotate" values="-5 140 200;5 140 200;-5 140 200" dur="2s" repeatCount="indefinite"/></g><path d="M 300 400 Q 400 350 500 400" stroke="#000"/><animate attributeName="opacity" values="0.6;1;0.6" dur="1.5s" repeatCount="indefinite"/></svg>`;
  const clean = sanitizeVectorSvg(animatedSvg, { idPrefix: "s1-sub" });
  assert.ok(clean);
  assert.equal(countSvgPrimitives(clean), 3);
  assert.equal(countSvgInternalAnimations(clean), 2);
  assert.ok(clean.includes("<animateTransform"));
  assert.ok(clean.includes('id="s1-sub-g"'));
  assert.ok(clean.includes("url(#s1-sub-g)"));
});

test("CURATED_VOICES and findCuratedVoice resolve Spanish and fallback voices", () => {
  assert.ok(CURATED_VOICES.length >= 8);
  assert.equal(findCuratedVoice("es-MX-JorgeNeural").name, "Jorge");
  assert.equal(findCuratedVoice("unknown-voice").id, CURATED_VOICES[0].id);
});

test("EnhancePromptOutputSchema validates trend insights and batch ideas", () => {
  const parsed = EnhancePromptOutputSchema.parse({
    improvedTopic: "3 secretos ocultos de Minecraft",
    improvedInstruction: "Abre con pregunta intrigante en 2s y ritmo rápido.",
    hashtags: ["#Shorts", "#Minecraft", "#Curiosidades"],
    recommendedVoiceId: "es-MX-JorgeNeural",
    recommendedTone: "misterioso y rápido",
    trendInsights: "Los títulos con números y secretos retienen más.",
    batchIdeas: [
      {
        topic: "El bloque eliminado",
        title: "El bloque secreto de Minecraft",
        instruction: "Cuenta por qué Mojang lo borró.",
        hashtags: ["#Minecraft", "#Shorts"],
      },
      {
        topic: "La semilla maldita",
        title: "La semilla más rara",
        instruction: "Explica su generación procedural.",
        hashtags: ["#Minecraft", "#Gaming"],
      },
    ],
  });
  assert.equal(parsed.batchIdeas?.length, 2);
});

test("parseYoutubeVideoId and extractUrlsFromText handle watch, shorts, and youtu.be links", () => {
  const urls = extractUrlsFromText("Haz un video como https://youtu.be/dQw4w9WgXcQ?t=5 o https://www.youtube.com/shorts/abcDEF12345!");
  assert.equal(urls.length, 2);
  assert.equal(parseYoutubeVideoId(urls[0]), "dQw4w9WgXcQ");
  assert.equal(parseYoutubeVideoId(urls[1]), "abcDEF12345");
  assert.equal(parseYoutubeVideoId("https://evil.example.com/watch?v=dQw4w9WgXcQ"), null);
});

test("isDisallowedIp blocks loopback, metadata, and private networks", () => {
  assert.equal(isDisallowedIp("127.0.0.1"), true);
  assert.equal(isDisallowedIp("169.254.169.254"), true);
  assert.equal(isDisallowedIp("10.0.0.5"), true);
  assert.equal(isDisallowedIp("::1"), true);
  assert.equal(isDisallowedIp("8.8.8.8"), false);
});

test("CreateFromPromptInputSchema restricts publishMode and accepts long prompts up to 50k chars", () => {
  const ok = CreateFromPromptInputSchema.parse({ prompt: "Crea un short del espacio" });
  assert.equal(ok.publishMode, "review_first");
  const longPrompt = "Este es un guion muy largo de prueba. ".repeat(400);
  const parsedLong = CreateFromPromptInputSchema.parse({ prompt: longPrompt });
  assert.ok(parsedLong.prompt.length > 10000);
  assert.throws(() =>
    CreateFromPromptInputSchema.parse({ prompt: "Crea un short", publishMode: "scheduled" }),
  );
});

test("computeAssetFingerprintKey normalizes whitespace/case deterministically", () => {
  const k1 = computeAssetFingerprintKey({
    engine: "Gemini-2.5-Flash-Image",
    prompt: "  Neon   city  at   night ",
  });
  const k2 = computeAssetFingerprintKey({
    engine: "gemini-2.5-flash-image",
    prompt: "Neon city at night",
  });
  assert.equal(k1, k2);
  assert.ok(buildCachedAssetTag(k1).startsWith("cache:"));
});

test("parseStructuredJsonResponse handles trailing prose, extra braces, and trailing commas", () => {
  const noisy = `Aquí tienes la respuesta:
  {"title": "Hola {mundo}", "tags": ["#a", "#b",],}
  Nota extra con llaves {no es json válido} al final.`;
  const parsed = parseStructuredJsonResponse<{ title: string; tags: string[] }>(noisy);
  assert.equal(parsed.title, "Hola {mundo}");
  assert.deepEqual(parsed.tags, ["#a", "#b"]);
});

test("analyzeTextLength and splitScriptIntoContinuousParts handle long scripts cleanly", () => {
  const sentence = "Esta es una parte emocionante de la historia. ";
  const longText = sentence.repeat(80); // 640 words
  const analysis = analyzeTextLength(longText);
  assert.equal(analysis.isLongText, true);
  assert.ok(analysis.estimatedSeconds >= 240);
  assert.ok(analysis.maxShortsPossible >= 4);
  assert.ok(formatDurationLabel(analysis.estimatedSeconds).includes("min"));

  const parts = splitScriptIntoContinuousParts(longText, 5);
  assert.equal(parts.length, 5);
  assert.equal(parts[0].index, 1);
  assert.equal(parts[4].index, 5);
  const rejoinedWords = parts.map((p) => p.text).join(" ").split(/\s+/).length;
  assert.equal(rejoinedWords, analysis.wordCount);
});

test("BulkProjectsActionSchema validates publish visibility, cancel, and delete", () => {
  const pub = BulkProjectsActionSchema.parse({
    action: "publish",
    projectIds: ["e63bca5c-f52c-482d-b825-b43fcf4b6f5c"],
    privacyStatus: "public",
    scheduledFor: "2026-12-20T15:00:00.000Z",
  });
  assert.equal(pub.privacyStatus, "public");
  const cancel = BulkProjectsActionSchema.parse({
    action: "cancel",
    projectIds: ["e63bca5c-f52c-482d-b825-b43fcf4b6f5c"],
  });
  assert.equal(cancel.action, "cancel");
  assert.throws(() =>
    BulkProjectsActionSchema.parse({ action: "publish", projectIds: ["not-a-uuid"] }),
  );
});

test("ScenesStageOutputSchema supports 6 SVG motion styles, infographic data, and walking/running/jumping poses", () => {
  const parsed = ScenesStageOutputSchema.parse({
    templateId: "animated_story",
    dominantStyle: "isometric",
    musicMood: "tech",
    scenes: [
      {
        id: "s1",
        beatId: "b1",
        startSec: 0,
        endSec: 4,
        visualType: "ai_image",
        searchQuery: "smart city",
        imagePrompt: "Isometric city network scene",
        animation: {
          visualStyle: "infographics",
          svgMotif: "city_network",
          shotType: "medium_shot",
          mood: "tech",
          accentColor: "#38BDF8",
          cameraMove: "punch_in",
          sfxCue: "ding",
          visualFx: "light_burst",
          infographicTitle: "Crecimiento 2026",
          infographicData: [
            { label: "Q1", value: 42, unit: "%" },
            { label: "Q2", value: 87, unit: "%" },
          ],
          whiteboardCaption: "Paso 1: Conectar",
          actors: [
            {
              id: "hero",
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

  assert.equal(parsed.dominantStyle, "isometric");
  assert.equal(parsed.scenes[0].animation?.visualStyle, "infographics");
  assert.equal(parsed.scenes[0].animation?.svgMotif, "city_network");
  assert.equal(parsed.scenes[0].animation?.infographicData.length, 2);
  assert.equal(parsed.scenes[0].animation?.actors[0].pose, "running");

  const legacy = ScenesStageOutputSchema.parse({
    templateId: "animated_story",
    musicMood: "dramatic",
    scenes: [
      {
        id: "s-legacy",
        beatId: "b1",
        startSec: 0,
        endSec: 4,
        visualType: "ai_image",
        searchQuery: "city",
        imagePrompt: "Legacy scene",
      },
    ],
  });
  assert.equal(legacy.dominantStyle, "flat_vector");

  const llmCoerced = ScenesStageOutputSchema.parse({
    templateId: "animated_story",
    musicMood: "dramatic",
    scenes: [
      {
        id: 1,
        beatId: 1,
        startSec: 0,
        endSec: 4,
        visualType: "vector_characters",
        searchQuery: "ancient temple",
        imagePrompt: "Ancient stone temple",
        transition: "slide_left",
        animation: {
          actors: [{ archetype: "knight", pose: "walking" }],
        },
      },
    ],
  });
  assert.equal(llmCoerced.scenes[0].id, "1");
  assert.equal(llmCoerced.scenes[0].beatId, "1");
  assert.equal(llmCoerced.scenes[0].visualType, "ai_image");
  assert.equal(llmCoerced.scenes[0].transition, "slide");
  assert.equal(llmCoerced.scenes[0].animation?.actors[0].id, "actor");
});

test("sanitizeSourceTextForPrompt strips command prefixes/bullets and distinguishes verbatim intent", () => {
  const dirty = "genera video de este tema : Jesús tenía que cumplir una doble tarea: Tenía que vivir.";
  const cleaned = sanitizeSourceTextForPrompt(dirty);
  assert.equal(cleaned.startsWith("Jesús tenía que cumplir"), true);
  assert.equal(cleaned.includes(""), false);
  assert.equal(detectExplicitVerbatimIntent(dirty), false);
  assert.equal(detectExplicitVerbatimIntent("Usa este guion exacto: Hola mundo"), true);
});

test("ResearchStageOutputSchema coerces string sources into { title, url? }", () => {
  const parsed = ResearchStageOutputSchema.parse({
    niche: "Historia",
    angle: "Contexto",
    trendingHooks: ["Hook 1"],
    keyFacts: ["Hecho 1"],
    recommendedTemplate: "animated_story",
    sources: ["Archivo histórico", "https://example.com/art"],
  });
  assert.deepEqual(parsed.sources, [
    { title: "Archivo histórico" },
    { title: "https://example.com/art", url: "https://example.com/art" },
  ]);
});

test("ScenesStageOutputSchema and ProjectConfigSchema support animated_v2 emotions, weather, beats, and motionGraphics", () => {
  const cfg = ProjectConfigSchema.parse({});
  assert.equal(cfg.animationLevel, "animated_v2");

  const plan = ScenesStageOutputSchema.parse({
    templateId: "animated_story",
    dominantStyle: "vector_characters",
    musicMood: "energy",
    scenes: [
      {
        id: "v2-s1",
        beatId: "hook",
        startSec: 0,
        endSec: 4,
        visualType: "ai_image",
        searchQuery: "earth rotation stops",
        imagePrompt: "Alex looks up in fear as the planet rotation slows down.",
        transition: "fade",
        animation: {
          visualStyle: "vector_characters",
          atmosphere: "space_cosmos",
          emotion: "fear",
          weather: "sparks",
          windIntensity: 0.9,
          quakeIntensity: 0.8,
          timeMood: 0.75,
          actors: [
            {
              id: "alex-1",
              archetype: "alex",
              pose: "looking_up",
              emotion: "surprised",
              xPercent: 45,
              yPercent: 70,
              scale: 1,
            },
          ],
          actionBeats: [
            { atRatio: 0.5, pose: "running", emotion: "determined", quake: 0.9 },
          ],
          motionGraphic: {
            kind: "planet_rotation",
            title: "1,670 km/h",
            items: [{ label: "Ecuador", value: 1670, unit: "km/h" }],
          },
        },
      },
    ],
  });

  assert.equal(plan.scenes[0]!.animation?.emotion, "fear");
  assert.equal(plan.scenes[0]!.animation?.actionBeats?.[0]?.pose, "running");
  assert.equal(plan.scenes[0]!.animation?.motionGraphic?.kind, "planet_rotation");
});

test("buildSpokenSentenceWindows segments real words into contiguous spoken scenes", () => {
  const words = [
    { word: "La", startMs: 100, endMs: 260 },
    { word: "Tierra", startMs: 280, endMs: 700 },
    { word: "gira", startMs: 720, endMs: 1100 },
    { word: "rápido.", startMs: 1120, endMs: 1800 },
    { word: "Luego", startMs: 2400, endMs: 2800 },
    { word: "llegó", startMs: 2820, endMs: 3200 },
    { word: "el", startMs: 3220, endMs: 3380 },
    { word: "silencio!", startMs: 3400, endMs: 4100 },
    { word: "Nadie", startMs: 4700, endMs: 5100 },
    { word: "supo", startMs: 5120, endMs: 5450 },
    { word: "por", startMs: 5470, endMs: 5700 },
    { word: "qué.", startMs: 5720, endMs: 6200 },
  ];

  const windows = buildSpokenSentenceWindows(words, 3, 6.8);
  assert.equal(windows.length, 3);
  assert.equal(windows[0]!.startSec, 0);
  assert.equal(windows[0]!.endSec, 2.1); // midpoint between 1800ms and 2400ms
  assert.equal(windows[1]!.startSec, windows[0]!.endSec);
  assert.equal(windows[2]!.startSec, windows[1]!.endSec);
  assert.equal(windows[2]!.endSec, 6.8);
  assert.equal(windows[0]!.spokenText, "La Tierra gira rápido.");
  assert.equal(windows[1]!.spokenText, "Luego llegó el silencio!");
  assert.equal(windows[2]!.spokenText, "Nadie supo por qué.");

  // Merging down to 2 scenes preserves every spoken word
  const merged = buildSpokenSentenceWindows(words, 2, 6.8);
  assert.equal(merged.length, 2);
  assert.equal(
    merged.map((w) => w.spokenText).join(" "),
    "La Tierra gira rápido. Luego llegó el silencio! Nadie supo por qué.",
  );

  // Splitting 1 long sentence without punctuation into 2 scenes
  const singleLong = Array.from({ length: 12 }, (_, idx) => ({
    word: `palabra${idx + 1}`,
    startMs: idx * 350,
    endMs: idx * 350 + 300,
  }));
  const split = buildSpokenSentenceWindows(singleLong, 2, 4.5);
  assert.equal(split.length, 2);
  assert.equal(split[0]!.words.length + split[1]!.words.length, 12);
});

test("resolvePhraseTriggerFrame aligns spoken keywords with accents and numbers to exact local frame", () => {
  const words = [
    { word: "A", startMs: 2450, endMs: 2600 },
    { word: "casi", startMs: 2620, endMs: 2950 },
    { word: "¡1,670", startMs: 3600, endMs: 3920 },
    { word: "kilómetros", startMs: 3950, endMs: 4450 },
    { word: "por", startMs: 4470, endMs: 4650 },
    { word: "hora!", startMs: 4670, endMs: 5100 },
  ];

  assert.equal(
    resolvePhraseTriggerFrame({
      words,
      sceneStartMs: 2400,
      sceneEndMs: 5400,
      triggerPhrase: "1670 km",
      fps: 30,
      defaultDelayFrames: 6,
    }),
    36,
  );

  assert.equal(
    resolvePhraseTriggerFrame({
      words,
      sceneStartMs: 2400,
      sceneEndMs: 5400,
      triggerPhrase: "kilometros",
      fps: 30,
      defaultDelayFrames: 6,
    }),
    47,
  );

  assert.equal(
    resolvePhraseTriggerFrame({
      words,
      sceneStartMs: 2400,
      sceneEndMs: 5400,
      triggerPhrase: "no existe",
      fps: 30,
      defaultDelayFrames: 6,
    }),
    6,
  );
});

test("ScenePlanItemSchema preserves spokenText and triggerPhrase", () => {
  const parsed = ScenesStageOutputSchema.parse({
    templateId: "animated_story",
    musicMood: "dramatic",
    scenes: [
      {
        id: "s1",
        beatId: "b1",
        startSec: 0,
        endSec: 3.4,
        spokenText: "El planeta gira a 1,670 kilómetros por hora.",
        visualType: "ai_image",
        searchQuery: "earth rotation speed",
        imagePrompt: "Earth spinning cleanly",
        animation: {
          visualStyle: "flat_vector",
          calloutBadge: "1,670 km/h",
          triggerPhrase: "1670 kilometros",
        },
      },
    ],
  });

  assert.equal(parsed.scenes[0]!.spokenText, "El planeta gira a 1,670 kilómetros por hora.");
  assert.equal(parsed.scenes[0]!.animation?.triggerPhrase, "1670 kilometros");
});

test("validateSemanticScenePlan resolves region collisions, syncs multi-archetype actors, and recovers triggerPhrase", () => {
  const plan = ScenesStageOutputSchema.parse({
    templateId: "animated_story",
    dominantStyle: "flat_vector",
    musicMood: "tech",
    scenes: [
      {
        id: "sc-tesla-1",
        beatId: "b1",
        startSec: 0,
        endSec: 4,
        spokenText: "Nikola Tesla descubrió la corriente alterna en pocos segundos.",
        visualType: "ai_image",
        searchQuery: "Nikola Tesla laboratory",
        imagePrompt: "Scientist next to AC formula",
        animation: {
          narrativeIntent: "Presentar el hallazgo clave",
          entities: [
            {
              id: "hero",
              kind: "character",
              label: "Nikola Tesla",
              role: "hero",
              region: "center",
              archetype: "scientist",
              pose: "pointing",
              emotion: "curious",
            },
            {
              id: "eq",
              kind: "graphic",
              label: "Fórmula AC",
              role: "graphic",
              region: "center",
            },
          ],
          actors: [],
          motionGraphic: {
            kind: "formula_card",
            title: "Corriente Alterna",
            formula: "V = V0 sin(ωt)",
            items: [],
          },
          triggerPhrase: "palabra_inexistente",
        },
      },
    ],
  });

  const { plan: fixed, adjustments } = validateSemanticScenePlan(plan);
  const anim = fixed.scenes[0]!.animation!;
  assert.ok(adjustments >= 2);
  assert.equal(anim.hookImpact, true);
  assert.equal(anim.entities?.find((e) => e.id === "hero")?.region, "left");
  assert.equal(anim.entities?.find((e) => e.id === "eq")?.region, "upper_right");
  assert.equal(anim.actors[0]?.archetype, "scientist");
  assert.equal(anim.actors[0]?.xPercent, regionToXPercent("left"));
  assert.ok(anim.triggerPhrase && anim.triggerPhrase !== "palabra_inexistente");
});

test("validateSemanticScenePlan never defaults characters to Alex, spreads multi-prop svgProps, and normalizes cameraBeats", () => {
  const plan = ScenesStageOutputSchema.parse({
    templateId: "animated_story",
    dominantStyle: "flat_vector",
    musicMood: "dramatic",
    scenes: [
      {
        id: "sc-multi-1",
        beatId: "b1",
        startSec: 0,
        endSec: 5,
        spokenText: "La bobina envía energía hacia el satélite en órbita.",
        visualType: "ai_image",
        searchQuery: "coil satellite transfer",
        imagePrompt: "Coil beams energy to satellite",
        animation: {
          entities: [
            { id: "c-no-name", kind: "character", label: "Operador", role: "supporting", region: "left" },
          ],
          propInteraction: "transfer_beam",
          svgProps: [
            { id: "p1", label: "Bobina", region: "center", motion: "pulse" },
            { id: "p2", label: "Satélite", region: "center", motion: "float" },
          ],
          cameraBeats: [
            { startRatio: 0, endRatio: 0.45, move: "pan_left", targetRegion: "left", strength: 0.8 },
            { startRatio: 0.5, endRatio: 0.52, move: "dolly_forward", targetRegion: "upper_right", strength: 0.9 },
          ],
        },
      },
    ],
  });

  const { plan: fixed } = validateSemanticScenePlan(plan);
  const anim = fixed.scenes[0]!.animation!;
  assert.notEqual(anim.actors[0]?.archetype, "alex");
  assert.equal(anim.actors[0]?.archetype, "narrator");
  assert.equal(anim.svgProps?.length, 2);
  assert.notEqual(anim.svgProps![0]!.xPercent, anim.svgProps![1]!.xPercent);
  assert.ok((anim.cameraBeats![1]!.endRatio ?? 0) >= 0.65);

  const studioPlan = ScenesStageOutputSchema.parse({
    templateId: "animated_story",
    dominantStyle: "flat_vector",
    musicMood: "tech",
    scenes: [
      {
        id: "sc-clean-1",
        beatId: "b1",
        startSec: 0,
        endSec: 4,
        spokenText: "Diseño limpio de laboratorio.",
        visualType: "ai_image",
        searchQuery: "clean studio",
        imagePrompt: "Studio clean stage",
        animation: { atmosphere: "studio_minimal", weather: "clear" },
      },
      {
        id: "sc-clean-2",
        beatId: "b2",
        startSec: 4,
        endSec: 8,
        spokenText: "Red tecnológica.",
        visualType: "ai_image",
        searchQuery: "cyber grid",
        imagePrompt: "Cyber perspective grid",
        animation: { atmosphere: "cyber_grid", weather: "clear" },
      },
    ],
  });
  assert.equal(studioPlan.scenes[0]!.animation?.atmosphere, "studio_minimal");
  assert.equal(studioPlan.scenes[1]!.animation?.atmosphere, "cyber_grid");

  const detailPlan = ScenesStageOutputSchema.parse({
    templateId: "animated_story",
    dominantStyle: "flat_vector",
    musicMood: "mystery",
    visualBible: {
      artStyle: "detailed editorial 2D",
      palette: ["#0f172a", "#38bdf8", "#facc15"],
      characters: [{ name: "Maestro", appearance: "coat and glasses" }],
      settings: [
        {
          name: "Taller",
          architecture: "Arched brick walls, bookshelves, wooden desk",
          lighting: "Warm desk lamp and cool moonlight",
        },
      ],
    },
    scenes: [
      {
        id: "sc-cue-1",
        beatId: "b1",
        startSec: 0,
        endSec: 4.5,
        spokenText: "Sobre la mesa descansaba un reloj y brilló una llave dorada.",
        visualType: "ai_image",
        searchQuery: "workshop watch golden key",
        imagePrompt: "Workshop table with watch and golden key",
        animation: {
          svgCueReveals: [
            { cueId: "cue-1", phrase: "llave dorada", defaultRatio: 0.55 },
          ],
          svgMarkup: `<svg viewBox="0 0 1080 1920"><g id="base"><circle cx="540" cy="960" r="120"/></g><g id="cue-1"><rect x="640" y="880" width="90" height="40"/></g></svg>`,
        },
      },
    ],
  });
  assert.equal(detailPlan.visualBible?.settings[0]?.name, "Taller");
  assert.equal(detailPlan.scenes[0]!.animation?.svgCueReveals?.[0]?.cueId, "cue-1");
  const scoped = sanitizeVectorSvg(detailPlan.scenes[0]!.animation!.svgMarkup!, {
    defaultViewBox: "0 0 1080 1920",
    idPrefix: "sc_cue_1-sub",
  });
  assert.ok(scoped?.includes('id="sc_cue_1-sub-cue-1"'));
});

test("local-media URI helpers enforce strict path confinement and support 30-minute custom_media configs", () => {
  const uri = buildLocalAssetUri("user-1/clip-01.mp4");
  assert.equal(uri, "local-asset://user-1/clip-01.mp4");
  assert.equal(parseLocalAssetUri(uri), "user-1/clip-01.mp4");
  assert.equal(parseLocalAssetUri("local-asset://../secret.txt"), null);
  assert.equal(resolveLocalAssetFsPath("local-asset://user-1/../../etc/passwd", "C:\\tmp\\lm"), null);
  assert.ok(toBrowserLocalMediaUrl(uri)?.includes("/api/local-media/stream?uri="));

  const longCfg = ProjectConfigSchema.parse({
    productionMode: "custom_media",
    aspectRatio: "16:9",
    targetDurationSec: 1800,
    audioSourceMode: "original_video_audio",
    subtitlesEnabled: true,
    uploadedMedia: [
      {
        id: "m1",
        name: "tutorial.mp4",
        kind: "video",
        localUri: uri,
        durationSec: 1200,
      },
    ],
    brandLogo: {
      localUri: "local-asset://user-1/logo.png",
      position: "bottom_right",
    },
  });
  assert.equal(longCfg.productionMode, "custom_media");
  assert.equal(longCfg.targetDurationSec, 1800);
  assert.equal(longCfg.brandLogo?.position, "bottom_right");

  const longPref = StudioPreferencesSchema.parse({ targetDurationSec: 1800 });
  assert.equal(longPref.targetDurationSec, 1800);
});

test("Stickman Mentality theme and blocks compile with articulated joints and readcheck clean zones", async () => {
  const {
    HyperframesThemeIdSchema,
    HyperframesBlockTypeSchema,
    renderHyperframesHtmlDocument,
  } = await import("../index.js");

  assert.equal(HyperframesThemeIdSchema.parse("stickman_mentality"), "stickman_mentality");
  assert.equal(HyperframesBlockTypeSchema.parse("stacked_split"), "stacked_split");
  assert.equal(HyperframesBlockTypeSchema.parse("versus_split"), "versus_split");
  assert.equal(HyperframesBlockTypeSchema.parse("iceberg_roots"), "iceberg_roots");
  assert.equal(HyperframesBlockTypeSchema.parse("cliff_climb"), "cliff_climb");
  assert.equal(HyperframesBlockTypeSchema.parse("spotlight_desk"), "spotlight_desk");

  const doc = renderHyperframesHtmlDocument({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "Iniciador vs Terminador",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 240,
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
          id: "sm-1",
          startFrame: 0,
          endFrame: 60,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Mientras el sobrepensador pospone la alarma, el ejecutor avanza",
        },
        {
          id: "sm-2",
          startFrame: 60,
          endFrame: 120,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Nada pasa hasta que las raíces crecen bajo tierra",
        },
        {
          id: "sm-3",
          startFrame: 120,
          endFrame: 180,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Escalar hacia la cima mientras la multitud observa",
        },
        {
          id: "sm-4",
          startFrame: 180,
          endFrame: 240,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Trabajar bajo la lámpara del escritorio",
        },
      ],
    },
  });

  assert.ok(doc.html.includes('data-hf-theme="stickman_mentality"'));
  assert.ok(doc.html.includes('data-joint="arm_l"'));
  assert.ok(doc.html.includes('data-joint="roots"'));
  assert.ok(doc.html.includes("stick-limb-grad"));
  assert.ok(doc.html.includes("hf-wave-draw"));
  assert.ok(doc.html.includes("hf-stick-bubble"));
  assert.ok(doc.html.includes("hf-tick-step"));
  assert.ok(doc.html.includes("cyan-roots"));
  assert.ok(doc.html.includes("hf-stick-canvas"));

  const financeDoc = renderHyperframesHtmlDocument({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "Finanzas Personales",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 90,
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
          id: "fin-1",
          startFrame: 0,
          endFrame: 90,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "El gasto impulsivo destruye tu ahorro futuro",
        },
      ],
      hyperframesPlan: [
        {
          sceneId: "fin-1",
          blockType: "stacked_split",
          headline: "Gasto vs Ahorro",
          leftLabel: "GASTO IMPULSIVO",
          rightLabel: "ESTRATEGIA",
          environment: "finance",
          metricLabel: "RIESGO",
          topBubble: "SOLO UN GUSTO",
          accentColor: "#22D3EE",
          metrics: [],
          bullets: [],
        },
      ],
    },
  });
  assert.ok(financeDoc.html.includes("GASTO IMPULSIVO"));
  assert.ok(financeDoc.html.includes("RIESGO"));
  assert.ok(financeDoc.html.includes("SOLO UN GUSTO"));
  assert.ok(!financeDoc.html.includes("POSPONER"));
});

test("Stickman Phase 1-2: 2-bone IK hits target coordinates accurately and all 9 Stickman metaphors compile valid JS/GSAP choreography", async () => {
  const {
    StickmanPoseSchema,
    HyperframesBlockTypeSchema,
    renderHyperframesHtmlDocument,
    solveTwoBoneIK,
  } = await import("../index.js");

  // 1. Verify 2-bone IK forward kinematics reaches target within 0.5px
  const L1 = 24;
  const L2 = 22;
  for (const [tx, ty] of [
    [22, 18],
    [-16, 26],
    [0, 44],
    [30, -10],
  ] as const) {
    const ik = solveTwoBoneIK({ targetX: tx, targetY: ty, len1: L1, len2: L2, bendDir: 1 });
    const a1 = (ik.upperDeg * Math.PI) / 180;
    const a2 = ((ik.upperDeg + ik.lowerDeg) * Math.PI) / 180;
    const endX = -L1 * Math.sin(a1) - L2 * Math.sin(a2);
    const endY = L1 * Math.cos(a1) + L2 * Math.cos(a2);
    assert.ok(Math.hypot(endX - tx, endY - ty) < 0.5, `IK miss for (${tx},${ty}): (${endX},${endY})`);
  }

  // 2. Verify new poses & 4 new metaphors parse cleanly
  for (const p of ["thinking", "celebrating", "exhausted", "walking", "pushing_domino", "balancing"]) {
    assert.equal(StickmanPoseSchema.parse(p), p);
  }
  for (const b of ["domino_chain", "crowd_breakout", "scale_balance", "tunnel_focus"]) {
    assert.equal(HyperframesBlockTypeSchema.parse(b), b);
  }

  // 3. Verify compiled HTML contains articulated forearms/shins/face, camera rig, pivotSec from WORDS, and syntactically valid JS
  const doc = renderHyperframesHtmlDocument({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "Efecto Compuesto",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 360,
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
      words: [
        { word: "Empuja", startMs: 200, endMs: 650 },
        { word: "una", startMs: 660, endMs: 900 },
        { word: "ficha", startMs: 920, endMs: 1400 },
        { word: "hoy.", startMs: 1420, endMs: 1900 },
      ],
      scenes: [
        {
          id: "m-1",
          startFrame: 0,
          endFrame: 90,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Empuja una ficha hoy.",
        },
        {
          id: "m-2",
          startFrame: 90,
          endFrame: 180,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Sal de la multitud gris.",
        },
        {
          id: "m-3",
          startFrame: 180,
          endFrame: 270,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Balanza entre placer y recompensa.",
        },
        {
          id: "m-4",
          startFrame: 270,
          endFrame: 360,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#050608", "#111216"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Túnel de enfoque total.",
        },
      ],
      hyperframesPlan: [
        {
          sceneId: "m-1",
          blockType: "domino_chain",
          headline: "Efecto Dominó",
          leftPose: "pushing_domino",
          endLeftPose: "celebrating",
          pivotPhrase: "ficha hoy",
          leftMood: "focused",
          rightMood: "triumph",
          cameraFraming: "punch_in",
          actionIntensity: 1.25,
          accentColor: "#22D3EE",
          metrics: [],
          bullets: ["DÍA 1", "DÍA 7", "DÍA 30"],
        },
        {
          sceneId: "m-2",
          blockType: "crowd_breakout",
          headline: "Rompe la fila",
          leftLabel: "MULTITUD",
          rightLabel: "TÚ",
          cameraFraming: "wide",
          accentColor: "#22D3EE",
          metrics: [],
          bullets: [],
        },
        {
          sceneId: "m-3",
          blockType: "scale_balance",
          headline: "Placer vs Valor",
          leftLabel: "DOPAMINA",
          rightLabel: "FUTURO",
          cameraFraming: "medium",
          accentColor: "#FACC15",
          metrics: [],
          bullets: [],
        },
        {
          sceneId: "m-4",
          blockType: "tunnel_focus",
          headline: "Foco Total",
          cameraFraming: "tracking",
          accentColor: "#22D3EE",
          metrics: [],
          bullets: ["NOTIFICACIONES", "DUDAS", "EXCUSAS"],
        },
      ],
    },
  });

  assert.ok(doc.html.includes('data-stick-actor="true"'));
  assert.ok(doc.html.includes('data-joint="forearm_l"'));
  assert.ok(doc.html.includes('data-joint="shin_l"'));
  assert.ok(doc.html.includes('data-joint="face"'));
  assert.ok(doc.html.includes('data-hf-camera="true"'));
  assert.ok(doc.html.includes("hf-domino-piece"));
  assert.ok(doc.html.includes("hf-scale-beam"));
  assert.ok(doc.html.includes("hf-tunnel-ring"));
  assert.match(doc.html, /"pivotSec":0\.9\d*/);

  // Validate compiled inline <script> parses cleanly as valid JS
  const scriptMatches = Array.from(doc.html.matchAll(/<script>([\s\S]*?)<\/script>/g));
  assert.ok(scriptMatches.length >= 1);
  const inlineJs = scriptMatches[scriptMatches.length - 1]![1]!;
  assert.doesNotThrow(() => new Function(inlineJs));

  // Verify sanitizeVectorSvg stripUiTextNoise removes embedded Subscribe UI text while keeping art
  const noisySvg = `<svg viewBox="0 0 1080 1920"><circle cx="540" cy="700" r="120" fill="#facc15"/><text x="540" y="1700">¡Suscríbete!</text></svg>`;
  const cleanedArt = sanitizeVectorSvg(noisySvg, { stripUiTextNoise: true });
  assert.ok(cleanedArt && cleanedArt.includes("<circle"));
  assert.ok(!cleanedArt.includes("Suscríbete"));
});

test("renderHyperframesHtmlDocument compiles 100 Stickman Mentality scenes and 60 Cosmos/Blueprint scenes cleanly", async () => {
  const { renderHyperframesHtmlDocument } = await import("../index.js");

  const stickBlocks = [
    "stacked_split",
    "versus_split",
    "iceberg_roots",
    "cliff_climb",
    "domino_chain",
    "crowd_breakout",
    "scale_balance",
    "tunnel_focus",
    "spotlight_desk",
  ] as const;

  const stickScenes = Array.from({ length: 100 }, (_, i) => ({
    id: `stick-100-${i + 1}`,
    startFrame: i * 90,
    endFrame: (i + 1) * 90,
    assetType: "gradient" as const,
    assetUrl: "",
    fallbackColors: ["#050608", "#111216"] as [string, string],
    transition: "fade" as const,
    pixelEffect: false,
    spokenText: `Escena ${i + 1} de disciplina diaria`,
  }));

  const stickPlan = stickScenes.map((sc, i) => ({
    sceneId: sc.id,
    blockType: stickBlocks[i % stickBlocks.length]!,
    headline: `Bloque ${i + 1}`,
    leftPose: "sitting_anxious" as const,
    endLeftPose: "celebrating" as const,
    rightPose: "lifting" as const,
    leftMood: "focused" as const,
    rightMood: "triumph" as const,
    cameraFraming: i % 2 === 0 ? ("punch_in" as const) : ("tracking" as const),
    actionIntensity: 1.15,
    accentColor: "#22D3EE",
    metrics: [],
    bullets: ["PASO A", "PASO B"],
  }));

  const stickDoc = renderHyperframesHtmlDocument({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "100 Escenas Stickman",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 9000,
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
      scenes: stickScenes,
      hyperframesPlan: stickPlan,
    },
  });

  const sceneMatches = stickDoc.html.match(/<section[^>]*\bclass="hf-scene"/g) ?? [];
  assert.equal(sceneMatches.length, 100);
  const stickScripts = Array.from(stickDoc.html.matchAll(/<script>([\s\S]*?)<\/script>/g));
  assert.ok(stickScripts.length >= 1);
  assert.doesNotThrow(() => new Function(stickScripts[stickScripts.length - 1]![1]!));

  const cosmosDoc = renderHyperframesHtmlDocument({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: HyperframesThemeIdSchema.parse("cosmos_vector"),
      title: "60 Escenas Cosmos",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 5400,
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
      scenes: stickScenes.slice(0, 60).map((sc, i) => ({
        ...sc,
        id: `cosmos-${i + 1}`,
      })),
    },
  });
  const cosmosMatches = cosmosDoc.html.match(/<section[^>]*\bclass="hf-scene"/g) ?? [];
  assert.equal(cosmosMatches.length, 60);
});

test("Stickman narrative rendering avoids Mentality watermark, stray watering_can/monitor props, duplicate headers, and edge clipping", async () => {
  const { renderHyperframesHtmlDocument } = await import("../index.js");

  const doc = renderHyperframesHtmlDocument({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "Historia de David",
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 540,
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
        { id: "n-1", startFrame: 0, endFrame: 90, assetType: "gradient", assetUrl: "", fallbackColors: ["#050608", "#111216"], transition: "fade", pixelEffect: false, spokenText: "El segundo rey caminaba en silencio" },
        { id: "n-2", startFrame: 90, endFrame: 180, assetType: "gradient", assetUrl: "", fallbackColors: ["#050608", "#111216"], transition: "fade", pixelEffect: false, spokenText: "El plan oculto creció rápido" },
        { id: "n-3", startFrame: 180, endFrame: 270, assetType: "gradient", assetUrl: "", fallbackColors: ["#050608", "#111216"], transition: "fade", pixelEffect: false, spokenText: "El frente de batalla exigía lealtad" },
        { id: "n-4", startFrame: 270, endFrame: 360, assetType: "gradient", assetUrl: "", fallbackColors: ["#050608", "#111216"], transition: "fade", pixelEffect: false, spokenText: "El ruido nubló su enfoque" },
        { id: "n-5", startFrame: 360, endFrame: 450, assetType: "gradient", assetUrl: "", fallbackColors: ["#050608", "#111216"], transition: "fade", pixelEffect: false, spokenText: "La caída mostró la verdad" },
        { id: "n-6", startFrame: 450, endFrame: 540, assetType: "gradient", assetUrl: "", fallbackColors: ["#050608", "#111216"], transition: "fade", pixelEffect: false, spokenText: "Las raíces del carácter permanecen" },
      ],
      hyperframesPlan: [
        { sceneId: "n-1", blockType: "spotlight_desk", kicker: "ACTO 1", headline: "El segundo rey", leftPose: "standing_focus", accentColor: "#22D3EE", metrics: [], bullets: [] },
        { sceneId: "n-2", blockType: "domino_chain", kicker: "EL PLAN", headline: "EL PLAN", leftPose: "pushing_domino", accentColor: "#22D3EE", metrics: [], bullets: ["DECISIÓN", "SECRETO", "RIESGO", "CAÍDA"] },
        { sceneId: "n-3", blockType: "crowd_breakout", headline: "Lealtad en el frente", rightPose: "standing_focus", endRightPose: "walking", accentColor: "#22D3EE", metrics: [], bullets: [] },
        { sceneId: "n-4", blockType: "tunnel_focus", headline: "Ceguera moral", bullets: ["DESEO", "ORGULLO", "CULPA", "MIEDO"], accentColor: "#22D3EE", metrics: [] },
        { sceneId: "n-5", blockType: "cliff_climb", headline: "Consecuencia final", bullets: ["HONOR PERDIDO", "JUICIO", "VERDAD", "LECCIÓN"], accentColor: "#22D3EE", metrics: [] },
        { sceneId: "n-6", blockType: "iceberg_roots", headline: "Raíces ocultas", leftPose: "standing_focus", accentColor: "#22D3EE", metrics: [], bullets: [] },
      ],
    },
  });

  // Never render hardcoded "Mentality." watermark or productivity defaults when omitted
  assert.ok(!doc.html.includes("Mentality."));
  assert.ok(!doc.html.includes("SOBREPENSADOR"));
  assert.ok(!doc.html.includes("EJECUTOR"));
  // standing_focus in non-iceberg scenes must never carry a watering_can; only iceberg_roots uses it
  const standingSection = doc.html.slice(doc.html.indexOf('data-scene-id="n-1"'), doc.html.indexOf('data-scene-id="n-2"'));
  assert.ok(!standingSection.includes('data-prop-kind="watering_can"'));
  assert.ok(!standingSection.includes('data-prop-kind="monitor"'));
  const icebergSection = doc.html.slice(doc.html.indexOf('data-scene-id="n-6"'));
  assert.ok(icebergSection.includes('data-prop-kind="watering_can"'));
  // Duplicate kicker === headline ("EL PLAN" above "EL PLAN") must be deduplicated
  const dominoSection = doc.html.slice(doc.html.indexOf('data-scene-id="n-2"'), doc.html.indexOf('data-scene-id="n-3"'));
  const elPlanCount = dominoSection.match(/EL PLAN/g)?.length ?? 0;
  assert.equal(elPlanCount, 1);
  // tunnel_focus runtime distributes rows by Math.floor(di / 2) rather than clamping rows 2 & 3 onto row 0/1
  assert.ok(doc.html.includes("Math.floor(di / 2)"));
  // Overlap crossfade keeps outgoing scene solid until incoming fade finishes (no black flash gap)
  assert.ok(doc.html.includes("var hideAt = Math.min(DURATION, st + dur + nextFade);"));
  // stripLayerBackdrop removes opaque full-canvas rects inside Layer 2/3 while keeping smaller vector shapes
  const layered = `<svg viewBox="0 0 1080 1920"><rect width="1080" height="1920" fill="#0f172a"/><circle cx="540" cy="700" r="90" fill="#facc15"/></svg>`;
  const stripped = sanitizeVectorSvg(layered, {
    defaultViewBox: "0 0 1080 1920",
    stripLayerBackdrop: true,
  });
  assert.ok(stripped && !stripped.includes('width="1080"') && stripped.includes("circle"));
});

test("legacy templateId, hyperframesTheme and visualPreset normalize to unified Stickman Studio", () => {
  assert.equal(TemplateIdSchema.parse("animated_story"), "hyperframes_motion");
  assert.equal(TemplateIdSchema.parse("gameplay_pixelated"), "hyperframes_motion");
  assert.equal(HyperframesThemeIdSchema.parse("editorial_glass"), "stickman_mentality");
  const cfg = ProjectConfigSchema.parse({ hyperframesTheme: "paper_halftone" });
  assert.equal(cfg.hyperframesTheme, "stickman_mentality");
  assert.equal(cfg.subtitleStyle.position, "bottom");
  const studio = StudioPreferencesSchema.parse({
    visualPreset: "2d_flat",
    hyperframesTheme: "blueprint_tech",
  });
  assert.equal(studio.hyperframesTheme, "stickman_mentality");
});

test("resolveStickmanStageDimensions adapts viewBox and groundY per aspect ratio", () => {
  assert.deepEqual(resolveStickmanStageDimensions("9:16"), {
    width: 900,
    height: 1100,
    viewBox: "0 0 900 1100",
    groundY: 840,
  });
  assert.deepEqual(resolveStickmanStageDimensions("1:1"), {
    width: 1000,
    height: 1000,
    viewBox: "0 0 1000 1000",
    groundY: 770,
  });
  assert.deepEqual(resolveStickmanStageDimensions("16:9"), {
    width: 1600,
    height: 900,
    viewBox: "0 0 1600 900",
    groundY: 710,
  });
});

test("Stickman v2 cast bible, outfits, poses and actor placements validate cleanly", () => {
  const bible = VisualBibleSchema.parse({
    artStyle: "Stickman Studio",
    palette: ["#07080d", "#facc15", "#f8fafc"],
    cast: [
      {
        castId: "adam",
        name: "Adán",
        bodyColor: "#f8fafc",
        accentColor: "#facc15",
        accessories: ["crown", "royal_robe"],
        scale: 1.05,
        defaultMood: "awe",
      },
    ],
  });
  assert.equal(bible.cast?.length, 1);

  const spec = HyperframesSceneSpecSchema.parse({
    sceneId: "scene_1",
    blockType: "svg_stage_beat",
    headline: "El trono vacío",
    paletteMood: "gold_glory",
    omitLabels: true,
    actors: [
      {
        castId: "adam",
        x: 450,
        y: 840,
        startPose: "enthroned",
        endPose: "kneeling",
        pivotPhrase: "al caer",
        startMood: "awe",
        endMood: "sorrow",
      },
    ],
  });
  assert.equal(spec.actors?.[0]?.startPose, "enthroned");
});

test("renderStickmanActorV2Svg renders continuous exterior silhouette with full face and outfits", () => {
  const svg = renderStickmanActorV2Svg({
    x: 450,
    y: 840,
    pose: "enthroned",
    endPose: "kneeling",
    mood: "awe",
    endMood: "sorrow",
    accessories: ["crown", "royal_robe"],
    bodyColor: "#f8fafc",
    accentColor: "#facc15",
    lookDir: 1,
  });

  assert.ok(svg.includes('data-layer="outline"'));
  assert.ok(svg.includes('data-layer="fill"'));
  const fillSlice = svg.split('data-layer="fill"')[1] ?? "";
  const limbCaps = fillSlice.match(/<(?:rect|circle)[^>]*data-limb-cap="[^"]+"[^>]*>/g) ?? [];
  assert.ok(limbCaps.length >= 9);
  for (const cap of limbCaps) {
    assert.ok(!cap.includes("stroke="), `Limb capsule must not carry internal stroke: ${cap}`);
  }

  assert.ok(svg.includes('data-face="eye_l"'));
  assert.ok(svg.includes('data-face="brow_l"'));
  assert.ok(svg.includes('data-face="nose"'));
  assert.ok(svg.includes('data-face="mouth"'));

  assert.ok(svg.includes('data-accessory="crown"'));
  assert.ok(svg.includes('data-accessory="royal_robe"'));
});

test("renderAdaptiveStickmanStageHtml avoids ESCENA X noise, renders multi-cast and custom SVGs", () => {
  const cast = new Map<string, StickmanCastMember>([
    [
      "adam",
      {
        castId: "adam",
        name: "Adán",
        bodyColor: "#f8fafc",
        accentColor: "#facc15",
        accessories: ["crown"],
        scale: 1,
        defaultMood: "awe",
      },
    ],
    [
      "shadow",
      {
        castId: "shadow",
        name: "Sombra",
        bodyColor: "#52525b",
        accentColor: "#ef4444",
        accessories: ["shadow_cloak"],
        scale: 1.08,
        defaultMood: "angry",
      },
    ],
  ]);

  const html = renderAdaptiveStickmanStageHtml({
    spec: {
      sceneId: "scene_1",
      blockType: "svg_stage_beat",
      headline: "El trono vacío",
      accentColor: "#facc15",
      metrics: [],
      bullets: ["ALGUIEN", "SANGRE", "MISMA", "PODÍA"],
      paletteMood: "gold_glory",
      omitLabels: true,
      actors: [
        { castId: "adam", x: 320, y: 840, startPose: "crowned_standing", flipX: false },
        { castId: "shadow", x: 600, y: 840, startPose: "enthroned", flipX: true },
      ],
    },
    stageDims: resolveStickmanStageDimensions("9:16"),
    castById: cast,
    customBgSvg: '<svg viewBox="0 0 900 1100"><circle cx="450" cy="400" r="180" fill="#1e293b"/></svg>',
    customPropSvg: '<svg viewBox="0 0 900 1100"><path data-stage-prop="throne" d="M400 720 L500 720 L480 840 L420 840 Z" fill="#facc15"/></svg>',
  });

  assert.ok(!html.includes("ESCENA 1"));
  assert.ok(!html.includes("Mentality."));
  assert.ok(!html.includes(">SANGRE<"));
  assert.ok(html.includes('data-stage-prop="throne"'));
  assert.equal((html.match(/data-stick-actor="true"/g) ?? []).length, 2);
});

test("renderHyperframesHtmlDocument eliminates opacity-0 hero dark flash and honors aspect-aware bottom subtitles", () => {
  const compiled = renderHyperframesHtmlDocument({
    props: RemotionVideoPropsSchema.parse({
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "Historia de prueba",
      width: 1920,
      height: 1080,
      fps: 30,
      durationInFrames: 180,
      subtitleStyle: SubtitleStyleSchema.parse({}),
      words: [
        { word: "Imagina", startMs: 100, endMs: 500 },
        { word: "un", startMs: 500, endMs: 800 },
        { word: "trono", startMs: 800, endMs: 1300 },
      ],
      scenes: [
        {
          id: "s1",
          startFrame: 0,
          endFrame: 90,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#0f172a", "#1e1b4b"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Imagina un trono",
        },
        {
          id: "s2",
          startFrame: 90,
          endFrame: 180,
          assetType: "gradient",
          assetUrl: "",
          fallbackColors: ["#0f172a", "#1e1b4b"],
          transition: "fade",
          pixelEffect: false,
          spokenText: "Adán cayó",
        },
      ],
      hyperframesPlan: [
        {
          sceneId: "s1",
          blockType: "svg_stage_beat",
          headline: "El trono",
          accentColor: "#facc15",
          metrics: [],
          bullets: [],
          paletteMood: "gold_glory",
          omitLabels: true,
        },
        {
          sceneId: "s2",
          blockType: "svg_stage_beat",
          headline: "La caída",
          accentColor: "#ef4444",
          metrics: [],
          bullets: [],
          paletteMood: "dark_conflict",
          omitLabels: true,
        },
      ],
    }),
  });

  assert.ok(!compiled.html.includes("{ y: 38, scale: 0.92, opacity: 0 }"));
  assert.ok(compiled.html.includes('viewBox="0 0 1600 900"'));
  assert.ok(compiled.html.includes("bottom: 6.5%"));
});

test("renderAdaptiveStickmanStageHtml blends edge-to-edge ground without opaque sky box and scales cast responsively", () => {
  const stageDims = resolveStickmanStageDimensions("9:16");
  const castById = new Map([
    [
      "king",
      {
        castId: "king",
        name: "Rey",
        bodyColor: "#ffffff",
        accentColor: "#facc15",
        accessories: ["crown", "royal_robe"] as const,
        scale: 1,
        defaultMood: "determined" as const,
      },
    ],
  ]);
  const html = renderAdaptiveStickmanStageHtml({
    spec: {
      sceneId: "s-throne",
      blockType: "svg_stage_beat",
      headline: "El trono",
      accentColor: "#facc15",
      metrics: [],
      bullets: [],
      paletteMood: "gold_glory",
      omitLabels: true,
      actors: [
        {
          castId: "king",
          x: 450,
          y: 780,
          startPose: "enthroned",
          startMood: "determined",
          flipX: false,
        },
      ],
    },
    stageDims,
    castById: castById as unknown as Map<string, any>,
  });

  // Must not draw an opaque rectangle across the SVG sky box (avoids sharp box borders inside 1080x1920)
  assert.ok(!html.includes('height="840" fill="url(#hf-stage-sky-'));
  // Must extend ground edge-to-edge smoothly
  assert.ok(html.includes('x="-600" y="840"'));
  // Cast scale=1 should scale up to vertical stage size (>=1.6) rather than shrinking to 1
  const scaleMatch = html.match(/data-scale="([0-9.]+)"/);
  assert.ok(scaleMatch && Number(scaleMatch[1]) >= 1.6, `expected stage scale >= 1.6, got ${scaleMatch?.[1]}`);
  // Crown and royal robe must render onto the actor
  assert.ok(html.includes('data-accessory="crown"'));
  assert.ok(html.includes('data-accessory="royal_robe"'));

  const doc = renderHyperframesHtmlDocument({
    props: RemotionVideoPropsSchema.parse({
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "Prueba",
      width: 1080,
      height: 1920,
      durationInFrames: 90,
      scenes: [
        {
          id: "s-throne",
          startFrame: 0,
          endFrame: 90,
          assetType: "gradient",
          assetUrl: "",
          spokenText: "El rey subió al trono",
        },
      ],
      hyperframesPlan: [
        {
          sceneId: "s-throne",
          blockType: "svg_stage_beat",
          headline: "El trono",
          accentColor: "#facc15",
          metrics: [],
          bullets: [],
          paletteMood: "gold_glory",
          omitLabels: true,
        },
      ],
    }),
  });
  assert.ok(doc.html.includes(".hf-stick-canvas-adaptive svg { overflow: visible; }"));
  assert.ok(doc.html.includes("linear-gradient(180deg, var(--bg-a"));

  // Cascade order: .hf-stick-canvas-adaptive must appear AFTER .hf-stick-canvas base sizing rules
  const baseRuleIdx = doc.html.indexOf(".hf-stick-canvas {");
  const adaptiveRuleIdx = doc.html.indexOf(".hf-stick-canvas-adaptive {");
  assert.ok(baseRuleIdx !== -1 && adaptiveRuleIdx > baseRuleIdx, "adaptive canvas rule must win CSS cascade");
});

test("renderStickmanActorV2Svg compensates lookDir under flipX and fallback stage avoids double scaling", () => {
  // Screen-left opponent (flipX: true, lookDir: -1) must use positive localLook (+1) so scale(-1,1) aims screen-left
  const flippedSvg = renderStickmanActorV2Svg({
    x: 640,
    y: 740,
    pose: "crowned_standing",
    flipX: true,
    lookDir: -1,
    scale: 1.8,
    roleId: "king",
  });
  assert.ok(flippedSvg.includes('data-look="1"'), "flipped actor looking screen-left needs local data-look=1");

  // Fallback placements (no spec.actors) must not double-multiply stage scale up to 2.75x
  const fallbackHtml = renderAdaptiveStickmanStageHtml({
    spec: {
      sceneId: "s-fallback",
      blockType: "svg_stage_beat",
      headline: "Caída",
      accentColor: "#38bdf8",
      metrics: [],
      bullets: [],
      leftPose: "standing_focus",
      rightPose: "pointing",
      paletteMood: "dark_conflict",
      omitLabels: true,
    },
    stageDims: resolveStickmanStageDimensions("9:16"),
    castById: new Map(),
  });
  const scales = Array.from(fallbackHtml.matchAll(/data-scale="([0-9.]+)"/g)).map((m) => Number(m[1]));
  assert.equal(scales.length, 2);
  for (const s of scales) {
    assert.ok(s <= 2.0, `fallback actor scale ${s} should not double-multiply toward 2.75`);
  }
});
