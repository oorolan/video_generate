import test from "node:test";
import assert from "node:assert/strict";
import {
  BulkProjectsActionSchema,
  CURATED_VOICES,
  CreateBatchInputSchema,
  CreateFromPromptInputSchema,
  EnhancePromptOutputSchema,
  ProjectConfigSchema,
  RemotionVideoPropsSchema,
  ResearchStageOutputSchema,
  ScenesStageOutputSchema,
  analyzeTextLength,
  detectExplicitVerbatimIntent,
  extractUrlsFromText,
  findCuratedVoice,
  formatDurationLabel,
  getDownstreamStages,
  isDisallowedIp,
  parseStructuredJsonResponse,
  parseYoutubeVideoId,
  sanitizeSourceTextForPrompt,
  sanitizeVectorSvg,
  splitScriptIntoContinuousParts,
} from "../index.js";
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

test("getDownstreamStages returns dependent stages", () => {
  const downstream = getDownstreamStages("script");
  assert.deepEqual(downstream, ["scenes", "assets", "voice_subtitles", "render", "copy_qa"]);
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
