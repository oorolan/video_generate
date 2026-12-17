import React, { useId } from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { CharacterArchetype, CharacterPose } from "@video-gen/shared";

interface AnimatedCharacterProps {
  archetype: CharacterArchetype;
  pose: CharacterPose;
  accentColor: string;
  compact?: boolean;
  isSpeaking?: boolean;
  flipX?: boolean;
  roleLabel?: string;
}

const ARCHETYPE_PALETTES: Record<
  Exclude<CharacterArchetype, "none">,
  { coat: string; coatDark: string; skin: string; hair: string; trim: string }
> = {
  narrator: { coat: "#1e293b", coatDark: "#0f172a", skin: "#f5cba7", hair: "#0f172a", trim: "#38bdf8" },
  angel: { coat: "#f8fafc", coatDark: "#cbd5e1", skin: "#fde2c8", hair: "#fbbf24", trim: "#fde047" },
  sage: { coat: "#4c1d95", coatDark: "#2e1065", skin: "#f1c29b", hair: "#e2e8f0", trim: "#c084fc" },
  explorer: { coat: "#9a3412", coatDark: "#7c2d12", skin: "#e5b28a", hair: "#451a03", trim: "#fb923c" },
  scientist: { coat: "#e2e8f0", coatDark: "#94a3b8", skin: "#f5cba7", hair: "#334155", trim: "#22d3ee" },
  guardian: { coat: "#1e3a8a", coatDark: "#172554", skin: "#d9a077", hair: "#1e293b", trim: "#facc15" },
  robot: { coat: "#334155", coatDark: "#1e293b", skin: "#94a3b8", hair: "#0ea5e9", trim: "#22d3ee" },
  knight: { coat: "#64748b", coatDark: "#334155", skin: "#e5b28a", hair: "#475569", trim: "#facc15" },
  astronaut: { coat: "#f1f5f9", coatDark: "#94a3b8", skin: "#fde2c8", hair: "#1e293b", trim: "#38bdf8" },
  villain: { coat: "#3b0764", coatDark: "#09090b", skin: "#cbd5e1", hair: "#09090b", trim: "#ef4444" },
};

export const AnimatedCharacter: React.FC<AnimatedCharacterProps> = ({
  archetype,
  pose,
  accentColor,
  compact = false,
  isSpeaking = false,
  flipX = false,
  roleLabel,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const auraId = useId();

  if (archetype === "none") return null;

  const palette = ARCHETYPE_PALETTES[archetype] || ARCHETYPE_PALETTES.explorer;
  const enter = spring({
    frame,
    fps,
    config: { damping: 11, stiffness: 175, mass: 0.65 },
  });

  const floatY = Math.sin(frame / 13) * 10;
  const headTilt = Math.sin(frame / 19) * 3.5 + (isSpeaking ? Math.sin(frame / 5) * 1.4 : 0);
  const isBlinking = frame % 88 < 4;
  const eyeGazeX = Math.sin(frame / 26) * 2.5;
  const browLift = pose === "celebrating" || pose === "pointing" ? -4 : isSpeaking ? -2 : 0;
  const mouthOpen = isSpeaking ? 3 + Math.abs(Math.sin(frame * 0.85)) * 12 : 0;

  const armWave =
    pose === "celebrating"
      ? -42 + Math.sin(frame / 5.5) * 20
      : pose === "pointing"
        ? -26 + Math.sin(frame / 8) * 10
        : pose === "explaining"
          ? -12 + Math.sin(frame / 7) * 16
          : Math.sin(frame / 13) * 7;
  const wingFlap = Math.sin(frame / 7.5) * 11;

  return (
    <div
      style={{
        position: "relative",
        width: compact ? 300 : 420,
        height: compact ? 355 : 480,
        transform: `translateY(${(1 - enter) * 85 + floatY}px) scale(${0.75 + enter * 0.25}) scaleX(${flipX ? -1 : 1})`,
        opacity: enter,
      }}
    >
      <svg viewBox="0 0 320 380" width="100%" height="100%">
        <defs>
          <radialGradient id={auraId} cx="50%" cy="45%" r="50%">
            <stop offset="0%" stopColor={accentColor} stopOpacity="0.48" />
            <stop offset="100%" stopColor={accentColor} stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle cx="160" cy="185" r="148" fill={`url(#${auraId})`} />

        {archetype === "angel" && (
          <g transform="translate(160, 195)">
            <path
              d="M -24 -15 C -115 -85, -148 -18, -112 42 C -86 74, -40 52, -18 20 Z"
              fill="#ffffff"
              opacity="0.94"
              transform={`rotate(${-wingFlap})`}
            />
            <path
              d="M 24 -15 C 115 -85, 148 -18, 112 42 C 86 74, 40 52, 18 20 Z"
              fill="#ffffff"
              opacity="0.94"
              transform={`rotate(${wingFlap})`}
            />
          </g>
        )}

        {(archetype === "guardian" || archetype === "villain" || archetype === "knight") && (
          <path
            d={`M 105 180 L ${62 + Math.sin(frame / 9) * 10} 348 L 258 348 L 215 180 Z`}
            fill={archetype === "villain" ? "#7f1d1d" : archetype === "knight" ? "#1d4ed8" : "#b91c1c"}
            opacity="0.92"
          />
        )}

        <path
          d="M 90 342 C 90 224, 112 184, 160 184 C 208 184, 230 224, 230 342 Z"
          fill={palette.coat}
          stroke={palette.trim}
          strokeWidth="4"
        />
        <path
          d="M 160 186 C 206 186, 228 224, 228 340 L 160 340 Z"
          fill={palette.coatDark}
          opacity="0.35"
        />

        <rect x="144" y="162" width="32" height="30" rx="12" fill={palette.skin} />
        <path d="M 135 190 L 160 232 L 185 190" fill="none" stroke={palette.trim} strokeWidth="6" strokeLinecap="round" />

        {archetype === "robot" && (
          <circle
            cx="160"
            cy="255"
            r={13 + (isSpeaking ? Math.abs(Math.sin(frame * 0.6)) * 5 : Math.sin(frame / 10) * 2)}
            fill={accentColor}
          />
        )}

        {archetype === "knight" && (
          <polygon points="160,218 186,232 182,272 160,290 138,272 134,232" fill="#e2e8f0" stroke="#facc15" strokeWidth="4" />
        )}

        <g transform={`translate(104, 215) rotate(${-armWave * 0.6})`}>
          <rect x="-14" y="0" width="26" height="86" rx="13" fill={palette.coat} stroke={palette.trim} strokeWidth="3" />
          <circle cx="-1" cy="92" r="14" fill={palette.skin} />
        </g>

        <g transform={`translate(216, 215) rotate(${armWave})`}>
          <rect x="-12" y="0" width="26" height="88" rx="13" fill={palette.coat} stroke={palette.trim} strokeWidth="3" />
          <circle cx="1" cy="94" r="14" fill={palette.skin} />
          {pose === "pointing" && (
            <circle cx="6" cy="110" r={7 + Math.sin(frame / 5) * 2} fill={accentColor} opacity="0.9" />
          )}
        </g>

        <g transform={`translate(160, 122) rotate(${headTilt})`}>
          {archetype === "angel" && (
            <ellipse
              cx="0"
              cy={-78 + Math.sin(frame / 10) * 3}
              rx="44"
              ry="11"
              fill="none"
              stroke="#fde047"
              strokeWidth="7"
            />
          )}

          {archetype === "villain" && (
            <g fill="#ef4444">
              <polygon points="-36,-38 -54,-82 -16,-50" />
              <polygon points="36,-38 54,-82 16,-50" />
            </g>
          )}

          {archetype === "knight" && (
            <path d="M -52 -16 C -52 -74, 52 -74, 52 -16 L 44 -4 L -44 -4 Z" fill="#94a3b8" stroke="#facc15" strokeWidth="4" />
          )}

          {archetype === "astronaut" && (
            <circle cx="0" cy="-2" r="66" fill="rgba(56, 189, 248, 0.22)" stroke="#e2e8f0" strokeWidth="6" />
          )}

          {archetype === "robot" && (
            <g>
              <line x1="0" y1="-56" x2="0" y2="-84" stroke="#94a3b8" strokeWidth="6" />
              <circle cx="0" cy="-88" r={8 + (isSpeaking ? 3 : 0)} fill={accentColor} />
            </g>
          )}

          {archetype !== "robot" && archetype !== "knight" && (
            <circle cx="0" cy="-10" r="58" fill={palette.hair} />
          )}

          {archetype === "robot" ? (
            <rect x="-52" y="-54" width="104" height="96" rx="28" fill="#475569" stroke={palette.trim} strokeWidth="5" />
          ) : (
            <circle cx="0" cy="0" r="52" fill={palette.skin} />
          )}

          {archetype === "sage" && (
            <path d="M -38 14 C -36 62, 36 62, 38 14 C 18 28, -18 28, -38 14 Z" fill="#e2e8f0" />
          )}

          {archetype !== "robot" && (
            <g stroke={archetype === "villain" ? "#ef4444" : palette.hair} strokeWidth="4.5" strokeLinecap="round">
              <line
                x1="-28"
                y1={archetype === "villain" ? -26 : -21 + browLift}
                x2="-10"
                y2={archetype === "villain" ? -16 : -23 + browLift}
              />
              <line
                x1="10"
                y1={archetype === "villain" ? -16 : -23 + browLift}
                x2="28"
                y2={archetype === "villain" ? -26 : -21 + browLift}
              />
            </g>
          )}

          {archetype === "robot" ? (
            <g>
              <rect x="-34" y="-14" width="68" height={isBlinking ? 4 : 20} rx="10" fill={accentColor} />
              {isSpeaking && (
                <g fill={accentColor}>
                  <rect x="-20" y="18" width="8" height={4 + Math.abs(Math.sin(frame * 0.9)) * 12} rx="4" />
                  <rect x="-4" y="18" width="8" height={4 + Math.abs(Math.cos(frame * 0.7)) * 14} rx="4" />
                  <rect x="12" y="18" width="8" height={4 + Math.abs(Math.sin(frame * 1.1)) * 12} rx="4" />
                </g>
              )}
            </g>
          ) : isBlinking ? (
            <>
              <line x1="-26" y1="-6" x2="-10" y2="-6" stroke="#0f172a" strokeWidth="4" strokeLinecap="round" />
              <line x1="10" y1="-6" x2="26" y2="-6" stroke="#0f172a" strokeWidth="4" strokeLinecap="round" />
            </>
          ) : (
            <>
              <circle cx={-18 + eyeGazeX} cy="-6" r="7" fill={archetype === "villain" ? "#ef4444" : "#0f172a"} />
              <circle cx={-15 + eyeGazeX} cy="-9" r="2.2" fill="#ffffff" />
              <circle cx={18 + eyeGazeX} cy="-6" r="7" fill={archetype === "villain" ? "#ef4444" : "#0f172a"} />
              <circle cx={21 + eyeGazeX} cy="-9" r="2.2" fill="#ffffff" />
            </>
          )}

          {archetype === "scientist" && (
            <g fill="none" stroke="#0f172a" strokeWidth="3.5">
              <circle cx="-18" cy="-6" r="14" />
              <circle cx="18" cy="-6" r="14" />
              <line x1="-4" y1="-6" x2="4" y2="-6" />
            </g>
          )}

          {archetype !== "robot" &&
            (isSpeaking ? (
              <g>
                <ellipse cx="0" cy="20" rx="13" ry={Math.max(4, mouthOpen * 0.7)} fill="#7f1d1d" />
                <ellipse cx="0" cy={20 + mouthOpen * 0.25} rx="8" ry={Math.max(2, mouthOpen * 0.3)} fill="#fb7185" />
              </g>
            ) : (
              <path
                d={
                  pose === "celebrating"
                    ? "M -14 16 Q 0 32 14 16"
                    : pose === "thinking"
                      ? "M -10 20 L 10 18"
                      : "M -12 16 Q 0 26 12 16"
                }
                fill="none"
                stroke="#7c2d12"
                strokeWidth="4.5"
                strokeLinecap="round"
              />
            ))}
        </g>
      </svg>
    </div>
  );
};
