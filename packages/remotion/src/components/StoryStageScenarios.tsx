import React, { useId } from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import type { CelestialBody, SceneMood, StoryAtmosphere } from "@video-gen/shared";

interface StoryStageScenariosProps {
  atmosphere: StoryAtmosphere;
  celestialBody?: CelestialBody;
  accentColor?: string;
}

export function inferAtmosphereFromMood(mood: SceneMood): StoryAtmosphere {
  switch (mood) {
    case "mystery":
      return "night_camp";
    case "celestial":
      return "sacred_light";
    case "tech":
      return "city_modern";
    case "nature":
      return "nature_horizon";
    case "energy":
      return "dawn_battle";
    case "dramatic":
    default:
      return "dawn_battle";
  }
}

const SKY_PALETTES: Record<StoryAtmosphere, [string, string, string]> = {
  dawn_battle: ["#1e1b4b", "#9a3412", "#fb923c"],
  night_camp: ["#060916", "#17143b", "#312e81"],
  ancient_gate: ["#1c1917", "#44403c", "#78350f"],
  city_modern: ["#090d1f", "#1e1b4b", "#3b2f63"],
  space_cosmos: ["#02040a", "#0b132b", "#1d2d50"],
  sacred_light: ["#1e1b4b", "#4338ca", "#f59e0b"],
  nature_horizon: ["#0c4a6e", "#0284c7", "#bae6fd"],
};

const CITY_BUILDINGS = [
  { x: 30, w: 95, h: 310 },
  { x: 135, w: 80, h: 240 },
  { x: 225, w: 120, h: 390 },
  { x: 355, w: 85, h: 280 },
  { x: 455, w: 110, h: 340 },
  { x: 580, w: 90, h: 260 },
  { x: 685, w: 125, h: 410 },
  { x: 825, w: 95, h: 295 },
  { x: 935, w: 115, h: 355 },
];

export const StoryStageScenarios: React.FC<StoryStageScenariosProps> = ({
  atmosphere,
  celestialBody = "none",
  accentColor = "#FACC15",
}) => {
  const frame = useCurrentFrame();
  const skyId = useId();
  const sunGlowId = useId();
  const rayId = useId();
  const beamId = useId();

  const [skyTop, skyMid, skyBot] = SKY_PALETTES[atmosphere] || SKY_PALETTES.dawn_battle;
  const effectiveCelestial: CelestialBody =
    celestialBody !== "none"
      ? celestialBody
      : atmosphere === "night_camp"
        ? "moon_stars"
        : atmosphere === "sacred_light"
          ? "divine_beam"
          : atmosphere === "dawn_battle" || atmosphere === "nature_horizon"
            ? "sun_rays"
            : "none";

  const raySpin = frame * 0.22;
  const eclipseOffset = interpolate(frame, [0, 90], [180, 18], {
    extrapolateRight: "clamp",
  });
  const fireFlicker = 1 + Math.sin(frame * 0.45) * 0.14;
  const starDrift = Math.sin(frame / 22);

  const isNightLike =
    atmosphere === "night_camp" ||
    atmosphere === "city_modern" ||
    atmosphere === "space_cosmos";

  return (
    <AbsoluteFill>
      <svg viewBox="0 0 1080 1920" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id={skyId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={skyTop} />
            <stop offset="52%" stopColor={skyMid} />
            <stop offset="100%" stopColor={skyBot} />
          </linearGradient>

          <radialGradient id={sunGlowId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fef9c3" stopOpacity="1" />
            <stop offset="55%" stopColor="#fde047" stopOpacity="0.92" />
            <stop offset="82%" stopColor="#f59e0b" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </radialGradient>

          <linearGradient id={rayId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#fef08a" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#fef08a" stopOpacity="0" />
          </linearGradient>

          <linearGradient id={beamId} x1="50%" y1="0%" x2="50%" y2="100%">
            <stop offset="0%" stopColor="#fef9c3" stopOpacity="0.46" />
            <stop offset="70%" stopColor={accentColor} stopOpacity="0.16" />
            <stop offset="100%" stopColor={accentColor} stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* 1. Sky backdrop */}
        <rect width="1080" height="1920" fill={`url(#${skyId})`} />

        {/* 2. Twinkling stars for night / cosmos */}
        {isNightLike &&
          Array.from({ length: 22 }).map((_, i) => {
            const cx = 45 + ((i * 197) % 990);
            const cy = 70 + ((i * 131) % 920);
            const r = 1.8 + (i % 3) * 1.1 + Math.sin(frame / 10 + i) * 0.9;
            return (
              <circle
                key={`star-${i}`}
                cx={cx}
                cy={cy}
                r={Math.max(1, r)}
                fill="#f8fafc"
                opacity={0.45 + 0.45 * Math.abs(Math.sin(frame / 14 + i * 0.8))}
              />
            );
          })}

        {/* 3. Celestial body & rotating rays */}
        {effectiveCelestial === "sun_rays" && (
          <g transform="translate(540, 620)">
            <g transform={`rotate(${raySpin})`}>
              {Array.from({ length: 14 }).map((_, idx) => {
                const angle = (360 / 14) * idx;
                return (
                  <polygon
                    key={`ray-${idx}`}
                    points="0,0 -78,-980 78,-980"
                    fill={`url(#${rayId})`}
                    transform={`rotate(${angle})`}
                    opacity={idx % 2 === 0 ? 0.52 : 0.28}
                  />
                );
              })}
            </g>
            <circle cx="0" cy="0" r="240" fill={`url(#${sunGlowId})`} />
            <circle cx="0" cy="0" r="142" fill="#fef08a" stroke="#fde047" strokeWidth="6" />
          </g>
        )}

        {effectiveCelestial === "solar_eclipse" && (
          <g transform="translate(540, 560)">
            <g transform={`rotate(${raySpin * 0.6})`}>
              {Array.from({ length: 12 }).map((_, idx) => (
                <polygon
                  key={`ec-ray-${idx}`}
                  points="0,0 -60,-760 60,-760"
                  fill={`url(#${rayId})`}
                  transform={`rotate(${idx * 30})`}
                  opacity="0.4"
                />
              ))}
            </g>
            <circle cx="0" cy="0" r="145" fill="#fde047" />
            <circle cx={eclipseOffset} cy="-8" r="138" fill="#090d1f" />
          </g>
        )}

        {effectiveCelestial === "moon_stars" && (
          <g transform={`translate(${250 + starDrift * 8}, 370)`}>
            <circle cx="0" cy="0" r="128" fill="rgba(226, 232, 240, 0.16)" />
            <circle cx="0" cy="0" r="76" fill="#f1f5f9" />
            <circle cx="-22" cy="-16" r="14" fill="#cbd5e1" opacity="0.55" />
            <circle cx="24" cy="18" r="19" fill="#cbd5e1" opacity="0.45" />
            <circle cx="14" cy="-26" r="9" fill="#cbd5e1" opacity="0.5" />
          </g>
        )}

        {effectiveCelestial === "divine_beam" && (
          <g>
            <polygon points="330,0 750,0 990,1480 90,1480" fill={`url(#${beamId})`} />
            <circle cx="540" cy="240" r="220" fill={`url(#${sunGlowId})`} opacity="0.7" />
          </g>
        )}

        {/* 4. Environment silhouettes & midground */}
        {atmosphere === "dawn_battle" && (
          <g>
            {/* Distant hills */}
            <path
              d="M 0 1120 Q 190 990 410 1090 T 830 1050 L 1080 1110 L 1080 1320 L 0 1320 Z"
              fill="#7c2d12"
              opacity="0.7"
            />
            {/* Ancient citadel silhouette */}
            <path
              d="M 90 1075 L 90 985 L 118 985 L 118 1005 L 145 1005 L 145 975 L 185 975 L 185 1005 L 220 1005 L 220 985 L 250 985 L 250 1075 Z"
              fill="#431407"
              opacity="0.78"
            />
            {/* Midground hill */}
            <path
              d="M 0 1180 Q 320 1105 560 1165 T 1080 1150 L 1080 1440 L 0 1440 Z"
              fill="#451a03"
            />
          </g>
        )}

        {atmosphere === "night_camp" && (
          <g>
            <path
              d="M 0 1160 Q 260 1070 550 1145 T 1080 1125 L 1080 1440 L 0 1440 Z"
              fill="#1e1b4b"
            />
            {/* Camp tents */}
            <polygon points="110,1260 220,1080 330,1260" fill="#1e3a8a" stroke="#60a5fa" strokeWidth="3" />
            <polygon points="205,1260 220,1150 235,1260" fill="#0f172a" />
            <polygon points="730,1275 840,1095 950,1275" fill="#1e3a8a" stroke="#60a5fa" strokeWidth="3" />
            <polygon points="825,1275 840,1165 855,1275" fill="#0f172a" />
            {/* Animated campfire */}
            <g transform="translate(540, 1285)">
              <ellipse cx="0" cy="18" rx="48" ry="12" fill="rgba(251, 146, 60, 0.25)" />
              <path
                d={`M -22 10 Q -8 ${-58 * fireFlicker} 0 ${-76 * fireFlicker} Q 14 ${-45 * fireFlicker} 22 10 Z`}
                fill="#f97316"
              />
              <path
                d={`M -12 10 Q 0 ${-48 * fireFlicker} 12 10 Z`}
                fill="#fde047"
              />
            </g>
          </g>
        )}

        {atmosphere === "ancient_gate" && (
          <g>
            <rect x="0" y="340" width="1080" height="960" fill="#292524" />
            {/* Brick joints */}
            {[420, 540, 660, 780, 900, 1020, 1140].map((y) => (
              <line key={y} x1="0" y1={y} x2="1080" y2={y} stroke="#1c1917" strokeWidth="5" opacity="0.55" />
            ))}
            {/* Golden gateway arch */}
            <path
              d="M 270 1300 L 270 840 A 270 270 0 0 1 810 840 L 810 1300 Z"
              fill="#fef08a"
              stroke="#78350f"
              strokeWidth="18"
            />
            <path
              d="M 320 1300 L 320 860 A 220 220 0 0 1 760 860 L 760 1300 Z"
              fill="rgba(251, 191, 36, 0.45)"
            />
            {/* Hanging banners */}
            {[115, 865].map((bx, i) => (
              <g key={i} transform={`translate(${bx}, 620)`}>
                <polygon points="0,0 100,0 100,260 50,305 0,260" fill="#1d4ed8" stroke="#facc15" strokeWidth="4" />
                <circle cx="50" cy="120" r="24" fill="none" stroke="#fde047" strokeWidth="4" />
              </g>
            ))}
          </g>
        )}

        {atmosphere === "city_modern" && (
          <g>
            {CITY_BUILDINGS.map((b, bIdx) => {
              const topY = 1280 - b.h;
              return (
                <g key={bIdx}>
                  <rect x={b.x} y={topY} width={b.w} height={b.h} rx="4" fill="#111827" stroke="#312e81" strokeWidth="2" />
                  {Array.from({ length: Math.floor(b.h / 46) }).map((_, row) =>
                    [0, 1].map((col) => {
                      const lit = ((bIdx + row + col) % 3) !== 0;
                      return (
                        <rect
                          key={`${row}-${col}`}
                          x={b.x + 14 + col * Math.max(24, b.w / 2 - 12)}
                          y={topY + 18 + row * 42}
                          width={16}
                          height={22}
                          rx="2"
                          fill={lit ? "#fde047" : "#1f2937"}
                          opacity={lit ? 0.78 : 0.45}
                        />
                      );
                    }),
                  )}
                </g>
              );
            })}
          </g>
        )}

        {atmosphere === "space_cosmos" && effectiveCelestial !== "solar_eclipse" && (
          <g transform="translate(540, 620)">
            <circle cx="0" cy="0" r="210" fill="rgba(56, 189, 248, 0.16)" />
            <circle cx="0" cy="0" r="165" fill="#1d4ed8" stroke="#60a5fa" strokeWidth="4" />
            <path
              d="M -90 -60 Q -20 -95 35 -40 Q 85 15 15 70 Q -55 95 -105 30 Z"
              fill="#22c55e"
              opacity="0.82"
              transform={`translate(${Math.sin(frame / 45) * 14}, 0)`}
            />
            <path
              d="M 45 25 Q 115 5 130 65 Q 95 120 35 95 Z"
              fill="#16a34a"
              opacity="0.85"
              transform={`translate(${Math.sin(frame / 45) * 14}, 0)`}
            />
          </g>
        )}

        {atmosphere === "nature_horizon" && (
          <g>
            <path
              d="M 0 1160 Q 270 1050 540 1135 T 1080 1115 L 1080 1440 L 0 1440 Z"
              fill="#047857"
            />
            <path
              d="M 0 1240 Q 340 1185 690 1235 T 1080 1220 L 1080 1460 L 0 1460 Z"
              fill="#065f46"
            />
          </g>
        )}

        {/* 5. Stage ground plane */}
        <path
          d="M 0 1265 Q 540 1225 1080 1265 L 1080 1920 L 0 1920 Z"
          fill={
            atmosphere === "city_modern"
              ? "#0f172a"
              : atmosphere === "night_camp"
                ? "#111827"
                : atmosphere === "nature_horizon"
                  ? "#064e3b"
                  : atmosphere === "space_cosmos"
                    ? "rgba(9, 13, 22, 0.72)"
                    : "#3b1d0c"
          }
        />
        {/* Ground depth stones */}
        {atmosphere !== "space_cosmos" &&
          [140, 320, 490, 720, 910].map((px, idx) => (
            <ellipse
              key={px}
              cx={px}
              cy={1380 + (idx % 3) * 85}
              rx={18 + (idx % 3) * 8}
              ry={6}
              fill="rgba(0,0,0,0.28)"
            />
          ))}
      </svg>
    </AbsoluteFill>
  );
};
