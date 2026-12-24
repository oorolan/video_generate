import React, { useId } from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type {
  InfographicDatum,
  MotionVisualStyle,
  SceneMood,
  SvgMotif,
} from "@video-gen/shared";

interface SvgMotionStyleBackdropProps {
  visualStyle: MotionVisualStyle;
  motif: SvgMotif;
  mood: SceneMood;
  accentColor: string;
  infographicTitle?: string;
  infographicData?: InfographicDatum[];
  whiteboardCaption?: string;
  hasActors?: boolean;
  suppressMotif?: boolean;
  captionsAtTop?: boolean;
}

const FLAT_MOOD_THEMES: Record<
  SceneMood,
  { bgTop: string; bgBottom: string; shapeA: string; shapeB: string; ink: string }
> = {
  energy: { bgTop: "#fb7155", bgBottom: "#e11d48", shapeA: "#0f2b46", shapeB: "#fde047", ink: "#ffffff" },
  celestial: { bgTop: "#1e1b4b", bgBottom: "#4338ca", shapeA: "#facc15", shapeB: "#38bdf8", ink: "#f8fafc" },
  mystery: { bgTop: "#181038", bgBottom: "#4c1d95", shapeA: "#c084fc", shapeB: "#22d3ee", ink: "#f8fafc" },
  tech: { bgTop: "#09193c", bgBottom: "#1d4ed8", shapeA: "#22d3ee", shapeB: "#facc15", ink: "#f8fafc" },
  nature: { bgTop: "#064e3b", bgBottom: "#0f766e", shapeA: "#34d399", shapeB: "#fde047", ink: "#f8fafc" },
  dramatic: { bgTop: "#1e293b", bgBottom: "#9a3412", shapeA: "#fb923c", shapeB: "#38bdf8", ink: "#f8fafc" },
};

const MOTIF_DEFAULT_METRICS: Record<SvgMotif, { title: string; data: InfographicDatum[] }> = {
  city_network: {
    title: "RED Y CONEXIÓN",
    data: [
      { label: "Nodos", value: 84, unit: "%" },
      { label: "Velocidad", value: 96, unit: "%" },
      { label: "Alcance", value: 78, unit: "%" },
    ],
  },
  growth_rocket: {
    title: "IMPACTO Y CRECIMIENTO",
    data: [
      { label: "Fase 1", value: 32, unit: "k" },
      { label: "Fase 2", value: 68, unit: "k" },
      { label: "Meta", value: 98, unit: "k" },
    ],
  },
  brain_idea: {
    title: "RETENCIÓN MENTAL",
    data: [
      { label: "Texto", value: 28, unit: "%" },
      { label: "Audio", value: 54, unit: "%" },
      { label: "Visual", value: 92, unit: "%" },
    ],
  },
  time_clock: {
    title: "AHORRO DE TIEMPO",
    data: [
      { label: "Antes", value: 90, unit: "m" },
      { label: "Proceso", value: 35, unit: "m" },
      { label: "Hoy", value: 8, unit: "m" },
    ],
  },
  security_shield: {
    title: "NIVEL DE PROTECCIÓN",
    data: [
      { label: "Cifrado", value: 99, unit: "%" },
      { label: "Control", value: 91, unit: "%" },
      { label: "Riesgo", value: 4, unit: "%" },
    ],
  },
  global_world: {
    title: "ALCANCE GLOBAL",
    data: [
      { label: "Latam", value: 74, unit: "%" },
      { label: "Norte", value: 63, unit: "%" },
      { label: "Europa", value: 81, unit: "%" },
    ],
  },
  team_collab: {
    title: "SINERGIA DE EQUIPO",
    data: [
      { label: "Diseño", value: 72, unit: "%" },
      { label: "Guion", value: 88, unit: "%" },
      { label: "Edición", value: 95, unit: "%" },
    ],
  },
  story_spark: {
    title: "CURVA DE ATENCIÓN",
    data: [
      { label: "Gancho", value: 94, unit: "%" },
      { label: "Desarrollo", value: 79, unit: "%" },
      { label: "Cierre", value: 89, unit: "%" },
    ],
  },
  comic_panel: {
    title: "ENGAGEMENT VISUAL",
    data: [
      { label: "Viñeta 1", value: 65, unit: "%" },
      { label: "Viñeta 2", value: 82, unit: "%" },
      { label: "Final", value: 93, unit: "%" },
    ],
  },
  code_terminal: {
    title: "EFICIENCIA SISTEMA",
    data: [
      { label: "Latencia", value: 18, unit: "ms" },
      { label: "Uptime", value: 99, unit: "%" },
      { label: "Carga", value: 76, unit: "%" },
    ],
  },
  money_wealth: {
    title: "RETORNO ESTIMADO",
    data: [
      { label: "Mes 1", value: 25, unit: "%" },
      { label: "Mes 3", value: 58, unit: "%" },
      { label: "Mes 6", value: 94, unit: "%" },
    ],
  },
};

function drawProgress(frame: number, start: number, duration: number): number {
  return interpolate(frame, [start, start + duration], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

const FlatVectorMotifArt: React.FC<{ motif: SvgMotif; accent: string; secondary: string }> = ({
  motif,
  accent,
  secondary,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 12, stiffness: 150, mass: 0.7 } });
  const float = Math.sin(frame / 14) * 14;
  const spin = (frame * 1.4) % 360;

  return (
    <g transform={`translate(540, ${610 + float}) scale(${0.75 + pop * 0.25})`}>
      {/* Soft radial vector halo */}
      <circle cx="0" cy="0" r="245" fill="rgba(255,255,255,0.12)" />
      <circle cx="0" cy="0" r="188" fill="rgba(15,23,42,0.22)" />

      {motif === "growth_rocket" && (
        <g transform={`translate(0, ${Math.sin(frame / 7) * 10}) rotate(-18)`}>
          <ellipse cx="0" cy="145" rx="28" ry={52 + Math.sin(frame * 0.9) * 16} fill="#fde047" />
          <ellipse cx="0" cy="135" rx="15" ry={34 + Math.cos(frame * 1.1) * 10} fill="#ffffff" />
          <path d="M -52 55 L -92 108 L -42 98 Z" fill={secondary} />
          <path d="M 52 55 L 92 108 L 42 98 Z" fill={secondary} />
          <path d="M 0 -145 C 58 -75, 62 32, 44 102 L -44 102 C -62 32, -58 -75, 0 -145 Z" fill="#f8fafc" />
          <path d="M 0 -145 C 32 -98, 46 -52, 48 -28 L -48 -28 C -46 -52, -32 -98, 0 -145 Z" fill={accent} />
          <circle cx="0" cy="18" r="26" fill="#0f172a" stroke="#38bdf8" strokeWidth="7" />
        </g>
      )}

      {(motif === "brain_idea" || motif === "story_spark") && (
        <g>
          <path
            d="M -78 -10 C -115 -68, -56 -140, 0 -132 C 56 -140, 115 -68, 78 -10 C 66 36, 42 62, 40 94 L -40 94 C -42 62, -66 36, -78 -10 Z"
            fill={accent}
            opacity="0.95"
          />
          <rect x="-34" y="100" width="68" height="22" rx="10" fill="#e2e8f0" />
          <rect x="-26" y="128" width="52" height="18" rx="9" fill="#94a3b8" />
          <g transform={`rotate(${spin * 0.4})`} stroke="#ffffff" strokeWidth="7" strokeLinecap="round">
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
              <line
                key={deg}
                x1="0"
                y1="-165"
                x2="0"
                y2="-195"
                transform={`rotate(${deg})`}
              />
            ))}
          </g>
          <circle cx="0" cy="-35" r={30 + Math.sin(frame / 8) * 6} fill="#ffffff" opacity="0.9" />
        </g>
      )}

      {motif === "time_clock" && (
        <g>
          <circle cx="0" cy="0" r="142" fill="#f8fafc" stroke={accent} strokeWidth="18" />
          <circle cx="0" cy="0" r="112" fill="#0f172a" opacity="0.1" />
          <line
            x1="0"
            y1="0"
            x2="0"
            y2="-78"
            stroke="#0f172a"
            strokeWidth="12"
            strokeLinecap="round"
            transform={`rotate(${(frame * 2.2) % 360})`}
          />
          <line
            x1="0"
            y1="0"
            x2="58"
            y2="0"
            stroke={secondary}
            strokeWidth="10"
            strokeLinecap="round"
            transform={`rotate(${(frame * 0.45) % 360})`}
          />
          <circle cx="0" cy="0" r="14" fill={accent} />
        </g>
      )}

      {motif === "security_shield" && (
        <g>
          <path
            d="M 0 -145 L 118 -98 L 110 20 C 102 88, 52 132, 0 156 C -52 132, -102 88, -110 20 L -118 -98 Z"
            fill="#f8fafc"
            stroke={accent}
            strokeWidth="14"
          />
          <path
            d="M 0 -116 L 88 -78 L 82 18 C 76 70, 38 104, 0 124 Z"
            fill={secondary}
            opacity="0.28"
          />
          <polyline
            points="-44,8 -10,42 54,-34"
            fill="none"
            stroke="#10b981"
            strokeWidth="18"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )}

      {(motif === "global_world" || motif === "city_network" || motif === "team_collab") && (
        <g>
          <circle cx="0" cy="0" r="138" fill="#0ea5e9" />
          <ellipse cx="0" cy="0" rx="68" ry="138" fill="none" stroke="#bae6fd" strokeWidth="6" />
          <line x1="-138" y1="0" x2="138" y2="0" stroke="#bae6fd" strokeWidth="6" />
          <path d="M -92 -62 C -42 -90, 20 -55, 8 -20 C -18 2, -62 32, -88 -12 Z" fill="#34d399" />
          <path d="M 32 10 C 78 -10, 114 35, 86 82 C 52 108, 22 72, 32 10 Z" fill="#34d399" />
          <g transform={`rotate(${spin})`}>
            <circle cx="0" cy="-168" r="16" fill={accent} />
            <circle cx="168" cy="0" r="13" fill="#ffffff" />
            <circle cx="-150" cy="72" r="14" fill={secondary} />
          </g>
        </g>
      )}

      {(motif === "code_terminal" || motif === "comic_panel" || motif === "money_wealth") && (
        <g>
          <rect x="-150" y="-110" width="300" height="220" rx="28" fill="#0f172a" stroke="#f8fafc" strokeWidth="8" />
          <circle cx="-112" cy="-76" r="10" fill="#fb7185" />
          <circle cx="-82" cy="-76" r="10" fill="#facc15" />
          <circle cx="-52" cy="-76" r="10" fill="#34d399" />
          <rect x="-112" y="-32" width={120 + Math.sin(frame / 9) * 35} height="18" rx="9" fill={accent} />
          <rect x="-112" y="4" width={175 + Math.cos(frame / 11) * 28} height="18" rx="9" fill={secondary} />
          <rect x="-112" y="40" width={95 + Math.sin(frame / 7) * 24} height="18" rx="9" fill="#38bdf8" />
        </g>
      )}
    </g>
  );
};

const FlatVectorCanvas: React.FC<{
  motif: SvgMotif;
  mood: SceneMood;
  accentColor: string;
  hasActors: boolean;
  suppressMotif?: boolean;
}> = ({ motif, mood, accentColor, hasActors, suppressMotif = false }) => {
  const frame = useCurrentFrame();
  const gradId = useId();
  const theme = FLAT_MOOD_THEMES[mood] || FLAT_MOOD_THEMES.energy;

  const orbDrift = Math.sin(frame / 19) * 28;
  const triSpin = (frame * 1.1) % 360;

  return (
    <AbsoluteFill>
      <svg viewBox="0 0 1080 1920" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={theme.bgTop} />
            <stop offset="100%" stopColor={theme.bgBottom} />
          </linearGradient>
        </defs>

        <rect width="1080" height="1920" fill={`url(#${gradId})`} />

        {/* Dynamic flat geometric shapes floating smoothly */}
        <circle cx={190 + orbDrift} cy={290 - orbDrift * 0.5} r="130" fill={theme.shapeA} opacity="0.22" />
        <circle cx={910 - orbDrift} cy={430 + orbDrift * 0.4} r="95" fill={theme.shapeB} opacity="0.25" />
        <circle cx={210 - orbDrift * 0.6} cy={1380} r="165" fill="#ffffff" opacity="0.1" />

        {/* Floating puzzle/editorial geometric bars */}
        <g transform={`translate(160, ${500 + Math.sin(frame / 12) * 18}) rotate(${triSpin * 0.25})`}>
          <polygon points="0,-42 38,26 -38,26" fill={theme.shapeB} opacity="0.85" />
        </g>
        <g transform={`translate(880, ${740 + Math.cos(frame / 15) * 22}) rotate(${-triSpin * 0.35})`}>
          <polygon points="0,-34 30,22 -30,22" fill="none" stroke="#ffffff" strokeWidth="6" opacity="0.7" />
        </g>
        <g transform={`translate(820, ${320 + Math.sin(frame / 13) * 14})`}>
          <rect x="0" y="0" width="90" height="14" rx="7" fill="#ffffff" opacity="0.55" />
          <rect x="20" y="26" width="60" height="14" rx="7" fill={theme.shapeB} opacity="0.7" />
        </g>

        {/* Central animated flat-vector motif ONLY when no custom scene SVG is present */}
        {!suppressMotif && (
          <g transform={hasActors ? "translate(0, -180) scale(0.84)" : "translate(0, 0)"}>
            <FlatVectorMotifArt motif={motif} accent={accentColor || theme.shapeB} secondary={theme.shapeA} />
          </g>
        )}

        {/* Stage ground band for characters */}
        <path
          d={`M 0 1420 Q 540 ${1365 + Math.sin(frame / 18) * 12} 1080 1420 L 1080 1920 L 0 1920 Z`}
          fill="rgba(15, 23, 42, 0.38)"
        />
      </svg>
    </AbsoluteFill>
  );
};

const IsometricTower: React.FC<{
  x: number;
  y: number;
  w: number;
  h: number;
  topColor: string;
  leftColor: string;
  rightColor: string;
  lift?: number;
}> = ({ x, y, w, h, topColor, leftColor, rightColor, lift = 0 }) => {
  const dx = w;
  const dy = w * 0.56;
  const topY = y - lift;
  return (
    <g>
      <polygon
        points={`${x},${topY - dy} ${x + dx},${topY} ${x},${topY + dy} ${x - dx},${topY}`}
        fill={topColor}
      />
      <polygon
        points={`${x - dx},${topY} ${x},${topY + dy} ${x},${topY + dy + h} ${x - dx},${topY + h}`}
        fill={leftColor}
      />
      <polygon
        points={`${x},${topY + dy} ${x + dx},${topY} ${x + dx},${topY + h} ${x},${topY + dy + h}`}
        fill={rightColor}
      />
    </g>
  );
};

const IsometricCanvas: React.FC<{ accentColor: string; hasActors: boolean }> = ({
  accentColor,
  hasActors,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const rise = spring({ frame, fps, config: { damping: 14, stiffness: 120 } });
  const floatA = Math.sin(frame / 13) * 16;
  const floatB = Math.cos(frame / 15) * 14;
  const packetT = (frame % 75) / 75;
  const packetX = interpolate(packetT, [0, 0.5, 1], [230, 540, 845]);
  const packetY = interpolate(packetT, [0, 0.5, 1], [820, 645, 795]);

  return (
    <AbsoluteFill style={{ backgroundColor: "#04123b" }}>
      <svg viewBox="0 0 1080 1920" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="isoBg" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#051647" />
            <stop offset="55%" stopColor="#0b2d82" />
            <stop offset="100%" stopColor="#030c29" />
          </linearGradient>
        </defs>

        <rect width="1080" height="1920" fill="url(#isoBg)" />

        {/* Subtle isometric diamond grid */}
        <g stroke="#38bdf8" strokeWidth="1.5" opacity="0.16">
          {[-4, -3, -2, -1, 0, 1, 2, 3, 4].map((idx) => (
            <React.Fragment key={idx}>
              <line x1={540 + idx * 140 - 700} y1={1150} x2={540 + idx * 140 + 700} y2={350} />
              <line x1={540 + idx * 140 - 700} y1={350} x2={540 + idx * 140 + 700} y2={1150} />
            </React.Fragment>
          ))}
        </g>

        <g transform={hasActors ? "translate(0, -140) scale(0.92)" : "translate(0, 40)"}>
          {/* Isometric glowing network path connecting platforms */}
          <polyline
            points="230,820 540,645 845,795 540,975 230,820"
            fill="none"
            stroke="#facc15"
            strokeWidth="8"
            strokeLinecap="round"
            opacity="0.72"
          />

          {/* Base isometric architectural blocks & towers */}
          <IsometricTower
            x={250}
            y={760}
            w={135}
            h={Math.round(250 * rise)}
            topColor="#38bdf8"
            leftColor="#0284c7"
            rightColor="#0c4a6e"
          />
          <IsometricTower
            x={540}
            y={540}
            w={165}
            h={Math.round(330 * rise)}
            topColor="#fde047"
            leftColor="#f59e0b"
            rightColor="#b45309"
            lift={floatA * 0.35}
          />
          <IsometricTower
            x={820}
            y={695}
            w={130}
            h={Math.round(270 * rise)}
            topColor="#67e8f9"
            leftColor="#0ea5e9"
            rightColor="#1e3a8a"
          />
          <IsometricTower
            x={540}
            y={890}
            w={185}
            h={Math.round(180 * rise)}
            topColor="#60a5fa"
            leftColor="#2563eb"
            rightColor="#172554"
          />

          {/* Floating isometric glass dashboard card */}
          <g transform={`translate(540, ${380 + floatB})`}>
            <polygon points="-135,-30 15,-112 135,-45 -15,38" fill="rgba(56, 189, 248, 0.28)" stroke="#67e8f9" strokeWidth="4" />
            <line x1="-65" y1="-38" x2="45" y2="-95" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" />
            <line x1="-35" y1="-15" x2="72" y2="-70" stroke={accentColor} strokeWidth="6" strokeLinecap="round" />
          </g>

          {/* Moving glowing isometric data packet */}
          <circle cx={packetX} cy={packetY} r="14" fill="#ffffff" />
          <circle cx={packetX} cy={packetY} r="28" fill="#facc15" opacity="0.38" />
        </g>
      </svg>
    </AbsoluteFill>
  );
};

const LINE_ART_PATHS: Record<SvgMotif, { d: string; length: number }[]> = {
  story_spark: [
    {
      d: "M 130 780 C 260 660, 320 520, 420 580 C 495 625, 425 740, 340 705 C 260 670, 330 470, 505 460 C 615 452, 650 565, 590 665 C 540 750, 625 835, 725 730 C 815 635, 865 690, 950 670",
      length: 1950,
    },
    {
      d: "M 490 520 C 535 495, 595 520, 575 568 C 558 610, 485 595, 490 520",
      length: 340,
    },
  ],
  brain_idea: [
    {
      d: "M 540 830 C 540 740, 375 725, 365 585 C 355 445, 490 390, 540 445 C 590 390, 725 445, 715 585 C 705 725, 540 740, 540 830",
      length: 1450,
    },
    {
      d: "M 420 560 C 480 515, 535 615, 605 555 C 655 515, 665 615, 585 650",
      length: 520,
    },
  ],
  growth_rocket: [
    {
      d: "M 180 860 C 310 820, 430 690, 540 450 C 595 555, 625 650, 590 735 L 490 735 C 455 650, 485 555, 540 450",
      length: 1450,
    },
    {
      d: "M 470 735 L 415 805 L 495 775 M 610 735 L 665 805 L 585 775",
      length: 480,
    },
  ],
  city_network: [
    {
      d: "M 120 790 L 230 790 L 230 580 L 350 580 L 350 790 L 420 790 L 420 430 L 575 430 L 575 790 L 660 790 L 660 520 L 790 520 L 790 790 L 960 790",
      length: 2150,
    },
  ],
  time_clock: [
    {
      d: "M 540 420 A 210 210 0 1 1 539.9 420 M 540 630 L 540 500 M 540 630 L 645 630",
      length: 1680,
    },
  ],
  security_shield: [
    {
      d: "M 540 390 L 745 470 L 725 660 C 708 770, 625 845, 540 885 C 455 845, 372 770, 355 660 L 335 470 Z M 455 640 L 515 700 L 645 565",
      length: 1920,
    },
  ],
  global_world: [
    {
      d: "M 540 410 A 215 215 0 1 1 539.9 410 M 325 625 L 755 625 M 540 410 C 645 480, 645 770, 540 840 C 435 770, 435 480, 540 410",
      length: 2600,
    },
  ],
  team_collab: [
    {
      d: "M 320 760 C 320 650, 440 650, 440 760 M 380 570 A 48 48 0 1 1 379.9 570 M 640 760 C 640 650, 760 650, 760 760 M 700 570 A 48 48 0 1 1 699.9 570 M 445 635 Q 540 545 635 635",
      length: 1720,
    },
  ],
  comic_panel: [
    {
      d: "M 260 440 L 820 440 L 820 840 L 260 840 Z M 540 440 L 540 840 M 260 640 L 820 640",
      length: 2900,
    },
  ],
  code_terminal: [
    {
      d: "M 240 450 L 840 450 L 840 810 L 240 810 Z M 355 565 L 435 630 L 355 695 M 485 695 L 625 695",
      length: 2400,
    },
  ],
  money_wealth: [
    {
      d: "M 180 810 L 370 675 L 510 735 L 705 510 L 875 455 M 805 435 L 885 450 L 845 520",
      length: 1450,
    },
  ],
};

const LineArtCanvas: React.FC<{
  motif: SvgMotif;
  accentColor: string;
  suppressMotif?: boolean;
}> = ({ motif, accentColor, suppressMotif = false }) => {
  const frame = useCurrentFrame();
  const glowId = useId();
  const paths = LINE_ART_PATHS[motif] || LINE_ART_PATHS.story_spark;

  return (
    <AbsoluteFill style={{ backgroundColor: "#030408" }}>
      <svg viewBox="0 0 1080 1920" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
        <defs>
          <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="8" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <radialGradient id="lineBgGlow" cx="50%" cy="38%" r="55%">
            <stop offset="0%" stopColor={accentColor} stopOpacity="0.16" />
            <stop offset="100%" stopColor="#030408" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="1080" height="1920" fill="#030408" />
        <rect width="1080" height="1920" fill="url(#lineBgGlow)" />

        {!suppressMotif && (
          <g transform={`translate(0, ${Math.sin(frame / 18) * 10})`} filter={`url(#${glowId})`}>
            {paths.map((item, idx) => {
              const p = drawProgress(frame, idx * 14, 48);
              const dashOffset = item.length * (1 - p);
              return (
                <path
                  key={idx}
                  d={item.d}
                  fill="none"
                  stroke={idx === 0 ? "#ffffff" : accentColor}
                  strokeWidth={idx === 0 ? 7.5 : 5.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={item.length}
                  strokeDashoffset={dashOffset}
                />
              );
            })}
          </g>
        )}

        {/* Ambient fine stars */}
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <circle
            key={n}
            cx={120 + n * 145}
            cy={290 + (n % 3) * 280}
            r={2.5 + Math.sin(frame / 12 + n) * 1.4}
            fill="#ffffff"
            opacity="0.45"
          />
        ))}
      </svg>
    </AbsoluteFill>
  );
};

const BAR_COLORS = ["#fb7185", "#facc15", "#38bdf8", "#34d399"];

const InfographicsCanvas: React.FC<{
  motif: SvgMotif;
  accentColor: string;
  infographicTitle?: string;
  infographicData?: InfographicDatum[];
  captionsAtTop?: boolean;
}> = ({ motif, accentColor, infographicTitle, infographicData, captionsAtTop = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const fallback = MOTIF_DEFAULT_METRICS[motif] || MOTIF_DEFAULT_METRICS.story_spark;
  const items = infographicData && infographicData.length > 0 ? infographicData.slice(0, 4) : fallback.data;
  const title = (infographicTitle || fallback.title).slice(0, 34);
  const maxVal = Math.max(1, ...items.map((d) => d.value));

  const cardEnter = spring({ frame, fps, config: { damping: 14, stiffness: 150 } });
  const chartProgress = drawProgress(frame, 6, 36);

  return (
    <AbsoluteFill style={{ backgroundColor: "#060b19" }}>
      <svg viewBox="0 0 1080 1920" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="infoBg" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#09132e" />
            <stop offset="100%" stopColor="#040712" />
          </linearGradient>
        </defs>

        <rect width="1080" height="1920" fill="url(#infoBg)" />

        {/* Subtle analytics grid */}
        <g stroke="#38bdf8" strokeWidth="1" opacity="0.12">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <line key={`h-${i}`} x1="80" y1={320 + i * 160} x2="960" y2={320 + i * 160} />
          ))}
          {[0, 1, 2, 3, 4].map((i) => (
            <line key={`v-${i}`} x1={120 + i * 200} y1="280" x2={120 + i * 200} y2="1320" />
          ))}
        </g>

        <g transform={`translate(0, ${(captionsAtTop ? 235 : 110) + (1 - cardEnter) * 45})`} opacity={cardEnter}>
          {/* Header metric banner */}
          <rect x="85" y="290" width="870" height="84" rx="18" fill="rgba(15, 23, 42, 0.9)" stroke={accentColor} strokeWidth="3" />
          <text
            x="520"
            y="344"
            textAnchor="middle"
            fill="#f8fafc"
            fontFamily="Inter, system-ui, sans-serif"
            fontSize="36"
            fontWeight="800"
            letterSpacing="3"
          >
            {title.toUpperCase()}
          </text>

          {/* Animated Vertical Bar Chart Panel */}
          <rect x="85" y="405" width="870" height="430" rx="26" fill="rgba(15, 23, 42, 0.88)" stroke="rgba(148, 163, 184, 0.25)" strokeWidth="2.5" />
          {items.map((item, idx) => {
            const colWidth = 760 / items.length;
            const barX = 140 + idx * colWidth + colWidth * 0.2;
            const barW = Math.min(110, colWidth * 0.6);
            const norm = Math.max(0.08, item.value / maxVal);
            const grow = spring({
              frame: Math.max(0, frame - idx * 5),
              fps,
              config: { damping: 13, stiffness: 135 },
            });
            const barH = Math.round(255 * norm * grow);
            const barY = 745 - barH;
            const color = BAR_COLORS[idx % BAR_COLORS.length];
            const displayVal = Math.round(item.value * grow);

            return (
              <g key={`${item.label}-${idx}`}>
                <rect x={barX} y={470} width={barW} height={275} rx="14" fill="rgba(255,255,255,0.05)" />
                <rect x={barX} y={barY} width={barW} height={barH} rx="14" fill={color} />
                <text
                  x={barX + barW / 2}
                  y={barY - 14}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontFamily="Inter, system-ui, sans-serif"
                  fontSize="32"
                  fontWeight="800"
                >
                  {displayVal}
                  {item.unit || ""}
                </text>
                <text
                  x={barX + barW / 2}
                  y={792}
                  textAnchor="middle"
                  fill="#cbd5e1"
                  fontFamily="Inter, system-ui, sans-serif"
                  fontSize="26"
                  fontWeight="700"
                >
                  {item.label.slice(0, 12)}
                </text>
              </g>
            );
          })}

          {/* Bottom Row: Radial Gauges + Rising Trend Line */}
          <rect x="85" y="865" width="420" height="340" rx="26" fill="rgba(15, 23, 42, 0.88)" stroke="rgba(148, 163, 184, 0.25)" strokeWidth="2.5" />
          <g transform="translate(295, 1025)">
            {(() => {
              const topItem = items[items.length - 1];
              const pct = Math.min(100, Math.max(12, Math.round((topItem.value / maxVal) * 100)));
              const r = 92;
              const circ = 2 * Math.PI * r;
              const offset = circ * (1 - (pct / 100) * chartProgress);
              return (
                <>
                  <circle cx="0" cy="0" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="22" />
                  <circle
                    cx="0"
                    cy="0"
                    r={r}
                    fill="none"
                    stroke={accentColor}
                    strokeWidth="22"
                    strokeLinecap="round"
                    strokeDasharray={circ}
                    strokeDashoffset={offset}
                    transform="rotate(-90)"
                  />
                  <text
                    x="0"
                    y="12"
                    textAnchor="middle"
                    fill="#ffffff"
                    fontFamily="Inter, system-ui, sans-serif"
                    fontSize="44"
                    fontWeight="900"
                  >
                    {Math.round(pct * chartProgress)}%
                  </text>
                  <text
                    x="0"
                    y="142"
                    textAnchor="middle"
                    fill="#94a3b8"
                    fontFamily="Inter, system-ui, sans-serif"
                    fontSize="24"
                    fontWeight="700"
                  >
                    {topItem.label.toUpperCase()}
                  </text>
                </>
              );
            })()}
          </g>

          {/* Animated Rising Line Chart Card */}
          <rect x="535" y="865" width="420" height="340" rx="26" fill="rgba(15, 23, 42, 0.88)" stroke="rgba(148, 163, 184, 0.25)" strokeWidth="2.5" />
          <g>
            <polyline
              points="580,1125 660,1065 750,1090 835,965 910,925"
              fill="none"
              stroke="#34d399"
              strokeWidth="9"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="520"
              strokeDashoffset={520 * (1 - chartProgress)}
            />
            {[
              [580, 1125],
              [660, 1065],
              [750, 1090],
              [835, 965],
              [910, 925],
            ].map(([cx, cy], i) => (
              <circle
                key={i}
                cx={cx}
                cy={cy}
                r={chartProgress > i * 0.22 ? 9 : 0}
                fill="#ffffff"
                stroke="#34d399"
                strokeWidth="4"
              />
            ))}
          </g>
        </g>
      </svg>
    </AbsoluteFill>
  );
};

const WhiteboardCanvas: React.FC<{
  motif: SvgMotif;
  accentColor: string;
  whiteboardCaption?: string;
  hasActors: boolean;
}> = ({ motif, accentColor, whiteboardCaption, hasActors }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const boardEnter = spring({ frame, fps, config: { damping: 16, stiffness: 140 } });
  const frameDraw = drawProgress(frame, 2, 24);
  const innerDraw = drawProgress(frame, 14, 38);
  const penX = interpolate(innerDraw, [0, 0.5, 1], [310, 560, 745]);
  const penY = interpolate(innerDraw, [0, 0.5, 1], [470, 580, 515]);

  return (
    <AbsoluteFill style={{ backgroundColor: "#faf8f3" }}>
      <svg viewBox="0 0 1080 1920" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
        {/* Subtle sketchbook paper dots */}
        <pattern id="paperDots" width="44" height="44" patternUnits="userSpaceOnUse">
          <circle cx="22" cy="22" r="2" fill="#cbd5e1" opacity="0.55" />
        </pattern>
        <rect width="1080" height="1920" fill="#faf8f3" />
        <rect width="1080" height="1920" fill="url(#paperDots)" />

        <g transform={`translate(0, ${(1 - boardEnter) * 40})`} opacity={boardEnter}>
          {/* Sketchbook comic storyboard frame */}
          <rect
            x="92"
            y="290"
            width="860"
            height={hasActors ? 620 : 880}
            rx="22"
            fill="#ffffff"
            stroke="#111827"
            strokeWidth="8"
            strokeDasharray="3600"
            strokeDashoffset={3600 * (1 - frameDraw)}
          />

          {/* Comic grid divider */}
          <line
            x1="522"
            y1="290"
            x2="522"
            y2={hasActors ? 910 : 1170}
            stroke="#111827"
            strokeWidth="6"
            strokeDasharray="900"
            strokeDashoffset={900 * (1 - frameDraw)}
          />

          {/* Left panel: hand-drawn sun + hills + motif highlight */}
          <g stroke="#111827" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" fill="none">
            <circle cx="245" cy="435" r="46" strokeDasharray="300" strokeDashoffset={300 * (1 - innerDraw)} />
            <path
              d="M 135 675 Q 250 565 365 655 Q 430 605 495 660"
              strokeDasharray="520"
              strokeDashoffset={520 * (1 - innerDraw)}
            />
            {/* Hand-drawn motif accent */}
            {motif === "growth_rocket" || motif === "money_wealth" ? (
              <path
                d="M 185 570 L 285 515 L 365 540 L 455 435 M 415 435 L 460 432 L 458 478"
                stroke={accentColor === "#FACC15" ? "#ea580c" : accentColor}
                strokeWidth="8"
                strokeDasharray="480"
                strokeDashoffset={480 * (1 - innerDraw)}
              />
            ) : (
              <path
                d="M 275 495 C 240 495, 240 555, 280 565 L 330 565 C 370 555, 370 495, 335 495 Z"
                strokeDasharray="420"
                strokeDashoffset={420 * (1 - innerDraw)}
              />
            )}
          </g>

          {/* Right panel: expressive speech bubble & hand-drawn storyboard action */}
          <g stroke="#111827" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" fill="none">
            <path
              d="M 595 365 C 595 335, 865 335, 865 365 L 865 465 C 865 495, 705 495, 675 495 L 625 538 L 642 495 L 595 495 Z"
              fill="#fef9c3"
              strokeDasharray="900"
              strokeDashoffset={900 * (1 - innerDraw)}
            />
            <line x1="635" y1="408" x2="825" y2="408" strokeDasharray="200" strokeDashoffset={200 * (1 - innerDraw)} />
            <line x1="635" y1="448" x2="775" y2="448" strokeDasharray="160" strokeDashoffset={160 * (1 - innerDraw)} />

            {/* Sketch stick figure jumping/pointing */}
            <circle cx="725" cy="610" r="36" strokeDasharray="240" strokeDashoffset={240 * (1 - innerDraw)} />
            <path
              d="M 725 646 L 725 755 M 725 680 L 665 650 M 725 680 L 795 635 M 725 755 L 680 835 M 725 755 L 775 835"
              strokeDasharray="600"
              strokeDashoffset={600 * (1 - innerDraw)}
            />
          </g>

          {/* Handwritten storyboard title banner if provided */}
          {whiteboardCaption && whiteboardCaption.trim() !== "" && (
            <text
              x="522"
              y="248"
              textAnchor="middle"
              fill="#111827"
              fontFamily="'Comic Sans MS', 'Trebuchet MS', sans-serif"
              fontSize="42"
              fontWeight="900"
              letterSpacing="1.5"
            >
              {whiteboardCaption.slice(0, 32).toUpperCase()}
            </text>
          )}

          {/* Animated marker pen tip moving during stroke draw */}
          {innerDraw < 0.98 && (
            <g transform={`translate(${penX}, ${penY}) rotate(-28)`}>
              <rect x="-10" y="-110" width="24" height="105" rx="6" fill="#0f172a" />
              <polygon points="-8,0 12,0 2,24" fill="#ea580c" />
            </g>
          )}
        </g>
      </svg>
    </AbsoluteFill>
  );
};

export const SvgMotionStyleBackdrop: React.FC<SvgMotionStyleBackdropProps> = ({
  visualStyle,
  motif,
  mood,
  accentColor,
  infographicTitle,
  infographicData,
  whiteboardCaption,
  hasActors = false,
  suppressMotif = false,
  captionsAtTop = false,
}) => {
  switch (visualStyle) {
    case "isometric":
      return <IsometricCanvas accentColor={accentColor} hasActors={hasActors} />;
    case "line_art":
      return (
        <LineArtCanvas
          motif={motif}
          accentColor={accentColor}
          suppressMotif={suppressMotif}
        />
      );
    case "infographics":
      return (
        <InfographicsCanvas
          motif={motif}
          accentColor={accentColor}
          infographicTitle={infographicTitle}
          infographicData={infographicData}
          captionsAtTop={captionsAtTop}
        />
      );
    case "whiteboard":
      return (
        <WhiteboardCanvas
          motif={motif}
          accentColor={accentColor}
          whiteboardCaption={whiteboardCaption}
          hasActors={hasActors}
        />
      );
    case "vector_characters":
    case "flat_vector":
    default:
      return (
        <FlatVectorCanvas
          motif={motif}
          mood={mood}
          accentColor={accentColor}
          hasActors={hasActors}
          suppressMotif={suppressMotif}
        />
      );
  }
};
