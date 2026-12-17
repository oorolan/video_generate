import React from "react";
import { AbsoluteFill, Audio, Img, OffthreadVideo } from "remotion";
import type { RemotionVideoProps } from "@video-gen/shared";
import { AnimatedCaptions } from "../components/AnimatedCaptions.js";
import { AnimatedPixelGridFallback, PixelEffectLayer } from "../components/PixelEffectLayer.js";

function isVideoUrl(url: string): boolean {
  return /\.(mp4|webm|mov)(\?.*)?$/i.test(url);
}

export const GameplayPixelated: React.FC<RemotionVideoProps> = (props) => {
  const bgUrl = props.backgroundLoopUrl || props.scenes[0]?.assetUrl;
  const hasMedia = Boolean(bgUrl && !bgUrl.startsWith("gradient://"));

  return (
    <AbsoluteFill style={{ backgroundColor: "#020617" }}>
      {hasMedia && bgUrl ? (
        isVideoUrl(bgUrl) ? (
          <OffthreadVideo
            src={bgUrl}
            muted
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              imageRendering: props.pixelIntensity > 0 ? "pixelated" : "auto",
            }}
          />
        ) : (
          <Img
            src={bgUrl}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              imageRendering: props.pixelIntensity > 0 ? "pixelated" : "auto",
            }}
          />
        )
      ) : (
        <AnimatedPixelGridFallback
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
