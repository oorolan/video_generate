import React from "react";
import {
  sanitizeVectorSvg,
  type PropInteractionVerb,
  type ScenePropSlot,
} from "@video-gen/shared";
import { interpolate, spring, useVideoConfig } from "remotion";
import { clamp, easeInOut } from "./math.js";

export interface PropInteractionStageProps {
  localFrame: number;
  durationInFrames: number;
  triggerOffsetFrames?: number;
  width: number;
  height: number;
  groundY?: number;
  props: ScenePropSlot[];
  interaction?: PropInteractionVerb;
  accentColor: string;
}

/**
 * Renders up to 3 independent transparent vector object props inside 2.5D camera space
 * with deterministic interaction physics (collide, orbit, transfer_beam, converge, repel, stack_rise).
 */
export const PropInteractionStage: React.FC<PropInteractionStageProps> = ({
  localFrame,
  durationInFrames,
  triggerOffsetFrames = 0,
  width,
  height,
  groundY,
  props: propSlots,
  interaction = "none",
  accentColor,
}) => {
  const { fps } = useVideoConfig();

  const serializedKeys = propSlots.map((p) => `${p.id}:${p.svgMarkup ?? ""}`).join("|");
  const cleanSlots = React.useMemo(() => {
    return propSlots
      .map((slot) => {
        const clean = slot.svgMarkup
          ? sanitizeVectorSvg(slot.svgMarkup, {
              defaultViewBox: "0 0 360 360",
              preserveAspectRatio: "xMidYMid meet",
              idPrefix: `prop-${slot.id}`,
            })
          : null;
        return clean ? { slot, clean } : null;
      })
      .filter((item): item is { slot: ScenePropSlot; clean: string } => item !== null);
  }, [serializedKeys, propSlots]);

  if (cleanSlots.length === 0) {
    return null;
  }

  const baseSize = Math.round(Math.min(width, height) * (cleanSlots.length >= 2 ? 0.36 : 0.46));
  const animFrame = Math.max(0, localFrame);
  const progress = clamp(localFrame / Math.max(1, durationInFrames));
  const actionRatio = clamp(
    (localFrame - Math.max(0, triggerOffsetFrames)) /
      Math.max(12, durationInFrames - Math.max(0, triggerOffsetFrames)),
  );

  // Compute physical transforms per prop based on interaction verb
  const positions = cleanSlots.map(({ slot }, idx) => {
    const enterDelay = interaction === "stack_rise" ? idx * 7 : idx * 4;
    const enter = spring({
      frame: Math.max(0, animFrame - enterDelay),
      fps,
      config: { damping: 13, stiffness: 145, mass: 0.72 },
    });

    let cx = width * ((slot.xPercent ?? 50) / 100);
    let cy = height * ((slot.yPercent ?? 46) / 100);
    let dynScale = slot.scale ?? 1;
    let rotDeg = 0;

    // Micro continuous motion
    const phase = idx * 1.9;
    if (slot.motion === "pulse") {
      dynScale *= 1 + Math.sin(animFrame * 0.19 + phase) * 0.06;
      cy += Math.sin(animFrame * 0.1 + phase) * 8;
    } else if (slot.motion === "shake") {
      cx += Math.sin(animFrame * 1.3 + phase) * 7;
      cy += Math.cos(animFrame * 1.1 + phase) * 5;
      rotDeg += Math.sin(animFrame * 0.8 + phase) * 4;
    } else if (slot.motion !== "none") {
      cy += Math.sin(animFrame * 0.11 + phase) * 14;
      rotDeg += Math.sin(animFrame * 0.06 + phase) * 3;
    }

    // Macro interaction physics
    if (interaction === "collide" && cleanSlots.length >= 2) {
      const impactAt = 0.48;
      if (progress < impactAt) {
        const approach = easeInOut(progress / impactAt);
        const dir = idx === 0 ? 1 : -1;
        cx += dir * approach * (width * 0.14);
        rotDeg += dir * approach * 12;
      } else {
        const post = clamp((progress - impactAt) / (1 - impactAt));
        const recoil = Math.sin(post * Math.PI * 2.5) * Math.exp(-post * 3.5);
        const dir = idx === 0 ? -1 : 1;
        cx += dir * (width * 0.05 + recoil * 34);
        dynScale *= 1 + Math.abs(recoil) * 0.12;
      }
    } else if (interaction === "orbit" && cleanSlots.length >= 2) {
      const anchorX = width * 0.5;
      const anchorY = height * 0.45;
      if (idx === 0) {
        cx = anchorX;
        cy = anchorY + Math.sin(animFrame * 0.09) * 10;
      } else {
        const angle = animFrame * 0.075 + (idx - 1) * Math.PI;
        const rx = width * 0.25;
        const ry = height * 0.12;
        cx = anchorX + Math.cos(angle) * rx;
        cy = anchorY + Math.sin(angle) * ry;
        dynScale *= 0.78 + 0.28 * ((Math.sin(angle) + 1) * 0.5);
      }
    } else if (interaction === "converge" && cleanSlots.length >= 2) {
      const pull = easeInOut(actionRatio);
      cx = cx + (width * 0.5 - cx) * (0.42 * pull);
      cy = cy + (height * 0.46 - cy) * (0.28 * pull);
    } else if (interaction === "repel" && cleanSlots.length >= 2) {
      const push = easeInOut(actionRatio);
      const dir = idx % 2 === 0 ? -1 : 1;
      cx += dir * push * (width * 0.13);
      rotDeg += dir * push * 14;
    } else if (interaction === "stack_rise") {
      cy += (1 - enter) * 130;
    }

    const fadeOut = interpolate(
      localFrame,
      [Math.max(10, durationInFrames - 8), durationInFrames],
      [1, 0],
      { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
    );

    return {
      slot,
      cx,
      cy,
      scale: (0.72 + 0.28 * enter) * dynScale,
      rotDeg,
      opacity: clamp(enter * fadeOut),
    };
  });

  // Optional interaction visual FX between Prop 0 and Prop 1
  const p0 = positions[0];
  const p1 = positions[1];
  const collideSpark =
    interaction === "collide" && p0 && p1 && progress >= 0.44 && progress <= 0.72
      ? 1 - Math.abs(progress - 0.52) / 0.2
      : 0;

  return (
    <g>
      {interaction === "transfer_beam" && p0 && p1 && (
        <g opacity={clamp(Math.min(p0.opacity, p1.opacity))}>
          <path
            d={`M ${p0.cx} ${p0.cy} Q ${(p0.cx + p1.cx) / 2} ${Math.min(p0.cy, p1.cy) - 80} ${p1.cx} ${p1.cy}`}
            fill="none"
            stroke={accentColor}
            strokeWidth={8}
            strokeDasharray="22 14"
            strokeDashoffset={-animFrame * 14}
            strokeLinecap="round"
            opacity={0.85}
          />
          {[0, 0.33, 0.66].map((offset, bi) => {
            const t = (animFrame * 0.045 + offset) % 1;
            const mx = (p0.cx + p1.cx) / 2;
            const my = Math.min(p0.cy, p1.cy) - 80;
            const bx = (1 - t) * (1 - t) * p0.cx + 2 * (1 - t) * t * mx + t * t * p1.cx;
            const by = (1 - t) * (1 - t) * p0.cy + 2 * (1 - t) * t * my + t * t * p1.cy;
            return (
              <circle
                key={bi}
                cx={bx}
                cy={by}
                r={12}
                fill="#ffffff"
                stroke={accentColor}
                strokeWidth={5}
              />
            );
          })}
        </g>
      )}

      {positions.map((pos, idx) => {
        const clean = cleanSlots[idx]!.clean;
        const vbMatch = clean.match(/viewBox\s*=\s*["']([^"']+)["']/i);
        const propViewBox = vbMatch?.[1] || "0 0 360 360";
        const inner = clean.replace(/^<svg[^>]*>|<\/svg>$/gi, "");
        const s = baseSize * pos.scale;
        const shadowY = (groundY ?? height * 0.74) - 18;
        const heightNorm = clamp(1 - Math.abs(shadowY - pos.cy) / (height * 0.55));
        const shadowRx = Math.max(48, s * 0.34 * (0.65 + 0.35 * heightNorm));
        return (
          <g key={pos.slot.id} opacity={pos.opacity}>
            {/* Rim halo & grounded contact shadow tying prop into 2.5D floor depth */}
            <circle cx={pos.cx} cy={pos.cy} r={s * 0.48} fill={accentColor} opacity={0.12} />
            <ellipse
              cx={pos.cx}
              cy={shadowY}
              rx={shadowRx}
              ry={18}
              fill="#020617"
              opacity={0.22 + 0.24 * heightNorm}
            />
            <g
              transform={`translate(${pos.cx - s / 2} ${pos.cy - s / 2}) rotate(${pos.rotDeg} ${s / 2} ${s / 2})`}
              style={{ filter: "drop-shadow(0 18px 28px rgba(2,6,23,0.52))" }}
            >
              <svg width={s} height={s} viewBox={propViewBox}>
                <g dangerouslySetInnerHTML={{ __html: inner }} />
              </svg>
            </g>
          </g>
        );
      })}

      {collideSpark > 0.05 && p0 && p1 && (
        <g transform={`translate(${(p0.cx + p1.cx) / 2} ${(p0.cy + p1.cy) / 2})`} opacity={collideSpark}>
          <circle
            cx={0}
            cy={0}
            r={30 + (1 - collideSpark) * 140}
            fill="none"
            stroke={accentColor}
            strokeWidth={9}
          />
          <circle cx={0} cy={0} r={44 * collideSpark} fill="#ffffff" />
        </g>
      )}
    </g>
  );
};
