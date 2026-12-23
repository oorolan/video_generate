import type { HyperframesSceneSpec, StickmanEnvironment, StickmanPose } from "./schemas.js";

function esc(raw: string | undefined | null): string {
  if (!raw) return "";
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface JointSegmentPose {
  rootRotate?: number;
  torsoAngle: number;
  headY: number;
  shoulderL: number;
  elbowL: number;
  shoulderR: number;
  elbowR: number;
  hipL: number;
  kneeL: number;
  hipR: number;
  kneeR: number;
  crouchY: number;
  stressMarks?: boolean;
  backpack?: boolean;
  prop?: "shovel" | "barbell" | "monitor" | "watering_can" | "glass_water" | "phone";
}

const STICKMAN_POSES: Record<StickmanPose, JointSegmentPose> = {
  digging: {
    torsoAngle: 24,
    headY: -66,
    shoulderL: 42,
    elbowL: 24,
    shoulderR: 62,
    elbowR: 14,
    hipL: -22,
    kneeL: 26,
    hipR: 20,
    kneeR: 18,
    crouchY: 8,
    prop: "shovel",
  },
  typing: {
    torsoAngle: 16,
    headY: -64,
    shoulderL: 62,
    elbowL: 44,
    shoulderR: 72,
    elbowR: 38,
    hipL: -58,
    kneeL: 78,
    hipR: -42,
    kneeR: 72,
    crouchY: 16,
    prop: "monitor",
  },
  lifting: {
    torsoAngle: -4,
    headY: -68,
    shoulderL: -145,
    elbowL: -18,
    shoulderR: 145,
    elbowR: 18,
    hipL: -22,
    kneeL: 28,
    hipR: 22,
    kneeR: -28,
    crouchY: 6,
    prop: "barbell",
  },
  climbing: {
    torsoAngle: 14,
    headY: -68,
    shoulderL: -142,
    elbowL: 34,
    shoulderR: -56,
    elbowR: 48,
    hipL: -46,
    kneeL: 58,
    hipR: 16,
    kneeR: 32,
    crouchY: 0,
  },
  sprinting: {
    torsoAngle: 26,
    headY: -66,
    shoulderL: -52,
    elbowL: 62,
    shoulderR: 54,
    elbowR: 58,
    hipL: -42,
    kneeL: 52,
    hipR: 46,
    kneeR: 26,
    crouchY: 4,
  },
  sitting_anxious: {
    torsoAngle: 8,
    headY: -62,
    shoulderL: -118,
    elbowL: -72,
    shoulderR: 118,
    elbowR: 72,
    hipL: -20,
    kneeL: 36,
    hipR: 18,
    kneeR: -32,
    crouchY: 14,
    stressMarks: true,
  },
  standing_focus: {
    torsoAngle: 4,
    headY: -68,
    shoulderL: 28,
    elbowL: 32,
    shoulderR: 48,
    elbowR: 28,
    hipL: -10,
    kneeL: 8,
    hipR: 12,
    kneeR: 6,
    crouchY: 0,
    prop: "watering_can",
  },
  watching: {
    torsoAngle: 0,
    headY: -68,
    shoulderL: 16,
    elbowL: 12,
    shoulderR: -14,
    elbowR: -10,
    hipL: -6,
    kneeL: 4,
    hipR: 8,
    kneeR: 4,
    crouchY: 0,
  },
  lying_bed: {
    rootRotate: -88,
    torsoAngle: -6,
    headY: -66,
    shoulderL: -115,
    elbowL: -76,
    shoulderR: -102,
    elbowR: -84,
    hipL: -16,
    kneeL: 34,
    hipR: 12,
    kneeR: 24,
    crouchY: 0,
    stressMarks: true,
  },
  reaching_alarm: {
    rootRotate: -84,
    torsoAngle: 12,
    headY: -66,
    shoulderL: -158,
    elbowL: 18,
    shoulderR: 28,
    elbowR: 38,
    hipL: -12,
    kneeL: 22,
    hipR: 10,
    kneeR: 18,
    crouchY: 0,
  },
  drinking_water: {
    torsoAngle: 4,
    headY: -68,
    shoulderL: 46,
    elbowL: 72,
    shoulderR: -16,
    elbowR: 18,
    hipL: -10,
    kneeL: 12,
    hipR: 14,
    kneeR: 8,
    crouchY: 0,
    backpack: true,
    prop: "glass_water",
  },
};

function renderShadedLimbSegment(len: number, widthCore = 10): string {
  const r = widthCore / 2;
  return `<rect x="${-r}" y="${-r}" width="${widthCore}" height="${len + widthCore}" rx="${r}" fill="url(#stick-limb-grad)" stroke="#0b0b0f" stroke-width="2.6"/>`;
}

function renderStickProp(prop: JointSegmentPose["prop"]): string {
  switch (prop) {
    case "shovel":
      return `<g transform="translate(26, -10) rotate(22)"><g data-role="part" data-joint="prop">
        <line x1="0" y1="-28" x2="0" y2="54" stroke="#d4d4d8" stroke-width="5" stroke-linecap="round"/>
        <path d="M-12 52 L12 52 L8 72 Q0 78 -8 72 Z" fill="#a1a1aa" stroke="#09090b" stroke-width="2.5"/>
      </g></g>`;
    case "barbell":
      return `<g transform="translate(0, -108)"><g data-role="part" data-joint="prop">
        <line x1="-88" y1="0" x2="88" y2="0" stroke="#e4e4e7" stroke-width="6" stroke-linecap="round"/>
        <rect x="-86" y="-20" width="12" height="40" rx="3" fill="#a1a1aa" stroke="#09090b" stroke-width="2"/>
        <rect x="-71" y="-14" width="8" height="28" rx="2" fill="#d4d4d8" stroke="#09090b" stroke-width="2"/>
        <rect x="74" y="-20" width="12" height="40" rx="3" fill="#a1a1aa" stroke="#09090b" stroke-width="2"/>
        <rect x="63" y="-14" width="8" height="28" rx="2" fill="#d4d4d8" stroke="#09090b" stroke-width="2"/>
      </g></g>`;
    case "watering_can":
      return `<g transform="translate(36, -6)"><g data-role="part" data-joint="prop">
        <rect x="-12" y="-10" width="22" height="20" rx="4" fill="#d4d4d8" stroke="#09090b" stroke-width="2.5"/>
        <path d="M10 -4 L26 -14 L26 -8 L10 4 Z" fill="#e4e4e7"/>
        <circle cx="30" cy="-12" r="2.5" fill="#38bdf8"/>
        <circle cx="36" cy="-4" r="2.5" fill="#38bdf8"/>
      </g></g>`;
    case "glass_water":
      return `<g transform="translate(-39, -38)"><g data-role="part" data-joint="prop">
        <polygon points="-8,-14 8,-14 6,12 -6,12" fill="rgba(224,242,254,0.22)" stroke="#e4e4e7" stroke-width="2"/>
        <polygon points="-6,-2 6,-2 5,11 -5,11" fill="#38bdf8" opacity="0.88"/>
      </g></g>`;
    case "monitor":
      return `<g transform="translate(56, -18)">
        <rect x="-26" y="-44" width="52" height="34" rx="4" fill="#0f172a" stroke="#64748b" stroke-width="2.5"/>
        <rect x="-21" y="-39" width="42" height="24" rx="2" fill="#38bdf8" opacity="0.72"/>
        <rect x="-6" y="-10" width="12" height="10" fill="#475569"/>
        <rect x="-28" y="0" width="60" height="8" rx="2" fill="#27272a"/>
      </g>`;
    default:
      return "";
  }
}

/**
 * Generates an articulated 2.5D cyclindrical-shaded Stickman rig with two-segment limbs,
 * hierarchical `<g data-role="part">` joints, rounded shoes, and optional stress arcs.
 */
export function renderStickmanCharacterSvg(opts: {
  x: number;
  y: number;
  pose: StickmanPose;
  scale?: number;
  flipX?: boolean;
  headbandColor?: string;
  hideProp?: boolean;
  showShadow?: boolean;
  roleId?: string;
}): string {
  const k = STICKMAN_POSES[opts.pose] ?? STICKMAN_POSES.standing_focus;
  const scale = opts.scale ?? 1;
  const flip = opts.flipX ? -1 : 1;
  const rootRot = k.rootRotate ?? 0;

  return `<g data-object-id="${esc(opts.roleId || "stickman")}" data-role="object" data-pose="${opts.pose}" transform="translate(${opts.x}, ${opts.y}) scale(${flip * scale}, ${scale}) rotate(${rootRot})">
    ${opts.showShadow !== false && !k.rootRotate ? `<ellipse cx="0" cy="64" rx="34" ry="7" fill="rgba(0,0,0,0.62)" />` : ""}
    <g transform="translate(0, ${k.crouchY})">
      <g transform="translate(-5, 6) rotate(${k.hipL})">
        <g data-role="part" data-joint="leg_l">
          ${renderShadedLimbSegment(28, 10.5)}
          <g transform="translate(0, 28) rotate(${k.kneeL})">
            ${renderShadedLimbSegment(26, 9.5)}
            <ellipse cx="-4" cy="28" rx="11" ry="5.5" fill="url(#stick-limb-grad)" stroke="#0b0b0f" stroke-width="2.5"/>
          </g>
        </g>
      </g>
      <g transform="translate(5, 6) rotate(${k.hipR})">
        <g data-role="part" data-joint="leg_r">
          ${renderShadedLimbSegment(28, 10.5)}
          <g transform="translate(0, 28) rotate(${k.kneeR})">
            ${renderShadedLimbSegment(26, 9.5)}
            <ellipse cx="4" cy="28" rx="11" ry="5.5" fill="url(#stick-limb-grad)" stroke="#0b0b0f" stroke-width="2.5"/>
          </g>
        </g>
      </g>
      <g transform="rotate(${k.torsoAngle})">
        <g data-role="part" data-joint="torso">
          ${
            k.backpack
              ? `<rect x="6" y="-44" width="16" height="34" rx="6" fill="#52525b" stroke="#0b0b0f" stroke-width="2.5"/>`
              : ""
          }
          <rect x="-7.5" y="-52" width="15" height="66" rx="7.5" fill="url(#stick-limb-grad)" stroke="#0b0b0f" stroke-width="2.8"/>
          <g transform="translate(-3, -40) rotate(${k.shoulderL})">
            <g data-role="part" data-joint="arm_l">
              ${renderShadedLimbSegment(24, 9.2)}
              <g transform="translate(0, 24) rotate(${k.elbowL})">
                ${renderShadedLimbSegment(22, 8.5)}
              </g>
            </g>
          </g>
          <g transform="translate(3, -40) rotate(${k.shoulderR})">
            <g data-role="part" data-joint="arm_r">
              ${renderShadedLimbSegment(24, 9.2)}
              <g transform="translate(0, 24) rotate(${k.elbowR})">
                ${renderShadedLimbSegment(22, 8.5)}
              </g>
            </g>
          </g>
          <g transform="translate(0, ${k.headY})">
            <g data-role="part" data-joint="head">
              <circle cx="0" cy="0" r="19.5" fill="url(#stick-head-grad)" stroke="#0b0b0f" stroke-width="3" />
              ${
                opts.headbandColor
                  ? `<path d="M-19 -5 Q0 -11 19 -5" fill="none" stroke="${esc(opts.headbandColor)}" stroke-width="6.5" stroke-linecap="round"/>
                     <path d="M-18 -5 L-30 -12 M-18 -3 L-28 2" fill="none" stroke="${esc(opts.headbandColor)}" stroke-width="4" stroke-linecap="round"/>`
                  : ""
              }
              ${
                k.stressMarks
                  ? `<g class="hf-stress-sparks" stroke="#e4e4e7" stroke-width="2.6" stroke-linecap="round">
                      <line x1="-26" y1="-16" x2="-34" y2="-24"/>
                      <line x1="-30" y1="-4" x2="-40" y2="-5"/>
                      <line x1="-18" y1="-25" x2="-23" y2="-35"/>
                    </g>`
                  : ""
              }
            </g>
          </g>
          ${!opts.hideProp && k.prop && k.prop !== "monitor" && k.prop !== "glass_water" ? renderStickProp(k.prop) : ""}
        </g>
      </g>
      ${!opts.hideProp && (k.prop === "monitor" || k.prop === "glass_water") ? renderStickProp(k.prop) : ""}
    </g>
  </g>`;
}

function renderLampFixture(x: number, y: number): string {
  return `<g transform="translate(${x}, ${y})">
    <line x1="0" y1="-90" x2="0" y2="0" stroke="rgba(255,255,255,0.22)" stroke-width="3"/>
    <path d="M-28 12 L-16 -2 L16 -2 L28 12 Z" fill="#27272a" stroke="#52525b" stroke-width="2"/>
    <ellipse cx="0" cy="13" rx="16" ry="6" fill="#fef3c7" filter="url(#stick-glow)"/>
  </g>`;
}

function renderAlarmClock(x: number, y: number, ringing: boolean): string {
  return `<g transform="translate(${x}, ${y})">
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
      <rect x="615" y="${yBase - 140}" width="34" height="140" rx="4" fill="#18181b" stroke="#3f3f46" stroke-width="2.5"/>
      <rect x="665" y="${yBase - 185}" width="34" height="185" rx="4" fill="#27272a" stroke="#52525b" stroke-width="2.5"/>
      <rect x="715" y="${yBase - 235}" width="34" height="235" rx="4" fill="${hasSunlight ? "#0891b2" : "#3f3f46"}" opacity="0.72" stroke="#22d3ee" stroke-width="2"/>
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
          : `<circle cx="718" cy="${yBase - 204}" r="14" fill="#ef4444"/>
             <rect x="648" y="${yBase - 180}" width="68" height="18" rx="4" fill="#ef4444" opacity="0.72"/>
             <rect x="648" y="${yBase - 150}" width="54" height="16" rx="4" fill="#52525b"/>`
      }
      <rect x="0" y="${yBase}" width="900" height="70" fill="#141418"/>
      <line x1="0" y1="${yBase}" x2="900" y2="${yBase}" stroke="#3f3f46" stroke-width="3"/>
    </g>`;
  }
  if (env === "gym") {
    return `<g>
      <rect x="65" y="${yBase - 250}" width="180" height="250" fill="none" stroke="#3f3f46" stroke-width="7"/>
      <line x1="65" y1="${yBase - 120}" x2="245" y2="${yBase - 120}" stroke="#52525b" stroke-width="5"/>
      <rect x="640" y="${yBase - 230}" width="84" height="94" rx="8" fill="#fafafa" stroke="#27272a" stroke-width="3"/>
      <rect x="640" y="${yBase - 230}" width="84" height="26" rx="4" fill="#ef4444"/>
      <text x="682" y="${yBase - 211}" text-anchor="middle" fill="#ffffff" font-size="14" font-weight="800" font-family="Inter,sans-serif">DÍA</text>
      <text x="682" y="${yBase - 156}" text-anchor="middle" fill="#18181b" font-size="38" font-weight="900" font-family="Inter,sans-serif">01</text>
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

function splitVersusLabels(spec: HyperframesSceneSpec): { left: string; right: string } {
  if (spec.leftLabel && spec.rightLabel) {
    return { left: spec.leftLabel, right: spec.rightLabel };
  }
  const vsMatch = spec.headline.match(/^(.{2,36}?)\s+(?:vs\.?|contra|o)\s+(.{2,36})$/i);
  if (vsMatch) {
    return { left: vsMatch[1]!.trim(), right: vsMatch[2]!.trim() };
  }
  return { left: "SOBREPENSADOR", right: "EJECUTOR" };
}

/**
 * Renders the 5 signature viral "Stickman Mentality" HTML+SVG compositions inside HyperFrames.
 */
export function renderStickmanCompositionHtml(
  spec: HyperframesSceneSpec,
  kicker: string,
  headline: string,
): string {
  const anchor = esc(spec.anchorWord || "Mentality.");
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
              <!-- PANEL SUPERIOR -->
              <text x="450" y="54" text-anchor="middle" fill="#f4f4f5" font-family="Inter,sans-serif" font-size="25" font-weight="700" letter-spacing="8">${esc(labels.left.toUpperCase())}</text>
              ${renderRoomBackdrop(env, 420, false)}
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
                  scale: env === "bedroom" ? 1.48 : 1.38,
                  roleId: "stick-top",
                })}
              </g>
              ${spec.topBubble ? renderSpeechBubble(470, 214, spec.topBubble) : ""}

              <!-- TELEMETRÍA CENTRAL DUAL (WAVEFORMS) -->
              <g transform="translate(0, 492)">
                <text x="58" y="22" fill="#e4e4e7" font-family="Inter,sans-serif" font-size="22" font-weight="700" letter-spacing="3">${metricLbl}</text>
                <line x1="58" y1="34" x2="845" y2="34" stroke="rgba(255,255,255,0.22)" stroke-width="2"/>
                <path class="hf-wave-draw" pathLength="1000" d="M168 34 L180 18 L205 24 L265 24 L276 12 L345 19 L410 19 L422 6 L510 14 L575 14 L588 -4 L675 6 L740 6 L755 -14 L820 -2" fill="none" stroke="#ef4444" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
                <text x="58" y="76" fill="#e4e4e7" font-family="Inter,sans-serif" font-size="22" font-weight="700" letter-spacing="3">${metricLbl}</text>
                <line x1="58" y1="88" x2="845" y2="88" stroke="rgba(255,255,255,0.22)" stroke-width="2"/>
                <path class="hf-wave-draw" pathLength="1000" d="M168 88 L178 60 L198 82 L245 86 L820 86" fill="none" stroke="#ef4444" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
              </g>

              <!-- PANEL INFERIOR -->
              <text x="450" y="650" text-anchor="middle" fill="#f4f4f5" font-family="Inter,sans-serif" font-size="25" font-weight="700" letter-spacing="8">${esc(labels.right.toUpperCase())}</text>
              ${renderRoomBackdrop(env, 1080, true)}
              ${env === "bedroom" ? renderAlarmClock(190, 974, false) : ""}
              <g data-stage="before" filter="url(#stick-glow)">
                ${renderStickmanCharacterSvg({
                  x: env === "bedroom" ? 390 : 415,
                  y: env === "bedroom" ? 975 : 1005,
                  pose: env === "bedroom" ? "reaching_alarm" : "standing_focus",
                  scale: env === "bedroom" ? 1.48 : 1.42,
                  roleId: "stick-bottom-before",
                })}
              </g>
              <g data-stage="after" style="opacity:0" filter="url(#stick-glow)">
                ${renderStickmanCharacterSvg({
                  x: 455,
                  y: 970,
                  pose: bottomAfterPose,
                  scale: 1.56,
                  roleId: "stick-bottom-after",
                })}
              </g>
              ${spec.bottomBubble ? renderSpeechBubble(565, 815, spec.bottomBubble) : ""}
            </svg>
          </div>
        </div>`;
    }

    case "versus_split": {
      const labels = splitVersusLabels(spec);
      const leftPose: StickmanPose = spec.leftPose ?? "digging";
      const rightPose: StickmanPose = spec.rightPose ?? "digging";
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
              <polygon points="225,52 45,690 405,690" fill="url(#warm-cone)"/>
              <polygon points="675,52 495,690 855,690" fill="url(#warm-cone)"/>
              ${renderLampFixture(225, 42)}
              ${renderLampFixture(675, 42)}
              <line x1="450" y1="80" x2="450" y2="690" stroke="rgba(255,255,255,0.12)" stroke-width="2" stroke-dasharray="6 8"/>
              <path d="M0 645 L155 645 L175 685 L270 685 L290 645 L585 645 L605 745 L735 745 L755 645 L900 645 L900 900 L0 900 Z" fill="#29211b" stroke="#57473a" stroke-width="3"/>
              <g filter="url(#stick-glow)">
                ${renderStickmanCharacterSvg({ x: 235, y: 550, pose: leftPose, scale: 1.55, headbandColor: "#ef4444", roleId: "stick-left" })}
                ${renderStickmanCharacterSvg({ x: 675, y: 550, pose: rightPose, scale: 1.62, flipX: true, roleId: "stick-right" })}
              </g>
              ${spec.topBubble ? renderSpeechBubble(235, 360, spec.topBubble) : ""}
              ${spec.bottomBubble ? renderSpeechBubble(675, 360, spec.bottomBubble) : ""}
            </svg>
            ${spec.anchorWord ? `<div class="hf-stick-anchor">${anchor}</div>` : ""}
          </div>
        </div>`;
    }

    case "iceberg_roots":
      return `
        <div class="hf-stick-stage">
          ${kicker ? `<div class="hf-kicker hf-stick-kicker" data-hf-in>${kicker}</div>` : ""}
          <h1 class="hf-h1 hf-stick-headline" data-hf-in>${headline}</h1>
          <div class="hf-stick-canvas" data-hf-hero>
            <svg viewBox="0 0 900 900" aria-hidden="true">
              ${sharedDefs}
              <polygon points="450,52 150,530 750,530" fill="url(#warm-cone)"/>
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
                ${renderStickmanCharacterSvg({ x: 300, y: 455, pose: "standing_focus", scale: 1.18, roleId: "stick-water" })}
              </g>
            </svg>
          </div>
        </div>`;

    case "cliff_climb": {
      const steps =
        spec.bullets.length > 0
          ? spec.bullets.slice(0, 4)
          : ["TRABAJO", "DISCIPLINA", "PROCESO", "ÉXITO"];
      return `
        <div class="hf-stick-stage">
          ${kicker ? `<div class="hf-kicker hf-stick-kicker" data-hf-in>${kicker}</div>` : ""}
          <h2 class="hf-h2 hf-stick-headline" data-hf-in>${headline}</h2>
          <div class="hf-stick-canvas" data-hf-hero>
            <svg viewBox="0 0 900 900" aria-hidden="true">
              ${sharedDefs}
              <polygon points="555,140 900,140 900,860 515,860" fill="#18181b" stroke="#3f3f46" stroke-width="3"/>
              <path d="M0 780 L515 780 L515 860 L0 860 Z" fill="#111115"/>
              <line x1="650" y1="140" x2="650" y2="55" stroke="#e4e4e7" stroke-width="4"/>
              <polygon points="650,58 725,78 650,100" fill="#ef4444"/>
              ${steps
                .map((st, idx) => {
                  const yPos = 665 - idx * 145;
                  return `<text x="580" y="${yPos}" fill="#a1a1aa" font-family="Inter,sans-serif" font-size="23" font-weight="700" letter-spacing="3">${esc(st.slice(0, 18).toUpperCase())}</text>`;
                })
                .join("")}
              <g filter="url(#stick-glow)">
                ${renderStickmanCharacterSvg({ x: 115, y: 715, pose: "watching", scale: 0.92, hideProp: true, roleId: "crowd-1" })}
                ${renderStickmanCharacterSvg({ x: 200, y: 715, pose: "watching", scale: 0.92, hideProp: true, roleId: "crowd-2" })}
                ${renderStickmanCharacterSvg({ x: 285, y: 715, pose: "watching", scale: 0.92, hideProp: true, roleId: "crowd-3" })}
                ${renderStickmanCharacterSvg({ x: 470, y: 390, pose: "climbing", scale: 1.45, roleId: "stick-climber" })}
              </g>
            </svg>
            <div class="hf-stick-anchor">${anchor}</div>
          </div>
        </div>`;
    }

    case "spotlight_desk":
    default: {
      const soloPose: StickmanPose = spec.leftPose ?? "typing";
      return `
        <div class="hf-stick-stage">
          ${kicker ? `<div class="hf-kicker hf-stick-kicker" data-hf-in>${kicker}</div>` : ""}
          <h1 class="hf-h1 hf-stick-headline" data-hf-in>${headline}</h1>
          <div class="hf-stick-canvas" data-hf-hero>
            <svg viewBox="0 0 900 900" aria-hidden="true">
              ${sharedDefs}
              <polygon points="450,52 140,720 760,720" fill="url(#warm-cone)"/>
              ${renderLampFixture(450, 42)}
              <rect x="0" y="690" width="900" height="210" fill="#141418"/>
              <line x1="0" y1="690" x2="900" y2="690" stroke="#3f3f46" stroke-width="3"/>
              <g filter="url(#stick-glow)">
                ${renderStickmanCharacterSvg({ x: 410, y: 585, pose: soloPose, scale: 1.75, roleId: "stick-solo" })}
              </g>
              ${spec.topBubble ? renderSpeechBubble(430, 385, spec.topBubble) : ""}
            </svg>
          </div>
        </div>`;
    }
  }
}
