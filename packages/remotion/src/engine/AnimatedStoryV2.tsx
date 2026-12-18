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
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type {
  CharacterEmotion,
  CharacterPose,
  RemotionSceneProp,
  RemotionVideoProps,
  SfxCue,
  StoryAtmosphere,
  WeatherEffect,
  WordTiming,
} from "@video-gen/shared";
import { AlexRigV2, computeLipSyncOpen } from "./AlexRigV2.js";
import { AnimatedCaptionsV2 } from "./AnimatedCaptionsV2.js";
import { BiomeForeground, BiomeBackStage, type StageCamera } from "./BiomeStage.js";
import { MotionGraphicsOverlay } from "./MotionGraphicsOverlay.js";
import { StageColorGrade, WeatherAndFx } from "./WeatherAndFx.js";
import { clamp, easeInOut, lerp } from "./math.js";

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
  words: WordTiming[];
  width: number;
  height: number;
}> = ({ scene, words, width, height }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const duration = Math.max(1, scene.endFrame - scene.startFrame);
  const ratio = clamp(frame / duration);
  const globalFrame = scene.startFrame + frame;
  const currentMs = (globalFrame / fps) * 1000;
  const speechOpen = computeLipSyncOpen(words, currentMs);

  const anim = scene.animation ?? {
    narratorVisible: false,
    character: "alex" as const,
    characterPose: "explaining" as const,
    emotion: "calm" as const,
    actors: [],
    visualStyle: "vector_characters" as const,
    celestialBody: "sun_rays" as const,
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

  // Resolve active keyframe beat inside this scene (supports intra-scene pose/emotion shifts)
  const beats = anim.actionBeats ?? [];
  let activeBeat = beats[0];
  for (let i = 0; i < beats.length; i++) {
    if (ratio >= beats[i]!.atRatio) activeBeat = beats[i];
  }

  const atmosphere: StoryAtmosphere = anim.atmosphere ?? inferAtmosphereFromMood(anim.mood);
  const wind = activeBeat?.wind ?? anim.windIntensity ?? (atmosphere === "nature_horizon" ? 0.35 : 0.25);
  const quake = activeBeat?.quake ?? anim.quakeIntensity ?? (anim.cameraMove === "shake_impact" ? 0.85 : 0);
  const weather = inferWeather(atmosphere, anim.weather);
  const timeMood = anim.timeMood ?? (anim.mood === "dramatic" || anim.mood === "energy" ? 0.55 : 0.15);

  const actors =
    anim.actors && anim.actors.length > 0
      ? anim.actors
      : [
          {
            id: "alex-lead",
            archetype: "alex" as const,
            pose: (activeBeat?.pose ?? anim.characterPose ?? "explaining") as CharacterPose,
            emotion: (activeBeat?.emotion ?? anim.emotion ?? "calm") as CharacterEmotion,
            handProp: "none" as const,
            xPercent: 50,
            yPercent: 68,
            scale: 1,
            flipX: false,
          },
        ];

  const leadActor = actors[0]!;
  const leadPose: CharacterPose = (activeBeat?.pose ?? leadActor.pose ?? anim.characterPose ?? "explaining") as CharacterPose;
  const isRunning = leadPose === "running" || anim.shotType === "dynamic_action";
  const isWalking = leadPose === "walking";
  const isMoving = isRunning || isWalking;

  // Virtual world coordinates anchored so 9:16, 16:9, and 1:1 all frame cleanly
  const isWide = width > height;
  const groundY = isWide ? height * 0.82 : height * 0.74;
  const worldSpeed = isRunning ? 38 : isWalking ? 13 : 2.2;
  const camX = globalFrame * worldSpeed;

  const camMove = activeBeat?.cameraMove ?? anim.cameraMove ?? "parallax_float";
  const baseZoom =
    anim.shotType === "close_up"
      ? 1.52
      : anim.shotType === "establishing_wide"
        ? 0.86
        : anim.shotType === "low_angle_hero"
          ? 1.18
          : 1.0;

  const moveZoomDelta =
    camMove === "punch_in"
      ? interpolate(ratio, [0, 1], [0.94, 1.16], { easing: easeInOut })
      : camMove === "zoom_out"
        ? interpolate(ratio, [0, 1], [1.18, 0.94], { easing: easeInOut })
        : 1.0;

  const zoom = baseZoom * moveZoomDelta;
  const panOffsetX =
    camMove === "pan_left"
      ? interpolate(ratio, [0, 1], [90, -90])
      : camMove === "pan_right"
        ? interpolate(ratio, [0, 1], [-90, 90])
        : 0;
  const camY =
    leadPose === "looking_up"
      ? interpolate(ratio, [0, 0.5, 1], [0, 180, 120])
      : 8 * Math.sin(frame * 0.04);

  const shakeAmp = quake * 22 + (anim.visualFx === "shockwave_ring" ? 6 : 0);
  const shakeX = shakeAmp * noise2D("sx", globalFrame * 0.75, 1) + 2.5 * Math.sin(globalFrame * 0.06);
  const shakeY = shakeAmp * noise2D("sy", globalFrame * 0.75, 2) + 2.5 * Math.cos(globalFrame * 0.08);
  const roll = quake * 1.4 * noise2D("sr", globalFrame * 0.5, 3);

  const focusX = width * (leadActor.xPercent / 100);
  const focusY = anim.shotType === "close_up" ? groundY - 340 : groundY - 220;

  const cam: StageCamera = {
    camX,
    camY,
    zoom,
    focusX,
    focusY,
    outX: width * 0.5 + panOffsetX,
    outY: anim.shotType === "close_up" ? height * 0.54 : height * 0.62,
    shakeX,
    shakeY,
    roll,
  };

  const camTransform = `translate(${cam.outX + cam.shakeX} ${cam.outY + cam.shakeY}) rotate(${cam.roll}) scale(${cam.zoom}) translate(${-cam.focusX} ${-cam.focusY})`;
  const flash = anim.visualFx === "lightning" && frame % 28 < 3 ? 0.55 : anim.visualFx === "light_burst" && frame < 10 ? (1 - frame / 10) * 0.35 : 0;

  const badgeText = activeBeat?.callout || anim.calloutBadge;
  const badgePop = spring({ frame, fps, config: { damping: 14, stiffness: 180 } });

  return (
    <AbsoluteFill style={{ backgroundColor: "#0b0f24" }}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ position: "absolute", inset: 0 }}>
        <g transform={camTransform}>
          <BiomeBackStage
            frame={globalFrame}
            atmosphere={atmosphere}
            celestialBody={anim.celestialBody ?? "sun_rays"}
            timeMood={timeMood}
            wind={wind}
            quake={quake}
            groundY={groundY}
            cam={cam}
          />

          <g transform={`translate(0 ${cam.camY})`}>
            {/* Contact shadow + Characters */}
            {actors.map((actor, idx) => {
              const ax = width * (actor.xPercent / 100);
              const pose = (idx === 0 ? leadPose : actor.pose) as CharacterPose;
              const emotion = (idx === 0 && activeBeat?.emotion ? activeBeat.emotion : actor.emotion ?? anim.emotion ?? "calm") as CharacterEmotion;
              const charScale = (actor.scale ?? 1) * (isWide ? 0.78 : 0.94);
              const isLead = idx === 0;
              return (
                <g key={actor.id}>
                  <ellipse
                    cx={ax + 12}
                    cy={groundY + 10}
                    rx={125 * charScale}
                    ry={18 * charScale}
                    fill="#120922"
                    opacity={0.32}
                  />
                  <AlexRigV2
                    frame={globalFrame + idx * 11}
                    x={ax}
                    groundY={groundY}
                    pose={pose}
                    emotion={emotion}
                    mood={timeMood}
                    wind={wind}
                    quake={quake}
                    speechOpen={isLead ? speechOpen : 0}
                    flipX={actor.flipX}
                    scale={charScale}
                    handProp={actor.handProp}
                    accentTint={actor.archetype === "alex" ? undefined : actor.accentTint || "#7c3aed"}
                    idPrefix={`act-${scene.id}-${idx}`}
                  />
                </g>
              );
            })}
          </g>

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

          <BiomeForeground
            frame={globalFrame}
            atmosphere={atmosphere}
            timeMood={timeMood}
            wind={wind}
            cam={cam}
          />
        </g>

        {/* Screen-space Motion Graphics (anchored cleanly without distortion) */}
        <MotionGraphicsOverlay
          localFrame={frame}
          durationInFrames={duration}
          spec={anim.motionGraphic}
          sceneProp={anim.sceneProp}
          propText={anim.propText}
          accentColor={anim.accentColor || "#FACC15"}
          viewportWidth={width}
          viewportHeight={height}
        />

        {/* Optional concise chapter badge */}
        {badgeText && (
          <g transform={`translate(${width * 0.5} ${Math.round(height * 0.08)}) scale(${0.75 + 0.25 * badgePop})`} opacity={badgePop}>
            <rect x={-210} y={-34} width={420} height={68} rx={34} fill="#0d1230" fillOpacity={0.86} stroke={anim.accentColor || "#FACC15"} strokeWidth={4} />
            <text x={0} y={10} textAnchor="middle" fill="#ffffff" fontSize={30} fontWeight={900}>
              {badgeText.slice(0, 28)}
            </text>
          </g>
        )}

        <StageColorGrade timeMood={timeMood} flash={flash} width={width} height={height} />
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
                  words={props.words}
                  width={props.width}
                  height={props.height}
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
