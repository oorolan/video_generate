import React from "react";
import type {
  CharacterArchetype,
  CharacterEmotion,
  CharacterHandProp,
  CharacterPose,
} from "@video-gen/shared";

export interface EditorialSilhouetteProps {
  frame: number;
  x: number;
  groundY: number;
  archetype?: CharacterArchetype;
  pose?: CharacterPose;
  emotion?: CharacterEmotion;
  speechOpen?: number;
  flipX?: boolean;
  scale?: number;
  handProp?: CharacterHandProp;
  accentTint?: string;
  idPrefix?: string;
}

interface RoleTheme {
  body: string;
  bodyShade: string;
  accent: string;
  headTone: string;
  outline: string;
}

const ROLE_THEMES: Record<CharacterArchetype, RoleTheme> = {
  narrator: { body: "#1e293b", bodyShade: "#0f172a", accent: "#38bdf8", headTone: "#e2e8f0", outline: "#020617" },
  scientist: { body: "#f8fafc", bodyShade: "#cbd5e1", accent: "#0ea5e9", headTone: "#fef3c7", outline: "#0f172a" },
  guardian: { body: "#1e3a8a", bodyShade: "#0f172a", accent: "#facc15", headTone: "#e2e8f0", outline: "#020617" },
  explorer: { body: "#b45309", bodyShade: "#78350f", accent: "#4ade80", headTone: "#fde68a", outline: "#1c1917" },
  sage: { body: "#5b21b6", bodyShade: "#3b0764", accent: "#fbbf24", headTone: "#f1f5f9", outline: "#1e1b4b" },
  astronaut: { body: "#f1f5f9", bodyShade: "#94a3b8", accent: "#f97316", headTone: "#38bdf8", outline: "#0f172a" },
  robot: { body: "#334155", bodyShade: "#1e293b", accent: "#22d3ee", headTone: "#475569", outline: "#020617" },
  knight: { body: "#475569", bodyShade: "#1e293b", accent: "#ef4444", headTone: "#cbd5e1", outline: "#020617" },
  villain: { body: "#18181b", bodyShade: "#09090b", accent: "#e11d48", headTone: "#3f3f46", outline: "#000000" },
  angel: { body: "#fef9c3", bodyShade: "#fde047", accent: "#38bdf8", headTone: "#ffffff", outline: "#1e293b" },
  alex: { body: "#334155", bodyShade: "#1e293b", accent: "#38bdf8", headTone: "#e2e8f0", outline: "#0f172a" },
  none: { body: "#334155", bodyShade: "#1e293b", accent: "#38bdf8", headTone: "#e2e8f0", outline: "#0f172a" },
};

/**
 * Clean minimalist geometric editorial silhouette rig (Kurzgesagt-inspired),
 * completely replacing any anime Alex face while providing expressive full-body actions.
 */
export const EditorialSilhouette: React.FC<EditorialSilhouetteProps> = ({
  frame,
  x,
  groundY,
  archetype = "narrator",
  pose = "explaining",
  emotion = "calm",
  speechOpen = 0,
  flipX = false,
  scale = 1,
  handProp = "none",
  accentTint,
  idPrefix = "sil",
}) => {
  const base = ROLE_THEMES[archetype] ?? ROLE_THEMES.narrator;
  const accent = accentTint || base.accent;

  const isRunning = pose === "running";
  const isWalking = pose === "walking";
  const isJumping = pose === "jumping";
  const isFloating = pose === "floating";
  const isSitting = pose === "sitting";

  const cycle = frame * (isRunning ? 0.36 : isWalking ? 0.2 : 0.08);
  const legSwing = isRunning ? Math.sin(cycle) * 34 : isWalking ? Math.sin(cycle) * 18 : 0;
  const armSwing = isRunning
    ? Math.sin(cycle + Math.PI) * 38
    : isWalking
      ? Math.sin(cycle + Math.PI) * 16
      : pose === "pointing"
        ? -78
        : pose === "celebrating"
          ? -132 + Math.sin(frame * 0.25) * 12
          : pose === "explaining"
            ? -36 + Math.sin(frame * 0.22) * 18
            : pose === "working"
              ? -52 + Math.sin(frame * 0.3) * 10
              : Math.sin(frame * 0.07) * 6;

  const bobY = isRunning
    ? -Math.abs(Math.sin(cycle)) * 18
    : isWalking
      ? -Math.abs(Math.sin(cycle)) * 8
      : isJumping
        ? -48 + Math.sin(frame * 0.14) * 14
        : isFloating
          ? -32 + Math.sin(frame * 0.1) * 16
          : isSitting
            ? 28
            : Math.sin(frame * 0.09) * 4;

  const leanDeg = isRunning
    ? 14
    : pose === "looking_up"
      ? -6
      : emotion === "determined"
        ? 5
        : emotion === "surprised" || emotion === "fear"
          ? -6
          : 0;

  const headTilt =
    pose === "looking_up"
      ? -22
      : pose === "thinking" || emotion === "confused"
        ? 12
        : emotion === "curious"
          ? -8
          : Math.sin(frame * 0.08) * 3;

  const renderHandProp = () => {
    if (handProp === "none") return null;
    if (handProp === "torch") {
      const flicker = 1 + Math.sin(frame * 0.5) * 0.16;
      return (
        <g transform="translate(38 -10)">
          <rect x={-5} y={-44} width={10} height={54} rx={4} fill="#78350f" stroke={base.outline} strokeWidth={4} />
          <ellipse cx={0} cy={-56} rx={14 * flicker} ry={22 * flicker} fill="#fb923c" />
          <ellipse cx={0} cy={-54} rx={7 * flicker} ry={13 * flicker} fill="#fef08a" />
        </g>
      );
    }
    if (handProp === "staff") {
      return (
        <g transform="translate(46 -40)">
          <rect x={-4} y={-70} width={8} height={190} rx={4} fill="#92400e" stroke={base.outline} strokeWidth={4} />
          <circle cx={0} cy={-78} r={14} fill={accent} stroke={base.outline} strokeWidth={4} />
        </g>
      );
    }
    if (handProp === "book" || handProp === "scroll") {
      return (
        <g transform="translate(32 -6)">
          <rect x={-14} y={-18} width={34} height={26} rx={5} fill="#fef3c7" stroke={base.outline} strokeWidth={4} />
          <line x1={3} y1={-16} x2={3} y2={6} stroke={accent} strokeWidth={3} />
        </g>
      );
    }
    if (handProp === "sword") {
      return (
        <g transform="translate(36 -8) rotate(-32)">
          <rect x={-4} y={-68} width={8} height={64} rx={3} fill="#e2e8f0" stroke={base.outline} strokeWidth={4} />
          <rect x={-14} y={-6} width={28} height={7} rx={3} fill={accent} stroke={base.outline} strokeWidth={3} />
        </g>
      );
    }
    if (handProp === "shield") {
      return (
        <g transform="translate(32 4)">
          <path d="M-20,-24 H20 V8 C20,24 0,34 0,34 C0,34 -20,24 -20,8 Z" fill={accent} stroke={base.outline} strokeWidth={4} />
        </g>
      );
    }
    return null;
  };

  return (
    <g
      id={`${idPrefix}-sil`}
      transform={`translate(${x} ${groundY + bobY}) scale(${flipX ? -scale : scale}, ${scale}) rotate(${leanDeg})`}
    >
      {/* Back aura for angel / energy */}
      {archetype === "angel" && (
        <g opacity={0.85}>
          <path d="M-12,-140 C-78,-175 -92,-115 -34,-88 Z" fill="#fef08a" stroke={base.outline} strokeWidth={4} />
          <path d="M12,-140 C78,-175 92,-115 34,-88 Z" fill="#fef08a" stroke={base.outline} strokeWidth={4} />
        </g>
      )}

      {/* Back leg */}
      <g transform={`translate(-10 -82) rotate(${-legSwing})`}>
        <rect x={-11} y={0} width={22} height={76} rx={11} fill={base.bodyShade} stroke={base.outline} strokeWidth={5} />
      </g>

      {/* Front leg */}
      <g transform={`translate(10 -82) rotate(${legSwing})`}>
        <rect x={-11} y={0} width={22} height={76} rx={11} fill={base.body} stroke={base.outline} strokeWidth={5} />
      </g>

      {/* Back arm */}
      <g transform={`translate(-18 -158) rotate(${-armSwing * 0.5})`}>
        <rect x={-9} y={0} width={18} height={66} rx={9} fill={base.bodyShade} stroke={base.outline} strokeWidth={5} />
      </g>

      {/* Geometric editorial torso */}
      <path
        d="M-32,-168 C-34,-182 34,-182 32,-168 L26,-78 C24,-70 -24,-70 -26,-78 Z"
        fill={base.body}
        stroke={base.outline}
        strokeWidth={5}
      />
      {/* Role accent stripe / badge */}
      <path d="M-6,-168 L6,-168 L8,-92 L-8,-92 Z" fill={accent} opacity={0.92} />

      {/* Minimalist clean silhouette head (zero anime eyes/Alex wig) */}
      <g transform={`translate(0 -208) rotate(${headTilt})`}>
        <circle cx={0} cy={0} r={30} fill={base.headTone} stroke={base.outline} strokeWidth={5} />
        {archetype === "astronaut" && (
          <>
            <circle cx={0} cy={0} r={38} fill="#bae6fd" fillOpacity={0.28} stroke={base.outline} strokeWidth={5} />
            <rect x={-12} y={-10} width={28} height={16} rx={8} fill="#0f172a" />
          </>
        )}
        {archetype === "robot" && (
          <>
            <rect x={-16} y={-8} width={32} height={14} rx={7} fill="#020617" />
            <circle cx={4} cy={-1} r={4} fill={accent} />
            <line x1={0} y1={-30} x2={0} y2={-46} stroke={base.outline} strokeWidth={4} />
            <circle cx={0} cy={-49} r={6} fill={accent} stroke={base.outline} strokeWidth={3} />
          </>
        )}
        {archetype === "explorer" && (
          <path d="M-40,-16 H40 L20,-38 H-20 Z" fill="#92400e" stroke={base.outline} strokeWidth={4} />
        )}
        {archetype === "knight" && (
          <path d="M-8,-46 C4,-54 22,-46 26,-26 L10,-26 Z" fill={accent} stroke={base.outline} strokeWidth={4} />
        )}
        {speechOpen > 0.12 && archetype !== "astronaut" && archetype !== "robot" && (
          <ellipse cx={26} cy={4} rx={4 + speechOpen * 5} ry={4 + speechOpen * 6} fill={accent} opacity={0.85} />
        )}
      </g>

      {/* Front arm + optional role handProp */}
      <g transform={`translate(18 -158) rotate(${armSwing})`}>
        <rect x={-9} y={0} width={18} height={68} rx={9} fill={base.body} stroke={base.outline} strokeWidth={5} />
        <g transform="translate(0 60)">{renderHandProp()}</g>
      </g>
    </g>
  );
};
