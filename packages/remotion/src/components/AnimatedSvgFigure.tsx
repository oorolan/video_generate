import React from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";

export const AnimatedSvgFigure: React.FC<{
  svgMarkup: string;
  accentColor: string;
  hasActors: boolean;
}> = ({ svgMarkup, accentColor, hasActors }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 13, stiffness: 170, mass: 0.7 },
  });
  const driftY = Math.sin(frame / 15) * 9;
  const pulse = 1 + Math.sin(frame / 18) * 0.025;

  return (
    <div
      style={{
        position: "relative",
        width: hasActors ? 520 : 720,
        height: hasActors ? 520 : 720,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        filter: `drop-shadow(0 20px 44px ${accentColor}44)`,
        transform: `translateY(${(1 - enter) * -35 + driftY}px) scale(${(0.76 + enter * 0.24) * pulse})`,
        opacity: enter,
      }}
    >
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />
    </div>
  );
};
