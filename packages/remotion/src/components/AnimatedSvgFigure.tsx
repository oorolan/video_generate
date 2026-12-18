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
        width: hasActors ? 440 : 620,
        height: hasActors ? 440 : 620,
        padding: 20,
        borderRadius: 30,
        backgroundColor: "rgba(8, 14, 32, 0.78)",
        border: `2.5px solid ${accentColor}99`,
        boxShadow: `0 22px 48px rgba(2, 6, 23, 0.68), 0 0 28px ${accentColor}26`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        transform: `translateY(${(1 - enter) * -35 + driftY}px) scale(${(0.78 + enter * 0.22) * pulse})`,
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
