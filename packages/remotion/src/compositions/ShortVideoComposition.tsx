import React from "react";
import type { RemotionVideoProps } from "@video-gen/shared";
import { AnimatedStory } from "./AnimatedStory.js";
import { GameplayPixelated } from "./GameplayPixelated.js";
import { NarrativeScenes } from "./NarrativeScenes.js";

export const ShortVideoComposition: React.FC<RemotionVideoProps> = (props) => {
  if (props.templateId === "gameplay_pixelated") {
    return <GameplayPixelated {...props} />;
  }
  if (props.templateId === "narrative_scenes") {
    return <NarrativeScenes {...props} />;
  }
  return <AnimatedStory {...props} />;
};
