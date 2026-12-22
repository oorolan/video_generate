import React, { useLayoutEffect, useMemo, useRef } from "react";
import { noise2D } from "@remotion/noise";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  resolvePhraseTriggerFrame,
  sanitizeVectorSvg,
  type SvgCueReveal,
  type SvgSubjectMotion,
  type WordTiming,
} from "@video-gen/shared";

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
  words?: WordTiming[];
  sceneStartMs?: number;
  sceneEndMs?: number;
  svgCueReveals?: SvgCueReveal[];
  atmosphereAccent?: string;
}

/**
 * Renders 4 parallax-animated AI-generated SVG layers (backdrop -> atmospheric depth veil ->
 * midground setting -> script characters/subjects with word-synced cue reveals -> blurred
 * near foreground) and deterministically seeks SMIL `<animate>` / `<animateTransform>` tags.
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
  words = [],
  sceneStartMs = 0,
  sceneEndMs = 3000,
  svgCueReveals = [],
  atmosphereAccent = "#38bdf8",
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const viewBox = `0 0 ${width} ${height}`;
  const cleanId = sceneId.replace(/[^a-zA-Z0-9_-]/g, "_");

  const cleanBg = useMemo(
    () =>
      backgroundSvg
        ? sanitizeVectorSvg(backgroundSvg, {
            defaultViewBox: viewBox,
            preserveAspectRatio: "xMidYMid slice",
            idPrefix: `${cleanId}-bg`,
          })
        : null,
    [backgroundSvg, viewBox, cleanId],
  );
  const cleanMid = useMemo(
    () =>
      midgroundSvg
        ? sanitizeVectorSvg(midgroundSvg, {
            defaultViewBox: viewBox,
            preserveAspectRatio: "xMidYMid slice",
            idPrefix: `${cleanId}-mid`,
          })
        : null,
    [midgroundSvg, viewBox, cleanId],
  );
  const cleanSubject = useMemo(
    () =>
      subjectSvg
        ? sanitizeVectorSvg(subjectSvg, {
            defaultViewBox: viewBox,
            preserveAspectRatio: "xMidYMid meet",
            idPrefix: `${cleanId}-sub`,
          })
        : null,
    [subjectSvg, viewBox, cleanId],
  );
  const cleanFg = useMemo(
    () =>
      foregroundSvg
        ? sanitizeVectorSvg(foregroundSvg, {
            defaultViewBox: viewBox,
            preserveAspectRatio: "xMidYMid slice",
            idPrefix: `${cleanId}-fg`,
          })
        : null,
    [foregroundSvg, viewBox, cleanId],
  );

  // Deterministically seek SMIL <animate*> and animate word-synced sub-group cue reveals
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

    if (svgCueReveals.length > 0) {
      const safeDuration = Math.max(12, durationInFrames);
      for (const cue of svgCueReveals) {
        const cleanCue = cue.cueId.replace(/[^a-zA-Z0-9_-]/g, "");
        if (!cleanCue) continue;

        const defaultDelay = Math.round(safeDuration * (cue.defaultRatio ?? 0.35));
        const rawFrame = resolvePhraseTriggerFrame({
          words,
          sceneStartMs,
          sceneEndMs,
          triggerPhrase: cue.phrase,
          fps,
          defaultDelayFrames: defaultDelay,
          minFrame: 2,
        });
        const cueFrame = Math.min(rawFrame, Math.max(4, Math.floor(safeDuration * 0.72)));
        const elapsed = frame - cueFrame;
        const pop =
          elapsed < 0
            ? 0
            : spring({
                frame: elapsed,
                fps,
                config: { damping: 12, stiffness: 170, mass: 0.7 },
              });

        const opacity = elapsed < 0 ? 0.04 : Math.min(1, 0.04 + pop * 0.96);
        const scale = elapsed < 0 ? 0.82 : 0.82 + pop * 0.18;
        const dy = elapsed < 0 ? 18 : (1 - pop) * 18;

        const targets = root.querySelectorAll<SVGGraphicsElement>(
          `[id$="-${cleanCue}"], [id="${cleanCue}"], [data-cue="${cleanCue}"]`,
        );
        targets.forEach((el) => {
          el.style.opacity = opacity.toFixed(3);
          el.style.transformBox = "fill-box";
          el.style.transformOrigin = "center";
          el.style.transform = `translateY(${dy.toFixed(2)}px) scale(${scale.toFixed(3)})`;
        });
      }
    }
  }, [
    frame,
    fps,
    durationInFrames,
    words,
    sceneStartMs,
    sceneEndMs,
    svgCueReveals,
    cleanBg,
    cleanMid,
    cleanSubject,
    cleanFg,
  ]);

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
      {/* Layer 1 (0.2x parallax): Sky, walls, distant terrain, lighting & atmosphere */}
      {cleanBg && (
        <AbsoluteFill
          style={{
            transform: `translate3d(${camPanX * 0.14 + shakeX * 0.25}px, ${camTiltY * 0.1 + shakeY * 0.25}px, 0) scale(${bgSlowZoom})`,
          }}
          dangerouslySetInnerHTML={{ __html: cleanBg }}
        />
      )}

      {/* Layer 2 (0.55x parallax): Midground setting, architecture, furniture, room */}
      {cleanMid && (
        <AbsoluteFill
          style={{
            transform: `translate3d(${camPanX * 0.32 + shakeX * 0.55 + midSway}px, ${camTiltY * 0.22 + shakeY * 0.55 + Math.cos(frame / 24) * 4}px, 0) scale(${1 + (camZoom - 1) * 0.35})`,
            zIndex: 8,
          }}
          dangerouslySetInnerHTML={{ __html: cleanMid }}
        />
      )}

      {/* Depth separation haze veil between environment and focal subjects */}
      <AbsoluteFill
        style={{
          pointerEvents: "none",
          zIndex: 11,
          background: `radial-gradient(ellipse at 50% 48%, ${atmosphereAccent}14 0%, rgba(7, 11, 26, 0.22) 72%, rgba(7, 11, 26, 0.38) 100%)`,
        }}
      />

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

      {/* Layer 4 (1.28x parallax): Blurred foreground framing silhouettes & near depth props */}
      {cleanFg && (
        <AbsoluteFill
          style={{
            transform: `translate3d(${camPanX * 0.72 + shakeX * 1.2}px, ${camTiltY * 0.48 + shakeY * 1.2 + fgDrift}px, 0) scale(${1 + (camZoom - 1) * 0.72})`,
            filter: "blur(2px)",
            opacity: 0.92,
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
