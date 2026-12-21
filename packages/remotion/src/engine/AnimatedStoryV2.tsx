import React from "react";
import { noise2D } from "@remotion/noise";
import { ding, uiSwitch, vineBoom, whip, whoosh } from "@remotion/sfx";
import { TransitionSeries, springTiming } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { slide } from "@remotion/transitions/slide";
import { wipe } from "@remotion/transitions/wipe";
import {
  AbsoluteFill,
  Audio,
  Img,
  OffthreadVideo,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  resolvePhraseTriggerFrame,
  sanitizeVectorSvg,
  type RemotionSceneProp,
  type RemotionVideoProps,
  type SfxCue,
  type StoryAtmosphere,
  type WeatherEffect,
  type WordTiming,
} from "@video-gen/shared";
import { AnimatedStageBackdrop } from "../components/AnimatedStageBackdrop.js";
import { SvgMotionStyleBackdrop } from "../components/SvgMotionStyles.js";
import { AnimatedCaptionsV2 } from "./AnimatedCaptionsV2.js";
import { type StageCamera } from "./BiomeStage.js";
import { MotionGraphicsOverlay } from "./MotionGraphicsOverlay.js";
import { MultiLayerSvgStage } from "./MultiLayerSvgStage.js";
import { StageColorGrade, WeatherAndFx } from "./WeatherAndFx.js";
import { clamp, easeInOut } from "./math.js";

const TRANSITION_FRAMES = 8;

function getSfxSrc(cue?: SfxCue): string | null {
  switch (cue) {
    case "whoosh": return whoosh;
    case "whip": return whip;
    case "ding": return ding;
    case "vineBoom": return vineBoom;
    case "uiSwitch": return uiSwitch;
    default: return null;
  }
}

function inferWeather(atmosphere: StoryAtmosphere, explicit?: WeatherEffect): WeatherEffect {
  if (explicit) return explicit;
  if (atmosphere === "nature_horizon") return "leaves";
  if (atmosphere === "dawn_battle" || atmosphere === "night_camp") return "embers";
  if (atmosphere === "sacred_light" || atmosphere === "space_cosmos") return "sparks";
  return "windy";
}

function inferAtmosphereFromMood(mood: string): StoryAtmosphere {
  switch (mood) {
    case "celestial": return "sacred_light";
    case "tech": return "city_modern";
    case "mystery": return "night_camp";
    case "nature": return "nature_horizon";
    case "energy": return "dawn_battle";
    default: return "ancient_gate";
  }
}

const StorySceneV2: React.FC<{
  scene: RemotionSceneProp;
  sceneIndex: number;
  words: WordTiming[];
  width: number;
  height: number;
  captionsAtTop: boolean;
}> = ({ scene, sceneIndex, words, width, height, captionsAtTop }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const duration = Math.max(1, scene.endFrame - scene.startFrame);
  const ratio = clamp(frame / duration);
  const globalFrame = scene.startFrame + frame;

  const anim = scene.animation ?? {
    narratorVisible: false,
    character: "none" as const,
    characterPose: "explaining" as const,
    emotion: "calm" as const,
    actors: [],
    visualStyle: "flat_vector" as const,
    celestialBody: "none" as const,
    sceneProp: "none" as const,
    crowdCount: 0,
    svgMotif: "story_spark" as const,
    infographicData: [],
    shotType: "medium_shot" as const,
    mood: "dramatic" as const,
    accentColor: "#FACC15",
    cameraMove: "parallax_float" as const,
    sfxCue: "whoosh" as const,
    visualFx: "none" as const,
    actionBeats: [],
  };

  const beats = anim.actionBeats ?? [];
  let activeBeat = beats[0];
  for (let i = 0; i < beats.length; i++) {
    if (ratio >= beats[i]!.atRatio) activeBeat = beats[i];
  }

  const atmosphere: StoryAtmosphere = anim.atmosphere ?? inferAtmosphereFromMood(anim.mood);
  const wind = activeBeat?.wind ?? anim.windIntensity ?? (atmosphere === "nature_horizon" ? 0.35 : 0.2);
  const quake = activeBeat?.quake ?? anim.quakeIntensity ?? (anim.cameraMove === "shake_impact" ? 0.85 : 0);
  const weather = inferWeather(atmosphere, anim.weather);
  const timeMood = anim.timeMood ?? (anim.mood === "dramatic" || anim.mood === "energy" ? 0.45 : 0.15);

  const isWide = width > height;
  const groundY = isWide ? height * 0.82 : height * 0.74;
  const isRunning = anim.shotType === "dynamic_action" || anim.svgMotion === "walk_bob";
  const isMoving = isRunning;
  const camX = globalFrame * (isRunning ? 28 : 4);

  const camMove = activeBeat?.cameraMove ?? anim.cameraMove ?? "parallax_float";
  const baseZoom =
    anim.shotType === "close_up"
      ? 1.18
      : anim.shotType === "establishing_wide"
        ? 0.98
        : anim.shotType === "low_angle_hero"
          ? 1.08
          : 1.02;

  const moveZoomDelta =
    camMove === "punch_in"
      ? interpolate(ratio, [0, 1], [0.97, 1.14], { easing: easeInOut })
      : camMove === "zoom_out"
        ? interpolate(ratio, [0, 1], [1.14, 0.98], { easing: easeInOut })
        : 1.0;

  const zoom = baseZoom * moveZoomDelta;
  const panOffsetX =
    camMove === "pan_left"
      ? interpolate(ratio, [0, 1], [44, -44])
      : camMove === "pan_right"
        ? interpolate(ratio, [0, 1], [-44, 44])
        : noise2D("pan-float", globalFrame * 0.012, sceneIndex) * 14;

  const shakeAmp = quake * 18 + (anim.visualFx === "shockwave_ring" ? 6 : 0);
  const shakeX = shakeAmp * noise2D("sx", globalFrame * 0.75, 1);
  const shakeY = shakeAmp * noise2D("sy", globalFrame * 0.75, 2);
  const roll = quake * 1.2 * noise2D("sr", globalFrame * 0.5, 3);

  const cam: StageCamera = {
    camX,
    camY: 0,
    zoom,
    focusX: width * 0.5,
    focusY: height * 0.5,
    outX: width * 0.5 + panOffsetX,
    outY: height * 0.5,
    shakeX,
    shakeY,
    roll,
  };

  const flash =
    anim.visualFx === "lightning" && frame % 28 < 3
      ? 0.55
      : anim.visualFx === "light_burst" && frame < 10
        ? (1 - frame / 10) * 0.35
        : 0;

  const minEntryFrame = sceneIndex > 0 ? Math.min(8, Math.max(2, Math.floor(duration * 0.1))) : 0;
  const badgeText = activeBeat?.callout || anim.calloutBadge;
  const phraseTriggerFrame = resolvePhraseTriggerFrame({
    words,
    sceneStartMs: (scene.startFrame / fps) * 1000,
    sceneEndMs: (scene.endFrame / fps) * 1000,
    triggerPhrase: anim.triggerPhrase || badgeText || anim.motionGraphic?.title,
    fps,
    defaultDelayFrames: minEntryFrame,
    minFrame: minEntryFrame,
  });
  const badgeActiveFrame = frame - phraseTriggerFrame;
  const badgePop =
    badgeActiveFrame < 0
      ? 0
      : spring({ frame: badgeActiveFrame, fps, config: { damping: 14, stiffness: 180 } });

  const hasExternalMedia = Boolean(
    scene.assetUrl &&
      scene.assetType !== "gradient" &&
      !scene.assetUrl.startsWith("gradient://"),
  );
  const hasRealInfographic =
    anim.visualStyle === "infographics" && (anim.infographicData?.length ?? 0) > 0;
  const hasSvgLayers = Boolean(
    sanitizeVectorSvg(anim.sceneBackgroundSvg ?? "") ||
      sanitizeVectorSvg(anim.midgroundSvg ?? "") ||
      sanitizeVectorSvg(anim.svgMarkup ?? "") ||
      sanitizeVectorSvg(anim.foregroundSvg ?? ""),
  );

  return (
    <AbsoluteFill style={{ backgroundColor: "#070b1a" }}>
      {hasExternalMedia ? (
        <AbsoluteFill style={{ transform: `translate3d(${panOffsetX + shakeX}px, ${shakeY}px, 0) scale(${zoom})` }}>
          {scene.assetType === "video" ? (
            <OffthreadVideo src={scene.assetUrl} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          ) : (
            <Img src={scene.assetUrl} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          )}
        </AbsoluteFill>
      ) : hasRealInfographic ? (
        <SvgMotionStyleBackdrop
          visualStyle="infographics"
          motif={anim.svgMotif || "story_spark"}
          mood={anim.mood}
          accentColor={anim.accentColor}
          infographicTitle={anim.infographicTitle}
          infographicData={anim.infographicData}
          hasActors={false}
          suppressMotif={false}
        />
      ) : hasSvgLayers ? (
        <MultiLayerSvgStage
          sceneId={`${scene.id}-${sceneIndex}`}
          width={width}
          height={height}
          backgroundSvg={anim.sceneBackgroundSvg}
          midgroundSvg={anim.midgroundSvg}
          subjectSvg={anim.svgMarkup}
          foregroundSvg={anim.foregroundSvg}
          svgMotion={anim.svgMotion}
          camPanX={panOffsetX}
          camZoom={zoom}
          shakeX={shakeX}
          shakeY={shakeY}
          rollDeg={roll}
          captionsAtTop={captionsAtTop}
        />
      ) : (
        <AnimatedStageBackdrop mood={anim.mood} accentColor={anim.accentColor || "#FACC15"} />
      )}

      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 24 }}
      >
        <WeatherAndFx
          frame={globalFrame}
          atmosphere={atmosphere}
          timeMood={timeMood}
          weather={weather}
          wind={wind}
          quake={quake}
          isMoving={isMoving}
          isRunning={isRunning}
          groundY={groundY}
          visualFx={anim.visualFx ?? "none"}
          accentColor={anim.accentColor || "#FACC15"}
          cam={cam}
        />

        <MotionGraphicsOverlay
          localFrame={frame}
          durationInFrames={duration}
          triggerOffsetFrames={phraseTriggerFrame}
          spec={anim.motionGraphic}
          sceneProp={anim.sceneProp}
          propText={anim.propText}
          accentColor={anim.accentColor || "#FACC15"}
          viewportWidth={width}
          viewportHeight={height}
        />

        {badgeText && badgePop > 0.01 && (
          <g
            transform={`translate(${width * 0.5} ${Math.round(captionsAtTop ? height * 0.19 : height * 0.08)}) scale(${0.75 + 0.25 * badgePop})`}
            opacity={badgePop}
          >
            <rect
              x={-220}
              y={-34}
              width={440}
              height={68}
              rx={34}
              fill="#0d1230"
              fillOpacity={0.86}
              stroke={anim.accentColor || "#FACC15"}
              strokeWidth={4}
            />
            <text x={0} y={10} textAnchor="middle" fill="#ffffff" fontSize={28} fontWeight={900}>
              {badgeText.slice(0, 28)}
            </text>
          </g>
        )}

        <StageColorGrade
          timeMood={timeMood}
          flash={flash}
          width={width}
          height={height}
          idPrefix={`sc-${scene.id}-${sceneIndex}`}
        />
      </svg>
    </AbsoluteFill>
  );
};

/**
 * Full 2.5D animated storytelling composition powered by AlexRigV2 + BiomeStage + MotionGraphicsOverlay.
 */
export const AnimatedStoryV2: React.FC<RemotionVideoProps> = (props) => {
  const frame = useCurrentFrame();
  const totalFrames = Math.max(1, props.durationInFrames);
  const retentionPct = clamp((frame / totalFrames) * 100, 0, 100);

  const scenes: RemotionSceneProp[] =
    props.scenes.length > 0
      ? props.scenes
      : [
          {
            id: "default-v2",
            startFrame: 0,
            endFrame: props.durationInFrames,
            assetType: "gradient",
            assetUrl: "gradient://0",
            fallbackColors: ["#0f172a", "#312e81"],
            transition: "fade",
            pixelEffect: false,
          },
        ];

  const captionAtTop = props.subtitleStyle.position === "top";

  return (
    <AbsoluteFill style={{ backgroundColor: "#090d1e" }}>
      <TransitionSeries>
        {scenes.map((scene, idx) => {
          const baseDuration = Math.max(15, scene.endFrame - scene.startFrame);
          const isLast = idx === scenes.length - 1;
          const seqDuration = isLast ? baseDuration : baseDuration + TRANSITION_FRAMES;
          const presentation =
            scene.transition === "slide"
              ? slide({ direction: idx % 2 === 0 ? "from-right" : "from-left" })
              : scene.transition === "fade"
                ? fade()
                : wipe({ direction: "from-left" });

          return (
            <React.Fragment key={scene.id}>
              <TransitionSeries.Sequence durationInFrames={seqDuration}>
                <StorySceneV2
                  scene={scene}
                  sceneIndex={idx}
                  words={props.words}
                  width={props.width}
                  height={props.height}
                  captionsAtTop={captionAtTop}
                />
              </TransitionSeries.Sequence>
              {!isLast && (
                <TransitionSeries.Transition
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  presentation={presentation as any}
                  timing={springTiming({
                    config: { damping: 200 },
                    durationInFrames: TRANSITION_FRAMES,
                  })}
                />
              )}
            </React.Fragment>
          );
        })}
      </TransitionSeries>

      {(props.sfxVolume ?? 0.28) > 0 &&
        scenes.map((scene, idx) => {
          const sfxSrc = getSfxSrc(scene.animation?.sfxCue);
          if (!sfxSrc) return null;
          return (
            <Sequence key={`sfx-${scene.id}-${idx}`} from={Math.max(0, scene.startFrame)} durationInFrames={45}>
              <Audio src={sfxSrc} volume={props.sfxVolume ?? 0.28} />
            </Sequence>
          );
        })}

      {/* Retention progress bar */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: 8,
          backgroundColor: "rgba(255,255,255,0.14)",
          zIndex: 50,
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${retentionPct}%`,
            background: "linear-gradient(90deg, #F59E0B, #FACC15)",
          }}
        />
      </div>

      {props.audioUrl && <Audio src={props.audioUrl} volume={1} />}
      {props.musicUrl && <Audio src={props.musicUrl} volume={props.musicVolume ?? 0.14} loop />}

      <AnimatedCaptionsV2
        words={props.words}
        style={props.subtitleStyle}
        width={props.width}
        height={props.height}
      />
    </AbsoluteFill>
  );
};
