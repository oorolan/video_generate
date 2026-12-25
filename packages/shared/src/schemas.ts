import { z } from "zod";

const LEGACY_TEMPLATE_IDS = new Set([
  "animated_story",
  "narrative_scenes",
  "gameplay_pixelated",
  "hyperframes_motion",
  "stickman_studio",
]);

export function normalizeTemplateId(raw: unknown): "hyperframes_motion" | unknown {
  if (typeof raw === "string") {
    const clean = raw.trim().toLowerCase();
    if (LEGACY_TEMPLATE_IDS.has(clean)) {
      return "hyperframes_motion";
    }
  }
  return raw;
}

export const TemplateIdSchema = z.preprocess(
  normalizeTemplateId,
  z.enum(["hyperframes_motion"]),
);
export type TemplateId = z.infer<typeof TemplateIdSchema>;

export const CharacterArchetypeSchema = z.enum([
  "alex",
  "angel",
  "sage",
  "explorer",
  "scientist",
  "guardian",
  "robot",
  "knight",
  "astronaut",
  "villain",
  "narrator",
  "none",
]);
export type CharacterArchetype = z.infer<typeof CharacterArchetypeSchema>;

export const AnimationLevelSchema = z.enum(["classic", "animated_v2"]);
export type AnimationLevel = z.infer<typeof AnimationLevelSchema>;

export const CharacterEmotionSchema = z.enum([
  "calm",
  "happy",
  "curious",
  "surprised",
  "fear",
  "sad",
  "angry",
  "confused",
  "laugh",
  "worried",
  "determined",
]);
export type CharacterEmotion = z.infer<typeof CharacterEmotionSchema>;

export const WeatherEffectSchema = z.enum([
  "clear",
  "windy",
  "leaves",
  "rain",
  "snow",
  "embers",
  "sparks",
]);
export type WeatherEffect = z.infer<typeof WeatherEffectSchema>;

export const CharacterPoseSchema = z.enum([
  "idle",
  "pointing",
  "explaining",
  "celebrating",
  "thinking",
  "floating",
  "walking",
  "running",
  "jumping",
  "working",
  "sitting",
  "looking_up",
]);
export type CharacterPose = z.infer<typeof CharacterPoseSchema>;

export const MotionVisualStyleSchema = z.enum([
  "flat_vector",
  "isometric",
  "line_art",
  "infographics",
  "whiteboard",
  "vector_characters",
  "motion_graphics",
]);
export type MotionVisualStyle = z.infer<typeof MotionVisualStyleSchema>;

export const SvgMotifSchema = z.enum([
  "city_network",
  "growth_rocket",
  "brain_idea",
  "time_clock",
  "security_shield",
  "global_world",
  "team_collab",
  "story_spark",
  "comic_panel",
  "code_terminal",
  "money_wealth",
]);
export type SvgMotif = z.infer<typeof SvgMotifSchema>;

export const InfographicDatumSchema = z.object({
  label: z.string().min(1).max(24),
  value: z.number().min(0).max(1000000),
  unit: z.string().max(8).optional(),
});
export type InfographicDatum = z.infer<typeof InfographicDatumSchema>;

export const SceneMoodSchema = z.enum([
  "celestial",
  "mystery",
  "energy",
  "tech",
  "nature",
  "dramatic",
]);
export type SceneMood = z.infer<typeof SceneMoodSchema>;

export const CameraMoveSchema = z.enum([
  "punch_in",
  "dolly_forward",
  "pull_back",
  "pan_left",
  "pan_right",
  "tilt_up",
  "tilt_down",
  "shake_impact",
  "parallax_float",
  "zoom_out",
]);
export type CameraMove = z.infer<typeof CameraMoveSchema>;

export const SfxCueSchema = z.enum(["none", "whoosh", "whip", "ding", "vineBoom", "uiSwitch"]);
export type SfxCue = z.infer<typeof SfxCueSchema>;

export const VisualFxSchema = z.enum([
  "none",
  "light_burst",
  "speed_lines",
  "floating_embers",
  "shockwave_ring",
  "lightning",
]);
export type VisualFx = z.infer<typeof VisualFxSchema>;

export const ShotTypeSchema = z.enum([
  "establishing_wide",
  "medium_shot",
  "two_shot",
  "over_shoulder",
  "low_angle_hero",
  "close_up",
  "dynamic_action",
]);
export type ShotType = z.infer<typeof ShotTypeSchema>;

export const StoryAtmosphereSchema = z.enum([
  "studio_minimal",
  "cyber_grid",
  "dawn_battle",
  "night_camp",
  "ancient_gate",
  "city_modern",
  "space_cosmos",
  "sacred_light",
  "nature_horizon",
]);
export type StoryAtmosphere = z.infer<typeof StoryAtmosphereSchema>;

export const CelestialBodySchema = z.enum([
  "none",
  "sun_rays",
  "moon_stars",
  "solar_eclipse",
  "divine_beam",
]);
export type CelestialBody = z.infer<typeof CelestialBodySchema>;

export const StoryScenePropSchema = z.enum([
  "none",
  "quote_scroll",
  "hourglass",
  "energy_waves",
  "falling_stones",
  "debate_bubbles",
  "sundial_sword",
  "golden_scales",
  "crowd_march",
  "broken_chains",
]);
export type StorySceneProp = z.infer<typeof StoryScenePropSchema>;

export const CharacterHandPropSchema = z.enum([
  "none",
  "sword",
  "torch",
  "scroll",
  "staff",
  "book",
  "shield",
]);
export type CharacterHandProp = z.infer<typeof CharacterHandPropSchema>;

const coerceStringId = z.union([z.string(), z.number()]).transform((v) => String(v));

const VALID_VISUAL_TYPES = ["gameplay_loop", "pixel_art", "stock_video", "ai_image"] as const;
const VALID_TRANSITIONS = ["cut", "fade", "zoom_in", "zoom_out", "slide"] as const;

function normalizeVisualType(raw: unknown): (typeof VALID_VISUAL_TYPES)[number] {
  if (typeof raw === "string") {
    const v = raw.trim().toLowerCase();
    if ((VALID_VISUAL_TYPES as readonly string[]).includes(v)) {
      return v as (typeof VALID_VISUAL_TYPES)[number];
    }
    if (v.includes("pixel")) return "pixel_art";
    if (v.includes("gameplay")) return "gameplay_loop";
    if (v.includes("video") || v.includes("stock")) return "stock_video";
  }
  return "ai_image";
}

function normalizeTransition(raw: unknown): (typeof VALID_TRANSITIONS)[number] {
  if (typeof raw === "string") {
    const v = raw.trim().toLowerCase();
    if ((VALID_TRANSITIONS as readonly string[]).includes(v)) {
      return v as (typeof VALID_TRANSITIONS)[number];
    }
    if (v.startsWith("slide")) return "slide";
    if (v.includes("dissolve") || v.includes("crossfade") || v.includes("fade")) return "fade";
    if (v.includes("out")) return "zoom_out";
    if (v.includes("zoom")) return "zoom_in";
  }
  return "zoom_in";
}

export const SceneBeatKeyframeSchema = z.object({
  atRatio: z.number().min(0).max(1),
  pose: CharacterPoseSchema.optional(),
  emotion: CharacterEmotionSchema.optional(),
  cameraMove: CameraMoveSchema.optional(),
  wind: z.number().min(0).max(1.5).optional(),
  quake: z.number().min(0).max(1.5).optional(),
  callout: z.string().max(48).optional(),
});
export type SceneBeatKeyframe = z.infer<typeof SceneBeatKeyframeSchema>;

export const MotionGraphicSpecSchema = z.object({
  kind: z
    .enum([
      "none",
      "planet_rotation",
      "bar_chart",
      "comparison",
      "formula_card",
      "timeline_arc",
      "map_route",
    ])
    .default("none"),
  title: z.string().max(64).optional(),
  subtitle: z.string().max(90).optional(),
  formula: z.string().max(64).optional(),
  items: z.array(InfographicDatumSchema).max(4).default([]),
});
export type MotionGraphicSpec = z.infer<typeof MotionGraphicSpecSchema>;

export const SceneActorSchema = z.object({
  id: coerceStringId.default("actor"),
  archetype: CharacterArchetypeSchema,
  pose: CharacterPoseSchema.default("explaining"),
  emotion: CharacterEmotionSchema.optional(),
  handProp: CharacterHandPropSchema.default("none"),
  accentTint: z.string().optional(),
  roleLabel: z.string().optional(),
  xPercent: z.number().min(12).max(88).default(50),
  yPercent: z.number().min(20).max(85).default(64),
  scale: z.number().min(0.45).max(1.75).default(1),
  flipX: z.boolean().default(false),
});
export type SceneActor = z.infer<typeof SceneActorSchema>;

export const SvgSubjectMotionSchema = z.enum([
  "none",
  "float",
  "walk_bob",
  "hero_entrance",
  "pulse",
  "shake",
]);
export type SvgSubjectMotion = z.infer<typeof SvgSubjectMotionSchema>;

export const VisualBibleCharacterSchema = z.object({
  name: z.string(),
  appearance: z.string(),
});

export const VisualBibleSettingSchema = z.object({
  name: z.string(),
  architecture: z.string(),
  lighting: z.string().default("dramatic editorial light"),
});
export type VisualBibleSetting = z.infer<typeof VisualBibleSettingSchema>;

export const StickmanOutfitAccessorySchema = z.enum([
  "none",
  "crown",
  "fallen_crown",
  "halo_aura",
  "royal_robe",
  "shadow_cloak",
  "dark_horns_aura",
  "suit_tie",
  "hoodie",
  "cap",
  "headband",
  "chains_shackles",
  "sword_shield",
  "scroll_book",
  "staff",
  "briefcase",
  "glasses",
  "apron",
]);
export type StickmanOutfitAccessory = z.infer<typeof StickmanOutfitAccessorySchema>;

export const StickmanPaletteMoodSchema = z.enum([
  "dark_conflict",
  "gold_glory",
  "cold_mystery",
  "warm_dawn",
  "urban_neutral",
]);
export type StickmanPaletteMood = z.infer<typeof StickmanPaletteMoodSchema>;

export const StickmanPoseSchema = z.enum([
  "digging",
  "typing",
  "lifting",
  "climbing",
  "sprinting",
  "sitting_anxious",
  "standing_focus",
  "crowned_standing",
  "watching",
  "lying_bed",
  "reaching_alarm",
  "drinking_water",
  "thinking",
  "celebrating",
  "exhausted",
  "walking",
  "pushing_domino",
  "balancing",
  "enthroned",
  "kneeling",
  "reaching_up",
  "pointing",
  "chained_hunched",
  "shielding",
  "conversing",
  "falling",
]);
export type StickmanPose = z.infer<typeof StickmanPoseSchema>;

export const StickmanMoodSchema = z.enum([
  "neutral",
  "anxious",
  "focused",
  "strain",
  "triumph",
  "sleepy",
  "sorrow",
  "awe",
  "angry",
  "determined",
]);
export type StickmanMood = z.infer<typeof StickmanMoodSchema>;

export const StickmanCastMemberSchema = z.object({
  castId: z.string().min(1).max(32),
  name: z.string().min(1).max(48),
  bodyColor: z.string().default("#f8fafc"),
  accentColor: z.string().default("#facc15"),
  accessories: z.array(StickmanOutfitAccessorySchema).max(3).default([]),
  scale: z.number().min(0.5).max(1.5).default(1),
  defaultMood: StickmanMoodSchema.default("neutral"),
});
export type StickmanCastMember = z.infer<typeof StickmanCastMemberSchema>;

export const AdaptiveStickmanActorPlacementSchema = z.object({
  castId: z.string().min(1).max(32).optional(),
  x: z.number().min(-100).max(1750),
  y: z.number().min(80).max(1150),
  scale: z.number().min(0.45).max(1.75).optional(),
  flipX: z.boolean().optional(),
  startPose: StickmanPoseSchema.default("standing_focus"),
  endPose: StickmanPoseSchema.optional(),
  pivotPhrase: z.string().max(48).optional(),
  startMood: StickmanMoodSchema.optional(),
  endMood: StickmanMoodSchema.optional(),
  propOverride: z.string().max(32).optional(),
  lookDir: z.union([z.literal(-1), z.literal(0), z.literal(1)]).optional(),
  actionIntensity: z.number().min(0.3).max(2.0).optional(),
});
export type AdaptiveStickmanActorPlacement = z.infer<typeof AdaptiveStickmanActorPlacementSchema>;

export const VisualBibleSchema = z.object({
  artStyle: z.string(),
  palette: z.array(z.string()).max(6).default([]),
  characters: z.array(VisualBibleCharacterSchema).max(8).default([]),
  settings: z.array(VisualBibleSettingSchema).max(6).default([]),
  cast: z.array(StickmanCastMemberSchema).max(6).optional(),
});
export type VisualBible = z.infer<typeof VisualBibleSchema>;

export const SvgCueRevealSchema = z.object({
  cueId: z.string().min(1).max(32),
  phrase: z.string().min(1).max(64),
  defaultRatio: z.number().min(0).max(1).default(0.35),
});
export type SvgCueReveal = z.infer<typeof SvgCueRevealSchema>;

export const ScreenRegionSchema = z.enum([
  "left",
  "center",
  "right",
  "upper_left",
  "upper_right",
  "background",
]);
export type ScreenRegion = z.infer<typeof ScreenRegionSchema>;

export const SemanticEntityRoleSchema = z.enum([
  "hero",
  "supporting",
  "prop",
  "graphic",
  "context",
]);
export type SemanticEntityRole = z.infer<typeof SemanticEntityRoleSchema>;

export const SemanticEntitySchema = z.object({
  id: coerceStringId.default("entity-1"),
  kind: z.enum(["character", "object", "graphic", "environment"]).default("object"),
  label: z.string().min(1).max(64),
  role: SemanticEntityRoleSchema.default("hero"),
  region: ScreenRegionSchema.default("center"),
  archetype: CharacterArchetypeSchema.optional(),
  pose: CharacterPoseSchema.optional(),
  emotion: CharacterEmotionSchema.optional(),
});
export type SemanticEntity = z.infer<typeof SemanticEntitySchema>;

export const CameraIntentSchema = z.object({
  intent: z.string().max(120).default("seguir la acción principal"),
  targetRegion: ScreenRegionSchema.default("center"),
  move: CameraMoveSchema.default("parallax_float"),
  startRatio: z.number().min(0).max(1).default(0),
  endRatio: z.number().min(0).max(1).default(1),
  strength: z.number().min(0.05).max(1).default(0.45),
});
export type CameraIntent = z.infer<typeof CameraIntentSchema>;

export const SemanticAudioEventSchema = z.object({
  type: z.enum(["whoosh", "whip", "riser", "boom", "ding", "chime", "footsteps", "gasp"]),
  cause: z.string().max(80).default("cambio visual"),
  triggerPhrase: z.string().max(64).optional(),
  atRatio: z.number().min(0).max(1).default(0.25),
});
export type SemanticAudioEvent = z.infer<typeof SemanticAudioEventSchema>;

export const SemanticTransitionSchema = z.enum([
  "cut",
  "fade",
  "zoom_in",
  "zoom_out",
  "slide",
  "whip_pan",
  "zoom_through",
  "impact_flash",
]);
export type SemanticTransition = z.infer<typeof SemanticTransitionSchema>;

export const CameraBeatSchema = z.object({
  startRatio: z.number().min(0).max(1).default(0),
  endRatio: z.number().min(0).max(1).default(1),
  move: CameraMoveSchema.default("parallax_float"),
  targetRegion: ScreenRegionSchema.default("center"),
  strength: z.number().min(0.1).max(1).default(0.75),
});
export type CameraBeat = z.infer<typeof CameraBeatSchema>;

export const PropInteractionVerbSchema = z.enum([
  "none",
  "collide",
  "orbit",
  "transfer_beam",
  "repel",
  "converge",
  "stack_rise",
]);
export type PropInteractionVerb = z.infer<typeof PropInteractionVerbSchema>;

export const ScenePropSlotSchema = z.object({
  id: coerceStringId.default("prop-1"),
  label: z.string().min(1).max(64).default("objeto"),
  region: ScreenRegionSchema.default("center"),
  xPercent: z.number().min(14).max(86).default(50),
  yPercent: z.number().min(18).max(82).default(46),
  scale: z.number().min(0.4).max(1.8).default(1),
  motion: SvgSubjectMotionSchema.default("float"),
  svgMarkup: z.string().optional(),
});
export type ScenePropSlot = z.infer<typeof ScenePropSlotSchema>;

export const SceneAnimationSpecSchema = z.object({
  narratorVisible: z.boolean().default(false),
  character: CharacterArchetypeSchema.default("none"),
  characterPose: CharacterPoseSchema.default("explaining"),
  emotion: CharacterEmotionSchema.optional(),
  actors: z.array(SceneActorSchema).max(5).default([]),
  stickmanActors: z.array(AdaptiveStickmanActorPlacementSchema).max(6).optional(),
  narrativeIntent: z.string().max(140).optional(),
  entities: z.array(SemanticEntitySchema).max(6).optional(),
  cameraIntent: CameraIntentSchema.optional(),
  cameraBeats: z.array(CameraBeatSchema).max(4).optional(),
  audioEvents: z.array(SemanticAudioEventSchema).max(4).optional(),
  semanticTransition: SemanticTransitionSchema.optional(),
  hookImpact: z.boolean().optional(),
  propInteraction: PropInteractionVerbSchema.optional(),
  svgProps: z.array(ScenePropSlotSchema).max(3).optional(),
  visualStyle: MotionVisualStyleSchema.default("flat_vector"),
  atmosphere: StoryAtmosphereSchema.optional(),
  celestialBody: CelestialBodySchema.default("none"),
  sceneProp: StoryScenePropSchema.default("none"),
  propText: z.string().max(180).optional(),
  crowdCount: z.number().int().min(0).max(12).default(0),
  svgMotif: SvgMotifSchema.default("story_spark"),
  infographicTitle: z.string().optional(),
  infographicData: z.array(InfographicDatumSchema).max(4).default([]),
  motionGraphic: MotionGraphicSpecSchema.optional(),
  whiteboardCaption: z.string().optional(),
  shotType: ShotTypeSchema.optional(),
  mood: SceneMoodSchema.default("dramatic"),
  accentColor: z.string().default("#FACC15"),
  calloutBadge: z.string().optional(),
  triggerPhrase: z.string().optional(),
  cameraMove: CameraMoveSchema.default("parallax_float"),
  sfxCue: SfxCueSchema.default("whoosh"),
  visualFx: VisualFxSchema.default("none"),
  weather: WeatherEffectSchema.optional(),
  windIntensity: z.number().min(0).max(1.5).optional(),
  quakeIntensity: z.number().min(0).max(1.5).optional(),
  timeMood: z.number().min(0).max(1).optional(),
  actionBeats: z.array(SceneBeatKeyframeSchema).max(4).optional(),
  svgMarkup: z.string().optional(),
  sceneBackgroundSvg: z.string().optional(),
  midgroundSvg: z.string().optional(),
  foregroundSvg: z.string().optional(),
  svgCueReveals: z.array(SvgCueRevealSchema).max(3).optional(),
  svgMotion: SvgSubjectMotionSchema.optional(),
});
export type SceneAnimationSpec = z.infer<typeof SceneAnimationSpecSchema>;

export const PlatformSchema = z.enum(["youtube"]);
export type SocialPlatform = z.infer<typeof PlatformSchema>;

export const PublishModeSchema = z.enum(["draft_only", "review_first", "auto_publish", "scheduled"]);
export type PublishMode = z.infer<typeof PublishModeSchema>;

export const TtsProviderSchema = z.enum(["edge_tts", "openai", "elevenlabs"]);
export type TtsProvider = z.infer<typeof TtsProviderSchema>;

export const VisualPresetIdSchema = z.enum([
  "2d_flat",
  "2d_characters",
  "isometric_3d",
  "whiteboard",
  "infographics",
  "line_art",
  "documentary_realistic",
  "pixel_gameplay",
  "hyperframes_editorial",
  "custom",
]);
export type VisualPresetId = z.infer<typeof VisualPresetIdSchema>;

export const PrimaryToneIdSchema = z.enum([
  "cinematografico",
  "misterioso",
  "educativo",
  "documental",
  "emocional",
  "epico",
  "divertido",
  "conversacional",
  "suspenso",
  "periodistico",
]);
export type PrimaryToneId = z.infer<typeof PrimaryToneIdSchema>;

export const SecondaryToneTraitSchema = z.enum([
  "directo",
  "poetico",
  "con_humor",
  "ritmo_rapido",
  "reflexivo",
  "provocador",
]);
export type SecondaryToneTrait = z.infer<typeof SecondaryToneTraitSchema>;

export const VideoAspectRatioSchema = z.enum(["9:16", "1:1", "16:9"]);
export type VideoAspectRatio = z.infer<typeof VideoAspectRatioSchema>;

export const VideoResolutionSchema = z.enum(["1080p", "720p"]);
export type VideoResolution = z.infer<typeof VideoResolutionSchema>;

export const EditingPaceSchema = z.enum(["slow", "balanced", "dynamic"]);
export type EditingPace = z.infer<typeof EditingPaceSchema>;

export const PreferenceModeSchema = z.enum(["smart", "strict"]);
export type PreferenceMode = z.infer<typeof PreferenceModeSchema>;

export const StageNameSchema = z.enum([
  "research",
  "script",
  "scenes",
  "assets",
  "voice_subtitles",
  "render",
  "copy_qa",
  "publish",
]);
export type StageName = z.infer<typeof StageNameSchema>;

export const StageStatusSchema = z.enum([
  "pending",
  "running",
  "completed",
  "needs_review",
  "failed",
]);
export type StageStatus = z.infer<typeof StageStatusSchema>;

export const SubtitleStyleSchema = z.object({
  fontFamily: z.string().default("Inter, system-ui, sans-serif"),
  fontSize: z.number().min(28).max(110).default(64),
  highlightColor: z.string().default("#FACC15"),
  textColor: z.string().default("#FFFFFF"),
  strokeColor: z.string().default("#000000"),
  backgroundColor: z.string().default("rgba(0,0,0,0.45)"),
  position: z.enum(["top", "center", "bottom"]).default("bottom"),
  wordsPerLine: z.number().int().min(1).max(6).default(3),
  uppercase: z.boolean().default(true),
});
export type SubtitleStyle = z.infer<typeof SubtitleStyleSchema>;

export const WordTimingSchema = z.object({
  word: z.string(),
  startMs: z.number().min(0),
  endMs: z.number().min(0),
});
export type WordTiming = z.infer<typeof WordTimingSchema>;

const ResearchSourceSchema = z.preprocess(
  (raw) => {
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      return /^https?:\/\//i.test(trimmed) ? { title: trimmed, url: trimmed } : { title: trimmed || "Fuente" };
    }
    return raw;
  },
  z.object({ title: z.string(), url: z.string().optional() }),
);

export const ResearchStageOutputSchema = z.object({
  niche: z.string(),
  angle: z.string(),
  trendingHooks: z.array(z.string()).min(1),
  keyFacts: z.array(z.string()).min(1),
  recommendedTemplate: TemplateIdSchema,
  sources: z.array(ResearchSourceSchema).default([]),
});
export type ResearchStageOutput = z.infer<typeof ResearchStageOutputSchema>;

export const ScriptBeatSchema = z.object({
  id: coerceStringId,
  label: z.enum(["hook", "context", "body", "twist", "cta"]),
  text: z.string().min(1),
  durationSec: z.number().positive(),
  visualCue: z.string(),
});
export type ScriptBeat = z.infer<typeof ScriptBeatSchema>;

export const ScriptStageOutputSchema = z.object({
  title: z.string().min(1),
  hook: z.string().min(1),
  beats: z.array(ScriptBeatSchema).min(2),
  fullNarration: z.string().min(10),
  estimatedDurationSec: z.number().min(5).max(3600),
  cta: z.string(),
});
export type ScriptStageOutput = z.infer<typeof ScriptStageOutputSchema>;

export const SilenceTrimModeSchema = z.enum(["off", "natural", "dynamic"]);
export type SilenceTrimMode = z.infer<typeof SilenceTrimModeSchema>;

export const VideoCameraEffectSchema = z.enum([
  "none",
  "punch_in",
  "slow_zoom_in",
  "slow_zoom_out",
]);
export type VideoCameraEffect = z.infer<typeof VideoCameraEffectSchema>;

export const VisualEnrichmentModeSchema = z.enum([
  "none",
  "smart_mix",
  "pip_overlay",
]);
export type VisualEnrichmentMode = z.infer<typeof VisualEnrichmentModeSchema>;

export const ScenePipCardSchema = z.object({
  kind: z.enum(["image", "video", "svg"]),
  mediaUrl: z.string().optional(),
  svgMarkup: z.string().optional(),
  title: z.string().optional(),
  caption: z.string().optional(),
  position: z.enum(["right", "left", "center"]).default("right"),
});
export type ScenePipCard = z.infer<typeof ScenePipCardSchema>;

export const ScenePlanItemSchema = z.object({
  id: coerceStringId,
  beatId: coerceStringId,
  startSec: z.number().min(0),
  endSec: z.number().positive(),
  spokenText: z.string().optional(),
  chapterTitle: z.string().optional(),
  visualType: z.preprocess(normalizeVisualType, z.enum(VALID_VISUAL_TYPES)),
  searchQuery: z.string(),
  imagePrompt: z.string(),
  transition: z.preprocess(normalizeTransition, z.enum(VALID_TRANSITIONS)).default("zoom_in"),
  pixelEffect: z.boolean().default(false),
  overlayText: z.string().optional(),
  videoCameraEffect: VideoCameraEffectSchema.optional(),
  pipCard: ScenePipCardSchema.optional(),
  animation: SceneAnimationSpecSchema.optional(),
});
export type ScenePlanItem = z.infer<typeof ScenePlanItemSchema>;

export const ScenesStageOutputSchema = z.object({
  templateId: TemplateIdSchema,
  dominantStyle: MotionVisualStyleSchema.default("flat_vector"),
  musicMood: z.string(),
  visualBible: VisualBibleSchema.optional(),
  pixelIntensity: z.number().int().min(0).max(16).default(6),
  crtEffect: z.boolean().default(false),
  scenes: z.array(ScenePlanItemSchema).min(1),
});
export type ScenesStageOutput = z.infer<typeof ScenesStageOutputSchema>;

export const ResolvedSceneAssetSchema = z.object({
  sceneId: z.string(),
  assetType: z.enum(["video", "image", "gradient"]),
  url: z.string(),
  source: z.enum(["library", "pexels", "pixabay", "wikimedia", "gemini_imagen", "pollinations", "openverse", "fallback"]),
  assetId: z.string().optional(),
  trimStartSec: z.number().min(0).optional(),
  trimEndSec: z.number().min(0).optional(),
  preserveVideoAudio: z.boolean().optional(),
  jumpCutZoom: z.number().min(1).max(1.25).optional(),
  videoCameraEffect: VideoCameraEffectSchema.optional(),
  pipCard: ScenePipCardSchema.optional(),
  fallbackColors: z.tuple([z.string(), z.string()]).default(["#0f172a", "#312e81"]),
});
export type ResolvedSceneAsset = z.infer<typeof ResolvedSceneAssetSchema>;

export const AssetsStageOutputSchema = z.object({
  backgroundLoopUrl: z.string().optional(),
  musicUrl: z.string().optional(),
  sceneAssets: z.array(ResolvedSceneAssetSchema),
});
export type AssetsStageOutput = z.infer<typeof AssetsStageOutputSchema>;

export const VoiceSubtitlesStageOutputSchema = z.object({
  audioUrl: z.string(),
  audioStoragePath: z.string().optional(),
  audioDurationSec: z.number().positive(),
  ttsProvider: TtsProviderSchema,
  voiceId: z.string(),
  alignmentMethod: z.enum(["whisper_cpp", "openai_whisper", "estimated"]),
  words: z.array(WordTimingSchema),
});
export type VoiceSubtitlesStageOutput = z.infer<typeof VoiceSubtitlesStageOutputSchema>;

export const CopyQaPlatformSchema = z.object({
  platform: PlatformSchema,
  title: z.string(),
  caption: z.string(),
  hashtags: z.array(z.string()),
  qaWarnings: z.array(z.string()).default([]),
  isCompliant: z.boolean().default(true),
});
export type CopyQaPlatform = z.infer<typeof CopyQaPlatformSchema>;

export const CopyQaStageOutputSchema = z.object({
  platforms: z.array(CopyQaPlatformSchema).min(1),
});
export type CopyQaStageOutput = z.infer<typeof CopyQaStageOutputSchema>;

export const UploadedMediaKindSchema = z.enum(["video", "image", "audio", "logo"]);
export type UploadedMediaKind = z.infer<typeof UploadedMediaKindSchema>;

export const ProductionModeSchema = z.enum(["short_auto", "custom_media"]);
export type ProductionMode = z.infer<typeof ProductionModeSchema>;

export const AudioSourceModeSchema = z.enum([
  "auto",
  "original_video_audio",
  "uploaded_audio",
  "ai_tts",
]);
export type AudioSourceMode = z.infer<typeof AudioSourceModeSchema>;

export const LogoPositionSchema = z.enum([
  "top_right",
  "top_left",
  "bottom_right",
  "bottom_left",
]);
export type LogoPosition = z.infer<typeof LogoPositionSchema>;

export const UploadedMediaItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: UploadedMediaKindSchema,
  localUri: z.string().min(1),
  mimeType: z.string().optional(),
  sizeBytes: z.number().nonnegative().optional(),
  durationSec: z.number().nonnegative().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  hasAudio: z.boolean().optional(),
});
export type UploadedMediaItem = z.infer<typeof UploadedMediaItemSchema>;

export const BrandLogoOverlaySchema = z.object({
  localUri: z.string().min(1),
  position: LogoPositionSchema.default("top_right"),
  opacity: z.number().min(0.1).max(1).default(0.9),
  scale: z.number().min(0.4).max(2).default(1),
});
export type BrandLogoOverlay = z.infer<typeof BrandLogoOverlaySchema>;

export const RemotionScenePropSchema = z.object({
  id: z.string(),
  startFrame: z.number().int().min(0),
  endFrame: z.number().int().min(1),
  assetType: z.enum(["video", "image", "gradient"]),
  assetUrl: z.string(),
  fallbackColors: z.tuple([z.string(), z.string()]).default(["#0f172a", "#312e81"]),
  transition: z.enum(["cut", "fade", "zoom_in", "zoom_out", "slide"]).default("zoom_in"),
  pixelEffect: z.boolean().default(false),
  overlayText: z.string().optional(),
  spokenText: z.string().optional(),
  chapterTitle: z.string().optional(),
  trimStartSec: z.number().min(0).optional(),
  trimEndSec: z.number().min(0).optional(),
  preserveVideoAudio: z.boolean().optional(),
  videoVolume: z.number().min(0).max(1.5).optional(),
  jumpCutZoom: z.number().min(1).max(1.25).optional(),
  videoCameraEffect: VideoCameraEffectSchema.optional(),
  pipCard: ScenePipCardSchema.optional(),
  animation: SceneAnimationSpecSchema.optional(),
});
export type RemotionSceneProp = z.infer<typeof RemotionScenePropSchema>;

const LEGACY_HYPERFRAMES_THEMES = new Set([
  "editorial_glass",
  "paper_halftone",
  "blueprint_tech",
  "documentary_board",
  "cosmos_vector",
  "stickman_mentality",
]);

export function normalizeHyperframesTheme(raw: unknown): "stickman_mentality" | unknown {
  if (typeof raw === "string") {
    const clean = raw.trim().toLowerCase();
    if (LEGACY_HYPERFRAMES_THEMES.has(clean)) {
      return "stickman_mentality";
    }
  }
  return raw;
}

export const HyperframesThemeIdSchema = z.preprocess(
  normalizeHyperframesTheme,
  z.enum(["stickman_mentality"]),
);
export type HyperframesThemeId = z.infer<typeof HyperframesThemeIdSchema>;

export const StickmanCameraFramingSchema = z.enum([
  "wide",
  "medium",
  "close_up",
  "punch_in",
  "tracking",
  "low_angle",
]);
export type StickmanCameraFraming = z.infer<typeof StickmanCameraFramingSchema>;

export const StickmanEnvironmentSchema = z.enum([
  "bedroom",
  "desk",
  "gym",
  "finance",
  "social",
  "cliff",
  "soil",
  "track",
]);
export type StickmanEnvironment = z.infer<typeof StickmanEnvironmentSchema>;

export const HyperframesBlockTypeSchema = z.enum([
  "typography_hero",
  "ui_feature_card",
  "stat_callout",
  "timeline_steps",
  "svg_stage_beat",
  "broll_split",
  "quote_frame",
  "evidence_board",
  "animated_counter",
  "stacked_split",
  "versus_split",
  "iceberg_roots",
  "cliff_climb",
  "spotlight_desk",
  "domino_chain",
  "crowd_breakout",
  "scale_balance",
  "tunnel_focus",
]);
export type HyperframesBlockType = z.infer<typeof HyperframesBlockTypeSchema>;

export const HyperframesMetricSchema = z.object({
  label: z.string().min(1).max(32),
  value: z.string().min(1).max(24),
});
export type HyperframesMetric = z.infer<typeof HyperframesMetricSchema>;

export const HyperframesSceneSpecSchema = z.object({
  sceneId: z.string().min(1),
  blockType: HyperframesBlockTypeSchema.default("typography_hero"),
  kicker: z.string().max(48).optional(),
  headline: z.string().min(1).max(120),
  subline: z.string().max(220).optional(),
  accentColor: z.string().default("#38BDF8"),
  metrics: z.array(HyperframesMetricSchema).max(3).default([]),
  bullets: z.array(z.string().max(90)).max(4).default([]),
  leftLabel: z.string().max(40).optional(),
  rightLabel: z.string().max(40).optional(),
  leftPose: StickmanPoseSchema.optional(),
  rightPose: StickmanPoseSchema.optional(),
  endLeftPose: StickmanPoseSchema.optional(),
  endRightPose: StickmanPoseSchema.optional(),
  pivotPhrase: z.string().max(48).optional(),
  leftMood: StickmanMoodSchema.optional(),
  rightMood: StickmanMoodSchema.optional(),
  cameraFraming: StickmanCameraFramingSchema.optional(),
  actionIntensity: z.number().min(0.3).max(2.0).optional(),
  anchorWord: z.string().max(32).optional(),
  metricLabel: z.string().max(24).optional(),
  calloutTag: z.string().max(28).optional(),
  topBubble: z.string().max(48).optional(),
  bottomBubble: z.string().max(48).optional(),
  environment: StickmanEnvironmentSchema.optional(),
  counterSteps: z.array(z.string().max(12)).max(6).optional(),
  paletteMood: StickmanPaletteMoodSchema.optional(),
  stageBgSvg: z.string().optional(),
  stagePropSvg: z.string().optional(),
  actors: z.array(AdaptiveStickmanActorPlacementSchema).max(6).optional(),
  crowdCount: z.number().int().min(0).max(20).optional(),
  crowdTint: z.string().optional(),
  conceptTag: z.string().max(48).optional(),
  omitLabels: z.boolean().optional(),
});
export type HyperframesSceneSpec = z.infer<typeof HyperframesSceneSpecSchema>;

export const RemotionVideoPropsSchema = z.object({
  templateId: TemplateIdSchema.default("hyperframes_motion"),
  animationLevel: AnimationLevelSchema.optional(),
  title: z.string(),
  width: z.number().int().default(1080),
  height: z.number().int().default(1920),
  fps: z.number().int().default(30),
  durationInFrames: z.number().int().min(30).default(900),
  audioUrl: z.string().optional(),
  musicUrl: z.string().optional(),
  musicVolume: z.number().min(0).max(1).default(0.14),
  sfxVolume: z.number().min(0).max(1).default(0.28),
  backgroundLoopUrl: z.string().optional(),
  pixelIntensity: z.number().int().min(0).max(16).default(0),
  crtEffect: z.boolean().default(false),
  subtitlesEnabled: z.boolean().optional(),
  subtitleStyle: SubtitleStyleSchema.default({}),
  brandLogo: BrandLogoOverlaySchema.optional(),
  words: z.array(WordTimingSchema).default([]),
  scenes: z.array(RemotionScenePropSchema).default([]),
  hyperframesTheme: HyperframesThemeIdSchema.optional(),
  stickmanCast: z.array(StickmanCastMemberSchema).max(6).optional(),
  hyperframesPlan: z.array(HyperframesSceneSpecSchema).optional(),
});
export type RemotionVideoProps = z.infer<typeof RemotionVideoPropsSchema>;

export const ProjectConfigSchema = z.object({
  productionMode: ProductionModeSchema.default("short_auto"),
  visualEnrichmentMode: VisualEnrichmentModeSchema.default("none"),
  audioSourceMode: AudioSourceModeSchema.default("auto"),
  silenceTrimMode: SilenceTrimModeSchema.default("off"),
  denoiseAudio: z.boolean().default(false),
  optimizeHeavyClips: z.boolean().default(true),
  hyperframesTheme: HyperframesThemeIdSchema.default("stickman_mentality"),
  voicePolish: z.boolean().default(true),
  cinemaFinish: z.boolean().default(false),
  burnSubtitles: z.boolean().default(false),
  subtitlesEnabled: z.boolean().default(true),
  includeBackgroundMusic: z.boolean().default(true),
  generateChapters: z.boolean().default(true),
  uploadedMedia: z.array(UploadedMediaItemSchema).default([]),
  brandLogo: BrandLogoOverlaySchema.optional(),
  language: z.string().default("es"),
  tone: z.string().default("dinamico y directo"),
  narratorInstructions: z.string().max(600).optional(),
  ttsProvider: TtsProviderSchema.default("edge_tts"),
  voiceId: z.string().default("es-MX-DaliaNeural"),
  voiceSpeed: z.number().min(0.75).max(1.35).default(1),
  voiceStability: z.number().min(0).max(1).default(0.5),
  voiceStyle: z.number().min(0).max(1).default(0.35),
  targetDurationSec: z.number().int().min(15).max(1800).default(45),
  aspectRatio: VideoAspectRatioSchema.default("9:16"),
  resolution: VideoResolutionSchema.default("1080p"),
  editingPace: EditingPaceSchema.default("dynamic"),
  animationLevel: AnimationLevelSchema.default("animated_v2"),
  dominantStyle: MotionVisualStyleSchema.optional(),
  customVisualStyle: z.string().max(400).optional(),
  pixelIntensity: z.number().int().min(0).max(16).default(0),
  crtEffect: z.boolean().default(false),
  enableResearch: z.boolean().default(true),
  musicEnabled: z.boolean().default(true),
  musicDb: z.number().min(-36).max(-4).default(-16),
  sfxVolume: z.number().min(0).max(1).default(0.28),
  preferenceMode: PreferenceModeSchema.default("smart"),
  hashtags: z.array(z.string()).default([]),
  providedScript: z.string().optional(),
  preserveVerbatimScript: z.boolean().default(false),
  referenceContext: z.string().optional(),
  subtitleStyle: SubtitleStyleSchema.default({}),
});
export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;

export const StudioPreferencesSchema = z.object({
  preferenceMode: PreferenceModeSchema.default("smart"),
  visualPreset: VisualPresetIdSchema.default("hyperframes_editorial"),
  customVisualStyle: z.string().max(400).default(""),
  primaryTone: PrimaryToneIdSchema.default("cinematografico"),
  secondaryTones: z.array(SecondaryToneTraitSchema).max(3).default(["directo"]),
  narratorInstructions: z.string().max(600).default(""),
  voiceSpeed: z.number().min(0.75).max(1.35).default(1),
  voiceStability: z.number().min(0).max(1).default(0.5),
  voiceStyle: z.number().min(0).max(1).default(0.35),
  aspectRatio: VideoAspectRatioSchema.default("9:16"),
  resolution: VideoResolutionSchema.default("1080p"),
  targetDurationSec: z.number().int().min(15).max(1800).default(45),
  editingPace: EditingPaceSchema.default("dynamic"),
  animationLevel: AnimationLevelSchema.default("animated_v2"),
  musicEnabled: z.boolean().default(true),
  musicDb: z.number().min(-36).max(-4).default(-16),
  sfxVolume: z.number().min(0).max(1).default(0.28),
  crtEffect: z.boolean().default(false),
  hyperframesTheme: HyperframesThemeIdSchema.default("stickman_mentality"),
});
export type StudioPreferences = z.infer<typeof StudioPreferencesSchema>;

export function resolveStickmanStageDimensions(
  aspectRatio: VideoAspectRatio = "9:16",
): { width: number; height: number; viewBox: string; groundY: number } {
  if (aspectRatio === "16:9") {
    return { width: 1600, height: 900, viewBox: "0 0 1600 900", groundY: 710 };
  }
  if (aspectRatio === "1:1") {
    return { width: 1000, height: 1000, viewBox: "0 0 1000 1000", groundY: 770 };
  }
  return { width: 900, height: 1100, viewBox: "0 0 900 1100", groundY: 840 };
}

export function resolveDimensionsFromFormat(
  aspectRatio: VideoAspectRatio = "9:16",
  resolution: VideoResolution = "1080p",
): { width: number; height: number } {
  const is720 = resolution === "720p";
  if (aspectRatio === "16:9") {
    return is720 ? { width: 1280, height: 720 } : { width: 1920, height: 1080 };
  }
  if (aspectRatio === "1:1") {
    return is720 ? { width: 720, height: 720 } : { width: 1080, height: 1080 };
  }
  return is720 ? { width: 720, height: 1280 } : { width: 1080, height: 1920 };
}

export function resolveVisualPresetMapping(_preset: VisualPresetId): {
  templateId: TemplateId;
  dominantStyle: MotionVisualStyle;
  pixelIntensity: number;
} {
  return { templateId: "hyperframes_motion", dominantStyle: "motion_graphics", pixelIntensity: 0 };
}

export function composeToneDescription(
  primaryTone: PrimaryToneId,
  secondaryTones: SecondaryToneTrait[] = [],
): string {
  const secondary = secondaryTones.map((t) => t.replace(/_/g, " ")).join(", ");
  return secondary ? `${primaryTone} (${secondary})` : primaryTone;
}

export const SemanticIntentSchema = z.enum([
  "single_topic",
  "batch_topics",
  "provided_script",
  "reference_url",
]);
export type SemanticIntent = z.infer<typeof SemanticIntentSchema>;

export const PromptExecutionDecisionSchema = z.enum([
  "series",
  "single_summary",
  "full_video",
  "verbatim_script",
]);
export type PromptExecutionDecision = z.infer<typeof PromptExecutionDecisionSchema>;

export const CreateFromPromptInputSchema = z.object({
  prompt: z.string().trim().min(3).max(50000),
  publishMode: z.enum(["draft_only", "review_first", "auto_publish"]).default("review_first"),
  useSavedPublishMode: z.boolean().optional(),
  decision: PromptExecutionDecisionSchema.optional(),
  seriesCount: z.number().int().min(2).max(12).optional(),
  templateId: TemplateIdSchema.optional(),
  hyperframesTheme: HyperframesThemeIdSchema.optional(),
});

export const BulkProjectsActionSchema = z.object({
  action: z.enum(["publish", "cancel", "delete"]),
  projectIds: z.array(z.string().uuid()).min(1).max(30),
  privacyStatus: z.enum(["private", "unlisted", "public"]).default("private"),
  scheduledFor: z.string().datetime().nullable().optional(),
});
export type BulkProjectsActionInput = z.infer<typeof BulkProjectsActionSchema>;
export type CreateFromPromptInput = z.infer<typeof CreateFromPromptInputSchema>;

export const TrendingVideoSummarySchema = z.object({
  videoId: z.string().optional(),
  title: z.string(),
  channelTitle: z.string().optional(),
  viewCount: z.string().optional(),
});
export type TrendingVideoSummary = z.infer<typeof TrendingVideoSummarySchema>;

export const BatchIdeaDraftSchema = z.object({
  topic: z.string().min(3),
  title: z.string().min(3),
  instruction: z.string().min(3),
  hashtags: z.array(z.string()).default([]),
  recommendedCharacter: CharacterArchetypeSchema.default("narrator"),
});
export type BatchIdeaDraft = z.infer<typeof BatchIdeaDraftSchema>;

export const EnhancePromptInputSchema = z.object({
  mode: z.enum(["single", "batch"]).default("single"),
  topic: z.string().default(""),
  instruction: z.string().min(3).max(2000),
  count: z.number().int().min(2).max(5).default(3),
  language: z.string().default("es"),
});
export type EnhancePromptInput = z.infer<typeof EnhancePromptInputSchema>;

export const EnhancePromptOutputSchema = z.object({
  improvedTopic: z.string(),
  improvedInstruction: z.string(),
  hashtags: z.array(z.string()).min(3),
  recommendedVoiceId: z.string(),
  recommendedTone: z.string(),
  recommendedCharacter: CharacterArchetypeSchema.default("narrator"),
  trendInsights: z.string(),
  trendingVideos: z.array(TrendingVideoSummarySchema).default([]),
  batchIdeas: z.array(BatchIdeaDraftSchema).optional(),
});
export type EnhancePromptOutput = z.infer<typeof EnhancePromptOutputSchema>;

export const CreateProjectInputSchema = z.object({
  topic: z.string().min(3).max(240),
  userInstruction: z.string().min(3).max(4000),
  templateId: TemplateIdSchema.default("hyperframes_motion"),
  publishMode: PublishModeSchema.default("review_first"),
  scheduledFor: z.string().datetime().nullable().optional(),
  targetPlatforms: z.array(PlatformSchema).min(1).default(["youtube"]),
  config: ProjectConfigSchema.partial().optional(),
});
export type CreateProjectInput = z.infer<typeof CreateProjectInputSchema>;

export const CreateBatchInputSchema = z.object({
  prompt: z.string().min(5).max(2000),
  count: z.number().int().min(2).max(5).default(3),
  enableResearch: z.boolean().default(true),
  templateId: TemplateIdSchema.default("hyperframes_motion"),
  publishMode: PublishModeSchema.default("review_first"),
  targetPlatforms: z.array(PlatformSchema).min(1).default(["youtube"]),
  config: ProjectConfigSchema.partial().optional(),
  ideas: z.array(BatchIdeaDraftSchema).min(2).max(5).optional(),
});
export type CreateBatchInput = z.infer<typeof CreateBatchInputSchema>;

export const JobTypeSchema = z.enum([
  "run_batch_ideation",
  "run_full_pipeline",
  "regenerate_stage",
  "render_video",
  "publish_social",
]);
export type JobType = z.infer<typeof JobTypeSchema>;
