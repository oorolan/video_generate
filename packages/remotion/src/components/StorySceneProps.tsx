import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { StorySceneProp } from "@video-gen/shared";

interface StoryScenePropsLayerProps {
  sceneProp: StorySceneProp;
  propText?: string;
  accentColor: string;
  crowdCount?: number;
}

export const StoryCrowdMarchLayer: React.FC<{
  crowdCount: number;
  accentColor: string;
}> = ({ crowdCount, accentColor }) => {
  const frame = useCurrentFrame();
  if (crowdCount <= 0) return null;

  const count = Math.min(12, Math.max(2, crowdCount));
  return (
    <AbsoluteFill style={{ pointerEvents: "none", zIndex: 14 }}>
      <svg viewBox="0 0 1080 1920" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
        {Array.from({ length: count }).map((_, idx) => {
          const baseX = 110 + (idx * 860) / Math.max(1, count - 1);
          const marchShift = ((frame * 2.2 + idx * 42) % 160) - 80;
          const stride = Math.sin(frame * 0.28 + idx * 1.1);
          const yBase = 1235 + (idx % 2) * 34;
          const tint = idx % 2 === 0 ? "#1d4ed8" : "#991b1b";
          return (
            <g
              key={idx}
              transform={`translate(${baseX + marchShift}, ${yBase - Math.abs(stride) * 7}) scale(0.76)`}
              opacity="0.92"
            >
              {/* Ground shadow */}
              <ellipse cx="0" cy="78" rx="34" ry="8" fill="rgba(0,0,0,0.45)" />
              {/* Legs */}
              <line x1="-10" y1="30" x2={-16 + stride * 18} y2="74" stroke="#0f172a" strokeWidth="10" strokeLinecap="round" />
              <line x1="10" y1="30" x2={16 - stride * 18} y2="74" stroke="#0f172a" strokeWidth="10" strokeLinecap="round" />
              {/* Tunic */}
              <path d="M -22 34 L -18 -26 L 18 -26 L 22 34 Z" fill={tint} stroke="#fde68a" strokeWidth="2.5" />
              {/* Head & helmet */}
              <circle cx="0" cy="-46" r="17" fill="#eab676" stroke="#fde68a" strokeWidth="2" />
              <path d="M -18 -48 C -18 -72, 18 -72, 18 -48 Z" fill="#94a3b8" />
              {/* Spear / torch silhouette */}
              <line x1="22" y1="12" x2="30" y2="-82" stroke="#e2e8f0" strokeWidth="4" strokeLinecap="round" />
              <circle cx="30" cy="-86" r="5" fill={accentColor} />
            </g>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};

export const StoryScenePropsLayer: React.FC<StoryScenePropsLayerProps> = ({
  sceneProp,
  propText,
  accentColor,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (sceneProp === "none" || sceneProp === "crowd_march") return null;

  const pop = spring({
    frame,
    fps,
    config: { damping: 14, stiffness: 150, mass: 0.8 },
  });

  if (sceneProp === "quote_scroll") {
    const unroll = interpolate(frame, [0, 22], [0.15, 1], { extrapolateRight: "clamp" });
    return (
      <AbsoluteFill style={{ pointerEvents: "none", zIndex: 25 }}>
        <div
          style={{
            position: "absolute",
            top: 460,
            left: 88,
            right: 88,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transform: `scaleX(${unroll}) scaleY(${0.92 + pop * 0.08})`,
            opacity: pop,
          }}
        >
          {/* Left wooden roller */}
          <div
            style={{
              width: 24,
              height: 360,
              borderRadius: 12,
              background: "linear-gradient(90deg, #451a03, #92400e, #451a03)",
              boxShadow: "0 12px 24px rgba(0,0,0,0.45)",
              zIndex: 2,
            }}
          />
          <div
            style={{
              flex: 1,
              minHeight: 300,
              background: "linear-gradient(180deg, #fef3c7 0%, #e7d39f 55%, #d4b97c 100%)",
              borderTop: "4px solid #92400e",
              borderBottom: "4px solid #92400e",
              padding: "36px 42px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
              boxShadow: "0 22px 45px rgba(0,0,0,0.55)",
            }}
          >
            <p
              style={{
                margin: 0,
                fontFamily: "Georgia, serif",
                fontSize: 38,
                fontWeight: 700,
                lineHeight: 1.35,
                color: "#1c1917",
              }}
            >
              {propText || "«Y no hubo día como aquel, ni antes ni después»"}
            </p>
          </div>
          {/* Right wooden roller */}
          <div
            style={{
              width: 24,
              height: 360,
              borderRadius: 12,
              background: "linear-gradient(90deg, #451a03, #92400e, #451a03)",
              boxShadow: "0 12px 24px rgba(0,0,0,0.45)",
              zIndex: 2,
            }}
          />
        </div>
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill style={{ pointerEvents: "none", zIndex: 24 }}>
      <svg viewBox="0 0 1080 1920" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
        {sceneProp === "falling_stones" &&
          Array.from({ length: 12 }).map((_, idx) => {
            const period = 46;
            const localT = ((frame + idx * 9) % period) / period;
            const startX = 180 + ((idx * 173) % 860);
            const x = startX - localT * 190;
            const y = 80 + localT * 1240;
            const size = idx === 3 || idx === 8 ? 1.55 : 0.78 + (idx % 3) * 0.22;
            return (
              <g key={idx} transform={`translate(${x}, ${y}) scale(${size})`}>
                <line x1="0" y1="0" x2="65" y2="-130" stroke="rgba(224, 242, 254, 0.55)" strokeWidth="8" strokeLinecap="round" />
                <polygon
                  points="0,-42 36,-14 26,34 -24,38 -38,-8"
                  fill="#93c5fd"
                  stroke="#f8fafc"
                  strokeWidth="4"
                />
                <polygon points="0,-42 36,-14 0,0 -38,-8" fill="#e0f2fe" opacity="0.7" />
              </g>
            );
          })}

        {sceneProp === "energy_waves" &&
          [0, 1, 2].map((ring) => {
            const waveP = ((frame + ring * 16) % 48) / 48;
            const r = 90 + waveP * 380;
            return (
              <circle
                key={ring}
                cx="540"
                cy="620"
                r={r}
                fill="none"
                stroke={accentColor}
                strokeWidth="7"
                opacity={1 - waveP}
              />
            );
          })}

        {sceneProp === "hourglass" && (
          <g transform={`translate(620, 920) scale(${0.86 + pop * 0.14})`} opacity={pop}>
            {/* Frame */}
            <rect x="-150" y="-260" width="300" height="24" rx="10" fill="#ca8a04" stroke="#fef08a" strokeWidth="3" />
            <rect x="-150" y="236" width="300" height="24" rx="10" fill="#ca8a04" stroke="#fef08a" strokeWidth="3" />
            {/* Glass */}
            <path
              d="M -125 -236 L 125 -236 C 120 -80, 18 -20, 14 0 C 18 20, 120 80, 125 236 L -125 236 C -120 80, -18 20, -14 0 C -18 -20, -120 -80, -125 -236 Z"
              fill="rgba(224, 242, 254, 0.2)"
              stroke="#fde68a"
              strokeWidth="6"
            />
            {/* Top sand shrinking */}
            <path
              d={`M ${-95 + Math.min(40, frame * 0.35)} ${-125 + Math.min(60, frame * 0.45)} L ${95 - Math.min(40, frame * 0.35)} ${-125 + Math.min(60, frame * 0.45)} L 10 -6 L -10 -6 Z`}
              fill="#facc15"
            />
            {/* Falling sand stream */}
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="220"
              stroke="#fef08a"
              strokeWidth="6"
              strokeDasharray="12 8"
              strokeDashoffset={-frame * 4}
            />
            {/* Bottom sand pile */}
            <path
              d={`M -110 232 Q 0 ${175 - Math.min(55, frame * 0.4)} 110 232 Z`}
              fill="#eab308"
            />
            {/* Spark center */}
            <circle cx="0" cy="0" r={16 + Math.sin(frame / 4) * 5} fill="#fef9c3" opacity="0.85" />
          </g>
        )}

        {sceneProp === "sundial_sword" && (
          <g transform={`translate(540, 960) scale(${0.9 + pop * 0.1})`}>
            {/* Vertical heroic sword */}
            <polygon points="0,-240 18,-190 14,130 -14,130 -18,-190" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="3" />
            <rect x="-56" y="130" width="112" height="18" rx="6" fill="#ca8a04" />
            <rect x="-10" y="148" width="20" height="58" rx="6" fill="#78350f" />
            {/* Glowing hour arc */}
            <path d="M -320 260 A 340 160 0 0 0 320 260" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="4" />
            {Array.from({ length: 9 }).map((_, idx) => {
              const t = idx / 8;
              const ang = Math.PI - t * Math.PI;
              const cx = Math.cos(ang) * 320;
              const cy = 240 + Math.sin(ang) * 120;
              const active = frame > idx * 7;
              return (
                <circle
                  key={idx}
                  cx={cx}
                  cy={cy}
                  r={active ? 18 : 11}
                  fill={active ? "#fef08a" : "rgba(255,255,255,0.3)"}
                  opacity={active ? 1 : 0.6}
                />
              );
            })}
          </g>
        )}

        {sceneProp === "golden_scales" && (
          <g transform={`translate(540, 760) scale(${0.85 + pop * 0.15})`}>
            <rect x="-12" y="-120" width="24" height="320" rx="8" fill="#ca8a04" />
            <rect x="-90" y="188" width="180" height="24" rx="10" fill="#a16207" />
            <g transform={`rotate(${Math.sin(frame / 18) * 9}, 0, -100)`}>
              <rect x="-210" y="-110" width="420" height="16" rx="8" fill="#fde047" />
              <line x1="-180" y1="-95" x2="-180" y2="35" stroke="#fef08a" strokeWidth="4" />
              <path d="M -255 35 Q -180 100 -105 35 Z" fill="#ca8a04" stroke="#fde047" strokeWidth="3" />
              <line x1="180" y1="-95" x2="180" y2="35" stroke="#fef08a" strokeWidth="4" />
              <path d="M 105 35 Q 180 100 255 35 Z" fill="#ca8a04" stroke="#fde047" strokeWidth="3" />
            </g>
          </g>
        )}

        {sceneProp === "broken_chains" && (
          <g transform={`translate(540, 740)`}>
            {(() => {
              const split = Math.min(115, frame * 4.5);
              return (
                <>
                  <g transform={`translate(${-split}, 0) rotate(-14)`}>
                    <rect x="-210" y="-26" width="90" height="52" rx="22" fill="none" stroke="#94a3b8" strokeWidth="16" />
                    <rect x="-135" y="-26" width="90" height="52" rx="22" fill="none" stroke="#cbd5e1" strokeWidth="16" />
                  </g>
                  <g transform={`translate(${split}, 0) rotate(14)`}>
                    <rect x="45" y="-26" width="90" height="52" rx="22" fill="none" stroke="#cbd5e1" strokeWidth="16" />
                    <rect x="120" y="-26" width="90" height="52" rx="22" fill="none" stroke="#94a3b8" strokeWidth="16" />
                  </g>
                  <circle cx="0" cy="0" r={28 + Math.sin(frame / 4) * 10} fill={accentColor} opacity="0.85" />
                </>
              );
            })()}
          </g>
        )}

        {sceneProp === "debate_bubbles" && (
          <g transform={`scale(${0.92 + pop * 0.08})`} opacity={pop}>
            {/* Left bubble */}
            <g transform={`translate(285, ${710 + Math.sin(frame / 14) * 8})`}>
              <circle cx="0" cy="0" r="105" fill="#ffffff" stroke={accentColor} strokeWidth="6" />
              <polygon points="10,98 40,145 -20,104" fill="#ffffff" />
              <circle cx="0" cy="0" r="56" fill="#2563eb" />
              <path d="M -25 -20 Q 0 -40 25 -10 Q 30 25 -10 35 Z" fill="#22c55e" />
            </g>
            {/* Right bubble */}
            <g transform={`translate(795, ${710 + Math.cos(frame / 14) * 8})`}>
              <circle cx="0" cy="0" r="105" fill="#ffffff" stroke="#38bdf8" strokeWidth="6" />
              <polygon points="-10,98 -40,145 20,104" fill="#ffffff" />
              <circle cx="0" cy="0" r="52" fill="#fde047" />
              <circle cx="14" cy="-4" r="46" fill="#0f172a" />
            </g>
          </g>
        )}
      </svg>
    </AbsoluteFill>
  );
};
