import React from "react";
import type { RemotionVideoProps } from "@video-gen/shared";
import { AnimatedStoryV2 } from "../engine/AnimatedStoryV2.js";
import { GameplayPixelated } from "./GameplayPixelated.js";
import { NarrativeScenes } from "./NarrativeScenes.js";

export const ShortVideoComposition: React.FC<RemotionVideoProps> = (props) => {
  if (props.templateId === "gameplay_pixelated") {
    return <GameplayPixelated {...props} />;
  }
  if (props.templateId === "narrative_scenes") {
    const hasSvgLayers = props.scenes.some(
      (s) =>
        s.animation?.sceneBackgroundSvg ||
        s.animation?.midgroundSvg ||
        s.animation?.svgMarkup ||
        s.animation?.foregroundSvg,
    );
    if (!hasSvgLayers) {
      return <NarrativeScenes {...props} />;
    }
  }
  return <AnimatedStoryV2 {...props} />;
};
