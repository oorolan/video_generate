import React, { useLayoutEffect, useRef } from "react";
import { noise2D } from "@remotion/noise";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { sanitizeVectorSvg, type SvgSubjectMotion } from "@video-gen/shared";

export interface MultiLayerSvgStageProps {
  sceneId: string;
  width: number;
  height: number;
  backgroundSvg?: string;
  midgroundSvg?: string;
  subjectSvg?: string;
  foregroundSvg?: string;
  svgMotion?: SvgSubjectMotion;
  camPanX: number;
  camTiltY?: number;
  camZoom: number;
  shakeX: number;
  shakeY: number;
  rollDeg?: number;
  triggerOffsetFrames?: number;
  captionsAtTop?: boolean;
}

/**
 * Renders 4 parallax-animated AI-generated SVG layers (sky/backdrop -> midground ->
 * script characters/subjects -> near foreground) and deterministically syncs SMIL
 * `<animate>` / `<animateTransform>` tags to the current Remotion frame time.
 */
export const MultiLayerSvgStage: React.FC<MultiLayerSvgStageProps> = ({
  sceneId,
  width,
  height,
  backgroundSvg,
  midgroundSvg,
  subjectSvg,
  foregroundSvg,
  svgMotion = "hero_entrance",
  camPanX,
  camTiltY = 0,
  camZoom,
  shakeX,
  shakeY,
  rollDeg = 0,
  triggerOffsetFrames = 0,
  captionsAtTop = true,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const viewBox = `0 0 ${width} ${height}`;
  const cleanId = sceneId.replace(/[^a-zA-Z0-9_-]/g, "_");

  const cleanBg = backgroundSvg
    ? sanitizeVectorSvg(backgroundSvg, {
        defaultViewBox: viewBox,
        preserveAspectRatio: "xMidYMid slice",
        idPrefix: `${cleanId}-bg`,
      })
    : null;
  const cleanMid = midgroundSvg
    ? sanitizeVectorSvg(midgroundSvg, {
        defaultViewBox: viewBox,
        preserveAspectRatio: "xMidYMid slice",
        idPrefix: `${cleanId}-mid`,
      })
    : null;
  const cleanSubject = subjectSvg
    ? sanitizeVectorSvg(subjectSvg, {
        defaultViewBox: viewBox,
        preserveAspectRatio: "xMidYMid meet",
        idPrefix: `${cleanId}-sub`,
      })
    : null;
  const cleanFg = foregroundSvg
    ? sanitizeVectorSvg(foregroundSvg, {
        defaultViewBox: viewBox,
        preserveAspectRatio: "xMidYMid slice",
        idPrefix: `${cleanId}-fg`,
      })
    : null;

  // Deterministically seek embedded SMIL <animate> / <animateTransform> to frame time
  useLayoutEffect(() => {
    const root = stageRef.current;
    if (!root) return;
    const tSec = frame / Math.max(1, fps);
    const svgs = root.querySelectorAll("svg");
    svgs.forEach((svg) => {
      try {
        if (typeof svg.pauseAnimations === "function") svg.pauseAnimations();
        if (typeof svg.setCurrentTime === "function") svg.setCurrentTime(tSec);
      } catch {
        // Ignore non-SMIL SVG environments
      }
    });
  }, [frame, fps, cleanBg, cleanMid, cleanSubject, cleanFg]);

  const enter = spring({
    frame,
    fps,
    config: { damping: 14, stiffness: 145, mass: 0.75 },
  });
  const triggerElapsed = frame - Math.max(0, triggerOffsetFrames);
  const triggerPulse =
    triggerOffsetFrames > 0 && triggerElapsed >= 0 && triggerElapsed <= 16
      ? Math.sin((triggerElapsed / 16) * Math.PI) * 0.055
      : 0;
  const bgSlowZoom = interpolate(frame, [0, Math.max(60, durationInFrames)], [1.04, 1.12], {
    extrapolateRight: "clamp",
  });
  const midSway = Math.sin(frame / 20) * 8;
  const fgDrift = Math.sin(frame / 18) * 10;

  let subDx = 0;
  let subDy = 0;
  let subScale = 1;
  let subOpacity = 1;

  switch (svgMotion) {
    case "float":
      subDy = Math.sin(frame / 15) * 16;
      subDx = Math.cos(frame / 22) * 8;
      subScale = 0.92 + enter * 0.08 + triggerPulse;
      subOpacity = enter;
      break;
    case "walk_bob":
      subDx = interpolate(frame, [0, Math.max(30, durationInFrames)], [-24, 24]);
      subDy = -Math.abs(Math.sin(frame * 0.25)) * 14;
      subScale = 0.93 + enter * 0.07 + triggerPulse;
      subOpacity = enter;
      break;
    case "pulse":
      subScale = (0.92 + enter * 0.08) * (1 + Math.sin(frame * 0.19) * 0.038 + triggerPulse);
      subDy = Math.sin(frame / 18) * 6;
      subOpacity = enter;
      break;
    case "shake":
      subDx = noise2D("sub-sx", frame * 0.55, 1) * 12;
      subDy = noise2D("sub-sy", frame * 0.55, 2) * 12;
      subScale = 0.95 + enter * 0.05 + triggerPulse;
      subOpacity = enter;
      break;
    case "none":
      subScale = 1 + triggerPulse;
      subOpacity = 1;
      break;
    case "hero_entrance":
    default:
      subDy = (1 - enter) * 44 + Math.sin(frame / 16) * 7;
      subScale = (0.86 + enter * 0.14) * (1 + Math.sin(frame / 20) * 0.014 + triggerPulse);
      subOpacity = enter;
      break;
  }

  return (
    <div ref={stageRef} style={{ position: "absolute", inset: 0, overflow: "hidden", backgroundColor: "#070b1a" }}>
      {/* Layer 1 (0.2x parallax): Sky, distant terrain, lighting & atmosphere */}
      {cleanBg && (
        <AbsoluteFill
          style={{
            transform: `translate3d(${camPanX * 0.14 + shakeX * 0.25}px, ${camTiltY * 0.1 + shakeY * 0.25}px, 0) scale(${bgSlowZoom})`,
          }}
          dangerouslySetInnerHTML={{ __html: cleanBg }}
        />
      )}

      {/* Layer 2 (0.55x parallax): Midground setting, architecture, nature, room */}
      {cleanMid && (
        <AbsoluteFill
          style={{
            transform: `translate3d(${camPanX * 0.32 + shakeX * 0.55 + midSway}px, ${camTiltY * 0.22 + shakeY * 0.55 + Math.cos(frame / 24) * 4}px, 0) scale(${1 + (camZoom - 1) * 0.35})`,
            zIndex: 8,
          }}
          dangerouslySetInnerHTML={{ __html: cleanMid }}
        />
      )}

      {/* Layer 3 (1.0x parallax): Script characters & primary subjects (transparent bg, no card box) */}
      {cleanSubject && (
        <AbsoluteFill
          style={{
            transform: `translate3d(${camPanX * 0.5 + shakeX + subDx}px, ${camTiltY * 0.35 + shakeY + subDy}px, 0) rotate(${rollDeg}deg) scale(${(1 + (camZoom - 1) * 0.55) * subScale})`,
            opacity: subOpacity,
            filter: "drop-shadow(0 18px 30px rgba(2, 6, 23, 0.45))",
            zIndex: 14,
          }}
          dangerouslySetInnerHTML={{ __html: cleanSubject }}
        />
      )}

      {/* Layer 4 (1.28x parallax): Foreground framing silhouettes & near props */}
      {cleanFg && (
        <AbsoluteFill
          style={{
            transform: `translate3d(${camPanX * 0.72 + shakeX * 1.2}px, ${camTiltY * 0.48 + shakeY * 1.2 + fgDrift}px, 0) scale(${1 + (camZoom - 1) * 0.72})`,
            zIndex: 18,
            pointerEvents: "none",
          }}
          dangerouslySetInnerHTML={{ __html: cleanFg }}
        />
      )}

      {/* Subtle contrast scrim preserving subtitle readability */}
      <AbsoluteFill
        style={{
          pointerEvents: "none",
          zIndex: 19,
          background: captionsAtTop
            ? "linear-gradient(180deg, rgba(4, 7, 18, 0.55) 0%, rgba(4, 7, 18, 0.0) 24%, rgba(4, 7, 18, 0.0) 80%, rgba(4, 7, 18, 0.35) 100%)"
            : "linear-gradient(180deg, rgba(4, 7, 18, 0.25) 0%, rgba(4, 7, 18, 0.0) 20%, rgba(4, 7, 18, 0.0) 74%, rgba(4, 7, 18, 0.58) 100%)",
        }}
      />
    </div>
  );
};

