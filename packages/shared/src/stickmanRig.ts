import type {
  HyperframesSceneSpec,
  StickmanCameraFraming,
  StickmanCastMember,
  StickmanEnvironment,
  StickmanMood,
  StickmanOutfitAccessory,
  StickmanPaletteMood,
  StickmanPose,
} from "./schemas.js";
import {
  renderTwoPassStickmanBody,
  resolveMouthPath,
} from "./stickmanFaceAndOutfits.js";
import { sanitizeVectorSvg } from "./svg.js";

function esc(raw: string | undefined | null): string {
  if (!raw) return "";
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Analytical 2-bone Inverse Kinematics solver using the SVG clockwise-from-`+Y` limb
 * convention (`0 deg` = pointing straight down `(0, +L)`, `+90 deg` = pointing left).
 */
export function solveTwoBoneIK(opts: {
  targetX: number;
  targetY: number;
  len1: number;
  len2: number;
  bendDir?: 1 | -1;
}): { upperDeg: number; lowerDeg: number } {
  const L1 = Math.max(1, opts.len1);
  const L2 = Math.max(1, opts.len2);
  const bendDir = opts.bendDir ?? 1;
  const rawDist = Math.hypot(opts.targetX, opts.targetY);
  const minDist = Math.abs(L1 - L2) + 0.5;
  const maxDist = L1 + L2 - 0.5;
  const d = Math.max(minDist, Math.min(maxDist, rawDist));

  const phi = Math.atan2(-opts.targetX, opts.targetY);
  const cosA = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const alpha = Math.acos(cosA);
  const cosB = Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2)));
  const beta = Math.acos(cosB);

  const upperRad = phi + bendDir * alpha;
  const lowerRad = -bendDir * (Math.PI - beta);
  const radToDeg = 180 / Math.PI;
  return {
    upperDeg: Number((upperRad * radToDeg).toFixed(2)),
    lowerDeg: Number((lowerRad * radToDeg).toFixed(2)),
  };
}

export interface JointSegmentPose {
  rootRotate?: number;
  torsoAngle: number;
  headY: number;
  headTilt?: number;
  shoulderL: number;
  elbowL: number;
  shoulderR: number;
  elbowR: number;
  hipL: number;
  kneeL: number;
  hipR: number;
  kneeR: number;
  crouchY: number;
  defaultMood: StickmanMood;
  stressMarks?: boolean;
  backpack?: boolean;
  prop?: "shovel" | "barbell" | "monitor" | "watering_can" | "glass_water";
}

export const STICKMAN_POSES: Record<StickmanPose, JointSegmentPose> = {
  digging: {
    torsoAngle: 26,
    headY: -66,
    headTilt: 14,
    shoulderL: 40,
    elbowL: 28,
    shoulderR: 60,
    elbowR: 16,
    hipL: -24,
    kneeL: 30,
    hipR: 22,
    kneeR: 20,
    crouchY: 10,
    defaultMood: "strain",
    prop: "shovel",
  },
  typing: {
    torsoAngle: 16,
    headY: -64,
    headTilt: 12,
    shoulderL: -46,
    elbowL: -58,
    shoulderR: -54,
    elbowR: -48,
    hipL: -62,
    kneeL: 82,
    hipR: -46,
    kneeR: 74,
    crouchY: 16,
    defaultMood: "focused",
    prop: "monitor",
  },
  lifting: {
    torsoAngle: -4,
    headY: -68,
    headTilt: -6,
    shoulderL: 138,
    elbowL: 28,
    shoulderR: -138,
    elbowR: -28,
    hipL: -24,
    kneeL: 32,
    hipR: 24,
    kneeR: -32,
    crouchY: 8,
    defaultMood: "strain",
    prop: "barbell",
  },
  climbing: {
    torsoAngle: 14,
    headY: -68,
    headTilt: -14,
    shoulderL: -142,
    elbowL: 34,
    shoulderR: -56,
    elbowR: 48,
    hipL: -46,
    kneeL: 58,
    hipR: 16,
    kneeR: 32,
    crouchY: 0,
    defaultMood: "focused",
  },
  sprinting: {
    torsoAngle: 28,
    headY: -66,
    headTilt: -10,
    shoulderL: -56,
    elbowL: 72,
    shoulderR: 58,
    elbowR: 68,
    hipL: -46,
    kneeL: 58,
    hipR: 48,
    kneeR: 26,
    crouchY: 4,
    defaultMood: "focused",
  },
  walking: {
    torsoAngle: 8,
    headY: -68,
    headTilt: 0,
    shoulderL: -22,
    elbowL: 20,
    shoulderR: 24,
    elbowR: 18,
    hipL: -22,
    kneeL: 16,
    hipR: 22,
    kneeR: 22,
    crouchY: 2,
    defaultMood: "neutral",
  },
  sitting_anxious: {
    torsoAngle: 12,
    headY: -62,
    headTilt: 16,
    shoulderL: -116,
    elbowL: -74,
    shoulderR: 116,
    elbowR: 74,
    hipL: -22,
    kneeL: 38,
    hipR: 20,
    kneeR: -34,
    crouchY: 14,
    defaultMood: "anxious",
    stressMarks: true,
  },
  standing_focus: {
    torsoAngle: 4,
    headY: -68,
    headTilt: 2,
    shoulderL: -28,
    elbowL: -18,
    shoulderR: 26,
    elbowR: 18,
    hipL: -10,
    kneeL: 8,
    hipR: 12,
    kneeR: 6,
    crouchY: 0,
    defaultMood: "focused",
  },
  watching: {
    torsoAngle: 0,
    headY: -68,
    headTilt: -8,
    shoulderL: 14,
    elbowL: 10,
    shoulderR: -14,
    elbowR: -10,
    hipL: -6,
    kneeL: 4,
    hipR: 8,
    kneeR: 4,
    crouchY: 0,
    defaultMood: "neutral",
  },
  lying_bed: {
    rootRotate: -88,
    torsoAngle: -6,
    headY: -66,
    headTilt: 8,
    shoulderL: -115,
    elbowL: -76,
    shoulderR: -102,
    elbowR: -84,
    hipL: -16,
    kneeL: 34,
    hipR: 12,
    kneeR: 24,
    crouchY: 0,
    defaultMood: "sleepy",
    stressMarks: true,
  },
  reaching_alarm: {
    rootRotate: -84,
    torsoAngle: 14,
    headY: -66,
    headTilt: -10,
    shoulderL: -158,
    elbowL: 18,
    shoulderR: 28,
    elbowR: 38,
    hipL: -12,
    kneeL: 22,
    hipR: 10,
    kneeR: 18,
    crouchY: 0,
    defaultMood: "focused",
  },
  drinking_water: {
    torsoAngle: 4,
    headY: -68,
    headTilt: -10,
    shoulderL: 52,
    elbowL: 86,
    shoulderR: -16,
    elbowR: 18,
    hipL: -10,
    kneeL: 12,
    hipR: 14,
    kneeR: 8,
    crouchY: 0,
    defaultMood: "focused",
    backpack: true,
    prop: "glass_water",
  },
  thinking: {
    torsoAngle: 6,
    headY: -68,
    headTilt: 10,
    shoulderL: 18,
    elbowL: 22,
    shoulderR: -44,
    elbowR: -116,
    hipL: -10,
    kneeL: 8,
    hipR: 12,
    kneeR: 8,
    crouchY: 0,
    defaultMood: "anxious",
    stressMarks: true,
  },
  celebrating: {
    torsoAngle: -6,
    headY: -70,
    headTilt: -12,
    shoulderL: 152,
    elbowL: -18,
    shoulderR: -152,
    elbowR: 18,
    hipL: -16,
    kneeL: 12,
    hipR: 16,
    kneeR: -12,
    crouchY: -4,
    defaultMood: "triumph",
  },
  exhausted: {
    torsoAngle: 34,
    headY: -62,
    headTilt: 24,
    shoulderL: 16,
    elbowL: 14,
    shoulderR: -18,
    elbowR: -14,
    hipL: -18,
    kneeL: 34,
    hipR: 18,
    kneeR: -24,
    crouchY: 16,
    defaultMood: "sleepy",
    stressMarks: true,
  },
  pushing_domino: {
    torsoAngle: 28,
    headY: -66,
    headTilt: -6,
    shoulderL: -84,
    elbowL: 12,
    shoulderR: -72,
    elbowR: 18,
    hipL: -32,
    kneeL: 36,
    hipR: 28,
    kneeR: 14,
    crouchY: 6,
    defaultMood: "focused",
  },
  balancing: {
    torsoAngle: 2,
    headY: -68,
    headTilt: 0,
    shoulderL: 86,
    elbowL: -10,
    shoulderR: -86,
    elbowR: 10,
    hipL: -18,
    kneeL: 24,
    hipR: 18,
    kneeR: -24,
    crouchY: 8,
    defaultMood: "focused",
  },
  crowned_standing: {
    torsoAngle: -3,
    headY: -70,
    headTilt: -4,
    shoulderL: 22,
    elbowL: 16,
    shoulderR: -24,
    elbowR: -18,
    hipL: -10,
    kneeL: 8,
    hipR: 10,
    kneeR: -6,
    crouchY: 0,
    defaultMood: "awe",
  },
  enthroned: {
    torsoAngle: -4,
    headY: -68,
    headTilt: -2,
    shoulderL: 38,
    elbowL: 48,
    shoulderR: -38,
    elbowR: -48,
    hipL: -78,
    kneeL: 84,
    hipR: -70,
    kneeR: 78,
    crouchY: 16,
    defaultMood: "determined",
  },
  kneeling: {
    torsoAngle: 14,
    headY: -66,
    headTilt: 18,
    shoulderL: 48,
    elbowL: 42,
    shoulderR: -48,
    elbowR: -42,
    hipL: -58,
    kneeL: 112,
    hipR: 26,
    kneeR: 92,
    crouchY: 24,
    defaultMood: "sorrow",
  },
  reaching_up: {
    torsoAngle: -8,
    headY: -70,
    headTilt: -16,
    shoulderL: 142,
    elbowL: -14,
    shoulderR: -142,
    elbowR: 14,
    hipL: -12,
    kneeL: 12,
    hipR: 14,
    kneeR: 8,
    crouchY: 0,
    defaultMood: "awe",
  },
  pointing: {
    torsoAngle: 6,
    headY: -68,
    headTilt: 0,
    shoulderL: 18,
    elbowL: 22,
    shoulderR: -92,
    elbowR: -6,
    hipL: -14,
    kneeL: 10,
    hipR: 18,
    kneeR: 12,
    crouchY: 2,
    defaultMood: "determined",
  },
  chained_hunched: {
    torsoAngle: 28,
    headY: -62,
    headTilt: 24,
    shoulderL: -42,
    elbowL: -64,
    shoulderR: -32,
    elbowR: -70,
    hipL: -26,
    kneeL: 34,
    hipR: 20,
    kneeR: 26,
    crouchY: 12,
    defaultMood: "sorrow",
  },
  shielding: {
    torsoAngle: -10,
    headY: -68,
    headTilt: -4,
    shoulderL: 78,
    elbowL: -20,
    shoulderR: -96,
    elbowR: -32,
    hipL: -28,
    kneeL: 32,
    hipR: 26,
    kneeR: 16,
    crouchY: 8,
    defaultMood: "determined",
  },
  conversing: {
    torsoAngle: 4,
    headY: -68,
    headTilt: -4,
    shoulderL: 20,
    elbowL: 34,
    shoulderR: -62,
    elbowR: -44,
    hipL: -10,
    kneeL: 8,
    hipR: 12,
    kneeR: -6,
    crouchY: 0,
    defaultMood: "focused",
  },
  falling: {
    rootRotate: 52,
    torsoAngle: 18,
    headY: -66,
    headTilt: -22,
    shoulderL: 126,
    elbowL: 28,
    shoulderR: -116,
    elbowR: -24,
    hipL: -42,
    kneeL: 48,
    hipR: 28,
    kneeR: 40,
    crouchY: -8,
    defaultMood: "anxious",
  },
};

function renderStickProp(prop: JointSegmentPose["prop"]): string {
  switch (prop) {
    case "shovel":
      return `<g data-role="part" data-joint="prop" data-prop-kind="shovel" transform="translate(26, -10) rotate(22)">
        <line x1="0" y1="-28" x2="0" y2="54" stroke="#d4d4d8" stroke-width="5" stroke-linecap="round"/>
        <path d="M-12 52 L12 52 L8 72 Q0 78 -8 72 Z" fill="#a1a1aa" stroke="#09090b" stroke-width="2.5"/>
      </g>`;
    case "barbell":
      return `<g data-role="part" data-joint="prop" data-prop-kind="barbell" transform="translate(0, -78)">
        <line x1="-88" y1="0" x2="88" y2="0" stroke="#e4e4e7" stroke-width="6" stroke-linecap="round"/>
        <rect x="-86" y="-20" width="12" height="40" rx="3" fill="#a1a1aa" stroke="#09090b" stroke-width="2"/>
        <rect x="-71" y="-14" width="8" height="28" rx="2" fill="#d4d4d8" stroke="#09090b" stroke-width="2"/>
        <rect x="74" y="-20" width="12" height="40" rx="3" fill="#a1a1aa" stroke="#09090b" stroke-width="2"/>
        <rect x="63" y="-14" width="8" height="28" rx="2" fill="#d4d4d8" stroke="#09090b" stroke-width="2"/>
      </g>`;
    case "watering_can":
      return `<g data-role="part" data-joint="prop" data-prop-kind="watering_can" transform="translate(36, -6)">
        <rect x="-12" y="-10" width="22" height="20" rx="4" fill="#d4d4d8" stroke="#09090b" stroke-width="2.5"/>
        <path d="M10 -4 L26 -14 L26 -8 L10 4 Z" fill="#e4e4e7"/>
        <g data-joint="water_stream">
          <circle data-drop="0" cx="30" cy="-6" r="2.6" fill="#38bdf8"/>
          <circle data-drop="1" cx="34" cy="4" r="2.6" fill="#22d3ee"/>
          <circle data-drop="2" cx="38" cy="14" r="2.4" fill="#38bdf8"/>
        </g>
      </g>`;
    case "glass_water":
      return `<g data-role="part" data-joint="prop" data-prop-kind="glass_water" transform="translate(-39, -38)">
        <polygon points="-8,-14 8,-14 6,12 -6,12" fill="rgba(224,242,254,0.22)" stroke="#e4e4e7" stroke-width="2"/>
        <polygon points="-6,-2 6,-2 5,11 -5,11" fill="#38bdf8" opacity="0.88"/>
      </g>`;
    case "monitor":
      return `<g data-prop-kind="monitor" transform="translate(56, -18)">
        <rect x="-26" y="-44" width="52" height="34" rx="4" fill="#0f172a" stroke="#64748b" stroke-width="2.5"/>
        <rect x="-21" y="-39" width="42" height="24" rx="2" fill="#0284c7" opacity="0.68"/>
        <rect class="hf-screen-bar" x="-17" y="-33" width="26" height="4" rx="2" fill="#7dd3fc"/>
        <rect class="hf-screen-bar" x="-17" y="-25" width="34" height="4" rx="2" fill="#38bdf8"/>
        <rect x="-6" y="-10" width="12" height="10" fill="#475569"/>
        <rect x="-28" y="0" width="60" height="8" rx="2" fill="#27272a"/>
        <rect x="-24" y="-3" width="22" height="4" rx="1.5" fill="#71717a"/>
      </g>`;
    default:
      return "";
  }
}

export interface StickmanActorRenderOptions {
  x: number;
  y: number;
  pose: StickmanPose;
  endPose?: StickmanPose;
  mood?: StickmanMood;
  endMood?: StickmanMood;
  hasPivot?: boolean;
  intensity?: number;
  climbDeltaY?: number;
  sprintDeltaX?: number;
  opacity?: number;
  scale?: number;
  flipX?: boolean;
  bodyColor?: string;
  accentColor?: string;
  accessories?: StickmanOutfitAccessory[];
  lookDir?: -1 | 0 | 1;
  headbandColor?: string;
  hideProp?: boolean;
  propOverride?: JointSegmentPose["prop"] | "none";
  showShadow?: boolean;
  roleId?: string;
}

/**
 * Generates an original exterior-contoured Stickman v2 rig using two-pass silhouette
 * painting (no internal black lines across joints), complete expressive face rig, and
 * modular role accessories synchronized to the IK skeleton.
 */
export function renderStickmanActorV2Svg(opts: StickmanActorRenderOptions): string {
  const k = STICKMAN_POSES[opts.pose] ?? STICKMAN_POSES.standing_focus;
  const endPose = opts.endPose ?? opts.pose;
  const kEnd = STICKMAN_POSES[endPose] ?? k;
  const resolvedProp = opts.hideProp
    ? undefined
    : opts.propOverride === "none"
      ? undefined
      : (opts.propOverride ?? k.prop);
  const mood = opts.mood ?? k.defaultMood;
  const endMood = opts.endMood ?? kEnd.defaultMood;
  const scale = opts.scale ?? 1;
  const flip = opts.flipX ? -1 : 1;
  const rootRot = k.rootRotate ?? 0;
  const headTilt = k.headTilt ?? 0;
  const intensity = Number((opts.intensity ?? 1).toFixed(2));
  const opacityAttr = typeof opts.opacity === "number" ? ` opacity="${opts.opacity}"` : "";

  const accessories: StickmanOutfitAccessory[] = [...(opts.accessories ?? [])];
  if (opts.headbandColor && !accessories.includes("headband")) {
    accessories.push("headband");
  }
  const bodyColor = opts.bodyColor || "#f8fafc";
  const accentColor = opts.accentColor || opts.headbandColor || "#facc15";
  const lookDir: -1 | 0 | 1 = opts.lookDir ?? 0;
  const localLookDir: -1 | 0 | 1 =
    flip === -1 ? (lookDir === 0 ? 0 : ((-lookDir) as -1 | 1)) : lookDir;
  const propHtml = resolvedProp ? renderStickProp(resolvedProp) : "";

  const twoPassSvg = renderTwoPassStickmanBody({
    spec: {
      torsoAngle: k.torsoAngle,
      headY: k.headY,
      headTilt,
      shoulderL: k.shoulderL,
      elbowL: k.elbowL,
      shoulderR: k.shoulderR,
      elbowR: k.elbowR,
      hipL: k.hipL,
      kneeL: k.kneeL,
      hipR: k.hipR,
      kneeR: k.kneeR,
      crouchY: k.crouchY,
      backpack: k.backpack,
      stressMarks: k.stressMarks,
    },
    pose: opts.pose,
    mood,
    bodyColor,
    accentColor,
    accessories,
    lookDir: localLookDir,
    propHtml,
  });

  return `<g data-stick-actor="true" data-object-id="${esc(opts.roleId || "stickman")}" data-pose="${opts.pose}" data-end-pose="${endPose}" data-mood="${mood}" data-end-mood="${endMood}" data-has-pivot="${opts.hasPivot ? "1" : "0"}" data-intensity="${intensity}" data-tx="${opts.x}" data-ty="${opts.y}" data-scale="${scale}" data-flip="${flip}" data-climb-dy="${opts.climbDeltaY ?? 0}" data-sprint-dx="${opts.sprintDeltaX ?? 0}" transform="translate(${opts.x}, ${opts.y}) scale(${flip * scale}, ${scale}) rotate(${rootRot})"${opacityAttr}>
    ${opts.showShadow !== false && !k.rootRotate ? `<ellipse data-joint="shadow" cx="0" cy="64" rx="34" ry="7" fill="rgba(0,0,0,0.62)" />` : ""}
    ${twoPassSvg}
    <g data-joint="particles">
      <circle data-pt="0" cx="28" cy="48" r="3" fill="#a8a29e" opacity="0"/>
      <circle data-pt="1" cx="38" cy="44" r="2.5" fill="#d6d3d1" opacity="0"/>
      <circle data-pt="2" cx="22" cy="40" r="2.2" fill="#22d3ee" opacity="0"/>
    </g>
  </g>`;
}

export function renderStickmanCharacterSvg(opts: {
  x: number;
  y: number;
  pose: StickmanPose;
  endPose?: StickmanPose;
  mood?: StickmanMood;
  endMood?: StickmanMood;
  hasPivot?: boolean;
  intensity?: number;
  climbDeltaY?: number;
  sprintDeltaX?: number;
  opacity?: number;
  scale?: number;
  flipX?: boolean;
  headbandColor?: string;
  hideProp?: boolean;
  propOverride?: JointSegmentPose["prop"] | "none";
  showShadow?: boolean;
  roleId?: string;
}): string {
  return renderStickmanActorV2Svg(opts);
}

function renderLampFixture(x: number, y: number): string {
  return `<g transform="translate(${x}, ${y})">
    <line x1="0" y1="-90" x2="0" y2="0" stroke="rgba(255,255,255,0.22)" stroke-width="3"/>
    <path d="M-28 12 L-16 -2 L16 -2 L28 12 Z" fill="#27272a" stroke="#52525b" stroke-width="2"/>
    <ellipse cx="0" cy="13" rx="16" ry="6" fill="#fef3c7" filter="url(#stick-glow)"/>
  </g>`;
}

function renderDustMotes(cx: number, cy: number, spread = 130): string {
  const offsets = [
    [-0.55, 0.2, 2.2],
    [0.35, 0.42, 1.8],
    [-0.18, 0.65, 2.5],
    [0.62, 0.78, 1.9],
    [-0.4, 0.9, 2.0],
  ] as const;
  return `<g class="hf-dust-field" opacity="0.55">
    ${offsets
      .map(
        ([ox, oy, r], idx) =>
          `<circle class="hf-dust-mote" data-mote="${idx}" cx="${Math.round(cx + ox * spread)}" cy="${Math.round(cy + oy * 320)}" r="${r}" fill="#fde68a" opacity="0.35"/>`,
      )
      .join("")}
  </g>`;
}

function renderAlarmClock(x: number, y: number, ringing: boolean): string {
  return `<g ${ringing ? 'class="hf-alarm-rattle" ' : ""}transform="translate(${x}, ${y})">
    ${
      ringing
        ? `<g class="hf-ring-wave" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="2.8" stroke-linecap="round">
            <path d="M-38 -14 Q-48 0 -38 14"/>
            <path d="M-49 -24 Q-64 0 -49 24"/>
            <path d="M38 -14 Q48 0 38 14"/>
            <path d="M49 -24 Q64 0 49 24"/>
          </g>`
        : ""
    }
    <path d="M-18 -26 L-27 -33 A10 10 0 0 1 -11 -38 Z" fill="#b91c1c" stroke="#09090b" stroke-width="2"/>
    <path d="M18 -26 L27 -33 A10 10 0 0 0 11 -38 Z" fill="#b91c1c" stroke="#09090b" stroke-width="2"/>
    <line x1="-16" y1="24" x2="-22" y2="33" stroke="#d4d4d8" stroke-width="4" stroke-linecap="round"/>
    <line x1="16" y1="24" x2="22" y2="33" stroke="#d4d4d8" stroke-width="4" stroke-linecap="round"/>
    <circle cx="0" cy="0" r="28" fill="#b91c1c" stroke="#09090b" stroke-width="3"/>
    <circle cx="0" cy="0" r="21" fill="#fafafa" stroke="#27272a" stroke-width="1.5"/>
    <line x1="0" y1="0" x2="0" y2="-13" stroke="#18181b" stroke-width="2.6" stroke-linecap="round"/>
    <line x1="0" y1="0" x2="9" y2="4" stroke="#ef4444" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="0" cy="0" r="2.5" fill="#18181b"/>
  </g>`;
}

function renderRoomBackdrop(env: StickmanEnvironment, yBase: number, hasSunlight: boolean): string {
  if (env === "finance") {
    return `<g>
      <rect class="hf-bar-grow" x="615" y="${yBase - 140}" width="34" height="140" rx="4" fill="#18181b" stroke="#3f3f46" stroke-width="2.5"/>
      <rect class="hf-bar-grow" x="665" y="${yBase - 185}" width="34" height="185" rx="4" fill="#27272a" stroke="#52525b" stroke-width="2.5"/>
      <rect class="hf-bar-grow" x="715" y="${yBase - 235}" width="34" height="235" rx="4" fill="${hasSunlight ? "#0891b2" : "#3f3f46"}" opacity="0.72" stroke="#22d3ee" stroke-width="2"/>
      <circle cx="190" cy="${yBase - 42}" r="24" fill="${hasSunlight ? "#facc15" : "#52525b"}" stroke="#09090b" stroke-width="3"/>
      <text x="190" y="${yBase - 34}" text-anchor="middle" fill="#09090b" font-size="24" font-weight="900" font-family="Inter,sans-serif">$</text>
      <rect x="0" y="${yBase}" width="900" height="70" fill="#141418"/>
      <line x1="0" y1="${yBase}" x2="900" y2="${yBase}" stroke="#3f3f46" stroke-width="3"/>
    </g>`;
  }
  if (env === "social") {
    return `<g>
      <rect x="625" y="${yBase - 230}" width="115" height="200" rx="16" fill="#0f172a" stroke="#475569" stroke-width="4"/>
      <rect x="637" y="${yBase - 210}" width="91" height="156" rx="8" fill="${hasSunlight ? "#1e293b" : "#18181b"}"/>
      ${
        hasSunlight
          ? `<circle cx="682" cy="${yBase - 132}" r="24" fill="none" stroke="#22d3ee" stroke-width="4"/>
             <path d="M670 ${yBase - 132} L679 ${yBase - 122} L696 ${yBase - 142}" fill="none" stroke="#22d3ee" stroke-width="4" stroke-linecap="round"/>`
          : `<circle class="hf-alert-pulse" cx="718" cy="${yBase - 204}" r="14" fill="#ef4444"/>
             <rect x="648" y="${yBase - 180}" width="68" height="18" rx="4" fill="#ef4444" opacity="0.72"/>
             <rect x="648" y="${yBase - 150}" width="54" height="16" rx="4" fill="#52525b"/>`
      }
      <rect x="0" y="${yBase}" width="900" height="70" fill="#141418"/>
      <line x1="0" y1="${yBase}" x2="900" y2="${yBase}" stroke="#3f3f46" stroke-width="3"/>
    </g>`;
  }
  if (env === "gym") {
    const days = hasSunlight ? ["01", "07", "30", "100"] : ["01", "02", "03"];
    return `<g>
      <rect x="65" y="${yBase - 250}" width="180" height="250" fill="none" stroke="#3f3f46" stroke-width="7"/>
      <line x1="65" y1="${yBase - 120}" x2="245" y2="${yBase - 120}" stroke="#52525b" stroke-width="5"/>
      <rect x="640" y="${yBase - 230}" width="84" height="94" rx="8" fill="#fafafa" stroke="#27272a" stroke-width="3"/>
      <rect x="640" y="${yBase - 230}" width="84" height="26" rx="4" fill="${hasSunlight ? "#0891b2" : "#ef4444"}"/>
      <text x="682" y="${yBase - 211}" text-anchor="middle" fill="#ffffff" font-size="14" font-weight="800" font-family="Inter,sans-serif">DÍA</text>
      <g data-calendar-flip="true">
        ${days
          .map(
            (d, di) =>
              `<text class="hf-cal-day" data-cal-idx="${di}" x="682" y="${yBase - 156}" text-anchor="middle" fill="#18181b" font-size="36" font-weight="900" font-family="Inter,sans-serif" opacity="${di === 0 ? "1" : "0"}">${d}</text>`,
          )
          .join("")}
      </g>
      <rect x="0" y="${yBase}" width="900" height="70" fill="#141418"/>
      <line x1="0" y1="${yBase}" x2="900" y2="${yBase}" stroke="#3f3f46" stroke-width="3"/>
    </g>`;
  }
  if (env === "desk") {
    return `<g>
      <rect x="480" y="${yBase - 240}" width="130" height="145" rx="4" fill="#18181b" stroke="#3f3f46" stroke-width="4"/>
      <rect x="290" y="${yBase - 78}" width="320" height="14" rx="3" fill="#27272a" stroke="#52525b" stroke-width="2"/>
      <line x1="315" y1="${yBase - 64}" x2="315" y2="${yBase}" stroke="#3f3f46" stroke-width="8"/>
      <line x1="585" y1="${yBase - 64}" x2="585" y2="${yBase}" stroke="#3f3f46" stroke-width="8"/>
      <rect x="0" y="${yBase}" width="900" height="70" fill="#141418"/>
      <line x1="0" y1="${yBase}" x2="900" y2="${yBase}" stroke="#3f3f46" stroke-width="3"/>
    </g>`;
  }
  return `<g>
    ${
      hasSunlight
        ? `<g data-role="sunbeam" style="opacity:0.1">
            <polygon points="575,${yBase - 255} 705,${yBase - 255} 475,${yBase + 45} 180,${yBase + 45}" fill="url(#warm-cone)"/>
            <rect x="575" y="${yBase - 255}" width="130" height="150" fill="#fde68a" opacity="0.72" stroke="#52525b" stroke-width="4"/>
            <line x1="640" y1="${yBase - 255}" x2="640" y2="${yBase - 105}" stroke="#27272a" stroke-width="4"/>
            <line x1="575" y1="${yBase - 180}" x2="705" y2="${yBase - 180}" stroke="#27272a" stroke-width="4"/>
          </g>`
        : `<g>
            <rect x="650" y="${yBase - 260}" width="150" height="155" fill="#1f1f24" stroke="#3f3f46" stroke-width="4"/>
            <line x1="675" y1="${yBase - 260}" x2="675" y2="${yBase - 105}" stroke="#2e2e36" stroke-width="3"/>
            <line x1="725" y1="${yBase - 260}" x2="725" y2="${yBase - 105}" stroke="#52524a" stroke-width="3"/>
            <line x1="775" y1="${yBase - 260}" x2="775" y2="${yBase - 105}" stroke="#2e2e36" stroke-width="3"/>
          </g>`
    }
    <rect x="125" y="${yBase - 76}" width="128" height="76" rx="4" fill="#1c1c21" stroke="#3f3f46" stroke-width="2.5"/>
    <circle cx="189" cy="${yBase - 44}" r="4.5" fill="#52525b"/>
    <rect x="295" y="${yBase - 68}" width="575" height="22" rx="4" fill="#27272a" stroke="#52525b" stroke-width="2"/>
    <rect x="308" y="${yBase - 46}" width="14" height="46" fill="#1f1f24"/>
    <rect x="836" y="${yBase - 46}" width="14" height="46" fill="#1f1f24"/>
    <rect x="305" y="${yBase - 96}" width="92" height="28" rx="10" fill="#52525b" stroke="#18181b" stroke-width="2"/>
    <path d="M405 ${yBase - 68} L405 ${yBase - 106} Q495 ${yBase - 122} 610 ${yBase - 102} Q735 ${yBase - 125} 865 ${yBase - 98} L865 ${yBase - 68} Z" fill="#2e2e34" stroke="#18181b" stroke-width="2.5"/>
    <rect x="0" y="${yBase}" width="900" height="70" fill="#111115"/>
    <line x1="0" y1="${yBase}" x2="900" y2="${yBase}" stroke="#3f3f46" stroke-width="2.5"/>
  </g>`;
}

function renderSpeechBubble(x: number, y: number, text: string): string {
  const safe = esc(text.slice(0, 32).toUpperCase());
  const boxW = Math.max(120, Math.min(340, safe.length * 16 + 44));
  const half = boxW / 2;
  return `<g class="hf-stick-bubble" transform="translate(${x}, ${y})">
    <rect x="${-half}" y="-28" width="${boxW}" height="52" rx="10" fill="#09090b" stroke="#ffffff" stroke-width="2.5"/>
    <polygon points="-14,24 6,24 -18,40" fill="#09090b" stroke="#ffffff" stroke-width="2.5"/>
    <line x1="-13" y1="24" x2="5" y2="24" stroke="#09090b" stroke-width="4"/>
    <text x="0" y="6" text-anchor="middle" fill="#ffffff" font-family="Inter,sans-serif" font-size="22" font-weight="800" letter-spacing="2.2">${safe}</text>
  </g>`;
}

function wordSafeTruncate(raw: string, maxLen: number): string {
  const clean = raw.trim().replace(/\s+/g, " ");
  if (clean.length <= maxLen) return clean;
  const words = clean.split(" ");
  let out = "";
  for (const w of words) {
    const cand = out ? `${out} ${w}` : w;
    if (cand.length > maxLen) break;
    out = cand;
  }
  if (out.length >= 2) return out;
  return clean.slice(0, maxLen).trim();
}

function resolveCleanStickmanHeader(rawKicker: string, rawHeadline: string): {
  kickerHtml: string;
  headlineText: string;
} {
  const kTrim = rawKicker.trim();
  const hTrim = rawHeadline.trim();
  const kNorm = kTrim.toUpperCase().replace(/[^A-Z0-9ÁÉÍÓÚÜÑ]+/gi, "");
  const hNorm = hTrim.toUpperCase().replace(/[^A-Z0-9ÁÉÍÓÚÜÑ]+/gi, "");
  if (!hTrim && kTrim) {
    return { kickerHtml: "", headlineText: kTrim };
  }
  if (!kTrim || (kNorm && hNorm && (hNorm.includes(kNorm) || kNorm.includes(hNorm)))) {
    return { kickerHtml: "", headlineText: hTrim || kTrim };
  }
  return {
    kickerHtml: `<div class="hf-kicker hf-stick-kicker" data-hf-in>${kTrim}</div>`,
    headlineText: hTrim,
  };
}

function splitVersusLabels(spec: HyperframesSceneSpec): { left: string; right: string } {
  if (spec.leftLabel && spec.rightLabel) {
    return { left: spec.leftLabel, right: spec.rightLabel };
  }
  const vsMatch = spec.headline.match(/^(.{2,36}?)\s+(?:vs\.?|contra|o)\s+(.{2,36})$/i);
  if (vsMatch) {
    return { left: vsMatch[1]!.trim(), right: vsMatch[2]!.trim() };
  }
  return { left: "ANTES", right: "DESPUÉS" };
}

/**
 * Renders the 9 viral "Stickman Mentality" compositions with full articulated joints,
 * camera rigs, dynamic room FX, and speech-driven pose morphing.
 */
/**
 * Builds the adaptive Stickman v2 SVG stage combining mood palette gradients, semantic
 * AI environment/prop artwork, persistent story cast actors, and clean comparison badges.
 */
export function renderAdaptiveStickmanStageHtml(opts: {
  spec: HyperframesSceneSpec;
  stageDims: { width: number; height: number; viewBox: string; groundY: number };
  castById: Map<string, StickmanCastMember>;
  kicker?: string;
  headline?: string;
  customBgSvg?: string;
  customPropSvg?: string;
}): string {
  const { spec, stageDims, castById } = opts;
  const w = stageDims.width;
  const h = stageDims.height;
  const groundY = stageDims.groundY;
  const paletteMood: StickmanPaletteMood = spec.paletteMood ?? "dark_conflict";

  const PALETTE_TOKENS: Record<
    StickmanPaletteMood,
    { skyTop: string; skyBot: string; glowColor: string; groundFill: string; rimStroke: string }
  > = {
    dark_conflict: {
      skyTop: "#06080f",
      skyBot: "#121726",
      glowColor: "#38bdf8",
      groundFill: "#0f1118",
      rimStroke: "#334155",
    },
    gold_glory: {
      skyTop: "#0c1426",
      skyBot: "#2a1f10",
      glowColor: "#fbbf24",
      groundFill: "#171412",
      rimStroke: "#78571a",
    },
    cold_mystery: {
      skyTop: "#030b16",
      skyBot: "#0c2738",
      glowColor: "#22d3ee",
      groundFill: "#08141c",
      rimStroke: "#155e75",
    },
    warm_dawn: {
      skyTop: "#14111d",
      skyBot: "#36201a",
      glowColor: "#fb923c",
      groundFill: "#171112",
      rimStroke: "#7c2d12",
    },
    urban_neutral: {
      skyTop: "#0d1016",
      skyBot: "#1e2430",
      glowColor: "#94a3b8",
      groundFill: "#14171f",
      rimStroke: "#475569",
    },
  };
  const pal = PALETTE_TOKENS[paletteMood] ?? PALETTE_TOKENS.dark_conflict;
  const sceneIdSlug = esc(spec.sceneId.replace(/[^a-zA-Z0-9_-]/g, "_"));

  const sharedV2Defs = `<defs>
    <filter id="stick-glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="4.5" result="blur"/>
      <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <linearGradient id="stick-limb-grad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="58%" stop-color="#e4e4e7"/>
      <stop offset="100%" stop-color="#a1a1aa"/>
    </linearGradient>
    <radialGradient id="stick-head-grad" cx="35%" cy="32%" r="68%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="65%" stop-color="#e4e4e7"/>
      <stop offset="100%" stop-color="#9ca3af"/>
    </radialGradient>
    <linearGradient id="hf-stage-ground-${sceneIdSlug}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${pal.groundFill}"/>
      <stop offset="72%" stop-color="#05070d"/>
      <stop offset="100%" stop-color="#030407"/>
    </linearGradient>
    <radialGradient id="hf-stage-beam-${sceneIdSlug}" cx="50%" cy="32%" r="65%">
      <stop offset="0%" stop-color="${pal.glowColor}" stop-opacity="0.26"/>
      <stop offset="58%" stop-color="${pal.glowColor}" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="${pal.glowColor}" stop-opacity="0"/>
    </radialGradient>
  </defs>`;

  const rawBg = opts.customBgSvg ?? spec.stageBgSvg;
  const sanitizedBg = rawBg
    ? sanitizeVectorSvg(rawBg, {
        defaultViewBox: stageDims.viewBox,
        preserveAspectRatio: "xMidYMid slice",
        idPrefix: `${sceneIdSlug}-bg`,
        stripUiTextNoise: true,
        stripLayerBackdrop: true,
      })
    : null;
  const rawProp = opts.customPropSvg ?? spec.stagePropSvg;
  const sanitizedProp = rawProp
    ? sanitizeVectorSvg(rawProp, {
        defaultViewBox: stageDims.viewBox,
        preserveAspectRatio: "xMidYMid meet",
        idPrefix: `${sceneIdSlug}-prop`,
        stripUiTextNoise: true,
        stripLayerBackdrop: true,
      })
    : null;

  const wrapNestedSvg = (svgMarkup: string | null): string => {
    if (!svgMarkup) return "";
    return svgMarkup.replace(
      /<svg\b([^>]*)>/i,
      (_match, attrs: string) =>
        `<svg${attrs.replace(/\s+(?:width|height|x|y)="[^"]*"/gi, "")} x="0" y="0" width="${w}" height="${h}">`,
    );
  };

  const crowdCount = Math.max(0, Math.min(16, spec.crowdCount ?? 0));
  const crowdMarkup = Array.from({ length: crowdCount })
    .map((_, ci) => {
      const spread = (ci + 1) / (crowdCount + 1);
      const cx = Math.round(w * 0.1 + spread * w * 0.8);
      const cScale = Number((0.72 + (ci % 3) * 0.06).toFixed(2));
      const cy = Math.round(groundY - 58 * cScale);
      return renderStickmanActorV2Svg({
        x: cx,
        y: cy,
        pose: ci % 2 === 0 ? "watching" : "standing_focus",
        bodyColor: spec.crowdTint || "#64748b",
        accentColor: pal.glowColor,
        opacity: 0.42,
        scale: cScale,
        flipX: cx > w * 0.5,
        showShadow: false,
        roleId: `crowd-${ci}`,
      });
    })
    .join("");

  const hasPivot = Boolean(spec.pivotPhrase || spec.endLeftPose || spec.endRightPose);
  const framing: StickmanCameraFraming = spec.cameraFraming ?? "medium";
  const intensity = spec.actionIntensity ?? 1;

  const resolvedPlacements =
    spec.actors && spec.actors.length > 0
      ? spec.actors
      : [
          {
            castId: undefined,
            x: spec.rightPose ? Math.round(w * 0.34) : Math.round(w * 0.5),
            y: Math.round(groundY - 96),
            scale: 1,
            flipX: false,
            startPose: spec.leftPose ?? "standing_focus",
            endPose: spec.endLeftPose,
            startMood: spec.leftMood,
            endMood: spec.rightMood,
          },
          ...(spec.rightPose
            ? [
                {
                  castId: undefined,
                  x: Math.round(w * 0.66),
                  y: Math.round(groundY - 96),
                  scale: 1,
                  flipX: true,
                  startPose: spec.rightPose,
                  endPose: spec.endRightPose,
                  startMood: spec.rightMood ?? spec.leftMood,
                  endMood: spec.rightMood,
                },
              ]
            : []),
        ];

  const baseStageScale = w > 1200 ? 1.5 : w === h ? 1.62 : 1.82;
  const actorsHtml = resolvedPlacements
    .map((act, idx) => {
      const cast = act.castId ? castById.get(act.castId) : undefined;
      const mult = act.scale ?? cast?.scale ?? 1;
      const scale = Number(Math.max(0.85, Math.min(2.75, baseStageScale * mult)).toFixed(2));
      const ax = Math.max(70, Math.min(w - 70, Math.round(act.x)));
      const pose = act.startPose ?? "standing_focus";
      const isAerial = pose === "climbing" || pose === "falling";
      const ay = isAerial
        ? Math.max(150, Math.min(h - 70, Math.round(act.y)))
        : Math.round(groundY - 64 * scale);
      return renderStickmanActorV2Svg({
        x: ax,
        y: ay,
        pose,
        endPose: act.endPose ?? act.startPose,
        mood: act.startMood ?? cast?.defaultMood,
        endMood: act.endMood ?? act.startMood ?? cast?.defaultMood,
        hasPivot: hasPivot || Boolean(act.endPose || act.pivotPhrase),
        intensity: act.actionIntensity ?? intensity,
        scale,
        flipX: act.flipX,
        bodyColor: cast?.bodyColor ?? "#f8fafc",
        accentColor: cast?.accentColor ?? spec.accentColor ?? pal.glowColor,
        accessories: cast?.accessories ?? [],
        lookDir: act.lookDir ?? (act.flipX ? -1 : 1),
        hideProp: true,
        roleId: cast?.castId || `actor-${idx}`,
      });
    })
    .join("");

  const showConceptualHeader =
    !spec.omitLabels &&
    Boolean(
      (spec.leftLabel && spec.rightLabel) ||
        spec.conceptTag ||
        spec.metrics.length > 0,
    );
  const topLabelMarkup = showConceptualHeader
    ? `<div class="hf-stick-header-clean" data-hf-in>
        ${spec.conceptTag ? `<div class="hf-kicker hf-stick-kicker">${esc(spec.conceptTag)}</div>` : ""}
        ${
          spec.leftLabel && spec.rightLabel
            ? `<div class="hf-stick-compare-bar"><span>${esc(spec.leftLabel)}</span><span class="hf-stick-vs">vs</span><span>${esc(spec.rightLabel)}</span></div>`
            : ""
        }
        ${
          spec.metrics.length > 0
            ? `<div class="hf-stick-stat-chip">${esc(spec.metrics[0]!.value)} · ${esc(spec.metrics[0]!.label)}</div>`
            : ""
        }
      </div>`
    : "";

  return `
    <div class="hf-stick-stage hf-stick-adaptive">
      ${topLabelMarkup}
      <div class="hf-stick-canvas hf-stick-canvas-adaptive" style="aspect-ratio:${w} / ${h};" data-hf-hero>
        <svg viewBox="${stageDims.viewBox}" overflow="visible" aria-hidden="true">
          ${sharedV2Defs}
          <g data-hf-camera="true" data-camera-framing="${esc(framing)}" data-pivot-x="${Math.round(w / 2)}" data-pivot-y="${Math.round(groundY - 140)}">
            <rect x="-600" y="-400" width="${w + 1200}" height="${groundY + 400}" fill="url(#hf-stage-beam-${sceneIdSlug})"/>
            ${renderDustMotes(Math.round(w / 2), Math.round(h * 0.12), Math.round(w * 0.25))}
            ${wrapNestedSvg(sanitizedBg)}
            <rect x="-600" y="${groundY}" width="${w + 1200}" height="${h + 900}" fill="url(#hf-stage-ground-${sceneIdSlug})"/>
            <line x1="-600" y1="${groundY}" x2="${w + 600}" y2="${groundY}" stroke="${pal.rimStroke}" stroke-width="3" opacity="0.72"/>
            ${wrapNestedSvg(sanitizedProp)}
            ${crowdMarkup}
            <g filter="url(#stick-glow)">
              ${actorsHtml}
            </g>
          </g>
        </svg>
      </div>
    </div>`;
}

export function renderStickmanCompositionHtml(
  spec: HyperframesSceneSpec,
  kicker: string,
  headline: string,
): string {
  const anchor = spec.anchorWord ? esc(spec.anchorWord.trim()) : "";
  const framing: StickmanCameraFraming = spec.cameraFraming ?? "medium";
  const intensity = spec.actionIntensity ?? 1;
  const hasPivot = Boolean(spec.pivotPhrase || spec.endLeftPose || spec.endRightPose);
  const { kickerHtml, headlineText } = resolveCleanStickmanHeader(kicker, headline);

  const sharedDefs = `<defs>
    <filter id="stick-glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="4.5" result="blur"/>
      <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <linearGradient id="stick-limb-grad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="58%" stop-color="#e4e4e7"/>
      <stop offset="100%" stop-color="#a1a1aa"/>
    </linearGradient>
    <radialGradient id="stick-head-grad" cx="35%" cy="32%" r="68%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="65%" stop-color="#e4e4e7"/>
      <stop offset="100%" stop-color="#9ca3af"/>
    </radialGradient>
    <linearGradient id="warm-cone" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fde68a" stop-opacity="0.34"/>
      <stop offset="65%" stop-color="#fde68a" stop-opacity="0.09"/>
      <stop offset="100%" stop-color="#fde68a" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="cyan-cone" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.36"/>
      <stop offset="65%" stop-color="#0ea5e9" stop-opacity="0.1"/>
      <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="cyan-roots" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0.28"/>
    </linearGradient>
  </defs>`;

  switch (spec.blockType) {
    case "stacked_split": {
      const labels = splitVersusLabels(spec);
      const env: StickmanEnvironment = spec.environment ?? "desk";
      const metricLbl = esc((spec.metricLabel || "IMPACTO").toUpperCase());
      const calloutLbl = spec.calloutTag ? esc(spec.calloutTag.toUpperCase()) : "";
      const steps = spec.counterSteps ?? [];
      const topPose: StickmanPose =
        spec.leftPose ?? (env === "bedroom" ? "lying_bed" : "sitting_anxious");
      const bottomAfterPose: StickmanPose =
        spec.rightPose ??
        (env === "bedroom" ? "drinking_water" : env === "gym" ? "lifting" : "standing_focus");

      return `
        <div class="hf-stick-stage hf-stick-stacked">
          <div class="hf-stick-canvas hf-stick-canvas-tall" data-hf-hero>
            <svg viewBox="0 0 900 1180" aria-hidden="true">
              ${sharedDefs}
              <g data-hf-camera="true" data-camera-framing="${esc(framing)}" data-pivot-x="450" data-pivot-y="540">
                <text x="450" y="54" text-anchor="middle" fill="#f4f4f5" font-family="Inter,sans-serif" font-size="25" font-weight="700" letter-spacing="8">${esc(labels.left.toUpperCase())}</text>
                ${renderRoomBackdrop(env, 420, false)}
                ${renderDustMotes(450, 90, 220)}
                ${env === "bedroom" ? renderAlarmClock(190, 314, true) : ""}
                ${
                  calloutLbl || steps.length > 0
                    ? `<g>
                        <line x1="190" y1="226" x2="190" y2="274" stroke="rgba(255,255,255,0.72)" stroke-width="2.5"/>
                        ${calloutLbl ? `<text x="190" y="182" text-anchor="middle" fill="#ffffff" font-family="Inter,sans-serif" font-size="22" font-weight="800" letter-spacing="3">${calloutLbl}</text>` : ""}
                        ${
                          steps.length > 0
                            ? `<g data-counter-steps="true">
                                ${steps
                                  .map(
                                    (s, idx) =>
                                      `<text class="hf-tick-step" data-step-idx="${idx}" x="190" y="218" text-anchor="middle" fill="${idx >= steps.length - 2 ? "#ef4444" : "#ffffff"}" font-family="Inter,sans-serif" font-size="34" font-weight="900">${esc(s)}</text>`,
                                  )
                                  .join("")}
                              </g>`
                            : ""
                        }
                      </g>`
                    : ""
                }
                <g filter="url(#stick-glow)">
                  ${renderStickmanCharacterSvg({
                    x: env === "bedroom" ? 415 : 430,
                    y: env === "bedroom" ? 318 : 345,
                    pose: topPose,
                    endPose: spec.endLeftPose ?? (topPose === "sitting_anxious" ? "exhausted" : topPose),
                    mood: spec.leftMood ?? "anxious",
                    hasPivot,
                    intensity,
                    scale: env === "bedroom" ? 1.48 : 1.38,
                    roleId: "stick-top",
                  })}
                </g>
                ${spec.topBubble ? renderSpeechBubble(470, 214, spec.topBubble) : ""}

                <g transform="translate(0, 492)">
                  <text x="58" y="22" fill="#e4e4e7" font-family="Inter,sans-serif" font-size="22" font-weight="700" letter-spacing="3">${metricLbl}</text>
                  <line x1="58" y1="34" x2="845" y2="34" stroke="rgba(255,255,255,0.22)" stroke-width="2"/>
                  <path class="hf-wave-draw" pathLength="1000" d="M168 34 L180 18 L205 24 L265 24 L276 12 L345 19 L410 19 L422 6 L510 14 L575 14 L588 -4 L675 6 L740 6 L755 -14 L820 -2" fill="none" stroke="#ef4444" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
                  <text x="58" y="76" fill="#e4e4e7" font-family="Inter,sans-serif" font-size="22" font-weight="700" letter-spacing="3">${metricLbl}</text>
                  <line x1="58" y1="88" x2="845" y2="88" stroke="rgba(255,255,255,0.22)" stroke-width="2"/>
                  <path class="hf-wave-draw" pathLength="1000" d="M168 88 L178 60 L198 82 L245 86 L820 86" fill="none" stroke="#22d3ee" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
                </g>

                <text x="450" y="650" text-anchor="middle" fill="#f4f4f5" font-family="Inter,sans-serif" font-size="25" font-weight="700" letter-spacing="8">${esc(labels.right.toUpperCase())}</text>
                ${renderRoomBackdrop(env, 1080, true)}
                ${env === "bedroom" ? renderAlarmClock(190, 974, false) : ""}
                <g data-stage="before" filter="url(#stick-glow)">
                  ${renderStickmanCharacterSvg({
                    x: env === "bedroom" ? 390 : 415,
                    y: env === "bedroom" ? 975 : 1005,
                    pose: env === "bedroom" ? "reaching_alarm" : bottomAfterPose,
                    endPose: spec.endRightPose ?? bottomAfterPose,
                    mood: spec.rightMood ?? "focused",
                    hasPivot: true,
                    intensity,
                    scale: env === "bedroom" ? 1.48 : 1.42,
                    roleId: "stick-bottom-before",
                  })}
                </g>
                <g data-stage="after" style="opacity:0" filter="url(#stick-glow)">
                  ${renderStickmanCharacterSvg({
                    x: 455,
                    y: 970,
                    pose: spec.endRightPose ?? bottomAfterPose,
                    mood: spec.rightMood ?? "triumph",
                    intensity,
                    scale: 1.56,
                    roleId: "stick-bottom-after",
                  })}
                </g>
                ${spec.bottomBubble ? renderSpeechBubble(565, 815, spec.bottomBubble) : ""}
              </g>
            </svg>
          </div>
        </div>`;
    }

    case "versus_split": {
      const labels = splitVersusLabels(spec);
      const leftPose: StickmanPose = spec.leftPose ?? "digging";
      const rightPose: StickmanPose = spec.rightPose ?? "digging";
      const endLeft: StickmanPose = spec.endLeftPose ?? (leftPose === "digging" ? "exhausted" : leftPose);
      const endRight: StickmanPose = spec.endRightPose ?? rightPose;
      return `
        <div class="hf-stick-stage">
          <div class="hf-stick-top-pair" data-hf-in>
            <div class="hf-stick-side-label">
              <div class="hf-kicker hf-stick-kicker">${esc(labels.left)}</div>
            </div>
            <div class="hf-stick-side-label">
              <div class="hf-kicker hf-stick-kicker">${esc(labels.right)}</div>
            </div>
          </div>
          <div class="hf-stick-canvas" data-hf-hero>
            <svg viewBox="0 0 900 900" aria-hidden="true">
              ${sharedDefs}
              <g data-hf-camera="true" data-camera-framing="${esc(framing)}" data-pivot-x="450" data-pivot-y="480">
                <polygon points="225,52 45,690 405,690" fill="url(#warm-cone)"/>
                <polygon points="675,52 495,690 855,690" fill="url(#warm-cone)"/>
                ${renderDustMotes(225, 140, 110)}
                ${renderDustMotes(675, 140, 110)}
                ${renderLampFixture(225, 42)}
                ${renderLampFixture(675, 42)}
                <line x1="450" y1="80" x2="450" y2="690" stroke="rgba(255,255,255,0.12)" stroke-width="2" stroke-dasharray="6 8"/>
                <path d="M0 645 L155 645 L175 685 L270 685 L290 645 L585 645 L605 745 L735 745 L755 645 L900 645 L900 900 L0 900 Z" fill="#29211b" stroke="#57473a" stroke-width="3"/>
                <g filter="url(#stick-glow)">
                  ${renderStickmanCharacterSvg({
                    x: 235,
                    y: 550,
                    pose: leftPose,
                    endPose: endLeft,
                    mood: spec.leftMood ?? "strain",
                    endMood: endLeft === "exhausted" ? "sleepy" : spec.leftMood,
                    hasPivot: true,
                    intensity: intensity * 0.85,
                    scale: 1.55,
                    headbandColor: "#ef4444",
                    roleId: "stick-left",
                  })}
                  ${renderStickmanCharacterSvg({
                    x: 675,
                    y: 550,
                    pose: rightPose,
                    endPose: endRight,
                    mood: spec.rightMood ?? "focused",
                    endMood: "triumph",
                    hasPivot: true,
                    intensity: intensity * 1.15,
                    scale: 1.62,
                    flipX: true,
                    roleId: "stick-right",
                  })}
                </g>
                ${spec.topBubble ? renderSpeechBubble(235, 360, spec.topBubble) : ""}
                ${spec.bottomBubble ? renderSpeechBubble(675, 360, spec.bottomBubble) : ""}
              </g>
            </svg>
            ${anchor ? `<div class="hf-stick-anchor">${anchor}</div>` : ""}
          </div>
        </div>`;
    }

    case "iceberg_roots":
      return `
        <div class="hf-stick-stage">
          ${kickerHtml}
          <h1 class="hf-h1 hf-stick-headline" data-hf-in>${headlineText}</h1>
          <div class="hf-stick-canvas" data-hf-hero>
            <svg viewBox="0 0 900 900" aria-hidden="true">
              ${sharedDefs}
              <g data-hf-camera="true" data-camera-framing="${esc(framing)}" data-pivot-x="450" data-pivot-y="490">
                <polygon points="450,52 150,530 750,530" fill="url(#warm-cone)"/>
                ${renderDustMotes(450, 120, 140)}
                ${renderLampFixture(450, 42)}
                <rect x="0" y="530" width="900" height="370" fill="#241c17"/>
                <line x1="0" y1="530" x2="900" y2="530" stroke="#786657" stroke-width="4"/>
                <g transform="translate(460, 530)">
                  <g data-role="part" data-joint="bamboo">
                    <line x1="-25" y1="0" x2="-25" y2="-350" stroke="#4d7c0f" stroke-width="11" stroke-linecap="round"/>
                    <line x1="2" y1="0" x2="5" y2="-305" stroke="#65a30d" stroke-width="9" stroke-linecap="round"/>
                    <line x1="26" y1="0" x2="32" y2="-235" stroke="#84cc16" stroke-width="7" stroke-linecap="round"/>
                  </g>
                </g>
                <g transform="translate(450, 532)">
                  <g data-role="part" data-joint="roots" filter="url(#stick-glow)">
                    <path class="hf-wave-draw" pathLength="1000" d="M0 0 C-5 78 -40 128 -95 198 M0 0 C15 88 60 148 120 228 M0 0 C0 108 -2 198 -4 313 M-32 103 C-68 138 -120 163 -158 193 M28 108 C70 153 118 178 168 208 M-2 173 C-30 223 -65 268 -85 316 M2 183 C32 233 62 280 86 323" fill="none" stroke="url(#cyan-roots)" stroke-width="5.5" stroke-linecap="round"/>
                  </g>
                </g>
                <g filter="url(#stick-glow)">
                  ${renderStickmanCharacterSvg({
                    x: 300,
                    y: 455,
                    pose: "standing_focus",
                    propOverride: "watering_can",
                    endPose: spec.endLeftPose ?? "standing_focus",
                    mood: spec.leftMood ?? "focused",
                    hasPivot,
                    intensity,
                    scale: 1.18,
                    roleId: "stick-water",
                  })}
                </g>
              </g>
            </svg>
          </div>
        </div>`;

    case "cliff_climb": {
      const steps =
        spec.bullets.length > 0
          ? spec.bullets.slice(0, 4).map((s) => wordSafeTruncate(s, 11))
          : ["INICIO", "PRUEBA", "ESFUERZO", "CIMA"];
      return `
        <div class="hf-stick-stage">
          ${kickerHtml}
          <h2 class="hf-h2 hf-stick-headline" data-hf-in>${headlineText}</h2>
          <div class="hf-stick-canvas" data-hf-hero>
            <svg viewBox="0 0 900 900" aria-hidden="true">
              ${sharedDefs}
              <g data-hf-camera="true" data-camera-framing="${esc(framing === "medium" ? "tracking" : framing)}" data-pivot-x="500" data-pivot-y="430">
                <polygon points="555,140 900,140 900,860 515,860" fill="#18181b" stroke="#3f3f46" stroke-width="3"/>
                <path d="M0 780 L515 780 L515 860 L0 860 Z" fill="#111115"/>
                <line x1="650" y1="140" x2="650" y2="55" stroke="#e4e4e7" stroke-width="4"/>
                <polygon points="650,58 725,78 650,100" fill="#ef4444"/>
                ${steps
                  .map((st, idx) => {
                    const yPos = 665 - idx * 145;
                    return `<text x="560" y="${yPos}" fill="#a1a1aa" font-family="Inter,sans-serif" font-size="18" font-weight="700" letter-spacing="1.5">${esc(st.toUpperCase())}</text>`;
                  })
                  .join("")}
                <g filter="url(#stick-glow)">
                  ${renderStickmanCharacterSvg({ x: 115, y: 715, pose: "watching", scale: 0.92, hideProp: true, roleId: "crowd-1" })}
                  ${renderStickmanCharacterSvg({ x: 200, y: 715, pose: "watching", scale: 0.92, hideProp: true, roleId: "crowd-2" })}
                  ${renderStickmanCharacterSvg({ x: 285, y: 715, pose: "watching", scale: 0.92, hideProp: true, roleId: "crowd-3" })}
                  ${renderStickmanCharacterSvg({
                    x: 472,
                    y: 520,
                    climbDeltaY: -225,
                    pose: "climbing",
                    endPose: spec.endLeftPose ?? "climbing",
                    mood: spec.leftMood ?? "focused",
                    hasPivot,
                    intensity,
                    scale: 1.42,
                    roleId: "stick-climber",
                  })}
                </g>
              </g>
            </svg>
            ${anchor ? `<div class="hf-stick-anchor">${anchor}</div>` : ""}
          </div>
        </div>`;
    }

    case "domino_chain": {
      const labels =
        spec.bullets.length > 0
          ? spec.bullets.slice(0, 5).map((b) => wordSafeTruncate(b, 10))
          : ["01", "02", "03", "04", "05"];
      const dominoHeights = [72, 108, 152, 205, 268];
      const dominoX = [355, 460, 570, 685, 800];
      return `
        <div class="hf-stick-stage">
          ${kickerHtml}
          <h1 class="hf-h1 hf-stick-headline" data-hf-in>${headlineText}</h1>
          <div class="hf-stick-canvas" data-hf-hero>
            <svg viewBox="0 0 900 900" aria-hidden="true">
              ${sharedDefs}
              <g data-hf-camera="true" data-camera-framing="${esc(framing)}" data-pivot-x="460" data-pivot-y="540">
                <polygon points="190,52 15,700 410,700" fill="url(#warm-cone)"/>
                ${renderDustMotes(210, 150, 130)}
                ${renderLampFixture(190, 42)}
                <rect x="0" y="680" width="900" height="220" fill="#141418"/>
                <line x1="0" y1="680" x2="900" y2="680" stroke="#3f3f46" stroke-width="3"/>
                ${dominoHeights
                  .map((h, di) => {
                    const x = dominoX[di]!;
                    const y = 680;
                    const w = 24 + di * 5;
                    const isLast = di === dominoHeights.length - 1;
                    const strokeCol = isLast ? "#22d3ee" : "#52525b";
                    const fillCol = isLast ? "#083344" : "#1e293b";
                    const lbl = labels[di] ? esc(labels[di]!.toUpperCase()) : "";
                    return `<g class="hf-domino-piece" data-domino-idx="${di}" data-tx="${x}" data-ty="${y}" transform="translate(${x}, ${y})">
                      <rect x="${-w / 2}" y="${-h}" width="${w}" height="${h}" rx="4" fill="${fillCol}" stroke="${strokeCol}" stroke-width="3"/>
                      <circle cx="0" cy="${-h * 0.72}" r="${3 + di * 0.6}" fill="${isLast ? "#22d3ee" : "#e4e4e7"}"/>
                      ${lbl ? `<text x="0" y="${-h - 14}" text-anchor="middle" fill="#a1a1aa" font-family="Inter,sans-serif" font-size="16" font-weight="800">${lbl}</text>` : ""}
                    </g>`;
                  })
                  .join("")}
                <g filter="url(#stick-glow)">
                  ${renderStickmanCharacterSvg({
                    x: 180,
                    y: 590,
                    pose: spec.leftPose ?? "pushing_domino",
                    endPose: spec.endLeftPose ?? "celebrating",
                    mood: spec.leftMood ?? "focused",
                    endMood: "triumph",
                    hasPivot: true,
                    intensity,
                    scale: 1.42,
                    roleId: "stick-domino-hero",
                  })}
                </g>
              </g>
            </svg>
          </div>
        </div>`;
    }

    case "crowd_breakout": {
      const hasExplicitPair =
        Boolean(spec.leftLabel && spec.rightLabel && spec.leftLabel.trim() !== spec.rightLabel.trim());
      const headerHtml = hasExplicitPair
        ? `<div class="hf-stick-top-pair" data-hf-in>
            <div class="hf-stick-side-label">
              <div class="hf-kicker hf-stick-kicker">${esc(spec.leftLabel!)}</div>
            </div>
            <div class="hf-stick-side-label">
              <div class="hf-kicker hf-stick-kicker">${esc(spec.rightLabel!)}</div>
            </div>
          </div>`
        : `${kickerHtml}<h1 class="hf-h1 hf-stick-headline" data-hf-in>${headlineText}</h1>`;
      return `
        <div class="hf-stick-stage">
          ${headerHtml}
          <div class="hf-stick-canvas" data-hf-hero>
            <svg viewBox="0 0 900 900" aria-hidden="true">
              ${sharedDefs}
              <g data-hf-camera="true" data-camera-framing="${esc(framing)}" data-pivot-x="580" data-pivot-y="510">
                <polygon points="650,52 440,690 860,690" fill="url(#cyan-cone)"/>
                ${renderDustMotes(650, 140, 120)}
                ${renderLampFixture(650, 42)}
                <rect x="0" y="675" width="900" height="225" fill="#111115"/>
                <line x1="0" y1="675" x2="900" y2="675" stroke="#3f3f46" stroke-width="3"/>
                <g opacity="0.34">
                  ${renderStickmanCharacterSvg({ x: 115, y: 585, pose: "walking", sprintDeltaX: 46, scale: 1.32, hideProp: true, roleId: "npc-1" })}
                  ${renderStickmanCharacterSvg({ x: 245, y: 585, pose: "walking", sprintDeltaX: 46, scale: 1.32, hideProp: true, roleId: "npc-2" })}
                  ${renderStickmanCharacterSvg({ x: 375, y: 585, pose: "walking", sprintDeltaX: 46, scale: 1.32, hideProp: true, roleId: "npc-3" })}
                </g>
                <g filter="url(#stick-glow)">
                  ${renderStickmanCharacterSvg({
                    x: 615,
                    y: 575,
                    pose: spec.rightPose ?? "standing_focus",
                    endPose: spec.endRightPose ?? "sprinting",
                    mood: spec.rightMood ?? "focused",
                    endMood: "triumph",
                    hasPivot: true,
                    sprintDeltaX: 70,
                    intensity: intensity * 1.15,
                    scale: 1.56,
                    headbandColor: "#22d3ee",
                    roleId: "stick-breakout-hero",
                  })}
                </g>
              </g>
            </svg>
            ${anchor ? `<div class="hf-stick-anchor">${anchor}</div>` : ""}
          </div>
        </div>`;
    }

    case "scale_balance": {
      const labels = splitVersusLabels(spec);
      return `
        <div class="hf-stick-stage">
          ${kickerHtml}
          <h1 class="hf-h1 hf-stick-headline" data-hf-in>${headlineText}</h1>
          <div class="hf-stick-canvas" data-hf-hero>
            <svg viewBox="0 0 900 900" aria-hidden="true">
              ${sharedDefs}
              <g data-hf-camera="true" data-camera-framing="${esc(framing)}" data-pivot-x="450" data-pivot-y="490">
                <polygon points="450,52 170,710 730,710" fill="url(#warm-cone)"/>
                ${renderLampFixture(450, 42)}
                <rect x="0" y="700" width="900" height="200" fill="#141418"/>
                <polygon points="450,490 412,700 488,700" fill="#27272a" stroke="#52525b" stroke-width="3"/>
                <g class="hf-scale-beam" data-tx="450" data-ty="490" transform="translate(450, 490) rotate(-14)">
                  <rect x="-260" y="-8" width="520" height="16" rx="8" fill="#e4e4e7" stroke="#09090b" stroke-width="3"/>
                  <rect x="-250" y="-76" width="136" height="64" rx="10" fill="#450a0a" stroke="#ef4444" stroke-width="3"/>
                  <text x="-182" y="-36" text-anchor="middle" fill="#fecaca" font-family="Inter,sans-serif" font-size="16" font-weight="800">${esc(wordSafeTruncate(labels.left, 11).toUpperCase())}</text>
                  <rect x="114" y="-92" width="136" height="80" rx="10" fill="#083344" stroke="#22d3ee" stroke-width="3"/>
                  <text x="182" y="-44" text-anchor="middle" fill="#cffafe" font-family="Inter,sans-serif" font-size="16" font-weight="800">${esc(wordSafeTruncate(labels.right, 11).toUpperCase())}</text>
                </g>
                <g filter="url(#stick-glow)">
                  ${renderStickmanCharacterSvg({
                    x: 450,
                    y: 420,
                    pose: spec.leftPose ?? "balancing",
                    endPose: spec.endLeftPose ?? "celebrating",
                    mood: spec.leftMood ?? "focused",
                    endMood: "triumph",
                    hasPivot: true,
                    intensity,
                    scale: 1.32,
                    hideProp: true,
                    roleId: "stick-balance-hero",
                  })}
                </g>
              </g>
            </svg>
          </div>
        </div>`;
    }

    case "tunnel_focus": {
      const distractions =
        spec.bullets.length > 0
          ? spec.bullets.slice(0, 4).map((d) => wordSafeTruncate(d, 11))
          : ["RUIDO", "DUDAS", "EXCUSAS"];
      return `
        <div class="hf-stick-stage">
          ${kickerHtml}
          <h1 class="hf-h1 hf-stick-headline" data-hf-in>${headlineText}</h1>
          <div class="hf-stick-canvas" data-hf-hero>
            <svg viewBox="0 0 900 900" aria-hidden="true">
              ${sharedDefs}
              <g data-hf-camera="true" data-camera-framing="${esc(framing === "medium" ? "punch_in" : framing)}" data-pivot-x="450" data-pivot-y="450">
                <polygon points="450,120 120,760 780,760" fill="url(#cyan-cone)"/>
                <circle class="hf-tunnel-ring" cx="450" cy="360" r="95" fill="none" stroke="rgba(34,211,238,0.65)" stroke-width="3"/>
                <circle class="hf-tunnel-ring" cx="450" cy="360" r="185" fill="none" stroke="rgba(34,211,238,0.38)" stroke-width="2.5" stroke-dasharray="14 10"/>
                <circle class="hf-tunnel-ring" cx="450" cy="360" r="285" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="2"/>
                ${distractions
                  .map((d, idx) => {
                    const xSide = idx % 2 === 0 ? 205 : 695;
                    const yRow = 235 + Math.floor(idx / 2) * 175;
                    return `<g class="hf-distraction-tag" data-side="${idx % 2 === 0 ? "-1" : "1"}" data-row-y="${yRow}" transform="translate(${xSide}, ${yRow})">
                      <rect x="-86" y="-21" width="172" height="42" rx="8" fill="#450a0a" stroke="#ef4444" stroke-width="2.5"/>
                      <text x="0" y="6" text-anchor="middle" fill="#fecaca" font-family="Inter,sans-serif" font-size="16" font-weight="800">${esc(d.toUpperCase())}</text>
                    </g>`;
                  })
                  .join("")}
                <rect x="0" y="695" width="900" height="205" fill="#111115"/>
                <line x1="0" y1="695" x2="900" y2="695" stroke="#22d3ee" stroke-width="2.5" opacity="0.5"/>
                <g filter="url(#stick-glow)">
                  ${renderStickmanCharacterSvg({
                    x: 450,
                    y: 590,
                    pose: spec.leftPose ?? "walking",
                    endPose: spec.endLeftPose ?? "standing_focus",
                    mood: spec.leftMood ?? "focused",
                    hasPivot: true,
                    intensity,
                    scale: 1.65,
                    hideProp: true,
                    roleId: "stick-tunnel-hero",
                  })}
                </g>
              </g>
            </svg>
          </div>
        </div>`;
    }

    case "spotlight_desk":
    default: {
      const soloPose: StickmanPose = spec.leftPose ?? "thinking";
      const endSoloPose: StickmanPose = spec.endLeftPose ?? soloPose;
      return `
        <div class="hf-stick-stage">
          ${kickerHtml}
          <h1 class="hf-h1 hf-stick-headline" data-hf-in>${headlineText}</h1>
          <div class="hf-stick-canvas" data-hf-hero>
            <svg viewBox="0 0 900 900" aria-hidden="true">
              ${sharedDefs}
              <g data-hf-camera="true" data-camera-framing="${esc(framing)}" data-pivot-x="450" data-pivot-y="480">
                <polygon points="450,52 140,720 760,720" fill="url(#warm-cone)"/>
                ${renderDustMotes(450, 120, 140)}
                ${renderLampFixture(450, 42)}
                <rect x="0" y="690" width="900" height="210" fill="#141418"/>
                <line x1="0" y1="690" x2="900" y2="690" stroke="#3f3f46" stroke-width="3"/>
                <g filter="url(#stick-glow)">
                  ${renderStickmanCharacterSvg({
                    x: 410,
                    y: 585,
                    pose: soloPose,
                    endPose: endSoloPose,
                    mood: spec.leftMood,
                    endMood: spec.rightMood,
                    propOverride: soloPose === "typing" && spec.environment !== "desk" ? "none" : undefined,
                    hasPivot,
                    intensity,
                    scale: 1.75,
                    roleId: "stick-solo",
                  })}
                </g>
                ${spec.topBubble ? renderSpeechBubble(430, 385, spec.topBubble) : ""}
              </g>
            </svg>
          </div>
        </div>`;
    }
  }
}

/**
 * Emits self-contained ES5 GSAP choreography runtime driving 2-bone IK limbs,
 * speech-synced pose morphing, camera framing, and diegetic particle/room effects
 * cleanly under both linear playback and arbitrary `master.seek(t)` scrubbing.
 */
export function renderStickmanRuntimeJs(): string {
  const posesJson = JSON.stringify(STICKMAN_POSES).replace(/</g, "\\u003c");
  return `
    var STICK_POSES = ${posesJson};
    function stickClamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
    function stickLerp(a, b, t) { return a + (b - a) * t; }
    function stickIK(tx, ty, l1, l2, bendDir) {
      var dRaw = Math.sqrt(tx * tx + ty * ty);
      var dMin = Math.abs(l1 - l2) + 0.5;
      var dMax = l1 + l2 - 0.5;
      var d = stickClamp(dRaw, dMin, dMax);
      var phi = Math.atan2(-tx, ty);
      var cosA = stickClamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
      var alpha = Math.acos(cosA);
      var cosB = stickClamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1);
      var beta = Math.acos(cosB);
      var r2d = 180 / Math.PI;
      return {
        upper: (phi + (bendDir || 1) * alpha) * r2d,
        lower: (-(bendDir || 1) * (Math.PI - beta)) * r2d
      };
    }
    function applyJointListRot(els, deg) {
      if (!els || els.length === 0) return;
      els.forEach(function (el) {
        var tx = el.getAttribute("data-tx") || "0";
        var ty = el.getAttribute("data-ty") || "0";
        el.setAttribute("transform", "translate(" + tx + "," + ty + ") rotate(" + deg.toFixed(2) + ")");
      });
    }
    var STICK_MOUTH_PATHS = {
      neutral: "${resolveMouthPath("neutral")}",
      focused: "${resolveMouthPath("focused")}",
      anxious: "${resolveMouthPath("anxious")}",
      strain: "${resolveMouthPath("strain")}",
      triumph: "${resolveMouthPath("triumph")}",
      sleepy: "${resolveMouthPath("sleepy")}",
      sorrow: "${resolveMouthPath("sorrow")}",
      awe: "${resolveMouthPath("awe")}",
      angry: "${resolveMouthPath("angry")}",
      determined: "${resolveMouthPath("determined")}"
    };
    function applyMoodFace(faceEl, mood, blinkVal) {
      if (!faceEl) return;
      var eyeL = faceEl.querySelector('[data-face="eye_l"]');
      var eyeR = faceEl.querySelector('[data-face="eye_r"]');
      var pupilL = faceEl.querySelector('[data-face="pupil_l"]');
      var pupilR = faceEl.querySelector('[data-face="pupil_r"]');
      var browL = faceEl.querySelector('[data-face="brow_l"]');
      var browR = faceEl.querySelector('[data-face="brow_r"]');
      var mouthEl = faceEl.querySelector('[data-face="mouth"]');
      var sweat = faceEl.querySelector('[data-face="sweat"]');
      var ry = mood === "sleepy" ? 0.7 : mood === "strain" ? 1.5 : 3.4 * blinkVal;
      if (eyeL) eyeL.setAttribute("ry", ry.toFixed(2));
      if (eyeR) eyeR.setAttribute("ry", ry.toFixed(2));
      var pOp = blinkVal < 0.35 ? "0" : "1";
      if (pupilL) pupilL.setAttribute("opacity", pOp);
      if (pupilR) pupilR.setAttribute("opacity", pOp);
      var by1 = -7.6, by2 = -7.6;
      if (mood === "focused" || mood === "determined") { by1 = -8.6; by2 = -5.6; }
      else if (mood === "anxious" || mood === "sorrow") { by1 = -5.6; by2 = -9.6; }
      else if (mood === "strain" || mood === "angry") { by1 = -9.4; by2 = -4.2; }
      else if (mood === "triumph" || mood === "awe") { by1 = -10.2; by2 = -10.2; }
      if (browL) { browL.setAttribute("y1", by1); browL.setAttribute("y2", by2); }
      if (browR) { browR.setAttribute("y1", by2); browR.setAttribute("y2", by1); }
      if (mouthEl && STICK_MOUTH_PATHS[mood]) {
        mouthEl.setAttribute("d", STICK_MOUTH_PATHS[mood]);
      }
      if (sweat) {
        sweat.setAttribute("opacity", (mood === "strain" || mood === "anxious") ? "0.9" : "0");
      }
    }
    function computeStickPoseFrame(poseName, ph, prog, intensity) {
      var base = STICK_POSES[poseName] || STICK_POSES.standing_focus;
      var out = {
        rootRotate: base.rootRotate || 0,
        torsoAngle: base.torsoAngle || 0,
        headY: base.headY || -68,
        headTilt: base.headTilt || 0,
        shoulderL: base.shoulderL || 0,
        elbowL: base.elbowL || 0,
        shoulderR: base.shoulderR || 0,
        elbowR: base.elbowR || 0,
        hipL: base.hipL || 0,
        kneeL: base.kneeL || 0,
        hipR: base.hipR || 0,
        kneeR: base.kneeR || 0,
        crouchY: base.crouchY || 0,
        propX: 0,
        propY: 0,
        propRot: 0,
        squash: 0,
        ptPhase: ph % 1
      };
      var a = ph * Math.PI * 2;
      var s = Math.sin(a) * intensity;
      var c = Math.cos(a) * intensity;

      if (poseName === "digging") {
        var strike = Math.max(0, Math.sin(a));
        out.crouchY += strike * 10;
        out.torsoAngle += strike * 12;
        out.headTilt += strike * 8;
        var handX = 28 + Math.cos(a) * 14;
        var handY = -4 + Math.sin(a) * 16;
        var ikR = stickIK(handX - 3, handY + 40, 24, 22, -1);
        var ikL = stickIK(handX - 10, handY + 34, 24, 22, -1);
        out.shoulderR = ikR.upper; out.elbowR = ikR.lower;
        out.shoulderL = ikL.upper; out.elbowL = ikL.lower;
        out.hipL += strike * 10; out.kneeL += strike * 12;
        out.propX = handX; out.propY = handY - 12; out.propRot = 18 + Math.sin(a) * 14;
      } else if (poseName === "lifting") {
        var lift = (Math.sin(a - Math.PI / 2) + 1) * 0.5;
        var barY = stickLerp(-46, -86, lift);
        out.crouchY = stickLerp(18, 0, lift);
        var squat = 1 - lift;
        out.hipL = -16 - squat * 26; out.kneeL = 18 + squat * 34;
        out.hipR = 16 + squat * 26; out.kneeR = -18 - squat * 34;
        out.torsoAngle = -3 + squat * 8;
        var tremor = lift > 0.82 ? Math.sin(a * 6) * 2.2 : 0;
        var ikL2 = stickIK(-24 + tremor, barY + 40, 24, 22, 1);
        var ikR2 = stickIK(24 + tremor, barY + 40, 24, 22, -1);
        out.shoulderL = ikL2.upper; out.elbowL = ikL2.lower;
        out.shoulderR = ikR2.upper; out.elbowR = ikR2.lower;
        out.propX = tremor; out.propY = barY; out.propRot = tremor * 0.8;
      } else if (poseName === "climbing") {
        var alt = Math.sin(a);
        var reachL = Math.max(0, alt);
        var reachR = Math.max(0, -alt);
        var ikCL = stickIK(-16, -24 - reachL * 32, 24, 22, 1);
        var ikCR = stickIK(16, -24 - reachR * 32, 24, 22, -1);
        out.shoulderL = ikCL.upper; out.elbowL = ikCL.lower;
        out.shoulderR = ikCR.upper; out.elbowR = ikCR.lower;
        out.hipL = -24 - reachR * 32; out.kneeL = 32 + reachR * 38;
        out.hipR = -24 - reachL * 32; out.kneeR = 32 + reachL * 38;
        out.torsoAngle = 12 + alt * 5;
        out.headTilt = -12 + Math.sin(a * 0.5) * 4;
      } else if (poseName === "sprinting") {
        out.crouchY += Math.abs(Math.sin(a)) * -6;
        out.torsoAngle = 28 + Math.sin(a * 2) * 3;
        out.hipL = -46 * Math.sin(a);
        out.kneeL = Math.max(8, 36 + 38 * Math.cos(a));
        out.hipR = 46 * Math.sin(a);
        out.kneeR = Math.max(8, 36 - 38 * Math.cos(a));
        out.shoulderL = 56 * Math.sin(a);
        out.elbowL = 68 + 18 * Math.cos(a);
        out.shoulderR = -56 * Math.sin(a);
        out.elbowR = 68 - 18 * Math.cos(a);
      } else if (poseName === "walking") {
        out.crouchY += Math.abs(Math.sin(a)) * -3;
        out.hipL = -24 * Math.sin(a);
        out.kneeL = Math.max(4, 16 + 18 * Math.cos(a));
        out.hipR = 24 * Math.sin(a);
        out.kneeR = Math.max(4, 16 - 18 * Math.cos(a));
        out.shoulderL = 24 * Math.sin(a);
        out.elbowL = 18 + 8 * Math.cos(a);
        out.shoulderR = -24 * Math.sin(a);
        out.elbowR = 18 - 8 * Math.cos(a);
      } else if (poseName === "typing") {
        var tap = Math.sin(a * 3.2);
        var ikTL = stickIK(24, -18 + tap * 4, 24, 22, -1);
        var ikTR = stickIK(28, -18 - tap * 4, 24, 22, -1);
        out.shoulderL = ikTL.upper; out.elbowL = ikTL.lower;
        out.shoulderR = ikTR.upper; out.elbowR = ikTR.lower;
        out.headTilt = 10 + Math.sin(a * 1.5) * 3.5;
        out.torsoAngle += Math.sin(a) * 1.5;
      } else if (poseName === "drinking_water") {
        var sip = (Math.sin(a - Math.PI / 2) + 1) * 0.5;
        var gX = stickLerp(-36, -18, sip);
        var gY = stickLerp(-30, -56, sip);
        var ikDrink = stickIK(gX + 3, gY + 40, 24, 22, 1);
        out.shoulderL = ikDrink.upper; out.elbowL = ikDrink.lower;
        out.headTilt = stickLerp(0, -16, sip);
        out.propX = gX; out.propY = gY; out.propRot = sip * 24;
      } else if (poseName === "standing_focus") {
        var pour = Math.sin(a) * 0.5 + 0.5;
        out.shoulderR = -44 - pour * 12;
        out.elbowR = -24 - pour * 10;
        out.torsoAngle += pour * 3;
        out.propX = 36; out.propY = -6 + pour * 4; out.propRot = 10 + pour * 16;
      } else if (poseName === "lying_bed") {
        out.torsoAngle += Math.sin(a * 1.5) * 2.5;
        out.headTilt += Math.sin(a * 2.4) * 5;
        out.shoulderL += Math.sin(a * 2) * 5;
      } else if (poseName === "reaching_alarm") {
        var reach = stickClamp(prog * 1.5, 0, 1);
        out.rootRotate = stickLerp(-84, -46, reach);
        out.shoulderL = stickLerp(-158, -110, reach);
        out.torsoAngle = stickLerp(14, 18, reach);
      } else if (poseName === "pushing_domino") {
        var push = stickClamp(Math.sin(prog * Math.PI * 1.2), 0, 1);
        out.torsoAngle = 22 + push * 14;
        out.shoulderL = -78 - push * 16;
        out.shoulderR = -68 - push * 16;
      } else if (poseName === "celebrating") {
        out.crouchY = -4 - Math.abs(Math.sin(a)) * 6;
        out.shoulderL = 148 + s * 10;
        out.shoulderR = -148 - s * 10;
        out.headTilt = -10 + c * 4;
      } else if (poseName === "enthroned") {
        out.torsoAngle += s * 1.4;
        out.headTilt += c * 2.4;
      } else if (poseName === "kneeling") {
        out.torsoAngle += s * 2.5;
        out.headTilt += c * 3.5;
        out.shoulderL += s * 4;
        out.shoulderR -= s * 4;
      } else if (poseName === "reaching_up") {
        out.shoulderL += s * 7;
        out.shoulderR -= s * 7;
        out.headTilt += c * 3;
      } else if (poseName === "pointing" || poseName === "conversing") {
        out.shoulderR -= Math.sin(a * 1.6) * 8;
        out.elbowR -= Math.cos(a * 1.6) * 7;
        out.headTilt += s * 2.2;
      } else if (poseName === "chained_hunched") {
        out.crouchY += Math.abs(Math.sin(a * 0.8)) * 2.5;
        out.headTilt += Math.sin(a * 1.2) * 3;
      } else if (poseName === "shielding") {
        out.torsoAngle += s * 2;
        out.shoulderL += Math.sin(a) * 5;
      } else if (poseName === "falling") {
        out.rootRotate = stickLerp(24, 72, prog);
        out.shoulderL = 126 + Math.sin(a * 2.5) * 18;
        out.shoulderR = -116 - Math.sin(a * 2.5) * 18;
      } else if (poseName === "sitting_anxious" || poseName === "thinking" || poseName === "exhausted") {
        out.torsoAngle += s * 2.2;
        out.headTilt += c * 4.5;
        out.crouchY += Math.abs(Math.sin(a)) * 1.8;
      } else {
        out.torsoAngle += s * 2.5;
        out.shoulderL += s * 5;
        out.shoulderR -= s * 5;
      }
      return out;
    }
    function setupStickmanScene(master, el, entry, st, dur) {
      var actors = el.querySelectorAll('[data-stick-actor="true"]');
      if (!actors || actors.length === 0) return false;
      var camEl = el.querySelector('[data-hf-camera="true"]');
      var dominoEls = el.querySelectorAll('.hf-domino-piece');
      var barGrowEls = el.querySelectorAll('.hf-bar-grow');
      var scaleBeam = el.querySelector('.hf-scale-beam');
      var distractEls = el.querySelectorAll('.hf-distraction-tag');
      var dustEls = el.querySelectorAll('.hf-dust-mote');
      var alarmEl = el.querySelector('.hf-alarm-rattle');
      var calDays = el.querySelectorAll('.hf-cal-day');
      var screenBars = el.querySelectorAll('.hf-screen-bar');

      var pivotSec = typeof entry.pivotSec === "number" ? entry.pivotSec : (st + Math.min(dur * 0.42, 1.4));
      var pivotLocal = stickClamp(pivotSec - st, 0.15, Math.max(0.25, dur - 0.25));
      var framing = (camEl && camEl.getAttribute("data-camera-framing")) || entry.cameraFraming || "medium";
      var camFocusX = Number((camEl && camEl.getAttribute("data-pivot-x")) || 450);
      var camFocusY = Number((camEl && camEl.getAttribute("data-pivot-y")) || 460);

      var state = { t: 0 };
      var sceneTl = window.gsap.timeline({
        onUpdate: function () {
          var t = state.t;
          var prog = stickClamp(t / dur, 0, 1);
          var rawMix = stickClamp((t - pivotLocal) / 0.42, 0, 1);
          var pivotMix = rawMix * rawMix * (3 - 2 * rawMix);

          if (camEl) {
            var z = 1;
            var px = 0;
            var py = 0;
            if (framing === "wide") { z = stickLerp(0.95, 1.03, prog); }
            else if (framing === "close_up") { z = stickLerp(1.18, 1.32, prog); }
            else if (framing === "punch_in") { z = t < pivotLocal ? stickLerp(1.0, 1.04, t / Math.max(0.1, pivotLocal)) : stickLerp(1.04, 1.2, Math.min(1, (t - pivotLocal) / 0.35)); }
            else if (framing === "low_angle") { z = stickLerp(1.05, 1.15, prog); py = stickLerp(16, -12, prog); }
            else if (framing === "tracking") { z = 1.08; py = prog * 55; }
            else { z = stickLerp(1.0, 1.06, prog); }
            var shakeImp = rawMix > 0 && rawMix < 0.7 ? Math.sin(rawMix * Math.PI * 6) * 4 * (1 - rawMix) : 0;
            camEl.setAttribute("transform", "translate(" + (camFocusX + px + shakeImp).toFixed(2) + "," + (camFocusY + py).toFixed(2) + ") scale(" + z.toFixed(4) + ") translate(" + (-camFocusX) + "," + (-camFocusY) + ")");
          }

          actors.forEach(function (actor) {
            var p1 = actor.getAttribute("data-pose") || "standing_focus";
            var p2 = actor.getAttribute("data-end-pose") || p1;
            var mood1 = actor.getAttribute("data-mood") || "neutral";
            var mood2 = actor.getAttribute("data-end-mood") || mood1;
            var hasPivot = actor.getAttribute("data-has-pivot") === "1";
            var intensity = Number(actor.getAttribute("data-intensity") || "1");
            var baseX = Number(actor.getAttribute("data-tx") || "0");
            var baseY = Number(actor.getAttribute("data-ty") || "0");
            var scale = Number(actor.getAttribute("data-scale") || "1");
            var flip = Number(actor.getAttribute("data-flip") || "1");
            var climbDy = Number(actor.getAttribute("data-climb-dy") || "0");
            var sprintDx = Number(actor.getAttribute("data-sprint-dx") || "0");

            var cycleRate = p1 === "sprinting" || p1 === "typing" ? 2.4 : p1 === "climbing" || p1 === "lifting" || p1 === "digging" ? 1.15 : 0.85;
            var ph = t * cycleRate * intensity;
            var fA = computeStickPoseFrame(p1, ph, prog, intensity);
            var fB = (hasPivot && p2 !== p1) ? computeStickPoseFrame(p2, ph, prog, intensity) : fA;
            var mix = (hasPivot && p2 !== p1) ? pivotMix : 0;

            var curRootRot = stickLerp(fA.rootRotate, fB.rootRotate, mix);
            var curX = baseX + (sprintDx * prog);
            var curY = baseY + (climbDy * prog);
            actor.setAttribute("transform", "translate(" + curX.toFixed(2) + "," + curY.toFixed(2) + ") scale(" + (flip * scale) + "," + scale + ") rotate(" + curRootRot.toFixed(2) + ")");

            var crouchEls = actor.querySelectorAll('[data-joint="crouch"]');
            var torsoEls = actor.querySelectorAll('[data-joint="torso"]');
            var headEls = actor.querySelectorAll('[data-joint="head"]');
            var armLEls = actor.querySelectorAll('[data-joint="arm_l"]');
            var foreLEls = actor.querySelectorAll('[data-joint="forearm_l"]');
            var armREls = actor.querySelectorAll('[data-joint="arm_r"]');
            var foreREls = actor.querySelectorAll('[data-joint="forearm_r"]');
            var legLEls = actor.querySelectorAll('[data-joint="leg_l"]');
            var shinLEls = actor.querySelectorAll('[data-joint="shin_l"]');
            var legREls = actor.querySelectorAll('[data-joint="leg_r"]');
            var shinREls = actor.querySelectorAll('[data-joint="shin_r"]');
            var propEl = actor.querySelector('[data-joint="prop"]');
            var faceEls = actor.querySelectorAll('[data-joint="face"]');
            var shadowEl = actor.querySelector('[data-joint="shadow"]');
            var waterEl = actor.querySelector('[data-joint="water_stream"]');
            var tailEls = actor.querySelectorAll('[data-joint="headband_tail"]');
            var ptEls = actor.querySelectorAll('[data-joint="particles"] [data-pt]');

            var cY = stickLerp(fA.crouchY, fB.crouchY, mix);
            crouchEls.forEach(function (crouchEl) {
              crouchEl.setAttribute("transform", "translate(0," + cY.toFixed(2) + ")");
            });
            if (shadowEl) {
              var sRatio = stickClamp(1 - Math.abs(cY) * 0.012, 0.72, 1.15);
              shadowEl.setAttribute("rx", (34 * sRatio).toFixed(1));
            }
            applyJointListRot(torsoEls, stickLerp(fA.torsoAngle, fB.torsoAngle, mix));
            var hY = stickLerp(fA.headY, fB.headY, mix).toFixed(2);
            var hTilt = stickLerp(fA.headTilt, fB.headTilt, mix).toFixed(2);
            headEls.forEach(function (headEl) {
              headEl.setAttribute("transform", "translate(0," + hY + ") rotate(" + hTilt + ")");
            });
            applyJointListRot(armLEls, stickLerp(fA.shoulderL, fB.shoulderL, mix));
            applyJointListRot(foreLEls, stickLerp(fA.elbowL, fB.elbowL, mix));
            applyJointListRot(armREls, stickLerp(fA.shoulderR, fB.shoulderR, mix));
            applyJointListRot(foreREls, stickLerp(fA.elbowR, fB.elbowR, mix));
            applyJointListRot(legLEls, stickLerp(fA.hipL, fB.hipL, mix));
            applyJointListRot(shinLEls, stickLerp(fA.kneeL, fB.kneeL, mix));
            applyJointListRot(legREls, stickLerp(fA.hipR, fB.hipR, mix));
            applyJointListRot(shinREls, stickLerp(fA.kneeR, fB.kneeR, mix));

            if (propEl && (fA.propX || fA.propY || fA.propRot || fB.propX || fB.propY)) {
              var px2 = stickLerp(fA.propX, fB.propX, mix);
              var py2 = stickLerp(fA.propY, fB.propY, mix);
              var pr2 = stickLerp(fA.propRot, fB.propRot, mix);
              propEl.setAttribute("transform", "translate(" + px2.toFixed(2) + "," + py2.toFixed(2) + ") rotate(" + pr2.toFixed(2) + ")");
            }
            applyJointListRot(tailEls, Math.sin(ph * 4.5) * 14);
            var activeMood = mix >= 0.5 ? mood2 : mood1;
            var blinkMod = (t % 2.9 > 2.75) ? 0.12 : 1;
            faceEls.forEach(function (faceEl) {
              applyMoodFace(faceEl, activeMood, blinkMod);
            });

            if (waterEl) {
              var drops = waterEl.querySelectorAll('[data-drop]');
              drops.forEach(function (dr, di) {
                var dp = (t * 2.2 + di * 0.33) % 1;
                dr.setAttribute("cx", (28 + dp * 26).toFixed(1));
                dr.setAttribute("cy", (-6 + dp * 68).toFixed(1));
                dr.setAttribute("opacity", (1 - dp * 0.7).toFixed(2));
              });
            }

            if (ptEls && ptEls.length > 0 && (p1 === "digging" || p1 === "sprinting" || activeMood === "triumph")) {
              ptEls.forEach(function (pt, pi) {
                var u = (t * 1.6 + pi * 0.28) % 1;
                var pxP = 18 + u * 44 * (pi % 2 === 0 ? 1 : -0.6);
                var pyP = 42 - Math.sin(u * Math.PI) * 38;
                pt.setAttribute("cx", pxP.toFixed(1));
                pt.setAttribute("cy", pyP.toFixed(1));
                pt.setAttribute("opacity", ((1 - u) * 0.85).toFixed(2));
              });
            }
          });

          if (dominoEls && dominoEls.length > 0) {
            dominoEls.forEach(function (dom, di) {
              var trigAt = pivotLocal * 0.45 + di * 0.22;
              var dp = stickClamp((t - trigAt) / 0.28, 0, 1);
              var easeD = 1 - Math.pow(1 - dp, 2);
              var tx = dom.getAttribute("data-tx") || "0";
              var ty = dom.getAttribute("data-ty") || "0";
              var angle = di === dominoEls.length - 1 ? easeD * 18 : easeD * 72;
              dom.setAttribute("transform", "translate(" + tx + "," + ty + ") rotate(" + angle.toFixed(2) + ")");
            });
          }

          if (barGrowEls && barGrowEls.length > 0) {
            barGrowEls.forEach(function (bar, bi) {
              var bp = stickClamp((t - bi * 0.25) / 0.75, 0.15, 1);
              bar.setAttribute("opacity", (0.35 + bp * 0.65).toFixed(2));
            });
          }

          if (scaleBeam) {
            var bProg = stickClamp((t - pivotLocal * 0.4) / 0.8, 0, 1);
            var tilt = stickLerp(-16, 14, bProg * bProg * (3 - 2 * bProg));
            scaleBeam.setAttribute("transform", "translate(450, 490) rotate(" + tilt.toFixed(2) + ")");
          }

          if (distractEls && distractEls.length > 0) {
            distractEls.forEach(function (tag, di) {
              var side = Number(tag.getAttribute("data-side") || "1");
              var rowY = Number(tag.getAttribute("data-row-y") || (235 + Math.floor(di / 2) * 175));
              var dFade = stickClamp((t - pivotLocal * 0.5) / 0.6, 0, 1);
              tag.setAttribute("opacity", (1 - dFade * 0.85).toFixed(2));
              var xBase = side < 0 ? 205 : 695;
              var xPos = stickClamp(xBase + side * dFade * 48, 160, 740);
              tag.setAttribute("transform", "translate(" + xPos.toFixed(1) + "," + rowY + ")");
            });
          }

          if (dustEls && dustEls.length > 0) {
            dustEls.forEach(function (dm, di) {
              var dy = Math.sin(t * 1.4 + di * 1.7) * 14;
              var dx = Math.cos(t * 0.9 + di * 2.1) * 10;
              dm.setAttribute("transform", "translate(" + dx.toFixed(1) + "," + dy.toFixed(1) + ")");
            });
          }

          if (alarmEl && t < pivotLocal) {
            var rattle = Math.sin(t * 36) * 4;
            alarmEl.setAttribute("transform", "translate(" + (190 + rattle).toFixed(1) + ", 314) rotate(" + (rattle * 1.4).toFixed(1) + ")");
          }

          if (calDays && calDays.length > 0) {
            var step = Math.min(calDays.length - 1, Math.floor(prog * calDays.length));
            calDays.forEach(function (cd, ci) {
              cd.setAttribute("opacity", ci === step ? "1" : "0");
            });
          }

          if (screenBars && screenBars.length > 0) {
            screenBars.forEach(function (sb, si) {
              sb.setAttribute("opacity", (0.45 + 0.5 * Math.abs(Math.sin(t * 4.5 + si))).toFixed(2));
            });
          }
        }
      });
      sceneTl.to(state, { t: dur, duration: dur, ease: "none" }, 0);
      master.add(sceneTl, st);
      return true;
    }`;
}
