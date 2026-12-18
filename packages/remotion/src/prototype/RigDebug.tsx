import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { AlexRig } from "./AlexRig.js";
import { GROUND_Y, PROTO_H, PROTO_W, cameraAt } from "./timeline.js";
import { moodAt } from "./timeline.js";

/** Rig-only debug composition (flat backdrop) used to review the character. */
export const RigDebug: React.FC = () => {
  const frame = useCurrentFrame();
  const cam = cameraAt(frame);
  return (
    <AbsoluteFill style={{ background: "#b9d9ee" }}>
      <svg width={PROTO_W} height={PROTO_H} viewBox={`0 0 ${PROTO_W} ${PROTO_H}`}>
        <rect x={0} y={GROUND_Y} width={PROTO_W} height={PROTO_H - GROUND_Y} fill="#6aa76a" />
        <rect x={0} y={GROUND_Y} width={PROTO_W} height={3} fill="#222" />
        <AlexRig frame={frame} screenX={cam.alexX} mood={moodAt(frame)} />
      </svg>
    </AbsoluteFill>
  );
};
