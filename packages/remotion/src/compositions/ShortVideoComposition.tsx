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
    const usesV2Features =
      Boolean(props.brandLogo) ||
      typeof props.subtitlesEnabled === "boolean" ||
      props.scenes.some(
        (s) =>
          typeof s.trimStartSec === "number" ||
          Boolean(s.animation?.sceneBackgroundSvg) ||
          Boolean(s.animation?.midgroundSvg) ||
          Boolean(s.animation?.svgMarkup) ||
          Boolean(s.animation?.foregroundSvg),
      );
    if (!usesV2Features) {
      return <NarrativeScenes {...props} />;
    }
  }
  return <AnimatedStoryV2 {...props} />;
};
