import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";

interface PixelEffectLayerProps {
  pixelIntensity: number;
  crtEffect: boolean;
  title?: string;
}

export const PixelEffectLayer: React.FC<PixelEffectLayerProps> = ({
  pixelIntensity,
  crtEffect,
  title,
}) => {
  const frame = useCurrentFrame();

  return (
    <>
      {/* Subtle dark vignette for caption legibility */}
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(circle at 50% 45%, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.58) 100%)",
          pointerEvents: "none",
          zIndex: 15,
        }}
      />

      {/* Retro pixel / scanline overlay */}
      {(crtEffect || pixelIntensity > 0) && (
        <AbsoluteFill
          style={{
            backgroundImage: crtEffect
              ? "repeating-linear-gradient(0deg, rgba(0,0,0,0.28) 0px, rgba(0,0,0,0.28) 2px, transparent 2px, transparent 6px)"
              : "radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)",
            backgroundSize: crtEffect ? "100% 6px" : `${Math.max(4, pixelIntensity * 2)}px ${Math.max(4, pixelIntensity * 2)}px`,
            opacity: crtEffect ? 0.55 : 0.25,
            pointerEvents: "none",
            zIndex: 18,
          }}
        />
      )}

      {/* Subtle top hook tag */}
      {title && (
        <div
          style={{
            position: "absolute",
            top: 84,
            left: 48,
            right: 48,
            display: "flex",
            justifyContent: "center",
            zIndex: 22,
            opacity: interpolate(frame, [0, 15], [0, 1], { extrapolateRight: "clamp" }),
          }}
        >
          <div
            style={{
              backgroundColor: "rgba(15, 23, 42, 0.78)",
              border: "2px solid rgba(250, 204, 21, 0.7)",
              color: "#F8FAFC",
              padding: "10px 22px",
              borderRadius: 999,
              fontFamily: "Inter, system-ui, sans-serif",
              fontSize: 28,
              fontWeight: 800,
              letterSpacing: "0.02em",
              textAlign: "center",
              maxWidth: "90%",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              boxShadow: "0 10px 30px rgba(0,0,0,0.45)",
            }}
          >
            {title}
          </div>
        </div>
      )}
    </>
  );
};

export const AnimatedPixelGridFallback: React.FC<{
  colors?: [string, string];
  pixelIntensity?: number;
}> = ({ colors = ["#0f172a", "#312e81"], pixelIntensity = 6 }) => {
  const frame = useCurrentFrame();
  const shift = (frame * 2) % 120;
  const block = Math.max(16, pixelIntensity * 6);

  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(160deg, ${colors[0]} 0%, ${colors[1]} 100%)`,
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: -120,
          backgroundImage: `linear-gradient(rgba(255,255,255,0.08) 2px, transparent 2px), linear-gradient(90deg, rgba(255,255,255,0.08) 2px, transparent 2px)`,
          backgroundSize: `${block}px ${block}px`,
          transform: `translate3d(${shift * 0.4}px, ${shift}px, 0)`,
        }}
      />
    </AbsoluteFill>
  );
};
