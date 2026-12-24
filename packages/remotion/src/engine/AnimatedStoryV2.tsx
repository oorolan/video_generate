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
  regionToXPercent,
  resolvePhraseTriggerFrame,
  sanitizeVectorSvg,
  type CharacterArchetype,
  type CharacterEmotion,
  type CharacterPose,
  type RemotionSceneProp,
  type RemotionVideoProps,
  type ScenePropSlot,
  type ScreenRegion,
  type SfxCue,
  type StoryAtmosphere,
  type WeatherEffect,
  type WordTiming,
} from "@video-gen/shared";
import { SvgMotionStyleBackdrop } from "../components/SvgMotionStyles.js";
import { computeLipSyncOpen } from "./AlexRigV2.js";
import { AnimatedCaptionsV2 } from "./AnimatedCaptionsV2.js";
import { BiomeBackStage, BiomeForeground, type StageCamera } from "./BiomeStage.js";
import { EditorialSilhouette } from "./EditorialSilhouette.js";
import { MotionGraphicsOverlay } from "./MotionGraphicsOverlay.js";
import { MultiLayerSvgStage } from "./MultiLayerSvgStage.js";
import { PropInteractionStage } from "./PropInteractionStage.js";
import { StageColorGrade, WeatherAndFx } from "./WeatherAndFx.js";
import { clamp, easeInOut, easeOut, lerp } from "./math.js";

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

function inferWeather(_atmosphere: StoryAtmosphere, explicit?: WeatherEffect): WeatherEffect {
  return explicit ?? "clear";
}

function inferAtmosphereFromMood(mood: string): StoryAtmosphere {
  switch (mood) {
    case "celestial": return "sacred_light";
    case "tech": return "cyber_grid";
    case "mystery": return "space_cosmos";
    case "nature": return "nature_horizon";
    default: return "studio_minimal";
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
  const currentMs = (globalFrame / fps) * 1000;
  const speechOpen = computeLipSyncOpen(words, currentMs);

  const anim = scene.animation ?? {
    narratorVisible: false,
    character: "none" as const,
    characterPose: "explaining" as const,
    emotion: "calm" as const,
    actors: [],
    visualStyle: "flat_vector" as const,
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

  // Resolve active intra-scene keyframe beat
  const beats = anim.actionBeats ?? [];
  let activeBeat = beats[0];
  for (let i = 0; i < beats.length; i++) {
    if (ratio >= beats[i]!.atRatio) activeBeat = beats[i];
  }

  const atmosphere: StoryAtmosphere = anim.atmosphere ?? inferAtmosphereFromMood(anim.mood);
  const wind = activeBeat?.wind ?? anim.windIntensity ?? 0.14;
  const quake = 0;
  const weather = inferWeather(atmosphere, anim.weather);
  const timeMood = anim.timeMood ?? 0.12;

  // Build actors ONLY when explicit actors or character entities exist (never force Alex)
  const charEntities = (anim.entities ?? []).filter((e) => e.kind === "character");
  const actors =
    anim.actors && anim.actors.length > 0
      ? anim.actors.filter((a) => a.archetype !== "none")
      : charEntities.length > 0
        ? charEntities.map((ent, idx) => ({
            id: ent.id || `ent-${idx}`,
            archetype: (ent.archetype && ent.archetype !== "none" && ent.archetype !== "alex"
              ? ent.archetype
              : "narrator") as CharacterArchetype,
            pose: (ent.pose ?? anim.characterPose ?? "explaining") as CharacterPose,
            emotion: (ent.emotion ?? anim.emotion ?? "calm") as CharacterEmotion,
            handProp: "none" as const,
            xPercent: regionToXPercent(ent.region),
            yPercent: 70,
            scale: idx === 0 ? 1 : 0.92,
            flipX: ent.region === "right" || ent.region === "upper_right",
            accentTint: undefined,
          }))
        : anim.character && anim.character !== "none" && anim.character !== "alex"
          ? [
              {
                id: "lead-char",
                archetype: anim.character as CharacterArchetype,
                pose: (activeBeat?.pose ?? anim.characterPose ?? "explaining") as CharacterPose,
                emotion: (activeBeat?.emotion ?? anim.emotion ?? "calm") as CharacterEmotion,
                handProp: "none" as const,
                xPercent: 48,
                yPercent: 70,
                scale: 1,
                flipX: false,
                accentTint: undefined,
              },
            ]
          : [];

  const leadActor = actors[0];
  const leadPose = (activeBeat?.pose ?? leadActor?.pose ?? anim.characterPose ?? "explaining") as CharacterPose;
  const isRunning = leadActor ? (leadPose === "running" || anim.shotType === "dynamic_action") : anim.svgMotion === "walk_bob";
  const isWalking = leadActor ? leadPose === "walking" : false;
  const isMoving = isRunning || isWalking;

  const isWide = width > height;
  const groundY = isWide ? height * 0.82 : height * 0.74;

  // Multi-axis 2.5D camera beats (smooth single editorial trajectory on SVG scenes, avoiding whiplash reversals)
  const isMultiLayerScene = Boolean(anim.sceneBackgroundSvg || anim.midgroundSvg || anim.svgMarkup);
  const camBeats = anim.cameraBeats ?? [];
  const primaryCamBeat =
    isMultiLayerScene && camBeats.length > 1
      ? { ...camBeats[0]!, startRatio: 0, endRatio: 1 }
      : undefined;
  const activeCamBeat =
    primaryCamBeat ??
    (camBeats.find((cb) => ratio >= cb.startRatio && ratio <= cb.endRatio) ?? camBeats[camBeats.length - 1]);
  const camIntent = anim.cameraIntent;
  const camMove = activeBeat?.cameraMove ?? activeCamBeat?.move ?? camIntent?.move ?? anim.cameraMove ?? "parallax_float";
  const windowStart = activeCamBeat?.startRatio ?? camIntent?.startRatio ?? 0;
  const windowEnd = activeCamBeat?.endRatio ?? camIntent?.endRatio ?? 1;
  const camRatio = clamp((ratio - windowStart) / Math.max(0.15, windowEnd - windowStart));
  const rawStrength = activeCamBeat?.strength ?? camIntent?.strength ?? 0.65;
  const camStrength = isMultiLayerScene ? Math.min(0.85, rawStrength) : rawStrength;

  const baseZoom = isMultiLayerScene
    ? anim.shotType === "close_up"
      ? 1.07
      : camMove === "pan_left" || camMove === "pan_right" || camMove === "tilt_up" || camMove === "tilt_down"
        ? 1.04
        : 1.0
    : anim.shotType === "close_up"
      ? 1.32
      : anim.shotType === "establishing_wide"
        ? 0.96
        : anim.shotType === "low_angle_hero"
          ? 1.14
          : camMove === "pan_left" || camMove === "pan_right" || camMove === "tilt_up" || camMove === "tilt_down"
            ? 1.12
            : 1.02;

  const zoomSpan = isMultiLayerScene ? 0.11 : 0.28;
  const moveZoomDelta =
    camMove === "dolly_forward"
      ? interpolate(camRatio, [0, 1], [1.0, 1.0 + zoomSpan * camStrength], { easing: easeInOut })
      : camMove === "punch_in"
        ? interpolate(camRatio, [0, 1], [1.0, 1.0 + zoomSpan * 0.85 * camStrength], { easing: easeInOut })
        : camMove === "zoom_out" || camMove === "pull_back"
          ? interpolate(camRatio, [0, 1], [1.0 + zoomSpan * 0.85 * camStrength, 0.99], { easing: easeInOut })
          : 1.0;

  // Gentle hook emphasis without jarring pop
  const hookBoost =
    sceneIndex === 0 && (anim.hookImpact ?? true) && frame < 14
      ? interpolate(frame, [0, 14], [isMultiLayerScene ? 0.05 : 0.1, 0], { easing: easeOut })
      : 0;
  const zoomThroughBoost =
    anim.semanticTransition === "zoom_through" && frame < 10
      ? interpolate(frame, [0, 10], [isMultiLayerScene ? 0.05 : 0.12, 0], { easing: easeOut })
      : 0;
  const whipPanOffset =
    !isMultiLayerScene && anim.semanticTransition === "whip_pan" && frame < 8
      ? interpolate(frame, [0, 8], [width * 0.18, 0], { easing: easeOut })
      : 0;

  const zoom = baseZoom * moveZoomDelta + hookBoost + zoomThroughBoost;

  const panMax = isMultiLayerScene ? 76 : 150;
  const panFloatAmp = isMultiLayerScene ? 5 : 12;
  const panOffsetX =
    (camMove === "pan_left"
      ? interpolate(camRatio, [0, 1], [panMax * camStrength, -panMax * camStrength], { easing: easeInOut })
      : camMove === "pan_right"
        ? interpolate(camRatio, [0, 1], [-panMax * camStrength, panMax * camStrength], { easing: easeInOut })
        : noise2D("pan-float", globalFrame * 0.009, sceneIndex) * panFloatAmp) + whipPanOffset;

  const tiltMax = isMultiLayerScene ? 48 : 110;
  const tiltOffsetY =
    camMove === "tilt_up"
      ? interpolate(camRatio, [0, 1], [-tiltMax * camStrength, tiltMax * camStrength], { easing: easeInOut })
      : camMove === "tilt_down"
        ? interpolate(camRatio, [0, 1], [tiltMax * camStrength, -tiltMax * camStrength], { easing: easeInOut })
        : leadPose === "looking_up"
          ? interpolate(ratio, [0, 0.5, 1], [0, 120, 70])
          : (isMultiLayerScene ? 3 : 6) * Math.sin(frame * 0.03);

  const worldSpeed = isRunning ? 38 : isWalking ? 14 : 3.2;
  const panWorldShift =
    camMove === "pan_left"
      ? interpolate(camRatio, [0, 1], [-220 * camStrength, 220 * camStrength], { easing: easeInOut })
      : camMove === "pan_right"
        ? interpolate(camRatio, [0, 1], [220 * camStrength, -220 * camStrength], { easing: easeInOut })
        : 0;
  const camX = globalFrame * worldSpeed + panWorldShift;
  const camY = tiltOffsetY;

  const shakeX = 0;
  const shakeY = 0;
  const roll = 0;

  const propEntity = (anim.entities ?? []).find((e) => e.kind === "object" || e.kind === "graphic");
  const propRegion: ScreenRegion =
    propEntity?.region ?? (leadActor && leadActor.xPercent < 44 ? "upper_right" : "upper_left");

  const resolvedPropSlots: ScenePropSlot[] =
    anim.svgProps && anim.svgProps.length > 0
      ? anim.svgProps
      : anim.svgMarkup && (!anim.motionGraphic || anim.motionGraphic.kind === "none")
        ? [
            {
              id: `legacy-${scene.id}`,
              label: anim.entities?.find((e) => e.kind === "object")?.label || "objeto",
              region: propRegion,
              xPercent: propRegion === "left" || propRegion === "upper_left" ? 32 : propRegion === "right" || propRegion === "upper_right" ? 68 : 50,
              yPercent: propRegion.startsWith("upper") ? 36 : actors.length > 0 ? 44 : 46,
              scale: 1,
              motion: anim.svgMotion ?? "float",
              svgMarkup: anim.svgMarkup,
            },
          ]
        : [];

  const targetRegion = activeCamBeat?.targetRegion ?? camIntent?.targetRegion ?? propRegion;
  const defaultFocusX = leadActor?.xPercent ?? resolvedPropSlots[0]?.xPercent ?? 50;
  const focusXPercent =
    activeCamBeat || camIntent
      ? lerp(defaultFocusX, regionToXPercent(targetRegion), 0.72)
      : defaultFocusX;
  const focusX = width * (focusXPercent / 100);
  const focusY =
    targetRegion.startsWith("upper")
      ? height * 0.38
      : actors.length === 0 && resolvedPropSlots.length > 0
        ? height * 0.46
        : anim.shotType === "close_up"
          ? groundY - 260
          : groundY - 190;

  const cam: StageCamera = {
    camX,
    camY,
    zoom,
    focusX,
    focusY,
    outX: width * 0.5 + panOffsetX,
    outY: anim.shotType === "close_up" ? height * 0.52 : height * 0.58 + tiltOffsetY * 0.38,
    shakeX,
    shakeY,
    roll,
  };

  const camTransform = `translate(${cam.outX + cam.shakeX} ${cam.outY + cam.shakeY}) rotate(${cam.roll}) scale(${cam.zoom}) translate(${-cam.focusX} ${-cam.focusY})`;

  const flash = 0;

  // Trigger timing synchronized to actual spoken triggerPhrase
  const minEntryFrame = sceneIndex > 0 ? Math.min(8, Math.max(2, Math.floor(duration * 0.1))) : 0;
  const badgeText = activeBeat?.callout || anim.calloutBadge;

  const rawPhraseTriggerFrame = resolvePhraseTriggerFrame({
    words,
    sceneStartMs: (scene.startFrame / fps) * 1000,
    sceneEndMs: (scene.endFrame / fps) * 1000,
    triggerPhrase: anim.triggerPhrase || badgeText || anim.motionGraphic?.title,
    fps,
    defaultDelayFrames: minEntryFrame,
    minFrame: minEntryFrame,
  });
  // Cap entry delay at ~42% of scene duration so charts/badges always remain readable
  const phraseTriggerFrame = Math.min(
    rawPhraseTriggerFrame,
    Math.max(minEntryFrame, Math.floor(duration * 0.42)),
  );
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
  const videoZoomEffect = scene.videoCameraEffect ?? "none";
  const imageCamMode =
    camMove === "pull_back" || camMove === "zoom_out" || scene.transition === "zoom_out"
      ? "zoom_out"
      : camMove === "pan_left"
        ? "pan_left"
        : camMove === "pan_right"
          ? "pan_right"
          : camMove === "punch_in"
            ? "punch_in"
            : sceneIndex % 3 === 1
              ? "zoom_out"
              : sceneIndex % 3 === 2
                ? "pan_left"
                : "zoom_in";

  const externalScale =
    scene.assetType === "video"
      ? videoZoomEffect === "punch_in"
        ? interpolate(Math.min(frame, 10), [0, 10], [1.0, 1.09], { easing: easeOut })
        : videoZoomEffect === "slow_zoom_in"
          ? interpolate(ratio, [0, 1], [1.0, 1.08], { easing: easeInOut })
          : videoZoomEffect === "slow_zoom_out"
            ? interpolate(ratio, [0, 1], [1.08, 1.0], { easing: easeInOut })
            : (scene.jumpCutZoom ?? 1)
      : scene.assetType === "image"
        ? imageCamMode === "zoom_out"
          ? interpolate(ratio, [0, 1], [1.09, 1.0], { easing: easeInOut })
          : imageCamMode === "punch_in"
            ? interpolate(Math.min(frame, 14), [0, 14], [1.0, 1.08], { easing: easeOut })
            : imageCamMode === "pan_left" || imageCamMode === "pan_right"
              ? 1.08
              : interpolate(ratio, [0, 1], [1.0, 1.09], { easing: easeInOut })
        : zoom;
  const externalPanX =
    scene.assetType === "image"
      ? imageCamMode === "pan_left"
        ? interpolate(ratio, [0, 1], [24, -24], { easing: easeInOut })
        : imageCamMode === "pan_right"
          ? interpolate(ratio, [0, 1], [-24, 24], { easing: easeInOut })
          : panOffsetX * 0.1
      : 0;
  const hasRealInfographic =
    anim.visualStyle === "infographics" && (anim.infographicData?.length ?? 0) > 0;
  const hasMultiLayerSvg =
    !hasExternalMedia &&
    !hasRealInfographic &&
    Boolean(
      anim.sceneBackgroundSvg ||
        anim.midgroundSvg ||
        (anim.svgMarkup && (!anim.svgProps || anim.svgProps.length === 0)),
    );

  return (
    <AbsoluteFill style={{ backgroundColor: "#070b1a" }}>
      {hasExternalMedia ? (
        <>
          <AbsoluteFill
            style={{
              transform: `translate3d(${externalPanX.toFixed(2)}px, 0px, 0) scale(${externalScale.toFixed(4)})`,
              backgroundColor: "#000000",
            }}
          >
            {scene.assetType === "video" ? (
              <OffthreadVideo
                src={scene.assetUrl}
                startFrom={Math.max(0, Math.round((scene.trimStartSec ?? 0) * fps))}
                endAt={
                  scene.trimEndSec && scene.trimEndSec > (scene.trimStartSec ?? 0)
                    ? Math.round(scene.trimEndSec * fps)
                    : undefined
                }
                muted={!scene.preserveVideoAudio}
                volume={scene.videoVolume ?? 1}
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              <Img src={scene.assetUrl} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            )}
          </AbsoluteFill>
          <AbsoluteFill
            style={{
              pointerEvents: "none",
              background: captionsAtTop
                ? "linear-gradient(180deg, rgba(4, 7, 18, 0.62) 0%, rgba(4, 7, 18, 0.08) 28%, rgba(4, 7, 18, 0.05) 75%, rgba(4, 7, 18, 0.42) 100%)"
                : "linear-gradient(180deg, rgba(4, 7, 18, 0.26) 0%, rgba(4, 7, 18, 0.04) 24%, rgba(4, 7, 18, 0.08) 70%, rgba(4, 7, 18, 0.66) 100%)",
            }}
          />
        </>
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
          captionsAtTop={captionsAtTop}
        />
      ) : hasMultiLayerSvg ? (
        <MultiLayerSvgStage
          sceneId={scene.id}
          width={width}
          height={height}
          backgroundSvg={anim.sceneBackgroundSvg}
          midgroundSvg={anim.midgroundSvg}
          subjectSvg={anim.svgMarkup}
          foregroundSvg={anim.foregroundSvg}
          svgMotion={anim.svgMotion}
          camPanX={panOffsetX}
          camTiltY={tiltOffsetY}
          camZoom={zoom}
          shakeX={shakeX}
          shakeY={shakeY}
          rollDeg={roll}
          triggerOffsetFrames={phraseTriggerFrame}
          captionsAtTop={captionsAtTop}
          words={words}
          sceneStartMs={(scene.startFrame / fps) * 1000}
          sceneEndMs={(scene.endFrame / fps) * 1000}
          svgCueReveals={anim.svgCueReveals}
          atmosphereAccent={anim.accentColor || "#38bdf8"}
        />
      ) : null}

      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 24 }}
      >
        {!hasExternalMedia && !hasRealInfographic && !hasMultiLayerSvg && (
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
              accentColor={anim.accentColor || "#FACC15"}
            />

            <g transform={`translate(0 ${cam.camY})`}>
              {actors.map((actor, idx) => {
                const ax = width * ((actor.xPercent ?? 50) / 100);
                const pose = (idx === 0 ? leadPose : actor.pose) as CharacterPose;
                const emotion = (idx === 0 && activeBeat?.emotion
                  ? activeBeat.emotion
                  : actor.emotion ?? anim.emotion ?? "calm") as CharacterEmotion;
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
                    <EditorialSilhouette
                      frame={globalFrame + idx * 11}
                      x={ax}
                      groundY={groundY}
                      archetype={actor.archetype}
                      pose={pose}
                      emotion={emotion}
                      speechOpen={isLead ? speechOpen : 0}
                      flipX={actor.flipX}
                      scale={charScale}
                      handProp={actor.handProp}
                      accentTint={actor.accentTint}
                      idPrefix={`act-${scene.id}-${idx}`}
                    />
                  </g>
                );
              })}
            </g>

            {resolvedPropSlots.length > 0 && (
              <PropInteractionStage
                localFrame={frame}
                durationInFrames={duration}
                triggerOffsetFrames={phraseTriggerFrame}
                width={width}
                height={height}
                groundY={groundY}
                props={resolvedPropSlots}
                interaction={anim.propInteraction ?? "none"}
                accentColor={anim.accentColor || "#FACC15"}
              />
            )}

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
        )}

        {hasMultiLayerSvg && (weather !== "clear" || (anim.visualFx && anim.visualFx !== "none")) && (
          <g transform={camTransform}>
            <WeatherAndFx
              frame={globalFrame}
              atmosphere={atmosphere}
              timeMood={timeMood}
              weather={weather}
              wind={wind}
              quake={quake}
              isMoving={false}
              isRunning={false}
              groundY={groundY}
              visualFx={anim.visualFx ?? "none"}
              accentColor={anim.accentColor || "#FACC15"}
              cam={cam}
            />
          </g>
        )}

        <MotionGraphicsOverlay
          localFrame={frame}
          durationInFrames={duration}
          triggerOffsetFrames={phraseTriggerFrame}
          spec={anim.motionGraphic}
          sceneProp={anim.sceneProp}
          propText={anim.propText}
          propSvgMarkup={resolvedPropSlots.length === 0 && !hasMultiLayerSvg ? anim.svgMarkup : undefined}
          propRegion={propRegion}
          svgMotion={anim.svgMotion}
          accentColor={anim.accentColor || "#FACC15"}
          viewportWidth={width}
          viewportHeight={height}
        />

        {badgeText && badgePop > 0.01 && (() => {
          const pillW = Math.min(width * 0.86, Math.max(340, badgeText.slice(0, 30).length * 18 + 72));
          const badgeY = Math.round(captionsAtTop ? (isWide ? height * 0.86 : height * 0.885) : height * 0.08);
          return (
            <g
              transform={`translate(${width * 0.5} ${badgeY}) scale(${0.75 + 0.25 * badgePop})`}
              opacity={badgePop}
            >
              <rect
                x={-pillW / 2}
                y={-34}
                width={pillW}
                height={68}
                rx={34}
                fill="#0d1230"
                fillOpacity={0.9}
                stroke={anim.accentColor || "#FACC15"}
                strokeWidth={4}
              />
              <text x={0} y={10} textAnchor="middle" fill="#ffffff" fontSize={26} fontWeight={900}>
                {badgeText.slice(0, 30)}
              </text>
            </g>
          );
        })()}

        <StageColorGrade
          timeMood={timeMood}
          flash={flash}
          width={width}
          height={height}
          idPrefix={`sc-${scene.id}-${sceneIndex}`}
        />
      </svg>

      {scene.pipCard && (scene.pipCard.mediaUrl || scene.pipCard.svgMarkup) && (() => {
        const pipEndFrame = Math.min(duration, Math.round(fps * 7.5));
        if (frame > pipEndFrame) return null;
        const pipPop = spring({
          frame: Math.max(0, frame - 6),
          fps,
          config: { damping: 16, stiffness: 170 },
        });
        const pipExit =
          pipEndFrame > 30 && frame > pipEndFrame - 12
            ? interpolate(frame, [pipEndFrame - 12, pipEndFrame], [1, 0], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              })
            : 1;
        const pipOpacity = pipPop * pipExit;
        const cardW = isWide ? Math.round(width * 0.35) : Math.round(width * 0.46);
        const cardH = Math.round(cardW * 0.64);
        const sidePos = scene.pipCard.position === "left" ? { left: Math.round(width * 0.04) } : { right: Math.round(width * 0.04) };
        const cleanPipSvg =
          scene.pipCard.kind === "svg" && scene.pipCard.svgMarkup
            ? sanitizeVectorSvg(scene.pipCard.svgMarkup, {
                defaultViewBox: "0 0 640 420",
                idPrefix: `pipcard-${scene.id}`,
              })
            : null;
        return (
          <div
            style={{
              position: "absolute",
              ...sidePos,
              top: captionsAtTop
                ? isWide
                  ? Math.round(height * 0.25)
                  : Math.round(height * 0.26)
                : isWide
                  ? Math.round(height * 0.17)
                  : Math.round(height * 0.14),
              width: cardW,
              borderRadius: 20,
              overflow: "hidden",
              backgroundColor: "rgba(9, 13, 30, 0.92)",
              border: `2px solid ${anim.accentColor || "#38bdf8"}`,
              boxShadow: "0 20px 48px rgba(0, 0, 0, 0.52)",
              transform: `translateY(${Math.round((1 - pipPop) * 26)}px) scale(${0.92 + 0.08 * pipPop})`,
              opacity: pipOpacity,
              zIndex: 32,
              pointerEvents: "none",
            }}
          >
            <div style={{ width: "100%", height: cardH, backgroundColor: "#0b1120", overflow: "hidden" }}>
              {scene.pipCard.kind === "video" && scene.pipCard.mediaUrl ? (
                <OffthreadVideo
                  src={scene.pipCard.mediaUrl}
                  muted
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : scene.pipCard.kind === "image" && scene.pipCard.mediaUrl ? (
                <Img
                  src={scene.pipCard.mediaUrl}
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                    transform: `scale(${interpolate(ratio, [0, 1], [1.0, 1.07]).toFixed(4)})`,
                  }}
                />
              ) : cleanPipSvg ? (
                <div
                  style={{ width: "100%", height: "100%" }}
                  dangerouslySetInnerHTML={{ __html: cleanPipSvg }}
                />
              ) : null}
            </div>
            {(scene.pipCard.title || scene.pipCard.caption) && (
              <div
                style={{
                  padding: "10px 14px",
                  background: "linear-gradient(180deg, rgba(15,23,42,0.96), rgba(9,13,30,0.98))",
                  borderTop: "1px solid rgba(255,255,255,0.12)",
                }}
              >
                {scene.pipCard.title && (
                  <p style={{ margin: 0, color: "#ffffff", fontSize: 16, fontWeight: 700, lineHeight: 1.25 }}>
                    {scene.pipCard.title}
                  </p>
                )}
                {scene.pipCard.caption && (
                  <p style={{ margin: "3px 0 0", color: "#94a3b8", fontSize: 13, fontWeight: 500 }}>
                    {scene.pipCard.caption}
                  </p>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {scene.chapterTitle && (() => {
        const chapEndFrame = Math.min(duration, Math.round(fps * 4.5));
        if (frame > chapEndFrame) return null;
        const enter = spring({ frame, fps, config: { damping: 18, stiffness: 190 } });
        const exit =
          frame > chapEndFrame - 12
            ? interpolate(frame, [chapEndFrame - 12, chapEndFrame], [1, 0], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              })
            : 1;
        return (
          <div
            style={{
              position: "absolute",
              left: Math.round(width * 0.04),
              ...(captionsAtTop
                ? { bottom: Math.round(height * 0.075) }
                : { top: Math.round(height * 0.055) }),
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "9px 16px",
              borderRadius: 12,
              backgroundColor: "rgba(9, 13, 30, 0.86)",
              borderLeft: `5px solid ${anim.accentColor || "#facc15"}`,
              boxShadow: "0 10px 26px rgba(0,0,0,0.38)",
              transform: `translateX(${Math.round((1 - enter) * -32)}px)`,
              opacity: enter * exit,
              zIndex: 35,
              pointerEvents: "none",
            }}
          >
            <span
              style={{
                color: "#ffffff",
                fontSize: isWide ? 22 : 20,
                fontWeight: 700,
                letterSpacing: "-0.01em",
              }}
            >
              {scene.chapterTitle}
            </span>
          </div>
        );
      })()}
    </AbsoluteFill>
  );
};

/**
 * Semantic 2.5D animated storytelling composition combining CharacterRigV2,
 * BiomeStage, unboxed object props / MotionGraphicsOverlay, and synced captions.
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
  const useExactTimelineSequences = scenes.some(
    (s) => s.assetType === "video" || s.transition === "cut" || typeof s.trimStartSec === "number",
  );
  const logoSizePx = Math.round(
    Math.min(props.width, props.height) * 0.095 * (props.brandLogo?.scale ?? 1),
  );
  const logoPadPx = Math.round(Math.min(props.width, props.height) * 0.035);
  const logoPos = props.brandLogo?.position ?? "top_right";

  return (
    <AbsoluteFill style={{ backgroundColor: "#090d1e" }}>
      {useExactTimelineSequences ? (
        scenes.map((scene, idx) => (
          <Sequence
            key={scene.id}
            from={Math.max(0, scene.startFrame)}
            durationInFrames={Math.max(1, scene.endFrame - scene.startFrame)}
          >
            <StorySceneV2
              scene={scene}
              sceneIndex={idx}
              words={props.words}
              width={props.width}
              height={props.height}
              captionsAtTop={captionAtTop}
            />
          </Sequence>
        ))
      ) : (
        <TransitionSeries>
          {scenes.map((scene, idx) => {
            const baseDuration = Math.max(15, scene.endFrame - scene.startFrame);
            const isLast = idx === scenes.length - 1;
            const seqDuration = isLast ? baseDuration : baseDuration + TRANSITION_FRAMES;
            const semTr = scene.animation?.semanticTransition ?? scene.transition;
            const presentation =
              semTr === "whip_pan" || semTr === "slide"
                ? slide({ direction: idx % 2 === 0 ? "from-right" : "from-left" })
                : semTr === "fade" || semTr === "impact_flash"
                  ? fade()
                  : wipe({ direction: "from-left" });

            const trDuration = semTr === "whip_pan" || semTr === "cut" ? 5 : TRANSITION_FRAMES;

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
                      durationInFrames: trDuration,
                    })}
                  />
                )}
              </React.Fragment>
            );
          })}
        </TransitionSeries>
      )}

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

      {props.brandLogo?.localUri && (
        <div
          style={{
            position: "absolute",
            ...(logoPos.startsWith("top") ? { top: logoPadPx } : { bottom: logoPadPx }),
            ...(logoPos.endsWith("right") ? { right: logoPadPx } : { left: logoPadPx }),
            width: logoSizePx,
            height: logoSizePx,
            opacity: props.brandLogo.opacity ?? 0.9,
            zIndex: 45,
            pointerEvents: "none",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            filter: "drop-shadow(0 4px 12px rgba(0,0,0,0.45))",
          }}
        >
          <Img
            src={props.brandLogo.localUri}
            style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
          />
        </div>
      )}

      {props.subtitlesEnabled !== false && (
        <AnimatedCaptionsV2
          words={props.words}
          style={props.subtitleStyle}
          width={props.width}
          height={props.height}
        />
      )}
    </AbsoluteFill>
  );
};
