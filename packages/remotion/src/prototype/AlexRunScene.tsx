import React from "react";
import { AbsoluteFill, Audio, staticFile, useCurrentFrame } from "remotion";
import { AlexRig } from "./AlexRig.js";
import { Captions } from "./Captions.js";
import { Birds, CloudLayers, Foreground, Ground, MidTrees, Mountains, SkyLayer } from "./Environment.js";
import {
  DustPuffs,
  Grade,
  HorizonDust,
  Leaves,
  LightShafts,
  Motes,
  QuakeDebris,
  SpeedLines,
} from "./Particles.js";
import { GROUND_Y, PROTO_H, PROTO_W, cameraAt, hopHeight, moodAt } from "./timeline.js";

export const AlexRunScene: React.FC<{ withAudio?: boolean }> = ({ withAudio = true }) => {
  const frame = useCurrentFrame();
  const mood = moodAt(frame);
  const cam = cameraAt(frame);
  const hop = hopHeight(frame);
  const camTransform = `translate(${cam.outX + cam.shakeX} ${cam.outY + cam.shakeY}) rotate(${cam.roll}) scale(${cam.zoom}) translate(${-cam.focusX} ${-cam.focusY})`;

  return (
    <AbsoluteFill style={{ background: "#120a1e" }}>
      <svg width={PROTO_W} height={PROTO_H} viewBox={`0 0 ${PROTO_W} ${PROTO_H}`} style={{ position: "absolute", inset: 0 }}>
        <g transform={camTransform}>
          <SkyLayer frame={frame} mood={mood} cam={cam} />
          <CloudLayers frame={frame} mood={mood} cam={cam} />
          <Birds frame={frame} mood={mood} cam={cam} />
          <Mountains frame={frame} mood={mood} cam={cam} />
          <LightShafts frame={frame} mood={mood} cam={cam} />
          <MidTrees frame={frame} mood={mood} cam={cam} />
          <HorizonDust frame={frame} mood={mood} />
          <g transform={`translate(0 ${cam.camY})`}>
            <Ground frame={frame} mood={mood} cam={cam} />
            {/* contact shadow */}
            <ellipse
              cx={cam.alexX + 46}
              cy={GROUND_Y + 12}
              rx={Math.max(70, 150 - hop * 1.2)}
              ry={Math.max(10, 20 - hop * 0.12)}
              fill="#1a0b2a"
              opacity={0.3 - hop * 0.002}
              transform={`skewX(-28) translate(${(GROUND_Y + 12) * 0.53} 0)`}
            />
            <DustPuffs frame={frame} mood={mood} cam={cam} />
            <Leaves frame={frame} mood={mood} cam={cam} front={false} />
            <AlexRig frame={frame} screenX={cam.alexX} mood={mood} />
          </g>
          <Motes frame={frame} mood={mood} cam={cam} />
          <SpeedLines frame={frame} mood={mood} />
          <Leaves frame={frame} mood={mood} cam={cam} front />
          <Foreground frame={frame} mood={mood} cam={cam} />
          <QuakeDebris frame={frame} mood={mood} />
        </g>
        <Grade frame={frame} mood={mood} />
      </svg>
      <Captions />
      {withAudio && <Audio src={staticFile("alex-run-sfx.wav")} />}
    </AbsoluteFill>
  );
};
