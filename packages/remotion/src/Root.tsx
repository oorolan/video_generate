import React from "react";
import { Composition } from "remotion";
import type { RemotionVideoProps } from "@video-gen/shared";
import { ShortVideoComposition } from "./compositions/ShortVideoComposition.js";

export const COMPOSITION_ID = "ShortVideo";

const defaultProps: RemotionVideoProps = {
  templateId: "animated_story",
  animationLevel: "animated_v2",
  title: "VideoForge AI Preview",
  width: 1080,
  height: 1920,
  fps: 30,
  durationInFrames: 300,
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
    { word: "Hola", startMs: 0, endMs: 400 },
    { word: "mundo", startMs: 400, endMs: 900 },
    { word: "pixelado", startMs: 900, endMs: 1600 },
  ],
  scenes: [],
};

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id={COMPOSITION_ID}
      component={ShortVideoComposition as unknown as React.FC<Record<string, unknown>>}
      durationInFrames={defaultProps.durationInFrames}
      fps={defaultProps.fps}
      width={defaultProps.width}
      height={defaultProps.height}
      defaultProps={defaultProps as unknown as Record<string, unknown>}
      calculateMetadata={({ props }) => {
        const p = props as unknown as RemotionVideoProps;
        return {
          durationInFrames: Math.max(30, p.durationInFrames || 300),
          fps: p.fps || 30,
          width: p.width || 1080,
          height: p.height || 1920,
        };
      }}
    />
  );
};
