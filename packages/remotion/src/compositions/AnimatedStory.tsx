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
  sanitizeVectorSvg,
  type RemotionSceneProp,
  type RemotionVideoProps,
  type SfxCue,
  type WordTiming,
} from "@video-gen/shared";
import { AnimatedCaptions } from "../components/AnimatedCaptions.js";
import { AnimatedCharacter } from "../components/AnimatedCharacter.js";
import { AnimatedSvgFigure } from "../components/AnimatedSvgFigure.js";
import { SceneVisualFx } from "../components/SceneVisualFx.js";
import { StoryCrowdMarchLayer, StoryScenePropsLayer } from "../components/StorySceneProps.js";
import { StoryStageScenarios, inferAtmosphereFromMood } from "../components/StoryStageScenarios.js";
import { SvgMotionStyleBackdrop } from "../components/SvgMotionStyles.js";

const TRANSITION_FRAMES = 8;

function isVideoUrl(url: string): boolean {
  return /\.(mp4|webm|mov)(\?.*)?$/i.test(url);
}

function getSfxSrc(cue?: SfxCue): string | null {
  switch (cue) {
    case "whoosh":
      return whoosh;
    case "whip":
      return whip;
    case "ding":
      return ding;
    case "vineBoom":
      return vineBoom;
    case "uiSwitch":
      return uiSwitch;
    default:
      return null;
  }
}

const StoryScene: React.FC<{
  scene: RemotionSceneProp;
  sceneIndex: number;
  fallbackTitle: string;
  words: WordTiming[];
  captionsAtTop: boolean;
}> = ({ scene, sceneIndex, fallbackTitle, words, captionsAtTop }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const duration = Math.max(1, scene.endFrame - scene.startFrame);

  const globalFrame = scene.startFrame + frame;
  const currentMs = (globalFrame / fps) * 1000;
  const isSpeaking = words.some((w) => currentMs >= w.startMs - 50 && currentMs <= w.endMs + 50);

  const anim = scene.animation ?? {
    narratorVisible: false,
    character: "none" as const,
    characterPose: "explaining" as const,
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
  };

  // Multi-actor staging: prefer explicit actors; avoid showing generic "narrator" unless narratorVisible=true
  const actorsToRender =
    anim.actors && anim.actors.length > 0
      ? anim.actors
      : anim.character &&
          anim.character !== "none" &&
          (anim.character !== "narrator" || anim.narratorVisible)
        ? [
            {
              id: "main-actor",
              archetype: anim.character,
              pose: anim.characterPose,
              handProp: "none" as const,
              accentTint: undefined,
              xPercent: 50,
              yPercent: 56,
              scale: 1,
              flipX: false,
            },
          ]
        : [];

  const hasExternalMedia = Boolean(
    scene.assetUrl &&
      scene.assetType !== "gradient" &&
      !scene.assetUrl.startsWith("gradient://"),
  );

  const cleanSvg = anim.svgMarkup ? sanitizeVectorSvg(anim.svgMarkup) : null;
  const cleanBgSvg = anim.sceneBackgroundSvg ? sanitizeVectorSvg(anim.sceneBackgroundSvg) : null;
  const sceneProp = anim.sceneProp ?? "none";
  const useModularScenario =
    !hasExternalMedia &&
    anim.visualStyle !== "infographics" &&
    anim.visualStyle !== "whiteboard" &&
    anim.visualStyle !== "line_art";
  const resolvedAtmosphere = anim.atmosphere ?? inferAtmosphereFromMood(anim.mood);

  // Deterministic camera rig driven by noise2D + interpolate + spring
  const cameraMove = anim.cameraMove || "parallax_float";
  const shakeDecay =
    cameraMove === "shake_impact"
      ? interpolate(frame, [0, 14], [1, 0], { extrapolateRight: "clamp" })
      : 0;
  const shakeX = shakeDecay * noise2D("cam-x", frame * 0.6, sceneIndex) * 24;
  const shakeY = shakeDecay * noise2D("cam-y", frame * 0.6, sceneIndex) * 24;

  const camPanX =
    cameraMove === "pan_left"
      ? interpolate(frame, [0, duration], [28, -28])
      : cameraMove === "pan_right"
        ? interpolate(frame, [0, duration], [-28, 28])
        : noise2D("float-x", frame * 0.015, sceneIndex) * 14;

  const shotType = anim.shotType || "medium_shot";
  const shotZoomRange: [number, number] =
    shotType === "establishing_wide"
      ? [1.06, 1.0]
      : shotType === "close_up"
        ? [1.18, 1.34]
        : shotType === "low_angle_hero"
          ? [1.05, 1.18]
          : shotType === "dynamic_action"
            ? [1.06, 1.22]
            : shotType === "over_shoulder"
              ? [1.12, 1.22]
              : [1.0, 1.1];

  const shotActorScaleMul =
    shotType === "establishing_wide"
      ? 0.78
      : shotType === "close_up"
        ? 1.28
        : shotType === "low_angle_hero"
          ? 1.14
          : 1.0;

  const camZoom =
    cameraMove === "punch_in"
      ? shotZoomRange[0] + spring({ frame, fps, config: { damping: 14, stiffness: 160 } }) * 0.1
      : cameraMove === "zoom_out"
        ? interpolate(frame, [0, duration], [Math.max(1.12, shotZoomRange[1]), 1.0])
        : interpolate(frame, [0, duration], shotZoomRange);

  const hookFlashOpacity =
    sceneIndex === 0
      ? interpolate(frame, [0, 4, 12], [0.42, 0.14, 0], { extrapolateRight: "clamp" })
      : 0;

  const badgeOpacity = interpolate(frame, [0, 10, 62, 80], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const mediaZoom =
    scene.transition === "zoom_out"
      ? interpolate(frame, [0, duration], [1.14, 1.02])
      : interpolate(frame, [0, duration], shotZoomRange);

  return (
    <AbsoluteFill>
      {/* Plane 1 (0.25x parallax): Backdrop / Environment SVG / Stock Media */}
      <AbsoluteFill
        style={{
          transform: `translate3d(${camPanX * 0.25 + shakeX * 0.3}px, ${shakeY * 0.3}px, 0) scale(${1.04})`,
        }}
      >
        {hasExternalMedia ? (
          <AbsoluteFill style={{ transform: `scale(${mediaZoom})` }}>
            {scene.assetType === "video" || isVideoUrl(scene.assetUrl) ? (
              <OffthreadVideo
                src={scene.assetUrl}
                muted
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              <Img
                src={scene.assetUrl}
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            )}
            <AbsoluteFill
              style={{
                background:
                  shotType === "close_up"
                    ? "radial-gradient(ellipse at center, rgba(2,6,23,0.12) 25%, rgba(2,6,23,0.72) 100%)"
                    : "linear-gradient(180deg, rgba(2,6,23,0.42) 0%, rgba(2,6,23,0.12) 45%, rgba(2,6,23,0.74) 100%)",
              }}
            />
          </AbsoluteFill>
        ) : useModularScenario ? (
          <StoryStageScenarios
            atmosphere={resolvedAtmosphere}
            celestialBody={anim.celestialBody ?? "none"}
            accentColor={anim.accentColor}
          />
        ) : (
          <SvgMotionStyleBackdrop
            visualStyle={anim.visualStyle || "flat_vector"}
            motif={anim.svgMotif || "story_spark"}
            mood={anim.mood}
            accentColor={anim.accentColor}
            infographicTitle={anim.infographicTitle}
            infographicData={anim.infographicData}
            whiteboardCaption={anim.whiteboardCaption}
            hasActors={actorsToRender.length > 0}
            suppressMotif={Boolean(cleanSvg) || sceneProp !== "none"}
          />
        )}

        {!hasExternalMedia && cleanBgSvg && (
          <AbsoluteFill
            style={{
              opacity: 0.42,
              padding: "160px 40px 500px 40px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
            dangerouslySetInnerHTML={{ __html: cleanBgSvg }}
          />
        )}
      </AbsoluteFill>

      {/* Hook impact flash */}
      {hookFlashOpacity > 0 && (
        <AbsoluteFill
          style={{
            backgroundColor: anim.accentColor,
            opacity: hookFlashOpacity,
            pointerEvents: "none",
            zIndex: 40,
          }}
        />
      )}

      {/* Sleek transient cinema chapter title positioned safely clear of subtitles */}
      {anim.calloutBadge && anim.calloutBadge.trim() !== "" && badgeOpacity > 0.02 && (
        <div
          style={{
            position: "absolute",
            top: captionsAtTop ? 336 : 155,
            left: 48,
            right: 48,
            display: "flex",
            justifyContent: "center",
            opacity: badgeOpacity,
            transform: `translateY(${(1 - badgeOpacity) * 10}px)`,
            zIndex: 28,
            pointerEvents: "none",
          }}
        >
          <div
            style={{
              backgroundColor: "rgba(4, 6, 12, 0.58)",
              borderBottom: `2px solid ${anim.accentColor}`,
              color: "#F8FAFC",
              padding: "8px 22px",
              borderRadius: 12,
              fontFamily: "Inter, system-ui, sans-serif",
              fontSize: 25,
              fontWeight: 700,
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              textShadow: "0 2px 10px rgba(0,0,0,0.85)",
              maxWidth: "100%",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {anim.calloutBadge}
          </div>
        </div>
      )}

      {/* Plane 1.5: Horizon crowd / marching army */}
      {(anim.crowdCount ?? 0) > 0 && (
        <StoryCrowdMarchLayer
          crowdCount={anim.crowdCount ?? 0}
          accentColor={anim.accentColor}
        />
      )}

      {/* Plane 2 + 3 (0.65x / 1.0x parallax): Props + Character Action Stage */}
      <AbsoluteFill
        style={{
          transform: `translate3d(${camPanX + shakeX}px, ${shakeY}px, 0) scale(${camZoom})`,
          zIndex: 20,
        }}
      >
        {!hasExternalMedia && cleanSvg ? (
          <div
            style={{
              position: "absolute",
              top: actorsToRender.length > 0 ? 415 : 370,
              left: 40,
              right: 40,
              height: actorsToRender.length > 0 ? 545 : 780,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              transform: `translateX(${camPanX * -0.28}px)`,
            }}
          >
            <AnimatedSvgFigure
              svgMarkup={cleanSvg}
              accentColor={anim.accentColor}
              hasActors={actorsToRender.length > 0}
            />
          </div>
        ) : (
          sceneProp !== "none" && (
            <StoryScenePropsLayer
              sceneProp={sceneProp}
              propText={anim.propText}
              accentColor={anim.accentColor}
              crowdCount={anim.crowdCount ?? 0}
            />
          )
        )}

        {actorsToRender.map((actor, actorIdx) => {
          const leftPos =
            actorsToRender.length === 1 && !cleanSvg
              ? `${actor.xPercent}%`
              : actorsToRender.length === 1 && cleanSvg
                ? `${Math.max(24, Math.min(76, actor.xPercent))}%`
                : `${actor.xPercent}%`;
          const topPos =
            cleanSvg && !hasExternalMedia
              ? `${Math.max(66, Math.min(76, actor.yPercent))}%`
              : `${actor.yPercent}%`;
          const travelX =
            actor.pose === "running"
              ? interpolate(frame, [0, duration], [actor.flipX ? 85 : -85, actor.flipX ? -85 : 85])
              : actor.pose === "walking"
                ? interpolate(frame, [0, duration], [actor.flipX ? 50 : -50, actor.flipX ? -50 : 50])
                : 0;
          return (
            <div
              key={actor.id || actorIdx}
              style={{
                position: "absolute",
                left: leftPos,
                top: topPos,
                transform: `translate(calc(-50% + ${travelX}px), -50%) scale(${(actor.scale ?? 1) * shotActorScaleMul})`,
                filter: "drop-shadow(0 20px 30px rgba(0,0,0,0.65))",
                zIndex: 22 + actorIdx,
              }}
            >
              <div
                style={{
                  position: "relative",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                }}
              >
                <AnimatedCharacter
                  archetype={actor.archetype}
                  pose={actor.pose}
                  accentColor={anim.accentColor}
                  handProp={actor.handProp ?? "none"}
                  accentTint={actor.accentTint}
                  compact={(!hasExternalMedia && (Boolean(cleanSvg) || sceneProp !== "none")) || actorsToRender.length > 1}
                  isSpeaking={isSpeaking && actorIdx === 0}
                  flipX={actor.flipX}
                  sketchOutline={anim.visualStyle === "whiteboard"}
                />
                <div
                  style={{
                    width: 110,
                    height: 16,
                    marginTop: -12,
                    borderRadius: "50%",
                    background: "rgba(2, 6, 23, 0.42)",
                    filter: "blur(3px)",
                  }}
                />
              </div>
            </div>
          );
        })}
      </AbsoluteFill>

      {/* Plane 4 (1.3x): Foreground Visual FX */}
      <SceneVisualFx fx={anim.visualFx || "none"} accentColor={anim.accentColor} />
    </AbsoluteFill>
  );
};

export const AnimatedStory: React.FC<RemotionVideoProps> = (props) => {
  const frame = useCurrentFrame();
  const totalFrames = Math.max(1, props.durationInFrames);
  const retentionPct = Math.min(100, Math.max(0, (frame / totalFrames) * 100));

  const scenes: RemotionSceneProp[] =
    props.scenes.length > 0
      ? props.scenes
      : [
          {
            id: "default-story",
            startFrame: 0,
            endFrame: props.durationInFrames,
            assetType: "gradient",
            assetUrl: "gradient://0",
            fallbackColors: ["#0f172a", "#312e81"],
            transition: "zoom_in",
            pixelEffect: false,
            animation: {
              narratorVisible: false,
              character: "alex",
              characterPose: "explaining",
              actors: [
                {
                  id: "hero",
                  archetype: "alex",
                  pose: "pointing",
                  handProp: "torch",
                  xPercent: 50,
                  yPercent: 64,
                  scale: 1,
                  flipX: false,
                },
              ],
              visualStyle: "flat_vector",
              atmosphere: "dawn_battle",
              celestialBody: "sun_rays",
              sceneProp: "none",
              crowdCount: 0,
              svgMotif: "story_spark",
              infographicData: [],
              mood: "celestial",
              accentColor: "#FACC15",
              calloutBadge: props.title,
              cameraMove: "punch_in",
              sfxCue: "whoosh",
              visualFx: "light_burst",
            },
          },
        ];

  const captionStyle = {
    ...props.subtitleStyle,
    position: props.subtitleStyle.position || "bottom",
  };
  const activeScene =
    scenes.find((s) => frame >= s.startFrame && frame < s.endFrame) ?? scenes[0];
  const isLightBackdrop = activeScene?.animation?.visualStyle === "whiteboard";

  return (
    <AbsoluteFill style={{ backgroundColor: "#050816" }}>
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
                <StoryScene
                  scene={scene}
                  sceneIndex={idx}
                  fallbackTitle={props.title}
                  words={props.words}
                  captionsAtTop={captionStyle.position === "top"}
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

      {/* Frame-accurate SFX hits on scene changes */}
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

      {/* Top retention progress bar */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: 8,
          backgroundColor: "rgba(255,255,255,0.12)",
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

      <AnimatedCaptions
        words={props.words}
        style={captionStyle}
        lightBackground={isLightBackdrop}
      />
    </AbsoluteFill>
  );
};
