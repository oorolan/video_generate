import React from "react";
import { AbsoluteFill, Audio, Img, OffthreadVideo, Sequence } from "remotion";
import type { RemotionSceneProp, RemotionVideoProps } from "@video-gen/shared";
import { AnimatedCaptions } from "../components/AnimatedCaptions.js";
import { AnimatedPixelGridFallback, PixelEffectLayer } from "../components/PixelEffectLayer.js";

function isVideoUrl(url: string): boolean {
  return /\.(mp4|webm|mov)(\?.*)?$/i.test(url);
}

const PixelMediaLayer: React.FC<{
  mediaUrl?: string;
  colors: [string, string];
  pixelIntensity: number;
}> = ({ mediaUrl, colors, pixelIntensity }) => {
  const hasMedia = Boolean(mediaUrl && !mediaUrl.startsWith("gradient://"));
  if (!hasMedia || !mediaUrl) {
    return (
      <AnimatedPixelGridFallback
        colors={colors}
        pixelIntensity={pixelIntensity}
      />
    );
  }
  return isVideoUrl(mediaUrl) ? (
    <OffthreadVideo
      src={mediaUrl}
      muted
      style={{
        width: "100%",
        height: "100%",
        objectFit: "cover",
        imageRendering: pixelIntensity > 0 ? "pixelated" : "auto",
      }}
    />
  ) : (
    <Img
      src={mediaUrl}
      style={{
        width: "100%",
        height: "100%",
        objectFit: "cover",
        imageRendering: pixelIntensity > 0 ? "pixelated" : "auto",
      }}
    />
  );
};

export const GameplayPixelated: React.FC<RemotionVideoProps> = (props) => {
  const uniqueSceneMedia = new Set(
    props.scenes
      .map((s) => s.assetUrl)
      .filter((url) => Boolean(url && !url.startsWith("gradient://"))),
  );
  const bgUrl = props.backgroundLoopUrl || props.scenes[0]?.assetUrl;
  const shouldSequenceScenes =
    props.scenes.length > 1 &&
    (uniqueSceneMedia.size > 1 || !props.backgroundLoopUrl);

  return (
    <AbsoluteFill style={{ backgroundColor: "#020617" }}>
      {shouldSequenceScenes ? (
        props.scenes.map((scene: RemotionSceneProp) => {
          const durationInFrames = Math.max(1, scene.endFrame - scene.startFrame);
          const sceneMedia =
            scene.assetUrl && !scene.assetUrl.startsWith("gradient://")
              ? scene.assetUrl
              : props.backgroundLoopUrl;
          return (
            <Sequence
              key={scene.id}
              from={scene.startFrame}
              durationInFrames={durationInFrames}
            >
              <PixelMediaLayer
                mediaUrl={sceneMedia}
                colors={scene.fallbackColors ?? ["#0f172a", "#4338ca"]}
                pixelIntensity={scene.pixelEffect ? Math.max(4, props.pixelIntensity) : props.pixelIntensity}
              />
            </Sequence>
          );
        })
      ) : (
        <PixelMediaLayer
          mediaUrl={bgUrl}
          colors={props.scenes[0]?.fallbackColors ?? ["#0f172a", "#4338ca"]}
          pixelIntensity={props.pixelIntensity}
        />
      )}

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
