import React from "react";
import type { RemotionVideoProps } from "@video-gen/shared";
import { AnimatedStoryV2 } from "../engine/AnimatedStoryV2.js";

/**
 * Legacy export kept for backwards compatibility; delegates to the unified
 * multi-layer AI-SVG composition (no hardcoded Alex rig or static JPG backdrops).
 */
export const AnimatedStory: React.FC<RemotionVideoProps> = (props) => {
  return <AnimatedStoryV2 {...props} />;
};
