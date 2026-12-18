import React, { useId } from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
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
  narrator: { coat: "#1e293b", coatDark: "#0f172a", pants: "#0f172a", shoes: "#334155", skin: "#f5cba7", hair: "#0f172a", trim: "#38bdf8" },
  angel: { coat: "#f8fafc", coatDark: "#cbd5e1", pants: "#e2e8f0", shoes: "#fbbf24", skin: "#fde2c8", hair: "#fbbf24", trim: "#fde047" },
  sage: { coat: "#4c1d95", coatDark: "#2e1065", pants: "#312e81", shoes: "#1e1b4b", skin: "#f1c29b", hair: "#e2e8f0", trim: "#c084fc" },
  explorer: { coat: "#ea580c", coatDark: "#9a3412", pants: "#0f766e", shoes: "#1e3a8a", skin: "#f5cba7", hair: "#451a03", trim: "#fb923c" },
  scientist: { coat: "#f1f5f9", coatDark: "#94a3b8", pants: "#1e293b", shoes: "#0f172a", skin: "#f5cba7", hair: "#334155", trim: "#22d3ee" },
  guardian: { coat: "#1d4ed8", coatDark: "#172554", pants: "#0f172a", shoes: "#facc15", skin: "#d9a077", hair: "#1e293b", trim: "#facc15" },
  robot: { coat: "#475569", coatDark: "#1e293b", pants: "#334155", shoes: "#0ea5e9", skin: "#94a3b8", hair: "#0ea5e9", trim: "#22d3ee" },
  knight: { coat: "#64748b", coatDark: "#334155", pants: "#475569", shoes: "#1e293b", skin: "#e5b28a", hair: "#475569", trim: "#facc15" },
  astronaut: { coat: "#f8fafc", coatDark: "#94a3b8", pants: "#cbd5e1", shoes: "#0284c7", skin: "#fde2c8", hair: "#1e293b", trim: "#38bdf8" },
  villain: { coat: "#3b0764", coatDark: "#09090b", pants: "#18181b", shoes: "#991b1b", skin: "#cbd5e1", hair: "#09090b", trim: "#ef4444" },
};

/**
 * Full-body articulated flat-vector character supporting real locomotion cycles
 * (walking, running, jumping) and expressive speaking/gesture poses.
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
  sketchOutline = false,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const auraId = useId();

  if (archetype === "none") return null;

  const basePalette = ARCHETYPE_PALETTES[archetype] || ARCHETYPE_PALETTES.explorer;
  const palette = accentTint
    ? { ...basePalette, coat: accentTint, trim: "#fde68a" }
    : basePalette;
  const enter = spring({
    frame,
    fps,
    config: { damping: 12, stiffness: 170, mass: 0.65 },
  });

  const isWalking = pose === "walking";
  const isRunning = pose === "running";
  const isJumping = pose === "jumping";
  const isFloating = pose === "floating";

  const strideRate = isRunning ? 0.38 : isWalking ? 0.22 : 0.08;
  const stridePhase = frame * strideRate;

  // Vertical bounce & locomotion offsets
  const verticalMotion = isJumping
    ? -Math.abs(Math.sin(frame * 0.14)) * 54
    : isRunning
      ? -Math.abs(Math.sin(stridePhase)) * 16
      : isWalking
        ? -Math.abs(Math.sin(stridePhase)) * 8
        : isFloating
          ? Math.sin(frame / 11) * 14
          : Math.sin(frame / 16) * 3;

  const bodyLean = isRunning
    ? 10 + Math.sin(stridePhase) * 3
    : isWalking
      ? 4 + Math.sin(stridePhase) * 1.5
      : isJumping
        ? -4
        : 0;

  // Articulated hip + knee angles for full-body motion
  const leftLegHip = isRunning
    ? Math.sin(stridePhase) * 42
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
    ? -Math.sin(stridePhase) * 42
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

  // Articulated arm swing / gesture angles
  const leftArmAngle = isRunning
    ? -Math.sin(stridePhase) * 46
    : isWalking
      ? -Math.sin(stridePhase) * 26
      : isJumping
        ? -132 + Math.sin(frame * 0.25) * 10
        : pose === "celebrating"
          ? -135 + Math.sin(frame / 5.5) * 16
          : pose === "thinking"
            ? -22
            : pose === "working"
              ? -52 + Math.sin(frame / 6) * 14
              : 14 + Math.sin(frame / 10) * 8;

  const rightArmAngle = isRunning
    ? Math.sin(stridePhase) * 46
    : isWalking
      ? Math.sin(stridePhase) * 26
      : isJumping
        ? -138 - Math.sin(frame * 0.25) * 10
        : pose === "celebrating"
          ? -140 - Math.sin(frame / 5.5) * 16
          : pose === "pointing"
            ? -96 + Math.sin(frame / 7) * 8
            : pose === "explaining"
              ? -58 + Math.sin(frame / 6) * 20
              : pose === "working"
                ? -56 - Math.sin(frame / 6) * 14
                : -16 + Math.sin(frame / 11) * 7;

  const headTilt = Math.sin(frame / 18) * 3 + (isSpeaking ? Math.sin(frame / 4.5) * 1.8 : 0);
  const isBlinking = frame % 86 < 4;
  const eyeGazeX = Math.sin(frame / 24) * 2.4;
  const browLift = pose === "celebrating" || pose === "pointing" ? -4 : isSpeaking ? -2 : 0;
  const mouthOpen = isSpeaking ? 3 + Math.abs(Math.sin(frame * 0.85)) * 11 : 0;
  const wingFlap = Math.sin(frame / 7.5) * 11;

  const inkStroke = sketchOutline ? "#111827" : palette.trim;
  const shadowScale = Math.max(0.55, 1 + verticalMotion / 120);

  return (
    <div
      style={{
        position: "relative",
        width: compact ? 290 : 380,
        height: compact ? 420 : 540,
        transform: `translateY(${(1 - enter) * 65}px) scale(${0.8 + enter * 0.2}) scaleX(${flipX ? -1 : 1})`,
        opacity: enter,
        filter: sketchOutline
          ? "none"
          : "drop-shadow(0 0 2.5px rgba(254, 240, 138, 0.85))",
      }}
    >
      <svg viewBox="0 0 340 500" width="100%" height="100%">
        <defs>
          <radialGradient id={auraId} cx="50%" cy="42%" r="50%">
            <stop offset="0%" stopColor={accentColor} stopOpacity={sketchOutline ? "0.14" : "0.38"} />
            <stop offset="100%" stopColor={accentColor} stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Ground contact shadow responding to jump height */}
        <ellipse
          cx="170"
          cy="468"
          rx={72 * shadowScale}
          ry={14 * shadowScale}
          fill={sketchOutline ? "rgba(15, 23, 42, 0.18)" : "rgba(0, 0, 0, 0.42)"}
        />

        <g transform={`translate(0, ${verticalMotion})`}>
          <circle cx="170" cy="215" r="145" fill={`url(#${auraId})`} />

          {/* Main articulated body tilted cleanly during walk/run */}
          <g transform={`translate(170, 290) rotate(${bodyLean}) translate(-170, -290)`}>
            {/* Left leg (back leg) */}
            <g transform={`translate(148, 296) rotate(${leftLegHip})`}>
              <rect x="-14" y="0" width="28" height="78" rx="14" fill={palette.coatDark} />
              <g transform={`translate(0, 72) rotate(${leftKnee})`}>
                <rect x="-12" y="0" width="24" height="76" rx="12" fill={palette.pants} />
                <path
                  d="M -13 68 L 22 68 C 28 68, 30 82, 20 84 L -14 84 Z"
                  fill={palette.shoes}
                  stroke={sketchOutline ? "#111827" : "none"}
                  strokeWidth="2.5"
                />
              </g>
            </g>

            {/* Right leg (front leg) */}
            <g transform={`translate(192, 296) rotate(${rightLegHip})`}>
              <rect x="-14" y="0" width="28" height="78" rx="14" fill={palette.pants} />
              <g transform={`translate(0, 72) rotate(${rightKnee})`}>
                <rect x="-12" y="0" width="24" height="76" rx="12" fill={palette.pants} />
                <path
                  d="M -13 68 L 22 68 C 28 68, 30 82, 20 84 L -14 84 Z"
                  fill={palette.shoes}
                  stroke={sketchOutline ? "#111827" : "none"}
                  strokeWidth="2.5"
                />
              </g>
            </g>

            {/* Angel wings / Hero capes */}
            {archetype === "angel" && (
              <g transform="translate(170, 205)">
                <path
                  d="M -24 -12 C -112 -80, -142 -18, -106 38 C -80 68, -36 46, -16 18 Z"
                  fill="#ffffff"
                  stroke={sketchOutline ? "#111827" : "#fde047"}
                  strokeWidth="3"
                  transform={`rotate(${-wingFlap})`}
                />
                <path
                  d="M 24 -12 C 112 -80, 142 -18, 106 38 C 80 68, 36 46, 16 18 Z"
                  fill="#ffffff"
                  stroke={sketchOutline ? "#111827" : "#fde047"}
                  strokeWidth="3"
                  transform={`rotate(${wingFlap})`}
                />
              </g>
            )}

            {(archetype === "guardian" || archetype === "villain" || archetype === "knight") && (
              <path
                d={`M 122 184 L ${82 + Math.sin(frame / 8) * 12} 352 L 256 352 L 218 184 Z`}
                fill={archetype === "villain" ? "#7f1d1d" : archetype === "knight" ? "#1d4ed8" : "#b91c1c"}
                opacity="0.92"
              />
            )}

            {/* Back Arm */}
            <g transform={`translate(120, 198) rotate(${leftArmAngle})`}>
              <rect x="-12" y="0" width="24" height="62" rx="12" fill={palette.coatDark} />
              <g transform="translate(0, 56) rotate(-18)">
                <rect x="-10" y="0" width="20" height="54" rx="10" fill={palette.coatDark} />
                <circle cx="0" cy="58" r="12" fill={palette.skin} />
              </g>
            </g>

            {/* Torso */}
            <path
              d="M 118 302 C 116 218, 130 182, 170 182 C 210 182, 224 218, 222 302 Z"
              fill={palette.coat}
              stroke={inkStroke}
              strokeWidth="4"
            />
            <path
              d="M 170 184 C 208 184, 222 218, 220 300 L 170 300 Z"
              fill={palette.coatDark}
              opacity="0.3"
            />

            {/* Neck & Collar */}
            <rect x="155" y="158" width="30" height="28" rx="11" fill={palette.skin} />
            <path
              d="M 146 186 L 170 222 L 194 186"
              fill="none"
              stroke={inkStroke}
              strokeWidth="5"
              strokeLinecap="round"
            />

            {archetype === "robot" && (
              <circle
                cx="170"
                cy="242"
                r={12 + (isSpeaking ? Math.abs(Math.sin(frame * 0.6)) * 5 : Math.sin(frame / 10) * 2)}
                fill={accentColor}
              />
            )}

            {archetype === "knight" && (
              <polygon
                points="170,210 194,224 190,262 170,278 150,262 146,224"
                fill="#e2e8f0"
                stroke="#facc15"
                strokeWidth="3.5"
              />
            )}

            {/* Front Arm */}
            <g transform={`translate(220, 198) rotate(${rightArmAngle})`}>
              <rect x="-12" y="0" width="24" height="62" rx="12" fill={palette.coat} stroke={inkStroke} strokeWidth="2.5" />
              <g transform="translate(0, 56) rotate(-14)">
                <rect x="-10" y="0" width="20" height="54" rx="10" fill={palette.coat} stroke={inkStroke} strokeWidth="2.5" />
                <circle cx="0" cy="58" r="12" fill={palette.skin} />
                {handProp === "sword" && (
                  <g transform="translate(6, 56) rotate(-32)">
                    <rect x="-4" y="-128" width="8" height="108" rx="3" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1.5" />
                    <polygon points="-4,-126 4,-126 0,-142" fill="#f8fafc" />
                    <rect x="-18" y="-22" width="36" height="8" rx="3" fill="#eab308" />
                    <rect x="-4" y="-14" width="8" height="22" rx="3" fill="#78350f" />
                  </g>
                )}
                {handProp === "torch" && (
                  <g transform="translate(4, 54) rotate(-12)">
                    <rect x="-4" y="-68" width="8" height="72" rx="3" fill="#78350f" />
                    <rect x="-8" y="-76" width="16" height="12" rx="3" fill="#52525b" />
                    <path
                      d={`M -11 -76 Q 0 ${-116 - Math.sin(frame * 0.45) * 10} 11 -76 Z`}
                      fill="#f97316"
                    />
                    <path
                      d={`M -6 -76 Q 0 ${-102 - Math.cos(frame * 0.5) * 7} 6 -76 Z`}
                      fill="#fef08a"
                    />
                  </g>
                )}
                {handProp === "scroll" && (
                  <g transform="translate(8, 52) rotate(14)">
                    <rect x="-14" y="-34" width="28" height="44" rx="5" fill="#fef3c7" stroke="#92400e" strokeWidth="2.5" />
                    <line x1="-8" y1="-20" x2="8" y2="-20" stroke="#78350f" strokeWidth="2.5" />
                    <line x1="-8" y1="-8" x2="8" y2="-8" stroke="#78350f" strokeWidth="2.5" />
                  </g>
                )}
                {handProp === "book" && (
                  <g transform="translate(8, 50) rotate(10)">
                    <rect x="-16" y="-26" width="32" height="38" rx="4" fill="#1e3a8a" stroke="#facc15" strokeWidth="2.5" />
                    <line x1="-12" y1="-16" x2="-12" y2="8" stroke="#fef9c3" strokeWidth="2" />
                  </g>
                )}
                {handProp === "staff" && (
                  <g transform="translate(4, 54) rotate(-8)">
                    <rect x="-3.5" y="-135" width="7" height="185" rx="3.5" fill="#78350f" />
                    <circle cx="0" cy="-140" r="9" fill={accentColor} />
                  </g>
                )}
                {handProp === "shield" && (
                  <g transform="translate(14, 40)">
                    <ellipse cx="0" cy="0" rx="22" ry="30" fill="#ca8a04" stroke="#fef08a" strokeWidth="4" />
                    <circle cx="0" cy="0" r="8" fill="#1e293b" />
                  </g>
                )}
                {pose === "pointing" && handProp === "none" && (
                  <circle cx="4" cy="72" r={6 + Math.sin(frame / 5) * 2} fill={accentColor} opacity="0.92" />
                )}
              </g>
            </g>

            {/* Head */}
            <g transform={`translate(170, 118) rotate(${headTilt})`}>
              {archetype === "angel" && (
                <ellipse
                  cx="0"
                  cy={-74 + Math.sin(frame / 10) * 3}
                  rx="42"
                  ry="10"
                  fill="none"
                  stroke="#fde047"
                  strokeWidth="6"
                />
              )}

              {archetype === "villain" && (
                <g fill="#ef4444">
                  <polygon points="-34,-36 -50,-78 -14,-48" />
                  <polygon points="34,-36 50,-78 14,-48" />
                </g>
              )}

              {archetype === "knight" && (
                <path
                  d="M -48 -14 C -48 -70, 48 -70, 48 -14 L 40 -4 L -40 -4 Z"
                  fill="#94a3b8"
                  stroke="#facc15"
                  strokeWidth="4"
                />
              )}

              {archetype === "astronaut" && (
                <circle cx="0" cy="-2" r="62" fill="rgba(56, 189, 248, 0.22)" stroke="#e2e8f0" strokeWidth="5" />
              )}

              {archetype === "robot" && (
                <g>
                  <line x1="0" y1="-52" x2="0" y2="-78" stroke="#94a3b8" strokeWidth="5" />
                  <circle cx="0" cy="-82" r={8 + (isSpeaking ? 3 : 0)} fill={accentColor} />
                </g>
              )}

              {archetype !== "robot" && archetype !== "knight" && (
                <circle cx="0" cy="-10" r="54" fill={palette.hair} />
              )}

              {archetype === "robot" ? (
                <rect
                  x="-48"
                  y="-50"
                  width="96"
                  height="90"
                  rx="26"
                  fill="#475569"
                  stroke={inkStroke}
                  strokeWidth="4.5"
                />
              ) : (
                <circle
                  cx="0"
                  cy="0"
                  r="48"
                  fill={palette.skin}
                  stroke={sketchOutline ? "#111827" : "none"}
                  strokeWidth="3.5"
                />
              )}

              {archetype === "sage" && (
                <path d="M -36 12 C -34 58, 34 58, 36 12 C 16 26, -16 26, -36 12 Z" fill="#e2e8f0" />
              )}

              {archetype !== "robot" && (
                <g stroke={archetype === "villain" ? "#ef4444" : palette.hair} strokeWidth="4" strokeLinecap="round">
                  <line
                    x1="-26"
                    y1={archetype === "villain" ? -24 : -19 + browLift}
                    x2="-9"
                    y2={archetype === "villain" ? -15 : -21 + browLift}
                  />
                  <line
                    x1="9"
                    y1={archetype === "villain" ? -15 : -21 + browLift}
                    x2="26"
                    y2={archetype === "villain" ? -24 : -19 + browLift}
                  />
                </g>
              )}

              {archetype === "robot" ? (
                <g>
                  <rect x="-32" y="-12" width="64" height={isBlinking ? 4 : 18} rx="9" fill={accentColor} />
                  {isSpeaking && (
                    <g fill={accentColor}>
                      <rect x="-18" y="18" width="7" height={4 + Math.abs(Math.sin(frame * 0.9)) * 10} rx="3.5" />
                      <rect x="-3.5" y="18" width="7" height={4 + Math.abs(Math.cos(frame * 0.7)) * 12} rx="3.5" />
                      <rect x="11" y="18" width="7" height={4 + Math.abs(Math.sin(frame * 1.1)) * 10} rx="3.5" />
                    </g>
                  )}
                </g>
              ) : isBlinking ? (
                <>
                  <line x1="-24" y1="-6" x2="-9" y2="-6" stroke="#0f172a" strokeWidth="4" strokeLinecap="round" />
                  <line x1="9" y1="-6" x2="24" y2="-6" stroke="#0f172a" strokeWidth="4" strokeLinecap="round" />
                </>
              ) : (
                <>
                  <circle cx={-16 + eyeGazeX} cy="-6" r="6.5" fill={archetype === "villain" ? "#ef4444" : "#0f172a"} />
                  <circle cx={-13.5 + eyeGazeX} cy="-8.5" r="2" fill="#ffffff" />
                  <circle cx={16 + eyeGazeX} cy="-6" r="6.5" fill={archetype === "villain" ? "#ef4444" : "#0f172a"} />
                  <circle cx={18.5 + eyeGazeX} cy="-8.5" r="2" fill="#ffffff" />
                </>
              )}

              {archetype === "scientist" && (
                <g fill="none" stroke="#0f172a" strokeWidth="3.5">
                  <circle cx="-16" cy="-6" r="13" />
                  <circle cx="16" cy="-6" r="13" />
                  <line x1="-3" y1="-6" x2="3" y2="-6" />
                </g>
              )}

              {archetype !== "robot" &&
                (isSpeaking ? (
                  <g>
                    <ellipse cx="0" cy="18" rx="12" ry={Math.max(4, mouthOpen * 0.7)} fill="#7f1d1d" />
                    <ellipse cx="0" cy={18 + mouthOpen * 0.25} rx="7.5" ry={Math.max(2, mouthOpen * 0.3)} fill="#fb7185" />
                  </g>
                ) : (
                  <path
                    d={
                      pose === "celebrating" || isJumping
                        ? "M -13 15 Q 0 29 13 15"
                        : pose === "thinking"
                          ? "M -9 18 L 9 16"
                          : "M -11 15 Q 0 24 11 15"
                    }
                    fill="none"
                    stroke="#7c2d12"
                    strokeWidth="4"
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
