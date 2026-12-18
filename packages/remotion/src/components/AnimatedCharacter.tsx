import React from "react";
import { Img, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { CharacterArchetype, CharacterHandProp, CharacterPose } from "@video-gen/shared";

interface AnimatedCharacterProps {
  archetype: CharacterArchetype;
  pose: CharacterPose;
  accentColor: string;
  handProp?: CharacterHandProp;
  accentTint?: string;
  compact?: boolean;
  isSpeaking?: boolean;
  flipX?: boolean;
  roleLabel?: string;
  sketchOutline?: boolean;
}

const ARCHETYPE_PALETTES: Record<
  Exclude<CharacterArchetype, "none">,
  { coat: string; coatDark: string; pants: string; shoes: string; skin: string; hair: string; trim: string }
> = {
  alex: { coat: "#1e293b", coatDark: "#0f172a", pants: "#1e293b", shoes: "#f8fafc", skin: "#f7cba4", hair: "#0f172a", trim: "#38bdf8" },
  narrator: { coat: "#334155", coatDark: "#1e293b", pants: "#0f172a", shoes: "#f8fafc", skin: "#f7cba4", hair: "#1e293b", trim: "#38bdf8" },
  angel: { coat: "#f8fafc", coatDark: "#cbd5e1", pants: "#e2e8f0", shoes: "#fbbf24", skin: "#fde2c8", hair: "#f59e0b", trim: "#fde047" },
  sage: { coat: "#6d28d9", coatDark: "#4c1d95", pants: "#312e81", shoes: "#f59e0b", skin: "#f1c29b", hair: "#f1f5f9", trim: "#c084fc" },
  explorer: { coat: "#f97316", coatDark: "#c2410c", pants: "#0f766e", shoes: "#fbbf24", skin: "#f7cba4", hair: "#451a03", trim: "#fed7aa" },
  scientist: { coat: "#f8fafc", coatDark: "#cbd5e1", pants: "#1e293b", shoes: "#0284c7", skin: "#f7cba4", hair: "#334155", trim: "#22d3ee" },
  guardian: { coat: "#2563eb", coatDark: "#1e40af", pants: "#0f172a", shoes: "#facc15", skin: "#d9a077", hair: "#0f172a", trim: "#facc15" },
  robot: { coat: "#64748b", coatDark: "#334155", pants: "#475569", shoes: "#0ea5e9", skin: "#cbd5e1", hair: "#0ea5e9", trim: "#22d3ee" },
  knight: { coat: "#94a3b8", coatDark: "#475569", pants: "#334155", shoes: "#1e293b", skin: "#e5b28a", hair: "#475569", trim: "#facc15" },
  astronaut: { coat: "#f8fafc", coatDark: "#cbd5e1", pants: "#e2e8f0", shoes: "#0284c7", skin: "#fde2c8", hair: "#1e293b", trim: "#38bdf8" },
  villain: { coat: "#581c87", coatDark: "#2e1065", pants: "#18181b", shoes: "#dc2626", skin: "#cbd5e1", hair: "#09090b", trim: "#ef4444" },
};

function resolveAlexSpriteFile(pose: CharacterPose, handProp: CharacterHandProp): string {
  switch (pose) {
    case "walking":
      return "walking";
    case "running":
      return "running";
    case "jumping":
      return "jumping";
    case "celebrating":
      return "celebrating";
    case "working":
      return handProp === "scroll" || handProp === "book" ? "phone" : "working";
    case "thinking":
      return "thinking";
    case "pointing":
      return "pointing";
    case "explaining":
      return "explaining";
    case "floating":
      return "normal";
    default:
      return "explaining";
  }
}

/**
 * Cartoon / Anime V3 character: renders Alex sprite-sheet poses when archetype="alex",
 * and falls back to expressive Storytime/Kurzgesagt vector characters for co-stars.
 */
export const AnimatedCharacter: React.FC<AnimatedCharacterProps> = ({
  archetype,
  pose,
  accentColor,
  handProp = "none",
  accentTint,
  compact = false,
  isSpeaking = false,
  flipX = false,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (archetype === "none") return null;

  const basePalette = ARCHETYPE_PALETTES[archetype] || ARCHETYPE_PALETTES.explorer;
  const palette = accentTint
    ? { ...basePalette, coat: accentTint, trim: "#fde68a" }
    : basePalette;

  const enter = spring({
    frame,
    fps,
    config: { damping: 11, stiffness: 185, mass: 0.6 },
  });

  // Cartoon squash & stretch at spawn
  const squashX = enter < 0.99 ? 1 + (1 - enter) * 0.16 : 1;
  const squashY = enter < 0.99 ? 1 - (1 - enter) * 0.12 : 1;

  if (archetype === "alex") {
    const spriteName = resolveAlexSpriteFile(pose, handProp);
    const breathY =
      pose === "jumping"
        ? -Math.abs(Math.sin(frame * 0.16)) * 44
        : pose === "running"
          ? -Math.abs(Math.sin(frame * 0.36)) * 14
          : pose === "walking"
            ? -Math.abs(Math.sin(frame * 0.22)) * 8
            : Math.sin(frame / 11) * 5;
    const talkPulse = isSpeaking ? 1 + Math.abs(Math.sin(frame * 0.32)) * 0.028 : 1;

    return (
      <div
        style={{
          position: "relative",
          height: compact ? 470 : 560,
          width: "auto",
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "center",
          transform: `translateY(${(1 - enter) * 65 + breathY}px) scale(${(0.84 + enter * 0.16) * squashX * talkPulse}, ${(0.84 + enter * 0.16) * squashY * talkPulse}) scaleX(${flipX ? -1 : 1})`,
          opacity: enter,
        }}
      >
        <Img
          src={staticFile(`anime/alex/${spriteName}.png`)}
          style={{
            height: "100%",
            width: "auto",
            objectFit: "contain",
            filter: "drop-shadow(0 18px 26px rgba(2, 6, 23, 0.68))",
          }}
        />
      </div>
    );
  }

  const isWalking = pose === "walking";
  const isRunning = pose === "running";
  const isJumping = pose === "jumping";
  const isFloating = pose === "floating";

  const strideRate = isRunning ? 0.38 : isWalking ? 0.22 : 0.08;
  const stridePhase = frame * strideRate;

  const verticalMotion = isJumping
    ? -Math.abs(Math.sin(frame * 0.15)) * 54
    : isRunning
      ? -Math.abs(Math.sin(stridePhase)) * 18
      : isWalking
        ? -Math.abs(Math.sin(stridePhase)) * 8
        : isFloating
          ? Math.sin(frame / 11) * 14
          : Math.sin(frame / 14) * 3.5;

  const bodyLean = isRunning
    ? 11 + Math.sin(stridePhase) * 3
    : isWalking
      ? 4 + Math.sin(stridePhase) * 1.5
      : isJumping
        ? -5
        : pose === "thinking"
          ? -3
          : 0;

  const leftLegHip = isRunning
    ? Math.sin(stridePhase) * 44
    : isWalking
      ? Math.sin(stridePhase) * 26
      : isJumping
        ? -34
        : 0;
  const leftKnee = isRunning
    ? Math.max(0, -Math.cos(stridePhase) * 52 + 22)
    : isWalking
      ? Math.max(0, -Math.cos(stridePhase) * 24 + 8)
      : isJumping
        ? 48
        : 0;

  const rightLegHip = isRunning
    ? -Math.sin(stridePhase) * 44
    : isWalking
      ? -Math.sin(stridePhase) * 26
      : isJumping
        ? 22
        : 0;
  const rightKnee = isRunning
    ? Math.max(0, Math.cos(stridePhase) * 52 + 22)
    : isWalking
      ? Math.max(0, Math.cos(stridePhase) * 24 + 8)
      : isJumping
        ? 38
        : 0;

  const leftArmAngle = isRunning
    ? -Math.sin(stridePhase) * 48
    : isWalking
      ? -Math.sin(stridePhase) * 26
      : isJumping
        ? -134 + Math.sin(frame * 0.25) * 10
        : pose === "celebrating"
          ? -136 + Math.sin(frame / 5.5) * 15
          : pose === "thinking"
            ? -26
            : pose === "working"
              ? -52 + Math.sin(frame / 6) * 14
              : 18 + Math.sin(frame / 10) * 7;

  const rightArmAngle = isRunning
    ? Math.sin(stridePhase) * 48
    : isWalking
      ? Math.sin(stridePhase) * 26
      : isJumping
        ? -138 - Math.sin(frame * 0.25) * 10
        : pose === "celebrating"
          ? -142 - Math.sin(frame / 5.5) * 15
          : pose === "pointing"
            ? -98 + Math.sin(frame / 7) * 8
            : pose === "explaining"
              ? -64 + Math.sin(frame / 5.5) * 20
              : pose === "working"
                ? -56 - Math.sin(frame / 6) * 14
                : -20 + Math.sin(frame / 11) * 7;

  const headTilt =
    Math.sin(frame / 16) * 3.2 +
    (isSpeaking ? Math.sin(frame / 4.2) * 2.2 : 0) +
    (pose === "thinking" ? -8 : 0);
  const isBlinking = frame % 84 < 4;
  const eyeGazeX = Math.sin(frame / 22) * 3.2;
  const browLift = pose === "celebrating" || pose === "pointing" ? -4.5 : isSpeaking ? -2 : 0;
  const mouthOpen = isSpeaking ? 4 + Math.abs(Math.sin(frame * 0.85)) * 12 : 0;
  const wingFlap = Math.sin(frame / 7.5) * 12;

  const ink = "#0f172a";
  const shadowScale = Math.max(0.55, 1 + verticalMotion / 120);

  return (
    <div
      style={{
        position: "relative",
        width: compact ? 340 : 410,
        height: compact ? 465 : 550,
        transform: `translateY(${(1 - enter) * 65}px) scale(${(0.82 + enter * 0.18) * squashX}, ${(0.82 + enter * 0.18) * squashY}) scaleX(${flipX ? -1 : 1})`,
        opacity: enter,
      }}
    >
      <svg viewBox="0 0 340 500" width="100%" height="100%">
        {/* Ground contact shadow responding to jump height */}
        <ellipse
          cx="170"
          cy="468"
          rx={70 * shadowScale}
          ry={13 * shadowScale}
          fill="rgba(2, 6, 23, 0.38)"
        />

        <g transform={`translate(0, ${verticalMotion})`}>
          <g transform={`translate(170, 292) rotate(${bodyLean}) translate(-170, -292)`}>
            {/* Left leg (back) */}
            <g transform={`translate(148, 300) rotate(${leftLegHip})`}>
              <rect x="-15" y="-4" width="30" height="78" rx="15" fill={palette.pants} stroke={ink} strokeWidth="4" />
              <g transform={`translate(0, 68) rotate(${leftKnee})`}>
                <rect x="-13" y="-4" width="26" height="74" rx="13" fill={palette.pants} stroke={ink} strokeWidth="4" />
                <path
                  d="M -15 62 L 26 62 C 34 62, 36 82, 22 84 L -16 84 C -20 84, -20 62, -15 62 Z"
                  fill={palette.shoes}
                  stroke={ink}
                  strokeWidth="4"
                  strokeLinejoin="round"
                />
              </g>
            </g>

            {/* Right leg (front) */}
            <g transform={`translate(192, 300) rotate(${rightLegHip})`}>
              <rect x="-15" y="-4" width="30" height="78" rx="15" fill={palette.pants} stroke={ink} strokeWidth="4" />
              <g transform={`translate(0, 68) rotate(${rightKnee})`}>
                <rect x="-13" y="-4" width="26" height="74" rx="13" fill={palette.pants} stroke={ink} strokeWidth="4" />
                <path
                  d="M -15 62 L 26 62 C 34 62, 36 82, 22 84 L -16 84 C -20 84, -20 62, -15 62 Z"
                  fill={palette.shoes}
                  stroke={ink}
                  strokeWidth="4"
                  strokeLinejoin="round"
                />
              </g>
            </g>

            {/* Angel wings / Hero capes */}
            {archetype === "angel" && (
              <g transform="translate(170, 208)">
                <path
                  d="M -24 -12 C -114 -82, -144 -18, -108 38 C -82 68, -36 46, -16 18 Z"
                  fill="#ffffff"
                  stroke={ink}
                  strokeWidth="4"
                  strokeLinejoin="round"
                  transform={`rotate(${-wingFlap})`}
                />
                <path
                  d="M 24 -12 C 114 -82, 144 -18, 108 38 C 82 68, 36 46, 16 18 Z"
                  fill="#ffffff"
                  stroke={ink}
                  strokeWidth="4"
                  strokeLinejoin="round"
                  transform={`rotate(${wingFlap})`}
                />
              </g>
            )}

            {(archetype === "guardian" || archetype === "villain" || archetype === "knight") && (
              <path
                d={`M 122 190 L ${82 + Math.sin(frame / 8) * 12} 352 L 258 352 L 218 190 Z`}
                fill={archetype === "villain" ? "#7f1d1d" : archetype === "knight" ? "#1d4ed8" : "#dc2626"}
                stroke={ink}
                strokeWidth="4"
                strokeLinejoin="round"
              />
            )}

            {/* Back Arm (seamless capsule limb) */}
            <g transform={`translate(118, 208) rotate(${leftArmAngle})`}>
              <rect x="-13" y="-6" width="26" height="62" rx="13" fill={palette.coatDark} stroke={ink} strokeWidth="4" />
              <g transform="translate(0, 50) rotate(-18)">
                <rect x="-11" y="-4" width="22" height="52" rx="11" fill={palette.coatDark} stroke={ink} strokeWidth="4" />
                <circle cx="0" cy="52" r="14" fill={palette.skin} stroke={ink} strokeWidth="4" />
              </g>
            </g>

            {/* Torso (rounded cartoon tunic/jacket + cel shadow + belt) */}
            <path
              d="M 118 308 C 114 224, 130 184, 170 184 C 210 184, 226 224, 222 308 C 222 316, 118 316, 118 308 Z"
              fill={palette.coat}
              stroke={ink}
              strokeWidth="4.5"
              strokeLinejoin="round"
            />
            <path
              d="M 176 186 C 210 190, 222 226, 219 306 L 176 306 Z"
              fill={palette.coatDark}
              opacity="0.32"
            />
            {/* Belt / Trim */}
            <rect x="119" y="282" width="102" height="14" rx="6" fill={palette.coatDark} stroke={ink} strokeWidth="3.5" />
            <rect x="160" y="280" width="20" height="18" rx="4" fill={palette.trim} stroke={ink} strokeWidth="3" />

            {/* Collar & Neck */}
            <rect x="155" y="160" width="30" height="30" rx="12" fill={palette.skin} stroke={ink} strokeWidth="4" />
            <path
              d="M 145 189 L 170 218 L 195 189"
              fill="none"
              stroke={palette.trim}
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {archetype === "robot" && (
              <circle
                cx="170"
                cy="242"
                r={13 + (isSpeaking ? Math.abs(Math.sin(frame * 0.6)) * 4 : Math.sin(frame / 10) * 2)}
                fill={accentColor}
                stroke={ink}
                strokeWidth="3.5"
              />
            )}

            {archetype === "knight" && (
              <polygon
                points="170,210 194,224 190,260 170,276 150,260 146,224"
                fill="#e2e8f0"
                stroke="#facc15"
                strokeWidth="3.5"
              />
            )}

            {/* Front Arm (seamless shoulder cap + clean cartoon hand) */}
            <g transform={`translate(222, 208) rotate(${rightArmAngle})`}>
              {/* Outer ink outline layer */}
              <rect x="-13" y="-6" width="26" height="62" rx="13" fill={palette.coat} stroke={ink} strokeWidth="4" />
              <g transform="translate(0, 50) rotate(-14)">
                <rect x="-11" y="-4" width="22" height="52" rx="11" fill={palette.coat} stroke={ink} strokeWidth="4" />
                {/* Cover elbow seam */}
                <circle cx="0" cy="4" r="9" fill={palette.coat} />
                {/* Cartoon Hand */}
                <circle cx="0" cy="52" r="14" fill={palette.skin} stroke={ink} strokeWidth="4" />
                {handProp === "sword" && (
                  <g transform="translate(6, 50) rotate(-32)">
                    <rect x="-5" y="-128" width="10" height="108" rx="4" fill="#e2e8f0" stroke={ink} strokeWidth="3.5" />
                    <polygon points="-5,-124 5,-124 0,-144" fill="#f8fafc" stroke={ink} strokeWidth="3" />
                    <rect x="-20" y="-22" width="40" height="10" rx="4" fill="#eab308" stroke={ink} strokeWidth="3" />
                    <rect x="-5" y="-12" width="10" height="22" rx="4" fill="#78350f" stroke={ink} strokeWidth="3" />
                  </g>
                )}
                {handProp === "torch" && (
                  <g transform="translate(4, 48) rotate(-12)">
                    <rect x="-5" y="-68" width="10" height="72" rx="4" fill="#78350f" stroke={ink} strokeWidth="3" />
                    <rect x="-9" y="-76" width="18" height="12" rx="4" fill="#52525b" stroke={ink} strokeWidth="3" />
                    <path
                      d={`M -13 -76 Q 0 ${-120 - Math.sin(frame * 0.45) * 10} 13 -76 Z`}
                      fill="#f97316"
                      stroke={ink}
                      strokeWidth="3"
                    />
                    <path
                      d={`M -7 -76 Q 0 ${-104 - Math.cos(frame * 0.5) * 7} 7 -76 Z`}
                      fill="#fef08a"
                    />
                  </g>
                )}
                {handProp === "scroll" && (
                  <g transform="translate(10, 48) rotate(14)">
                    <rect x="-15" y="-34" width="30" height="44" rx="6" fill="#fef3c7" stroke={ink} strokeWidth="3.5" />
                    <line x1="-8" y1="-20" x2="8" y2="-20" stroke="#78350f" strokeWidth="3" strokeLinecap="round" />
                    <line x1="-8" y1="-8" x2="8" y2="-8" stroke="#78350f" strokeWidth="3" strokeLinecap="round" />
                  </g>
                )}
                {handProp === "book" && (
                  <g transform="translate(10, 46) rotate(10)">
                    <rect x="-16" y="-26" width="32" height="38" rx="5" fill="#1d4ed8" stroke={ink} strokeWidth="3.5" />
                    <line x1="-10" y1="-16" x2="-10" y2="8" stroke="#fef9c3" strokeWidth="3" strokeLinecap="round" />
                  </g>
                )}
                {handProp === "staff" && (
                  <g transform="translate(4, 48) rotate(-8)">
                    <rect x="-4" y="-135" width="8" height="185" rx="4" fill="#78350f" stroke={ink} strokeWidth="3" />
                    <circle cx="0" cy="-140" r="11" fill={accentColor} stroke={ink} strokeWidth="3" />
                  </g>
                )}
                {handProp === "shield" && (
                  <g transform="translate(14, 36)">
                    <ellipse cx="0" cy="0" rx="22" ry="30" fill="#eab308" stroke={ink} strokeWidth="4" />
                    <circle cx="0" cy="0" r="9" fill="#1e293b" stroke="#fef08a" strokeWidth="3" />
                  </g>
                )}
                {pose === "pointing" && handProp === "none" && (
                  <circle cx="6" cy="68" r={7 + Math.sin(frame / 5) * 2} fill={accentColor} stroke={ink} strokeWidth="2.5" />
                )}
              </g>
              {/* Shoulder joint patch covering seam cleanly */}
              <circle cx="0" cy="2" r="11.5" fill={palette.coat} />
            </g>

            {/* Oversized Expressive Cartoon Head */}
            <g transform={`translate(170, 110) rotate(${headTilt})`}>
              {archetype === "angel" && (
                <ellipse
                  cx="0"
                  cy={-78 + Math.sin(frame / 10) * 3}
                  rx="42"
                  ry="10"
                  fill="none"
                  stroke="#fde047"
                  strokeWidth="7"
                />
              )}

              {archetype === "villain" && (
                <g fill="#ef4444" stroke={ink} strokeWidth="4" strokeLinejoin="round">
                  <polygon points="-36,-36 -54,-82 -14,-50" />
                  <polygon points="36,-36 54,-82 14,-50" />
                </g>
              )}

              {archetype === "robot" && (
                <g>
                  <line x1="0" y1="-50" x2="0" y2="-78" stroke={ink} strokeWidth="5" strokeLinecap="round" />
                  <circle cx="0" cy="-84" r={9 + (isSpeaking ? 3 : 0)} fill={accentColor} stroke={ink} strokeWidth="3.5" />
                </g>
              )}

              {/* Cute cartoon ears */}
              {archetype !== "robot" && (
                <>
                  <circle cx="-54" cy="4" r="12" fill={palette.skin} stroke={ink} strokeWidth="4" />
                  <circle cx="54" cy="4" r="12" fill={palette.skin} stroke={ink} strokeWidth="4" />
                </>
              )}

              {/* Back hair silhouette */}
              {archetype !== "robot" && archetype !== "knight" && (
                <ellipse cx="0" cy="-14" rx="58" ry="56" fill={palette.hair} stroke={ink} strokeWidth="4.5" />
              )}

              {/* Face base */}
              {archetype === "robot" ? (
                <rect
                  x="-54"
                  y="-52"
                  width="108"
                  height="96"
                  rx="28"
                  fill="#64748b"
                  stroke={ink}
                  strokeWidth="4.5"
                />
              ) : (
                <ellipse
                  cx="0"
                  cy="2"
                  rx="54"
                  ry="50"
                  fill={palette.skin}
                  stroke={ink}
                  strokeWidth="4.5"
                />
              )}

              {/* Stylish cartoon hair bangs / helmet */}
              {archetype === "knight" ? (
                <path
                  d="M -54 -6 C -54 -72, 54 -72, 54 -6 L 44 0 L -44 0 Z"
                  fill="#94a3b8"
                  stroke={ink}
                  strokeWidth="4.5"
                  strokeLinejoin="round"
                />
              ) : archetype !== "robot" ? (
                <path
                  d="M -52 -16 C -42 -58, 42 -58, 52 -16 C 34 -34, 14 -20, -2 -32 C -18 -20, -34 -32, -52 -16 Z"
                  fill={palette.hair}
                  stroke={ink}
                  strokeWidth="4"
                  strokeLinejoin="round"
                />
              ) : null}

              {/* Astronaut helmet glass */}
              {archetype === "astronaut" && (
                <circle cx="0" cy="0" r="66" fill="rgba(56, 189, 248, 0.2)" stroke="#f8fafc" strokeWidth="5" />
              )}

              {/* Sage beard */}
              {archetype === "sage" && (
                <path
                  d="M -40 16 C -38 64, 38 64, 40 16 C 18 30, -18 30, -40 16 Z"
                  fill="#f1f5f9"
                  stroke={ink}
                  strokeWidth="4"
                  strokeLinejoin="round"
                />
              )}

              {/* Rosy cartoon cheeks */}
              {archetype !== "robot" && archetype !== "villain" && (
                <>
                  <ellipse cx="-32" cy="12" rx="9" ry="5" fill="#fb7185" opacity="0.34" />
                  <ellipse cx="32" cy="12" rx="9" ry="5" fill="#fb7185" opacity="0.34" />
                </>
              )}

              {/* Expressive Eyebrows */}
              {archetype !== "robot" && (
                <g stroke={ink} strokeWidth="4.5" strokeLinecap="round">
                  <path d={`M -29 ${-22 + browLift} Q -18 ${-27 + browLift} -8 ${-22 + browLift}`} fill="none" />
                  <path d={`M 8 ${-22 + browLift} Q 18 ${-27 + browLift} 29 ${-22 + browLift}`} fill="none" />
                </g>
              )}

              {/* Expressive Sclera + Pupil Cartoon Eyes */}
              {archetype === "robot" ? (
                <g>
                  <rect x="-36" y="-14" width="72" height={isBlinking ? 5 : 22} rx="11" fill="#0f172a" />
                  <rect x="-28" y="-10" width="22" height={isBlinking ? 3 : 14} rx="7" fill={accentColor} />
                  <rect x="6" y="-10" width="22" height={isBlinking ? 3 : 14} rx="7" fill={accentColor} />
                  {isSpeaking && (
                    <g fill={accentColor}>
                      <rect x="-18" y="18" width="8" height={4 + Math.abs(Math.sin(frame * 0.9)) * 11} rx="4" />
                      <rect x="-4" y="18" width="8" height={4 + Math.abs(Math.cos(frame * 0.7)) * 13} rx="4" />
                      <rect x="10" y="18" width="8" height={4 + Math.abs(Math.sin(frame * 1.1)) * 11} rx="4" />
                    </g>
                  )}
                </g>
              ) : isBlinking ? (
                <>
                  <path d="M -27 -4 Q -18 2 -9 -4" fill="none" stroke={ink} strokeWidth="4.5" strokeLinecap="round" />
                  <path d="M 9 -4 Q 18 2 27 -4" fill="none" stroke={ink} strokeWidth="4.5" strokeLinecap="round" />
                </>
              ) : (
                <>
                  {/* Left eye */}
                  <ellipse cx="-18" cy="-4" rx="10.5" ry="12.5" fill="#ffffff" stroke={ink} strokeWidth="3.5" />
                  <circle cx={-17 + eyeGazeX} cy="-3" r="6" fill={archetype === "villain" ? "#dc2626" : "#0f172a"} />
                  <circle cx={-14.5 + eyeGazeX} cy="-6" r="2.4" fill="#ffffff" />
                  {/* Right eye */}
                  <ellipse cx="18" cy="-4" rx="10.5" ry="12.5" fill="#ffffff" stroke={ink} strokeWidth="3.5" />
                  <circle cx={19 + eyeGazeX} cy="-3" r="6" fill={archetype === "villain" ? "#dc2626" : "#0f172a"} />
                  <circle cx={21.5 + eyeGazeX} cy="-6" r="2.4" fill="#ffffff" />
                </>
              )}

              {/* Glasses for scientist */}
              {archetype === "scientist" && (
                <g fill="none" stroke={ink} strokeWidth="4">
                  <circle cx="-18" cy="-4" r="15" />
                  <circle cx="18" cy="-4" r="15" />
                  <line x1="-3" y1="-4" x2="3" y2="-4" />
                </g>
              )}

              {/* Animated lip-sync cartoon mouth */}
              {archetype !== "robot" &&
                (isSpeaking ? (
                  <g>
                    <ellipse
                      cx="0"
                      cy="22"
                      rx="14"
                      ry={Math.max(5, mouthOpen * 0.72)}
                      fill="#7f1d1d"
                      stroke={ink}
                      strokeWidth="3.5"
                    />
                    <rect x="-8" y={22 - mouthOpen * 0.48} width="16" height="4.5" rx="2" fill="#ffffff" />
                    <ellipse cx="0" cy={22 + mouthOpen * 0.34} rx="8" ry={Math.max(2.5, mouthOpen * 0.32)} fill="#fb7185" />
                  </g>
                ) : (
                  <path
                    d={
                      pose === "celebrating" || isJumping
                        ? "M -15 18 Q 0 34 15 18"
                        : pose === "thinking"
                          ? "M -10 21 Q 0 18 10 22"
                          : "M -13 19 Q 0 29 13 19"
                    }
                    fill="none"
                    stroke={ink}
                    strokeWidth="4.2"
                    strokeLinecap="round"
                  />
                ))}
            </g>
          </g>
        </g>
      </svg>
    </div>
  );
};
