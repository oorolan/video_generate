import type {
  StickmanMood,
  StickmanOutfitAccessory,
  StickmanPose,
} from "./schemas.js";

function escAttr(raw: string | undefined | null): string {
  if (!raw) return "";
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isDarkHexColor(hex: string): boolean {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length !== 6 && clean.length !== 3) return false;
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  return (0.299 * r + 0.587 * g + 0.114 * b) < 110;
}

export function resolveMouthPath(mood: StickmanMood): string {
  switch (mood) {
    case "triumph":
      return "M-5.5 7.5 Q0 13 5.5 7.5";
    case "awe":
      return "M-2.8 8.5 A2.8 3.2 0 1 0 2.8 8.5 A2.8 3.2 0 1 0 -2.8 8.5";
    case "sorrow":
    case "anxious":
      return "M-5 11.2 Q0 7.2 5 11.2";
    case "angry":
      return "M-5.2 10.6 L0 8.6 L5.2 10.6";
    case "strain":
      return "M-5.5 9.2 L5.5 9.2 M-3.5 11 L3.5 11";
    case "determined":
      return "M-4.5 9.5 Q0 8.8 4.8 9.2";
    case "sleepy":
      return "M-2.5 9.5 Q0 10.5 2.5 9.5";
    case "focused":
      return "M-4.2 9.4 L4.2 9.4";
    case "neutral":
    default:
      return "M-4.2 9 Q0 11 4.2 9";
  }
}

/**
 * Expressive modular face rig with mobile pupils, directional nose, expressive brows,
 * mood-driven vector mouth, and automatic light/dark contrast adaptation.
 */
export function renderFaceRigV2Svg(
  mood: StickmanMood,
  lookDir: -1 | 0 | 1 = 0,
  bodyColor = "#f8fafc",
): string {
  const darkBody = isDarkHexColor(bodyColor);
  const ink = darkBody ? "#f8fafc" : "#0b0b0f";
  const sclera = darkBody ? "#18181b" : "#ffffff";
  const pupilFill = darkBody ? "#facc15" : "#0b0b0f";
  const pupilDx = lookDir * 1.1;
  const noseDir = lookDir < 0 ? -1 : 1;
  const eyeY = -1.6;
  const browY = -7.6;

  return `<g data-joint="face" data-mood="${mood}" data-look="${lookDir}" data-ink="${ink}" opacity="0.96">
    <ellipse data-face="eye_l" cx="-6.2" cy="${eyeY}" rx="3.1" ry="3.4" fill="${sclera}" stroke="${ink}" stroke-width="1.2"/>
    <ellipse data-face="eye_r" cx="6.2" cy="${eyeY}" rx="3.1" ry="3.4" fill="${sclera}" stroke="${ink}" stroke-width="1.2"/>
    <circle data-face="pupil_l" cx="${(-6.2 + pupilDx).toFixed(1)}" cy="${eyeY}" r="1.7" fill="${pupilFill}"/>
    <circle data-face="pupil_r" cx="${(6.2 + pupilDx).toFixed(1)}" cy="${eyeY}" r="1.7" fill="${pupilFill}"/>
    <line data-face="brow_l" x1="-10.2" y1="${browY}" x2="-2.4" y2="${browY}" stroke="${ink}" stroke-width="2.1" stroke-linecap="round"/>
    <line data-face="brow_r" x1="2.4" y1="${browY}" x2="10.2" y2="${browY}" stroke="${ink}" stroke-width="2.1" stroke-linecap="round"/>
    <path data-face="nose" d="M0 0.2 L${(noseDir * 2.1).toFixed(1)} 3.8 Q${(noseDir * 0.4).toFixed(1)} 5.1 ${(-noseDir * 1.1).toFixed(1)} 4.4" fill="none" stroke="${ink}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
    <path data-face="mouth" d="${resolveMouthPath(mood)}" fill="none" stroke="${ink}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
    <path data-face="sweat" d="M16 -10 Q20 -4 16 1 Q12 -4 16 -10 Z" fill="#38bdf8" opacity="${mood === "strain" || mood === "anxious" ? "0.9" : "0"}"/>
  </g>`;
}

/**
 * Renders original modular outfit/prop SVG overlays bound cleanly to head, torso, or hands.
 */
export function renderOutfitLayerSvg(
  accessory: StickmanOutfitAccessory,
  attachTo: "head" | "torso" | "hand",
  accentColor = "#facc15",
): string {
  const accent = escAttr(accentColor || "#facc15");

  if (attachTo === "head") {
    switch (accessory) {
      case "crown":
        return `<g data-accessory="crown" transform="translate(0, -19)">
          <path d="M-14 3 L-16 -14 L-6 -5 L0 -18 L6 -5 L16 -14 L14 3 Z" fill="${accent}" stroke="#0b0b0f" stroke-width="2.2" stroke-linejoin="round"/>
          <circle cx="0" cy="-7" r="2.2" fill="#ef4444"/>
        </g>`;
      case "fallen_crown":
        return `<g data-accessory="fallen_crown" transform="translate(6, -18) rotate(22)">
          <path d="M-12 3 L-13 -11 L-4 -4 L0 -14 L5 -4 L13 -11 L12 3 Z" fill="${accent}" stroke="#0b0b0f" stroke-width="2" stroke-linejoin="round"/>
        </g>`;
      case "halo_aura":
        return `<g data-accessory="halo_aura" transform="translate(0, -29)">
          <ellipse cx="0" cy="0" rx="18" ry="5.5" fill="none" stroke="#fde047" stroke-width="3.2" filter="url(#stick-glow)"/>
          <ellipse cx="0" cy="0" rx="18" ry="5.5" fill="none" stroke="#ffffff" stroke-width="1.2" opacity="0.8"/>
        </g>`;
      case "dark_horns_aura":
        return `<g data-accessory="dark_horns_aura">
          <path d="M-13 -14 Q-22 -27 -16 -34 Q-9 -24 -7 -17 Z" fill="#18181b" stroke="${accent}" stroke-width="1.8"/>
          <path d="M13 -14 Q22 -27 16 -34 Q9 -24 7 -17 Z" fill="#18181b" stroke="${accent}" stroke-width="1.8"/>
        </g>`;
      case "cap":
        return `<g data-accessory="cap" transform="translate(0, -10)">
          <path d="M-19 2 A19 14 0 0 1 19 2 Z" fill="${accent}" stroke="#0b0b0f" stroke-width="2.2"/>
          <path d="M-6 2 L27 5 Q24 9 14 8 L-6 5 Z" fill="${accent}" stroke="#0b0b0f" stroke-width="2"/>
        </g>`;
      case "headband":
        return `<g data-accessory="headband">
          <path d="M-19 -6 Q0 -12 19 -6" fill="none" stroke="${accent}" stroke-width="6" stroke-linecap="round"/>
          <g data-joint="headband_tail" data-tx="-18" data-ty="-6" transform="translate(-18, -6)">
            <path d="M0 0 L-13 -7 M0 2 L-11 7" fill="none" stroke="${accent}" stroke-width="3.6" stroke-linecap="round"/>
          </g>
        </g>`;
      case "glasses":
        return `<g data-accessory="glasses" transform="translate(0, -1.6)">
          <rect x="-11.5" y="-4" width="9.5" height="7" rx="2" fill="rgba(56,189,248,0.16)" stroke="#0b0b0f" stroke-width="1.8"/>
          <rect x="2" y="-4" width="9.5" height="7" rx="2" fill="rgba(56,189,248,0.16)" stroke="#0b0b0f" stroke-width="1.8"/>
          <line x1="-2" y1="-0.8" x2="2" y2="-0.8" stroke="#0b0b0f" stroke-width="1.8"/>
        </g>`;
      default:
        return "";
    }
  }

  if (attachTo === "torso") {
    switch (accessory) {
      case "royal_robe":
        return `<g data-accessory="royal_robe">
          <path d="M-10 -50 L10 -50 L18 12 L-18 12 Z" fill="${accent}" opacity="0.92" stroke="#0b0b0f" stroke-width="2.4" stroke-linejoin="round"/>
          <path d="M-10 -50 L9 6" stroke="#ffffff" stroke-width="3.2" opacity="0.55" stroke-linecap="round"/>
        </g>`;
      case "shadow_cloak":
        return `<g data-accessory="shadow_cloak">
          <path d="M-13 -50 Q0 -56 13 -50 L24 14 L12 6 L0 16 L-12 6 L-24 14 Z" fill="#18181b" stroke="${accent}" stroke-width="2" stroke-linejoin="round"/>
        </g>`;
      case "suit_tie":
        return `<g data-accessory="suit_tie">
          <path d="M-9.5 -50 L9.5 -50 L11 10 L-11 10 Z" fill="#1e293b" stroke="#0b0b0f" stroke-width="2.2"/>
          <polygon points="-2.5,-48 2.5,-48 3.5,-22 0,-15 -3.5,-22" fill="${accent}"/>
        </g>`;
      case "hoodie":
        return `<g data-accessory="hoodie">
          <path d="M-11 -50 L11 -50 L13 8 L-13 8 Z" fill="${accent}" stroke="#0b0b0f" stroke-width="2.2"/>
          <line x1="-3.5" y1="-44" x2="-3.5" y2="-28" stroke="#f8fafc" stroke-width="1.8" stroke-linecap="round"/>
          <line x1="3.5" y1="-44" x2="3.5" y2="-28" stroke="#f8fafc" stroke-width="1.8" stroke-linecap="round"/>
        </g>`;
      case "apron":
        return `<g data-accessory="apron">
          <path d="M-8.5 -42 L8.5 -42 L11 14 L-11 14 Z" fill="#fafafa" stroke="#0b0b0f" stroke-width="2.2"/>
        </g>`;
      case "chains_shackles":
        return `<g data-accessory="chains_shackles" stroke="#71717a" stroke-width="3.2" fill="none">
          <path d="M-12 -32 Q0 -16 12 -32" stroke-dasharray="4 3"/>
          <path d="M-11 -10 Q0 4 11 -10" stroke-dasharray="4 3"/>
        </g>`;
      default:
        return "";
    }
  }

  // Hand-held accessories
  switch (accessory) {
    case "sword_shield":
      return `<g data-accessory="sword_shield" transform="translate(0, 22)">
        <line x1="0" y1="6" x2="18" y2="-32" stroke="#e4e4e7" stroke-width="4" stroke-linecap="round"/>
        <line x1="-5" y1="-2" x2="7" y2="4" stroke="${accent}" stroke-width="3.5" stroke-linecap="round"/>
      </g>`;
    case "scroll_book":
      return `<g data-accessory="scroll_book" transform="translate(0, 22)">
        <rect x="-8" y="-6" width="16" height="14" rx="2" fill="#fef3c7" stroke="#0b0b0f" stroke-width="2"/>
        <line x1="-4" y1="-1" x2="4" y2="-1" stroke="#78350f" stroke-width="1.6"/>
        <line x1="-4" y1="3" x2="4" y2="3" stroke="#78350f" stroke-width="1.6"/>
      </g>`;
    case "staff":
      return `<g data-accessory="staff" transform="translate(2, 22)">
        <line x1="0" y1="-44" x2="0" y2="42" stroke="#92400e" stroke-width="4" stroke-linecap="round"/>
        <circle cx="0" cy="-46" r="5" fill="${accent}" stroke="#0b0b0f" stroke-width="1.8"/>
      </g>`;
    case "briefcase":
      return `<g data-accessory="briefcase" transform="translate(0, 28)">
        <rect x="-11" y="-6" width="22" height="15" rx="3" fill="#27272a" stroke="#0b0b0f" stroke-width="2"/>
        <path d="M-4 -6 L-4 -10 L4 -10 L4 -6" fill="none" stroke="${accent}" stroke-width="2"/>
      </g>`;
    default:
      return "";
  }
}

export interface StickmanLimbSpec {
  torsoAngle: number;
  headY: number;
  headTilt: number;
  shoulderL: number;
  elbowL: number;
  shoulderR: number;
  elbowR: number;
  hipL: number;
  kneeL: number;
  hipR: number;
  kneeR: number;
  crouchY: number;
  backpack?: boolean;
  stressMarks?: boolean;
}

function segmentCapsuleSvg(len: number, widthCore: number, fill: string, roleTag = ""): string {
  const r = widthCore / 2;
  const tag = roleTag ? ` data-limb-cap="${roleTag}"` : "";
  return `<rect${tag} x="${-r}" y="${-r}" width="${widthCore}" height="${len + widthCore}" rx="${r}" fill="${fill}"/>`;
}

/**
 * Emits a two-pass exterior-contoured Stickman skeleton:
 * Pass 1 (`data-layer="outline"`) draws expanded rounded silhouette strokes underneath;
 * Pass 2 (`data-layer="fill"`) draws seamless colored limbs with zero internal joint lines.
 */
export function renderTwoPassStickmanBody(opts: {
  spec: StickmanLimbSpec;
  pose: StickmanPose;
  mood: StickmanMood;
  bodyColor: string;
  accentColor: string;
  accessories: StickmanOutfitAccessory[];
  lookDir: -1 | 0 | 1;
  propHtml?: string;
}): string {
  const k = opts.spec;
  const pad = 6.5;
  const outlineFill = "#0b0b0f";
  const bodyFill =
    opts.bodyColor && opts.bodyColor !== "#f8fafc"
      ? escAttr(opts.bodyColor)
      : "url(#stick-limb-grad)";
  const headFill =
    opts.bodyColor && opts.bodyColor !== "#f8fafc"
      ? escAttr(opts.bodyColor)
      : "url(#stick-head-grad)";

  const headAccHtml = opts.accessories
    .map((a) => renderOutfitLayerSvg(a, "head", opts.accentColor))
    .join("");
  const torsoAccHtml = opts.accessories
    .map((a) => renderOutfitLayerSvg(a, "torso", opts.accentColor))
    .join("");
  const handAccHtml = opts.accessories
    .map((a) => renderOutfitLayerSvg(a, "hand", opts.accentColor))
    .join("");

  const renderSkeletonPass = (pass: "outline" | "fill"): string => {
    const isOut = pass === "outline";
    const wPad = isOut ? pad : 0;
    const f = isOut ? outlineFill : bodyFill;
    const hFill = isOut ? outlineFill : headFill;
    const footRx = isOut ? 14 : 11;
    const footRy = isOut ? 8.5 : 5.5;
    const handR = isOut ? 7.5 : 4.5;
    const headR = isOut ? 23 : 19.5;
    const torsoW = 15 + wPad;
    const torsoH = 66 + wPad;

    const capTag = isOut ? "" : "fill";
    return `<g data-layer="${pass}">
      <g data-joint="crouch" data-tx="0" data-ty="${k.crouchY}" transform="translate(0, ${k.crouchY})">
        <g data-role="part" data-joint="leg_l" data-tx="-5" data-ty="6" transform="translate(-5, 6) rotate(${k.hipL})">
          ${segmentCapsuleSvg(28, 10.5 + wPad, f, capTag)}
          <g data-role="part" data-joint="shin_l" data-tx="0" data-ty="28" transform="translate(0, 28) rotate(${k.kneeL})">
            ${segmentCapsuleSvg(26, 9.5 + wPad, f, capTag)}
            <ellipse cx="-4" cy="28" rx="${footRx}" ry="${footRy}" fill="${f}"/>
          </g>
        </g>
        <g data-role="part" data-joint="leg_r" data-tx="5" data-ty="6" transform="translate(5, 6) rotate(${k.hipR})">
          ${segmentCapsuleSvg(28, 10.5 + wPad, f, capTag)}
          <g data-role="part" data-joint="shin_r" data-tx="0" data-ty="28" transform="translate(0, 28) rotate(${k.kneeR})">
            ${segmentCapsuleSvg(26, 9.5 + wPad, f, capTag)}
            <ellipse cx="4" cy="28" rx="${footRx}" ry="${footRy}" fill="${f}"/>
          </g>
        </g>
        <g data-role="part" data-joint="torso" data-tx="0" data-ty="0" transform="rotate(${k.torsoAngle})">
          ${
            k.backpack && isOut
              ? `<rect x="3" y="-47" width="22" height="40" rx="8" fill="${outlineFill}"/>`
              : k.backpack
                ? `<rect x="6" y="-44" width="16" height="34" rx="6" fill="#52525b"/>`
                : ""
          }
          <rect${isOut ? "" : ' data-limb-cap="torso"'} x="${-torsoW / 2}" y="${-52 - wPad / 2}" width="${torsoW}" height="${torsoH}" rx="${torsoW / 2}" fill="${f}"/>
          ${!isOut ? torsoAccHtml : ""}
          <g data-role="part" data-joint="arm_l" data-tx="-3" data-ty="-40" transform="translate(-3, -40) rotate(${k.shoulderL})">
            ${segmentCapsuleSvg(24, 9.2 + wPad, f, capTag)}
            <g data-role="part" data-joint="forearm_l" data-tx="0" data-ty="24" transform="translate(0, 24) rotate(${k.elbowL})">
              ${segmentCapsuleSvg(22, 8.5 + wPad, f, capTag)}
              <circle cx="0" cy="22" r="${handR}" fill="${f}"/>
            </g>
          </g>
          <g data-role="part" data-joint="arm_r" data-tx="3" data-ty="-40" transform="translate(3, -40) rotate(${k.shoulderR})">
            ${segmentCapsuleSvg(24, 9.2 + wPad, f, capTag)}
            <g data-role="part" data-joint="forearm_r" data-tx="0" data-ty="24" transform="translate(0, 24) rotate(${k.elbowR})">
              ${segmentCapsuleSvg(22, 8.5 + wPad, f, capTag)}
              <circle cx="0" cy="22" r="${handR}" fill="${f}"/>
              ${!isOut ? handAccHtml : ""}
            </g>
          </g>
          <g data-role="part" data-joint="head" data-tx="0" data-ty="${k.headY}" transform="translate(0, ${k.headY}) rotate(${k.headTilt})">
            <circle${isOut ? "" : ' data-limb-cap="head"'} cx="0" cy="0" r="${headR}" fill="${hFill}"/>
            ${!isOut ? renderFaceRigV2Svg(opts.mood, opts.lookDir, opts.bodyColor) : ""}
            ${!isOut ? headAccHtml : ""}
            ${
              !isOut
                ? `<g data-joint="stress_marks" class="hf-stress-sparks" stroke="#e4e4e7" stroke-width="2.6" stroke-linecap="round" opacity="${k.stressMarks ? "1" : "0"}">
                    <line x1="-26" y1="-16" x2="-34" y2="-24"/>
                    <line x1="-30" y1="-4" x2="-40" y2="-5"/>
                    <line x1="-18" y1="-25" x2="-23" y2="-35"/>
                  </g>`
                : ""
            }
          </g>
          ${!isOut && opts.propHtml ? opts.propHtml : ""}
        </g>
      </g>
    </g>`;
  };

  return `${renderSkeletonPass("outline")}${renderSkeletonPass("fill")}`;
}
