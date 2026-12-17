import React from "react";
import {
  AbsoluteFill,
  Audio,
  Img,
  OffthreadVideo,
  Sequence,
  interpolate,
  useCurrentFrame,
} from "remotion";
import type { RemotionSceneProp, RemotionVideoProps } from "@video-gen/shared";
import { AnimatedCaptions } from "../components/AnimatedCaptions.js";
import { AnimatedPixelGridFallback, PixelEffectLayer } from "../components/PixelEffectLayer.js";

function isVideoUrl(url: string): boolean {
  return /\.(mp4|webm|mov)(\?.*)?$/i.test(url);
}

const SceneRenderer: React.FC<{
  scene: RemotionSceneProp;
  pixelIntensity: number;
}> = ({ scene, pixelIntensity }) => {
  const frame = useCurrentFrame();
  const duration = Math.max(1, scene.endFrame - scene.startFrame);

  const scale =
    scene.transition === "zoom_in"
      ? interpolate(frame, [0, duration], [1, 1.12])
      : scene.transition === "zoom_out"
        ? interpolate(frame, [0, duration], [1.14, 1])
        : 1.03;

  const opacity =
    scene.transition === "fade"
      ? interpolate(frame, [0, Math.min(12, duration / 3)], [0, 1], {
          extrapolateRight: "clamp",
        })
      : 1;

  const translateX =
    scene.transition === "slide"
      ? interpolate(frame, [0, Math.min(12, duration / 3)], [60, 0], {
          extrapolateRight: "clamp",
        })
      : 0;

  const hasMedia = Boolean(
    scene.assetUrl &&
      scene.assetType !== "gradient" &&
      !scene.assetUrl.startsWith("gradient://"),
  );

  return (
    <AbsoluteFill style={{ opacity }}>
      <AbsoluteFill
        style={{
          transform: `scale(${scale}) translateX(${translateX}px)`,
        }}
      >
        {hasMedia ? (
          scene.assetType === "video" || isVideoUrl(scene.assetUrl) ? (
            <OffthreadVideo
              src={scene.assetUrl}
              muted
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                imageRendering: scene.pixelEffect || pixelIntensity > 0 ? "pixelated" : "auto",
              }}
            />
          ) : (
            <Img
              src={scene.assetUrl}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                imageRendering: scene.pixelEffect || pixelIntensity > 0 ? "pixelated" : "auto",
              }}
            />
          )
        ) : (
          <AnimatedPixelGridFallback
            colors={scene.fallbackColors}
            pixelIntensity={pixelIntensity}
          />
        )}
      </AbsoluteFill>

      {scene.overlayText && (
        <div
          style={{
            position: "absolute",
            bottom: 240,
            left: 56,
            right: 56,
            textAlign: "center",
            zIndex: 24,
          }}
        >
          <span
            style={{
              display: "inline-block",
              backgroundColor: "rgba(2, 6, 23, 0.78)",
              color: "#FDE047",
              padding: "10px 20px",
              borderRadius: 14,
              fontFamily: "Inter, system-ui, sans-serif",
              fontSize: 34,
              fontWeight: 800,
              border: "1px solid rgba(255,255,255,0.18)",
            }}
          >
            {scene.overlayText}
          </span>
        </div>
      )}
    </AbsoluteFill>
  );
};

export const NarrativeScenes: React.FC<RemotionVideoProps> = (props) => {
  const scenes = props.scenes.length > 0
    ? props.scenes
    : [
        {
          id: "fallback",
          startFrame: 0,
          endFrame: props.durationInFrames,
          assetType: "gradient" as const,
          assetUrl: "gradient://default",
          fallbackColors: ["#0f172a", "#312e81"] as [string, string],
          transition: "zoom_in" as const,
          pixelEffect: false,
        },
      ];

  return (
    <AbsoluteFill style={{ backgroundColor: "#020617" }}>
      {scenes.map((scene) => {
        const duration = Math.max(1, scene.endFrame - scene.startFrame);
        return (
          <Sequence
            key={scene.id}
            from={scene.startFrame}
            durationInFrames={duration}
          >
            <SceneRenderer scene={scene} pixelIntensity={props.pixelIntensity} />
          </Sequence>
        );
      })}

      <PixelEffectLayer
        pixelIntensity={props.pixelIntensity}
        crtEffect={props.crtEffect}
        title={props.title}
      />

      {props.audioUrl && <Audio src={props.audioUrl} volume={1} />}
      {props.musicUrl && <Audio src={props.musicUrl} volume={props.musicVolume ?? 0.14} loop />}

      <AnimatedCaptions words={props.words} style={props.subtitleStyle} />
    </AbsoluteFill>
  );
};
