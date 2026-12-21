import React, { useId } from "react";
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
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

const VALID_ANIME_BG: Record<StoryAtmosphere, string> = {
  studio_minimal: "anime/bg/sacred_light.jpg",
  cyber_grid: "anime/bg/city_modern.jpg",
  dawn_battle: "anime/bg/dawn_battle.jpg",
  night_camp: "anime/bg/night_camp.jpg",
  ancient_gate: "anime/bg/ancient_gate.jpg",
  city_modern: "anime/bg/city_modern.jpg",
  space_cosmos: "anime/bg/space_cosmos.jpg",
  sacred_light: "anime/bg/sacred_light.jpg",
  nature_horizon: "anime/bg/nature_horizon.jpg",
};

export const StoryStageScenarios: React.FC<StoryStageScenariosProps> = ({
  atmosphere,
  celestialBody = "none",
  accentColor = "#FACC15",
}) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const beamId = useId();
  const sunGlowId = useId();

  const bgPath = VALID_ANIME_BG[atmosphere] || VALID_ANIME_BG.city_modern;
  const slowZoom = interpolate(frame, [0, Math.max(60, durationInFrames)], [1.05, 1.13], {
    extrapolateRight: "clamp",
  });
  const driftX = Math.sin(frame / 36) * 8;
  const rayPulse = 0.24 + Math.sin(frame / 18) * 0.08;

  const effectiveCelestial: CelestialBody =
    celestialBody !== "none"
      ? celestialBody
      : atmosphere === "sacred_light"
        ? "divine_beam"
        : atmosphere === "dawn_battle" || atmosphere === "nature_horizon"
          ? "sun_rays"
          : atmosphere === "night_camp" || atmosphere === "space_cosmos"
            ? "moon_stars"
            : "none";

  return (
    <AbsoluteFill style={{ backgroundColor: "#050816" }}>
      {/* Painted Anime / Comic 9:16 Scene Background */}
      <AbsoluteFill
        style={{
          transform: `translate3d(${driftX}px, 0, 0) scale(${slowZoom})`,
        }}
      >
        <Img
          src={staticFile(bgPath)}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
          }}
        />
      </AbsoluteFill>

      {/* Atmospheric contrast scrim: protects top subtitles and grounds lower foreground */}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(180deg, rgba(4, 7, 18, 0.56) 0%, rgba(4, 7, 18, 0.14) 24%, rgba(4, 7, 18, 0.08) 54%, rgba(4, 7, 18, 0.52) 100%)",
        }}
      />

      {/* Subtle anime light overlays (non-intrusive, never replaces the painted art) */}
      {effectiveCelestial !== "none" && (
        <svg
          viewBox="0 0 1080 1920"
          width="100%"
          height="100%"
          style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
        >
          <defs>
            <radialGradient id={sunGlowId} cx="50%" cy="34%" r="50%">
              <stop offset="0%" stopColor={accentColor} stopOpacity="0.22" />
              <stop offset="68%" stopColor={accentColor} stopOpacity="0.06" />
              <stop offset="100%" stopColor={accentColor} stopOpacity="0" />
            </radialGradient>
            <linearGradient id={beamId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#fef08a" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#fef08a" stopOpacity="0" />
            </linearGradient>
          </defs>

          {(effectiveCelestial === "sun_rays" || effectiveCelestial === "solar_eclipse") && (
            <circle cx="540" cy="650" r="760" fill={`url(#${sunGlowId})`} opacity={rayPulse * 1.9} />
          )}

          {effectiveCelestial === "divine_beam" && (
            <polygon points="390,0 690,0 880,1450 200,1450" fill={`url(#${beamId})`} opacity={rayPulse * 1.8} />
          )}

          {effectiveCelestial === "moon_stars" &&
            [
              [140, 290, 2.8],
              [910, 340, 3.2],
              [280, 480, 2.4],
              [790, 520, 2.6],
              [480, 260, 2.2],
            ].map(([sx, sy, sr], idx) => (
              <circle
                key={`spark-${idx}`}
                cx={sx}
                cy={sy}
                r={sr}
                fill="#fef9c3"
                opacity={0.35 + Math.abs(Math.sin(frame / 14 + idx * 1.4)) * 0.65}
              />
            ))}
        </svg>
      )}
    </AbsoluteFill>
  );
};
