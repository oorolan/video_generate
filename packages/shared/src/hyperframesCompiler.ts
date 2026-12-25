import type {
  HyperframesBlockType,
  HyperframesSceneSpec,
  HyperframesThemeId,
  RemotionSceneProp,
  RemotionVideoProps,
  WordTiming,
} from "./schemas.js";
import { extractAnchorPhraseFromText, resolvePhraseTriggerFrame } from "./speechSync.js";
import { renderStickmanCompositionHtml, renderStickmanRuntimeJs } from "./stickmanRig.js";
import { sanitizeVectorSvg } from "./svg.js";

export interface HyperframesTextBox {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  alpha?: number;
}

/**
 * Automated visual readcheck gate (adapted from MIT-licensed `doorlessai/explainer-video`)
 * verifying rendered text boxes stay inside frame bounds and never accidentally collide.
 */
export function detectHyperframesBoxCollisions(
  boxes: HyperframesTextBox[],
  width: number,
  height: number,
  edgePad = 14,
): string[] {
  const issues: string[] = [];
  const visible = boxes.filter((b) => (b.alpha ?? 1) >= 0.45 && b.x1 > b.x0 && b.y1 > b.y0);

  for (const b of visible) {
    if (b.x0 < edgePad || b.x1 > width - edgePad || b.y0 < edgePad || b.y1 > height - edgePad) {
      issues.push(
        `Texto fuera de marco ("${b.text.slice(0, 28)}"): (${Math.round(b.x0)},${Math.round(b.y0)})-(${Math.round(b.x1)},${Math.round(b.y1)}) en ${width}x${height}`,
      );
    }
  }

  for (let i = 0; i < visible.length; i++) {
    for (let j = i + 1; j < visible.length; j++) {
      const a = visible[i]!;
      const b = visible[j]!;
      const ix0 = Math.max(a.x0, b.x0);
      const iy0 = Math.max(a.y0, b.y0);
      const ix1 = Math.min(a.x1, b.x1);
      const iy1 = Math.min(a.y1, b.y1);
      const inter = Math.max(0, ix1 - ix0) * Math.max(0, iy1 - iy0);
      if (inter <= 0) continue;
      const areaA = Math.max(1, (a.x1 - a.x0) * (a.y1 - a.y0));
      const areaB = Math.max(1, (b.x1 - b.x0) * (b.y1 - b.y0));
      const ratio = inter / Math.min(areaA, areaB);
      if (ratio >= 0.22) {
        issues.push(
          `Colisión de texto (${Math.round(ratio * 100)}%): "${a.text.slice(0, 22)}" vs "${b.text.slice(0, 22)}"`,
        );
      }
    }
  }

  return issues;
}

export interface RenderHyperframesHtmlParams {
  props: RemotionVideoProps;
  rewriteAssetUrl?: (uri: string) => string;
  gsapInlineCode?: string;
  gsapScriptSrc?: string;
  /** Omit `<audio>` element when FFmpeg muxes master narration + ducked music post-render. */
  includeAudioElement?: boolean;
}

export interface RenderedHyperframesHtml {
  html: string;
  durationSec: number;
  warnings: string[];
}

function escapeHtml(raw: string | undefined | null): string {
  if (!raw) return "";
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHex(color: string | undefined, fallback = "#38BDF8"): string {
  const trimmed = (color || "").trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : fallback;
}

function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function inferDefaultSpec(
  scene: RemotionSceneProp,
  index: number,
  theme?: HyperframesThemeId,
): HyperframesSceneSpec {
  const rawSpoken = (scene.spokenText || scene.overlayText || `Escena ${index + 1}`).trim();
  const words = rawSpoken.split(/\s+/).filter(Boolean);
  const headline = (scene.overlayText || words.slice(0, 6).join(" ") || `Paso ${index + 1}`).slice(0, 96);
  const subline = words.length > 6 ? words.slice(6, 22).join(" ") : undefined;
  const hasSvg = Boolean(scene.animation?.svgMarkup || scene.animation?.sceneBackgroundSvg);
  const hasMedia = Boolean(scene.assetUrl && (scene.assetType === "image" || scene.assetType === "video"));

  if (theme === "stickman_mentality") {
    let blockType: HyperframesBlockType = "spotlight_desk";
    if (/\b(vs\.?|contra|iniciador|terminador|motivaci[oó]n|disciplina|perfeccionista|acci[oó]n|sobrepens|overthink|doer|ejecutor|alarma|despertar|antes|despu[eé]s)\b/i.test(rawSpoken)) {
      blockType = "stacked_split";
    } else if (/\b(domin[oó]|efecto compuesto|cadena|peque[nñ]a acci[oó]n|bola de nieve)\b/i.test(rawSpoken)) {
      blockType = "domino_chain";
    } else if (/\b(multitud|masa|reban[oó]|todo el mundo|mayoria|mayor[ií]a|romper|destacar|sobresalir)\b/i.test(rawSpoken) && !/\bescal/i.test(rawSpoken)) {
      blockType = "crowd_breakout";
    } else if (/\b(balanza|placer inmediato|recompensa|sacrificio|equilibrio|costo|beneficio)\b/i.test(rawSpoken)) {
      blockType = "scale_balance";
    } else if (/\b(t[uú]nel|foco|concentraci[oó]n|ruido|distracci[oó]n|enfoque absoluto)\b/i.test(rawSpoken)) {
      blockType = "tunnel_focus";
    } else if (/\b(ra[ií]ces?|bamb[uú]|invisible|subterr[aá]ne|paciencia|proceso|nada pasa|tiempo)\b/i.test(rawSpoken)) {
      blockType = "iceberg_roots";
    } else if (/\b(cima|escalar|acantilado|[eé]xito|multitud|meta|pelda[nñ]o|subir|bandera)\b/i.test(rawSpoken)) {
      blockType = "cliff_climb";
    } else {
      const cycle: HyperframesBlockType[] = [
        "stacked_split",
        "versus_split",
        "iceberg_roots",
        "cliff_climb",
        "domino_chain",
        "crowd_breakout",
        "scale_balance",
        "tunnel_focus",
        "spotlight_desk",
      ];
      blockType = cycle[index % cycle.length]!;
    }
    const useBedroom = /\b(alarma|dormir|cama|despertar|posponer|snooze|ma[nñ]ana)\b/i.test(rawSpoken);
    const useFinance = /\b(dinero|ahorr|invers|riqueza|deuda|pobre|rico|gast|banco|negocio)\b/i.test(rawSpoken);
    const useSocial = /\b(red(es)?|celular|tel[eé]fono|notificaci|ansiedad social)\b/i.test(rawSpoken);
    const useGym = /\b(gimnasio|entrenar|m[uú]sculo|ejercicio|disciplina f[ií]sica)\b/i.test(rawSpoken);
    const env = useBedroom
      ? "bedroom"
      : useFinance
        ? "finance"
        : useSocial
          ? "social"
          : useGym
            ? "gym"
            : "desk";
    const pivotPhrase = scene.animation?.triggerPhrase || extractAnchorPhraseFromText(rawSpoken);
    const rawKicker = scene.chapterTitle || `ESCENA ${index + 1}`;
    const kicker =
      headline.toUpperCase().includes(rawKicker.toUpperCase())
        ? `ESCENA ${index + 1}`
        : rawKicker.slice(0, 42);
    return {
      sceneId: scene.id,
      blockType,
      kicker,
      headline,
      subline,
      accentColor: safeHex(scene.animation?.accentColor, "#22D3EE"),
      metrics: [],
      bullets: [],
      environment: env,
      metricLabel: useFinance ? "RIESGO" : "IMPACTO",
      calloutTag: useBedroom ? "POSPONER" : undefined,
      counterSteps: useBedroom ? ["×1", "×2", "×3", "×4", "×5"] : undefined,
      pivotPhrase,
      cameraFraming:
        blockType === "cliff_climb"
          ? "tracking"
          : blockType === "tunnel_focus" || blockType === "domino_chain"
            ? "punch_in"
            : index % 4 === 2
              ? "close_up"
              : "medium",
      actionIntensity: 1,
      leftPose:
        blockType === "stacked_split"
          ? useBedroom
            ? "lying_bed"
            : "sitting_anxious"
          : blockType === "versus_split"
            ? "digging"
            : blockType === "domino_chain"
              ? "pushing_domino"
              : blockType === "scale_balance"
                ? "balancing"
                : blockType === "tunnel_focus"
                  ? "walking"
                  : "standing_focus",
      rightPose:
        blockType === "stacked_split"
          ? useBedroom
            ? "drinking_water"
            : useGym
              ? "lifting"
              : "standing_focus"
          : blockType === "versus_split"
            ? "digging"
            : blockType === "crowd_breakout"
              ? "standing_focus"
              : "standing_focus",
      endLeftPose:
        blockType === "domino_chain" || blockType === "scale_balance"
          ? "celebrating"
          : blockType === "tunnel_focus"
            ? "standing_focus"
            : blockType === "versus_split"
              ? "exhausted"
              : undefined,
      endRightPose:
        blockType === "crowd_breakout" ? "sprinting" : undefined,
    };
  }

  let blockType: HyperframesBlockType = "typography_hero";
  if (hasSvg) blockType = "svg_stage_beat";
  else if (hasMedia) blockType = "broll_split";
  else if (scene.animation?.infographicData && scene.animation.infographicData.length > 0) {
    blockType = "stat_callout";
  } else if (index % 3 === 1) {
    blockType = "ui_feature_card";
  }

  return {
    sceneId: scene.id,
    blockType,
    kicker: `${String(index + 1).padStart(2, "0")} / ${scene.chapterTitle || "ESCENA"}`.slice(0, 42),
    headline,
    subline,
    accentColor: safeHex(scene.animation?.accentColor, index % 2 === 0 ? "#38BDF8" : "#FACC15"),
    metrics: (scene.animation?.infographicData ?? []).slice(0, 3).map((d) => ({
      label: d.label,
      value: `${d.value}${d.unit ?? ""}`,
    })),
    bullets: subline ? [subline.slice(0, 88)] : [],
  };
}

function renderBlockMarkup(
  scene: RemotionSceneProp,
  spec: HyperframesSceneSpec,
  startSec: number,
  durationSec: number,
  rewriteAssetUrl: (uri: string) => string,
  warnings: string[],
): string {
  const accent = safeHex(spec.accentColor, "#38BDF8");
  const kicker = escapeHtml(spec.kicker || "");
  const headline = escapeHtml(spec.headline);
  const subline = escapeHtml(spec.subline || "");
  const [bgA, bgB] = scene.fallbackColors ?? ["#0f172a", "#1e1b4b"];
  const assetSrc = scene.assetUrl ? rewriteAssetUrl(scene.assetUrl) : "";

  const sanitizedSubject = scene.animation?.svgMarkup
    ? sanitizeVectorSvg(scene.animation.svgMarkup, {
        defaultViewBox: "0 0 800 800",
        preserveAspectRatio: "xMidYMid meet",
        idPrefix: `hf-${scene.id}-sub`,
        stripLayerBackdrop: true,
      })
    : null;
  if (scene.animation?.svgMarkup && !sanitizedSubject) {
    warnings.push(`SVG descartado en escena ${scene.id} al sanitizar.`);
  }

  const sanitizedBgSvg = scene.animation?.sceneBackgroundSvg
    ? sanitizeVectorSvg(scene.animation.sceneBackgroundSvg, {
        defaultViewBox: "0 0 1080 1920",
        preserveAspectRatio: "xMidYMid slice",
        idPrefix: `hf-${scene.id}-bg`,
      })
    : null;

  const sanitizedMidSvg = scene.animation?.midgroundSvg
    ? sanitizeVectorSvg(scene.animation.midgroundSvg, {
        defaultViewBox: "0 0 1080 1920",
        preserveAspectRatio: "xMidYMid slice",
        idPrefix: `hf-${scene.id}-mid`,
        stripLayerBackdrop: true,
      })
    : null;

  const sanitizedFgSvg = scene.animation?.foregroundSvg
    ? sanitizeVectorSvg(scene.animation.foregroundSvg, {
        defaultViewBox: "0 0 1080 1920",
        preserveAspectRatio: "xMidYMid slice",
        idPrefix: `hf-${scene.id}-fg`,
        stripLayerBackdrop: true,
      })
    : null;

  const mediaTag =
    assetSrc && (scene.assetType === "video" || scene.assetType === "image")
      ? scene.assetType === "video"
        ? `<video class="hf-media" src="${escapeHtml(assetSrc)}" muted playsinline preload="auto"></video>`
        : `<img class="hf-media" src="${escapeHtml(assetSrc)}" alt="${headline}" />`
      : "";

  const metricsHtml =
    spec.metrics.length > 0
      ? `<div class="hf-metrics">${spec.metrics
          .map(
            (m) =>
              `<div class="hf-metric-card" data-hf-stagger><div class="hf-metric-val">${escapeHtml(m.value)}</div><div class="hf-metric-lbl">${escapeHtml(m.label)}</div></div>`,
          )
          .join("")}</div>`
      : "";

  const bulletsHtml =
    spec.bullets.length > 0
      ? `<ul class="hf-bullets">${spec.bullets
          .map((b, idx) => `<li class="hf-bullet" data-hf-stagger><span class="hf-dot">${idx + 1}</span><span>${escapeHtml(b)}</span></li>`)
          .join("")}</ul>`
      : "";

  let inner = "";
  switch (spec.blockType) {
    case "svg_stage_beat":
      inner = `
        <div class="hf-split-col">
          ${kicker ? `<div class="hf-kicker" data-hf-in>${kicker}</div>` : ""}
          <h1 class="hf-h1" data-hf-in>${headline}</h1>
          ${subline ? `<p class="hf-sub" data-hf-in>${subline}</p>` : ""}
          <div class="hf-svg-stage" data-hf-hero>
            ${mediaTag ? `<div class="hf-svg-backdrop">${mediaTag}</div>` : ""}
            ${sanitizedMidSvg ? `<div class="hf-mid-svg">${sanitizedMidSvg}</div>` : ""}
            <div class="hf-svg-foreground">${sanitizedSubject || (!mediaTag && !sanitizedMidSvg ? `<div class="hf-orb-placeholder"></div>` : "")}</div>
            ${sanitizedFgSvg ? `<div class="hf-fg-svg">${sanitizedFgSvg}</div>` : ""}
          </div>
          ${bulletsHtml}
        </div>`;
      break;

    case "broll_split":
      inner = `
        <div class="hf-split-col">
          ${
            mediaTag
              ? `<div class="hf-broll-frame" data-hf-hero>${mediaTag}<div class="hf-broll-vignette"></div></div>`
              : sanitizedSubject || sanitizedMidSvg
                ? `<div class="hf-svg-stage" data-hf-hero>${sanitizedMidSvg ? `<div class="hf-mid-svg">${sanitizedMidSvg}</div>` : ""}<div class="hf-svg-foreground">${sanitizedSubject || ""}</div>${sanitizedFgSvg ? `<div class="hf-fg-svg">${sanitizedFgSvg}</div>` : ""}</div>`
                : `<div class="hf-broll-frame" data-hf-hero><div class="hf-orb-placeholder"></div><div class="hf-broll-vignette"></div></div>`
          }
          <div class="hf-glass-card" data-hf-in>
            ${kicker ? `<div class="hf-kicker">${kicker}</div>` : ""}
            <h2 class="hf-h2">${headline}</h2>
            ${subline ? `<p class="hf-sub">${subline}</p>` : ""}
          </div>
        </div>`;
      break;

    case "stat_callout":
      inner = `
        <div class="hf-center-stack">
          ${kicker ? `<div class="hf-kicker" data-hf-in>${kicker}</div>` : ""}
          <h2 class="hf-h2" data-hf-in>${headline}</h2>
          ${metricsHtml}
          ${subline ? `<p class="hf-sub" data-hf-in>${subline}</p>` : ""}
        </div>`;
      break;

    case "timeline_steps":
    case "ui_feature_card":
      inner = `
        <div class="hf-glass-window" data-hf-hero>
          <div class="hf-window-bar"><span></span><span></span><span></span></div>
          ${kicker ? `<div class="hf-kicker" data-hf-in>${kicker}</div>` : ""}
          <h2 class="hf-h2" data-hf-in>${headline}</h2>
          ${subline ? `<p class="hf-sub" data-hf-in>${subline}</p>` : ""}
          ${bulletsHtml}
          ${metricsHtml}
        </div>`;
      break;

    case "quote_frame":
      inner = `
        <div class="hf-center-stack">
          <div class="hf-quote-mark" data-hf-hero>“</div>
          <blockquote class="hf-h1" data-hf-in>${headline}</blockquote>
          ${kicker ? `<div class="hf-kicker" data-hf-in>${kicker}</div>` : ""}
        </div>`;
      break;

    case "evidence_board":
      inner = `
        <div class="hf-evidence-board">
          <div class="hf-evidence-spotlight"></div>
          <div class="hf-evidence-card" data-hf-hero>
            <div class="hf-evidence-pin"></div>
            ${
              mediaTag
                ? `<div class="hf-evidence-media">${mediaTag}</div>`
                : sanitizedSubject || sanitizedMidSvg
                  ? `<div class="hf-svg-stage">${sanitizedMidSvg ? `<div class="hf-mid-svg">${sanitizedMidSvg}</div>` : ""}<div class="hf-svg-foreground">${sanitizedSubject || ""}</div>${sanitizedFgSvg ? `<div class="hf-fg-svg">${sanitizedFgSvg}</div>` : ""}</div>`
                  : ""
            }
            <div class="hf-evidence-caption">
              ${kicker ? `<div class="hf-kicker" data-hf-in>${kicker}</div>` : ""}
              <h2 class="hf-h2" data-hf-in>${headline}</h2>
              ${subline ? `<p class="hf-sub" data-hf-in>${subline}</p>` : ""}
            </div>
          </div>
          <svg class="hf-connector-svg" viewBox="0 0 800 120" aria-hidden="true">
            <path d="M80 20 Q 400 110 720 35" fill="none" stroke="var(--scene-accent)" stroke-width="4" stroke-dasharray="10 8" stroke-linecap="round"/>
          </svg>
          ${bulletsHtml}
        </div>`;
      break;

    case "animated_counter":
      inner = `
        <div class="hf-center-stack">
          ${kicker ? `<div class="hf-kicker" data-hf-in>${kicker}</div>` : ""}
          <h2 class="hf-h2" data-hf-in>${headline}</h2>
          <div class="hf-metrics" data-hf-hero>
            ${(spec.metrics.length > 0 ? spec.metrics : [{ label: "IMPACTO", value: "100%" }])
              .map(
                (m) =>
                  `<div class="hf-metric-card hf-counter-card" data-hf-stagger><div class="hf-metric-val hf-counter-val" data-target-val="${escapeHtml(m.value)}">${escapeHtml(m.value)}</div><div class="hf-metric-lbl">${escapeHtml(m.label)}</div></div>`,
              )
              .join("")}
          </div>
          <div class="hf-accent-bar" data-hf-in></div>
          ${subline ? `<p class="hf-sub" data-hf-in>${subline}</p>` : ""}
        </div>`;
      break;

    case "stacked_split":
    case "versus_split":
    case "iceberg_roots":
    case "cliff_climb":
    case "spotlight_desk":
    case "domino_chain":
    case "crowd_breakout":
    case "scale_balance":
    case "tunnel_focus":
      inner = renderStickmanCompositionHtml(spec, kicker, headline);
      break;

    case "typography_hero":
    default:
      inner = `
        <div class="hf-center-stack">
          ${kicker ? `<div class="hf-kicker" data-hf-in>${kicker}</div>` : ""}
          <h1 class="hf-h1 hf-display" data-hf-hero>${headline}</h1>
          <div class="hf-accent-bar" data-hf-in></div>
          ${subline ? `<p class="hf-sub" data-hf-in>${subline}</p>` : ""}
          ${bulletsHtml}
        </div>`;
      break;
  }

  const showsDedicatedMediaCard =
    spec.blockType === "broll_split" ||
    spec.blockType === "evidence_board" ||
    spec.blockType === "svg_stage_beat";

  return `
    <section class="hf-scene" data-scene-id="${escapeHtml(scene.id)}" data-start="${startSec}" data-duration="${durationSec}" style="--scene-accent:${accent};--bg-a:${safeHex(bgA, "#0f172a")};--bg-b:${safeHex(bgB, "#1e1b4b")};">
      <div class="hf-bg-layer">
        ${mediaTag && !showsDedicatedMediaCard ? `<div class="hf-bg-media">${mediaTag}</div>` : ""}
        ${sanitizedBgSvg ? `<div class="hf-bg-svg">${sanitizedBgSvg}</div>` : ""}
        <div class="hf-grid-overlay"></div>
        <div class="hf-glow-orb"></div>
      </div>
      <div class="hf-scene-content">
        ${inner}
      </div>
    </section>`;
}

/**
 * Compiles a deterministic HTML/CSS/GSAP HyperFrames composition implementing the
 * `window.__hf` seekable timeline protocol, shared verbatim by both headless worker
 * MP4 rendering and browser Storyboard preview.
 */
export function renderHyperframesHtmlDocument(
  params: RenderHyperframesHtmlParams,
): RenderedHyperframesHtml {
  const { props } = params;
  const fps = Math.max(24, props.fps || 30);
  const width = Math.max(320, props.width || 1080);
  const height = Math.max(320, props.height || 1920);
  const durationSec = Math.max(1, Number((props.durationInFrames / fps).toFixed(3)));
  const rewriteAssetUrl = params.rewriteAssetUrl ?? ((u: string) => u);
  const warnings: string[] = [];

  const scenes: RemotionSceneProp[] =
    props.scenes.length > 0
      ? props.scenes
      : [
          {
            id: "scene-fallback",
            startFrame: 0,
            endFrame: props.durationInFrames,
            assetType: "gradient",
            assetUrl: "",
            fallbackColors: ["#0f172a", "#1e1b4b"],
            transition: "fade",
            pixelEffect: false,
            spokenText: props.title,
            overlayText: props.title,
          },
        ];

  const planById = new Map<string, HyperframesSceneSpec>();
  for (const item of props.hyperframesPlan ?? []) {
    planById.set(item.sceneId, item);
  }

  const theme: HyperframesThemeId = props.hyperframesTheme ?? "stickman_mentality";
  const timelineSpecs = scenes.map((sc, idx) => {
    const startSec = Number((sc.startFrame / fps).toFixed(3));
    const endSec = Math.max(startSec + 0.3, Number((sc.endFrame / fps).toFixed(3)));
    const spec = planById.get(sc.id) ?? inferDefaultSpec(sc, idx, theme);
    return {
      sceneId: sc.id,
      startSec,
      endSec,
      durationSec: Number((endSec - startSec).toFixed(3)),
      spec,
      scene: sc,
    };
  });

  const sectionsHtml = timelineSpecs
    .map((entry) =>
      renderBlockMarkup(entry.scene, entry.spec, entry.startSec, entry.durationSec, rewriteAssetUrl, warnings),
    )
    .join("\n");

  const captionWords: WordTiming[] = props.subtitlesEnabled === false ? [] : props.words ?? [];
  const audioSrc =
    params.includeAudioElement && props.audioUrl ? rewriteAssetUrl(props.audioUrl) : "";

  const gsapLoader = params.gsapInlineCode
    ? `<script>${params.gsapInlineCode}</script>`
    : `<script src="${escapeHtml(params.gsapScriptSrc || "/vendor/gsap.min.js")}"></script>`;

  const subPos = props.subtitleStyle?.position === "top" ? "top" : "bottom";
  const subAlignCss =
    subPos === "top"
      ? "top: 6.5%; bottom: auto;"
      : "bottom: 6.5%; top: auto;";
  const scenePadCss =
    subPos === "top"
      ? "padding: calc(var(--hf-height) * 0.16) calc(var(--hf-width) * 0.08) calc(var(--hf-height) * 0.08);"
      : "padding: calc(var(--hf-height) * 0.07) calc(var(--hf-width) * 0.08) calc(var(--hf-height) * 0.17);";

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=${width}, height=${height}, initial-scale=1" />
<title>${escapeHtml(props.title)}</title>
<style>
  :root {
    --hf-width: ${width}px;
    --hf-height: ${height}px;
    --hf-accent: ${safeHex(props.subtitleStyle?.highlightColor, "#FACC15")};
    --hf-text: ${safeHex(props.subtitleStyle?.textColor, "#FFFFFF")};
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: var(--hf-width);
    height: var(--hf-height);
    overflow: hidden;
    background: #050816;
    color: #f8fafc;
    font-family: Inter, "Segoe UI", system-ui, -apple-system, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  #hf-root {
    position: relative;
    width: var(--hf-width);
    height: var(--hf-height);
    overflow: hidden;
    background: #050816;
  }
  .hf-scene {
    position: absolute;
    inset: 0;
    opacity: 0;
    visibility: hidden;
    background: radial-gradient(120% 90% at 20% 10%, var(--bg-b) 0%, var(--bg-a) 55%, #030712 100%);
    display: flex;
    align-items: center;
    justify-content: center;
    ${scenePadCss}
  }
  .hf-bg-layer {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .hf-bg-svg {
    position: absolute;
    inset: 0;
    opacity: 0.36;
  }
  .hf-bg-svg svg { width: 100%; height: 100%; display: block; }
  .hf-bg-media {
    position: absolute;
    inset: 0;
    opacity: 0.34;
    filter: saturate(1.08) contrast(1.06);
  }
  .hf-bg-media::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, rgba(5, 8, 22, 0.72) 0%, rgba(5, 8, 22, 0.42) 50%, rgba(5, 8, 22, 0.85) 100%);
  }
  .hf-bg-media img, .hf-bg-media video { width: 100%; height: 100%; object-fit: cover; display: block; }
  .hf-grid-overlay {
    position: absolute;
    inset: -20%;
    background-image:
      linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px);
    background-size: 64px 64px;
    mask-image: radial-gradient(circle at 50% 45%, black 35%, transparent 80%);
  }
  .hf-glow-orb {
    position: absolute;
    width: 62%;
    aspect-ratio: 1;
    border-radius: 9999px;
    left: 19%;
    top: 14%;
    background: radial-gradient(circle, color-mix(in srgb, var(--scene-accent) 26%, transparent) 0%, transparent 70%);
    filter: blur(28px);
  }
  .hf-scene-content {
    position: relative;
    z-index: 2;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 28px;
  }
  .hf-center-stack, .hf-split-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 24px;
    width: 100%;
  }
  .hf-kicker {
    display: inline-flex;
    align-items: center;
    padding: 10px 22px;
    border-radius: 999px;
    font-size: calc(var(--hf-width) * 0.022);
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--scene-accent);
    background: rgba(15, 23, 42, 0.72);
    border: 1px solid color-mix(in srgb, var(--scene-accent) 45%, transparent);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
  }
  .hf-h1 {
    font-size: calc(min(var(--hf-width), var(--hf-height)) * 0.068);
    line-height: 1.06;
    font-weight: 800;
    letter-spacing: -0.025em;
    text-wrap: balance;
    text-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
  }
  .hf-h2 {
    font-size: calc(min(var(--hf-width), var(--hf-height)) * 0.05);
    line-height: 1.12;
    font-weight: 800;
    letter-spacing: -0.02em;
    text-wrap: balance;
  }
  .hf-sub {
    max-width: 88%;
    font-size: calc(min(var(--hf-width), var(--hf-height)) * 0.03);
    line-height: 1.38;
    color: #cbd5e1;
    font-weight: 500;
  }
  .hf-accent-bar {
    width: 140px;
    height: 7px;
    border-radius: 999px;
    background: linear-gradient(90deg, var(--scene-accent), #ffffff);
  }
  .hf-glass-window, .hf-glass-card {
    width: 100%;
    padding: 36px;
    border-radius: 28px;
    background: rgba(15, 23, 42, 0.72);
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow: 0 28px 64px rgba(0, 0, 0, 0.48);
    backdrop-filter: blur(18px);
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .hf-glass-window .hf-kicker, .hf-glass-card .hf-kicker {
    align-self: flex-start;
  }
  .hf-window-bar {
    display: flex;
    gap: 10px;
    margin-bottom: 6px;
  }
  .hf-window-bar span {
    width: 14px;
    height: 14px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.22);
  }
  .hf-window-bar span:first-child { background: #f87171; }
  .hf-window-bar span:nth-child(2) { background: #facc15; }
  .hf-window-bar span:nth-child(3) { background: #4ade80; }
  .hf-metrics {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 18px;
    width: 100%;
  }
  .hf-metric-card {
    padding: 24px 20px;
    border-radius: 22px;
    background: rgba(15, 23, 42, 0.78);
    border: 1px solid color-mix(in srgb, var(--scene-accent) 42%, transparent);
    text-align: center;
  }
  .hf-metric-val {
    font-size: calc(min(var(--hf-width), var(--hf-height)) * 0.062);
    font-weight: 800;
    color: var(--scene-accent);
    font-variant-numeric: tabular-nums;
  }
  .hf-metric-lbl {
    margin-top: 6px;
    font-size: calc(min(var(--hf-width), var(--hf-height)) * 0.023);
    color: #cbd5e1;
    font-weight: 600;
  }
  .hf-bullets {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: 100%;
    text-align: left;
  }
  .hf-bullet {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 16px 20px;
    border-radius: 18px;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.1);
    font-size: calc(min(var(--hf-width), var(--hf-height)) * 0.026);
    font-weight: 600;
  }
  .hf-dot {
    width: 34px;
    height: 34px;
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--scene-accent);
    color: #090d16;
    font-weight: 800;
    flex-shrink: 0;
  }
  .hf-svg-stage {
    position: relative;
    width: 100%;
    max-height: calc(var(--hf-height) * 0.44);
    aspect-ratio: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 24px;
    overflow: hidden;
  }
  .hf-svg-backdrop {
    position: absolute;
    inset: 0;
    opacity: 0.28;
    filter: blur(2px) saturate(1.1);
  }
  .hf-svg-foreground {
    position: relative;
    z-index: 2;
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .hf-mid-svg, .hf-fg-svg {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .hf-mid-svg { z-index: 1; opacity: 0.78; }
  .hf-fg-svg { z-index: 3; opacity: 0.88; }
  .hf-mid-svg svg, .hf-fg-svg svg { width: 100%; height: 100%; display: block; }
  .hf-svg-stage svg {
    width: 100%;
    height: 100%;
    filter: drop-shadow(0 24px 48px rgba(0, 0, 0, 0.5));
  }
  .hf-broll-frame {
    position: relative;
    width: 100%;
    height: calc(var(--hf-height) * 0.42);
    border-radius: 28px;
    overflow: hidden;
    border: 1px solid rgba(255, 255, 255, 0.18);
    box-shadow: 0 28px 64px rgba(0, 0, 0, 0.55);
  }
  .hf-media {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .hf-broll-vignette {
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, transparent 55%, rgba(5, 8, 22, 0.65) 100%);
  }
  .hf-orb-placeholder {
    width: 240px;
    height: 240px;
    border-radius: 999px;
    background: radial-gradient(circle at 30% 30%, var(--scene-accent), transparent 72%);
  }
  .hf-quote-mark {
    font-size: 140px;
    line-height: 0.6;
    color: var(--scene-accent);
    font-weight: 900;
  }
  .hf-evidence-board {
    position: relative;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 20px;
  }
  .hf-evidence-spotlight {
    position: absolute;
    inset: -12%;
    background: radial-gradient(circle at 50% 42%, transparent 25%, rgba(0, 0, 0, 0.58) 80%);
    pointer-events: none;
  }
  .hf-evidence-card {
    position: relative;
    width: 100%;
    padding: 32px;
    border-radius: 18px;
    background: rgba(24, 24, 27, 0.92);
    border: 2px solid color-mix(in srgb, var(--scene-accent) 60%, rgba(255,255,255,0.2));
    box-shadow: 0 28px 60px rgba(0, 0, 0, 0.62);
    transform: rotate(-0.8deg);
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .hf-evidence-pin {
    position: absolute;
    top: -12px;
    left: 50%;
    transform: translateX(-50%);
    width: 24px;
    height: 24px;
    border-radius: 999px;
    background: radial-gradient(circle at 35% 35%, #f87171, #b91c1c);
    box-shadow: 0 6px 14px rgba(0, 0, 0, 0.55);
    border: 2px solid rgba(255, 255, 255, 0.55);
  }
  .hf-evidence-media {
    width: 100%;
    height: calc(var(--hf-height) * 0.28);
    border-radius: 12px;
    overflow: hidden;
  }
  .hf-evidence-caption {
    display: flex;
    flex-direction: column;
    gap: 12px;
    align-items: flex-start;
  }
  .hf-connector-svg {
    width: 72%;
    height: 54px;
    opacity: 0.85;
  }
  /* Theme variants (Editorial Glass | Paper Halftone | Blueprint Tech | Documentary Board | Cosmos Vector) */
  #hf-root[data-hf-theme="paper_halftone"] .hf-scene {
    background: radial-gradient(120% 90% at 15% 10%, #fcf8ef 0%, #f4ede0 65%, #e7decb 100%);
    color: #18181b;
  }
  #hf-root[data-hf-theme="paper_halftone"] .hf-grid-overlay {
    background-image: radial-gradient(rgba(24, 24, 27, 0.14) 1.5px, transparent 1.5px);
    background-size: 26px 26px;
  }
  #hf-root[data-hf-theme="paper_halftone"] .hf-h1,
  #hf-root[data-hf-theme="paper_halftone"] .hf-h2 {
    color: #18181b;
    text-shadow: none;
  }
  #hf-root[data-hf-theme="paper_halftone"] .hf-sub {
    color: #3f3f46;
  }
  #hf-root[data-hf-theme="paper_halftone"] .hf-glass-window,
  #hf-root[data-hf-theme="paper_halftone"] .hf-glass-card,
  #hf-root[data-hf-theme="paper_halftone"] .hf-metric-card,
  #hf-root[data-hf-theme="paper_halftone"] .hf-evidence-card {
    background: #ffffff;
    color: #18181b;
    border: 2px solid #18181b;
    box-shadow: 10px 10px 0px #18181b;
  }
  #hf-root[data-hf-theme="paper_halftone"] .hf-bullet {
    background: #fef9c3;
    border: 1.5px solid #18181b;
    color: #18181b;
  }
  #hf-root[data-hf-theme="paper_halftone"] .hf-kicker {
    background: #facc15;
    color: #18181b;
    border: 2px solid #18181b;
    box-shadow: 4px 4px 0px #18181b;
  }
  #hf-root[data-hf-theme="paper_halftone"] .hf-metric-lbl { color: #3f3f46; }
  #hf-root[data-hf-theme="blueprint_tech"] .hf-scene {
    background: radial-gradient(120% 90% at 30% 15%, #113a6e 0%, #0b2545 60%, #06162b 100%);
    font-family: ui-monospace, "Cascadia Code", "Segoe UI", monospace;
  }
  #hf-root[data-hf-theme="blueprint_tech"] .hf-grid-overlay {
    background-image:
      linear-gradient(rgba(56, 189, 248, 0.16) 1px, transparent 1px),
      linear-gradient(90deg, rgba(56, 189, 248, 0.16) 1px, transparent 1px);
    background-size: 48px 48px;
    mask-image: none;
  }
  #hf-root[data-hf-theme="blueprint_tech"] .hf-glass-window,
  #hf-root[data-hf-theme="blueprint_tech"] .hf-glass-card,
  #hf-root[data-hf-theme="blueprint_tech"] .hf-metric-card {
    background: rgba(8, 28, 56, 0.84);
    border: 1.5px solid rgba(56, 189, 248, 0.55);
    border-radius: 10px;
  }
  #hf-root[data-hf-theme="documentary_board"] .hf-scene {
    background: radial-gradient(100% 90% at 50% 35%, #232127 0%, #141518 65%, #090a0d 100%);
  }
  #hf-root[data-hf-theme="documentary_board"] .hf-grid-overlay {
    background-image: radial-gradient(rgba(255, 255, 255, 0.06) 1px, transparent 1px);
    background-size: 20px 20px;
  }
  #hf-root[data-hf-theme="cosmos_vector"] .hf-scene {
    background: radial-gradient(110% 90% at 50% 15%, #2e1065 0%, #0b1026 55%, #030712 100%);
  }
  #hf-root[data-hf-theme="cosmos_vector"] .hf-glow-orb {
    width: 78%;
    left: 11%;
    top: 8%;
    background: radial-gradient(circle, rgba(56, 189, 248, 0.28) 0%, rgba(192, 132, 252, 0.14) 45%, transparent 72%);
  }
  .hf-stick-stage {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    text-align: center;
  }
  .hf-stick-top-pair {
    width: 100%;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
    align-items: end;
  }
  .hf-stick-side-label {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
  }
  .hf-stick-mini-sub {
    font-size: calc(var(--hf-width) * 0.017);
    letter-spacing: 0.22em;
    text-transform: uppercase;
    color: rgba(244, 244, 245, 0.55);
    font-weight: 700;
  }
  .hf-stick-canvas {
    position: relative;
    width: calc(var(--hf-width));
    margin-inline: calc(var(--hf-width) * -0.08);
    max-height: calc(var(--hf-height) * 0.62);
    aspect-ratio: 1;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .hf-stick-canvas-tall {
    max-height: calc(var(--hf-height) * 0.8);
    aspect-ratio: 900 / 1180;
  }
  .hf-tick-step { opacity: 0; }
  .hf-stick-bubble { opacity: 0; }
  .hf-stick-canvas svg {
    width: 100%;
    height: 100%;
    display: block;
  }
  .hf-stick-anchor {
    position: absolute;
    left: 50%;
    top: 34%;
    transform: translate(-50%, -50%);
    font-family: Georgia, "Times New Roman", serif;
    font-style: italic;
    font-size: calc(min(var(--hf-width), var(--hf-height)) * 0.036);
    color: rgba(255, 255, 255, 0.86);
    text-shadow: 0 2px 16px rgba(0, 0, 0, 0.9);
    pointer-events: none;
  }
  .hf-stick-headline {
    font-size: calc(min(var(--hf-width), var(--hf-height)) * 0.044);
    letter-spacing: 0.14em;
    text-transform: uppercase;
    font-weight: 800;
    line-height: 1.18;
  }
  .hf-stick-caption {
    font-size: calc(min(var(--hf-width), var(--hf-height)) * 0.025);
    color: rgba(228, 228, 231, 0.78);
  }
  #hf-root[data-hf-theme="stickman_mentality"] .hf-scene {
    background: radial-gradient(100% 75% at 50% 28%, #16161a 0%, #09090c 60%, #030305 100%);
    color: #fafafa;
  }
  #hf-root[data-hf-theme="stickman_mentality"] .hf-grid-overlay {
    display: none;
  }
  #hf-root[data-hf-theme="stickman_mentality"] .hf-glow-orb {
    width: 72%;
    left: 14%;
    top: 6%;
    background: radial-gradient(circle, rgba(253, 230, 138, 0.12) 0%, transparent 68%);
  }
  #hf-root[data-hf-theme="stickman_mentality"] .hf-kicker {
    background: transparent;
    border: none;
    box-shadow: none;
    padding: 4px 10px;
    color: #e4e4e7;
    letter-spacing: 0.18em;
    font-weight: 800;
  }
  #hf-root[data-hf-theme="stickman_mentality"] .hf-glass-window,
  #hf-root[data-hf-theme="stickman_mentality"] .hf-glass-card,
  #hf-root[data-hf-theme="stickman_mentality"] .hf-metric-card {
    background: rgba(12, 12, 16, 0.84);
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow: 0 24px 54px rgba(0, 0, 0, 0.75);
  }
  #hf-root[data-hf-theme="stickman_mentality"] .hf-word {
    background: rgba(8, 8, 12, 0.68);
    border: 1px solid rgba(255, 255, 255, 0.14);
    font-size: calc(min(var(--hf-width), var(--hf-height)) * 0.028);
    padding: 6px 12px;
    letter-spacing: 0.06em;
  }
  #hf-captions {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    ${subAlignCss}
    z-index: 20;
    width: 88%;
    height: 112px;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 10px 14px;
    pointer-events: none;
  }
  .hf-cap-group {
    position: absolute;
    inset: 0;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 10px 14px;
    opacity: 0;
    visibility: hidden;
  }
  .hf-word {
    padding: 8px 16px;
    border-radius: 12px;
    background: rgba(5, 8, 22, 0.88);
    border: 1px solid rgba(255, 255, 255, 0.12);
    color: var(--hf-text);
    font-size: calc(min(var(--hf-width), var(--hf-height)) * 0.036);
    font-weight: 800;
    letter-spacing: 0.01em;
    text-transform: ${props.subtitleStyle?.uppercase === false ? "none" : "uppercase"};
  }
  .hf-word.is-active {
    background: var(--hf-accent);
    color: #090d16;
    transform: scale(1.08);
  }
  #hf-progress-track {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 6px;
    background: rgba(255, 255, 255, 0.14);
    z-index: 30;
  }
  #hf-progress-bar {
    width: 100%;
    height: 100%;
    transform-origin: left center;
    transform: scaleX(0);
    background: linear-gradient(90deg, #38bdf8, var(--hf-accent));
  }
</style>
</head>
<body>
  <div id="hf-root" data-composition-id="main" data-hf-theme="${theme}" data-start="0" data-duration="${durationSec}" data-width="${width}" data-height="${height}" data-fps="${fps}">
    ${sectionsHtml}
    <div id="hf-captions"></div>
    <div id="hf-progress-track"><div id="hf-progress-bar"></div></div>
    ${audioSrc ? `<audio id="hf-audio" src="${escapeHtml(audioSrc)}" preload="auto"></audio>` : ""}
  </div>
  ${gsapLoader}
  <script>
  (function () {
    var DURATION = ${durationSec};
    var SCENES = ${safeJsonForScript(
      timelineSpecs.map((s) => {
        const pivotPhrase = s.spec.pivotPhrase || s.scene.animation?.triggerPhrase;
        const pivotFrame = resolvePhraseTriggerFrame({
          words: props.words ?? [],
          triggerPhrase: pivotPhrase,
          sceneStartMs: s.startSec * 1000,
          sceneEndMs: s.endSec * 1000,
          fps,
          defaultDelayFrames: Math.round(0.42 * s.durationSec * fps),
        });
        return {
          sceneId: s.sceneId,
          startSec: s.startSec,
          durationSec: s.durationSec,
          pivotSec: Number((s.startSec + pivotFrame / fps).toFixed(3)),
          cameraFraming: s.spec.cameraFraming ?? "medium",
          cues: (s.scene.animation?.svgCueReveals ?? []).map((cue) => {
            const triggerFrame = resolvePhraseTriggerFrame({
              words: props.words ?? [],
              triggerPhrase: cue.phrase,
              sceneStartMs: s.startSec * 1000,
              sceneEndMs: s.endSec * 1000,
              fps,
              defaultDelayFrames: Math.round((cue.defaultRatio ?? 0.35) * s.durationSec * fps),
            });
            return {
              cueId: cue.cueId,
              atSec: Number((s.startSec + triggerFrame / fps).toFixed(3)),
            };
          }),
        };
      }),
    )};
    var WORDS = ${safeJsonForScript(captionWords)};
${renderStickmanRuntimeJs()}

    window.__timelines = window.__timelines || {};
    var master = window.gsap ? window.gsap.timeline({ paused: true }) : null;
    if (master) {
      master.to("#hf-progress-bar", { scaleX: 1, duration: DURATION, ease: "none" }, 0);
      SCENES.forEach(function (entry, sIdx) {
        var sel = '.hf-scene[data-scene-id="' + entry.sceneId + '"]';
        var el = document.querySelector(sel);
        if (!el) return;
        var st = entry.startSec;
        var dur = Math.max(0.4, entry.durationSec);
        var fadeDur = Math.min(0.24, dur * 0.16);
        var zIdx = sIdx + 1;

        if (sIdx === 0) {
          master.set(el, { autoAlpha: 1, opacity: 1, zIndex: zIdx }, 0);
        } else {
          // Crossfade incoming scene ON TOP while previous scene remains solid underneath (zero black flash frames)
          master.set(el, { autoAlpha: 1, zIndex: zIdx }, st);
          master.fromTo(el, { opacity: 0 }, { opacity: 1, duration: fadeDur, ease: "power2.out" }, st);
        }

        var hero = el.querySelector("[data-hf-hero]");
        if (hero) {
          master.fromTo(
            hero,
            { y: 38, scale: 0.92, opacity: 0 },
            { y: 0, scale: 1, opacity: 1, duration: Math.min(0.65, dur * 0.45), ease: "power3.out" },
            st,
          );
          master.to(hero, { y: -8, duration: Math.max(0.3, dur - 0.35), ease: "sine.inOut" }, st + 0.3);
        }

        var ins = el.querySelectorAll("[data-hf-in]");
        if (ins.length > 0) {
          master.fromTo(
            ins,
            { y: 24, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.45, stagger: 0.08, ease: "power3.out" },
            st + 0.06,
          );
        }

        var staggers = el.querySelectorAll("[data-hf-stagger]");
        if (staggers.length > 0) {
          master.fromTo(
            staggers,
            { y: 22, opacity: 0, scale: 0.96 },
            { y: 0, opacity: 1, scale: 1, duration: 0.42, stagger: 0.1, ease: "back.out(1.4)" },
            st + 0.14,
          );
        }

        var hasStickActors = setupStickmanScene(master, el, entry, st, dur);

        var parts = el.querySelectorAll('[data-role="part"]');
        parts.forEach(function (partEl, idx) {
          var joint = partEl.getAttribute("data-joint") || "";
          if (hasStickActors && joint !== "roots" && joint !== "bamboo") {
            return;
          }
          var halfCycle = Math.min(1.15, Math.max(0.38, dur / 3.5));
          if (joint === "roots") {
            master.fromTo(
              partEl,
              { scaleY: 0.25, opacity: 0.35, transformOrigin: "50% 0%" },
              { scaleY: 1, opacity: 1, duration: Math.max(0.6, dur * 0.75), ease: "power2.out" },
              st + 0.15,
            );
            return;
          }
          if (joint === "bamboo") {
            master.fromTo(
              partEl,
              { scaleY: 0.82, rotation: -1.5, transformOrigin: "50% 100%" },
              { scaleY: 1.02, rotation: 1.5, duration: halfCycle, yoyo: true, repeat: Math.max(1, Math.floor(dur / halfCycle) - 1), ease: "sine.inOut" },
              st,
            );
            return;
          }
          var isLimb = joint === "arm_l" || joint === "arm_r" || joint === "leg_l" || joint === "leg_r" || joint === "prop";
          var ampDeg = joint === "arm_r" || joint === "leg_l" ? 11 : joint === "arm_l" || joint === "leg_r" ? -11 : joint === "prop" ? 9 : idx % 2 === 0 ? 3.5 : -3.5;
          var origin = isLimb ? "0% 0%" : "50% 50%";
          master.fromTo(
            partEl,
            { rotation: isLimb ? -ampDeg * 0.45 : -ampDeg, transformOrigin: origin },
            {
              rotation: ampDeg,
              duration: halfCycle,
              yoyo: true,
              repeat: Math.max(1, Math.floor(dur / halfCycle) - 1),
              ease: "sine.inOut",
            },
            st + 0.06 * (idx % 4),
          );
        });

        var waveDraws = el.querySelectorAll(".hf-wave-draw");
        waveDraws.forEach(function (waveEl) {
          master.fromTo(
            waveEl,
            { strokeDasharray: 1000, strokeDashoffset: 1000 },
            { strokeDashoffset: 0, duration: Math.max(0.6, dur * 0.82), ease: "none" },
            st + 0.12,
          );
        });

        var tickSteps = el.querySelectorAll(".hf-tick-step");
        if (tickSteps.length > 0) {
          var stepDur = Math.max(0.25, (dur * 0.78) / tickSteps.length);
          tickSteps.forEach(function (tickEl, ti) {
            var tAt = st + 0.12 + ti * stepDur;
            master.set(tickEl, { opacity: 1 }, tAt);
            if (ti < tickSteps.length - 1) {
              master.set(tickEl, { opacity: 0 }, tAt + stepDur);
            }
          });
        }

        var bubbles = el.querySelectorAll(".hf-stick-bubble");
        if (bubbles.length > 0) {
          master.fromTo(
            bubbles,
            { opacity: 0, scale: 0.72, transformOrigin: "50% 80%" },
            { opacity: 1, scale: 1, duration: 0.34, stagger: 0.25, ease: "back.out(1.8)" },
            st + Math.min(dur * 0.42, 1.4),
          );
        }

        var ringWaves = el.querySelectorAll(".hf-ring-wave");
        if (ringWaves.length > 0) {
          master.fromTo(
            ringWaves,
            { opacity: 0.25, scale: 0.9, transformOrigin: "50% 50%" },
            { opacity: 0.92, scale: 1.12, duration: 0.32, yoyo: true, repeat: Math.max(2, Math.floor(dur / 0.32) - 1), ease: "sine.inOut" },
            st,
          );
        }

        var stageBefore = el.querySelector('[data-stage="before"]');
        var stageAfter = el.querySelector('[data-stage="after"]');
        var sunbeam = el.querySelector('[data-role="sunbeam"]');
        var switchAt = st + Math.min(dur * 0.36, 1.35);
        if (stageBefore && stageAfter) {
          master.to(stageBefore, { opacity: 0, duration: 0.28, ease: "power2.in" }, switchAt);
          master.fromTo(stageAfter, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.38, ease: "power2.out" }, switchAt + 0.14);
        }
        if (sunbeam) {
          master.fromTo(sunbeam, { opacity: 0.06 }, { opacity: 0.9, duration: 0.65, ease: "power2.out" }, switchAt + 0.12);
        }

        var midLayer = el.querySelector(".hf-mid-svg");
        if (midLayer) {
          master.fromTo(midLayer, { scale: 1.04, y: 12 }, { scale: 1, y: -6, duration: dur, ease: "none" }, st);
        }
        var fgLayer = el.querySelector(".hf-fg-svg");
        if (fgLayer) {
          master.fromTo(fgLayer, { y: 18, opacity: 0.72 }, { y: -12, opacity: 0.92, duration: dur, ease: "none" }, st);
        }

        var counters = el.querySelectorAll(".hf-counter-val");
        counters.forEach(function (counterEl) {
          var rawVal = counterEl.getAttribute("data-target-val") || counterEl.textContent || "";
          var match = rawVal.match(/^([^0-9.-]*)([-+]?[\d.]+)(.*)$/);
          if (!match) return;
          var prefix = match[1] || "";
          var targetNum = Number(match[2]);
          var suffix = match[3] || "";
          if (!Number.isFinite(targetNum)) return;
          var decimals = (match[2].split(".")[1] || "").length;
          var state = { val: 0 };
          master.to(
            state,
            {
              val: targetNum,
              duration: Math.min(1.2, Math.max(0.45, dur * 0.45)),
              ease: "power2.out",
              onUpdate: function () {
                counterEl.textContent = prefix + state.val.toFixed(decimals) + suffix;
              },
            },
            st + 0.12,
          );
        });

        (entry.cues || []).forEach(function (cue) {
          var prefixSel = '[id$="-' + cue.cueId + '"], [data-cue-id="' + cue.cueId + '"]';
          var cueNodes = el.querySelectorAll(prefixSel);
          if (cueNodes.length > 0) {
            master.fromTo(
              cueNodes,
              { opacity: 0, scale: 0.86, transformOrigin: "50% 50%" },
              { opacity: 1, scale: 1, duration: 0.36, ease: "back.out(1.6)" },
              Math.max(st, Math.min(st + dur - 0.35, cue.atSec)),
            );
          }
        });

        if (sIdx < SCENES.length - 1) {
          var nextFade = Math.min(0.24, Math.max(0.4, SCENES[sIdx + 1].durationSec) * 0.16);
          var hideAt = Math.min(DURATION, st + dur + nextFade);
          master.set(el, { autoAlpha: 0, opacity: 0 }, hideAt);
        }
      });

      var captionsEl = document.getElementById("hf-captions");
      if (captionsEl && WORDS.length > 0) {
        var chunkSize = ${Math.max(1, Math.min(5, props.subtitleStyle?.wordsPerLine ?? 3))};
        for (var g = 0; g < WORDS.length; g += chunkSize) {
          var slice = WORDS.slice(g, g + chunkSize);
          var gStart = Math.max(0, (slice[0].startMs || 0) / 1000);
          var nextGroup = WORDS[g + chunkSize];
          var gEnd = nextGroup
            ? Math.max(gStart + 0.15, (nextGroup.startMs || slice[slice.length - 1].endMs) / 1000)
            : Math.min(DURATION, Math.max(gStart + 0.25, (slice[slice.length - 1].endMs || DURATION * 1000) / 1000 + 0.15));

          var groupDiv = document.createElement("div");
          groupDiv.className = "hf-cap-group";
          var spanRefs = [];
          slice.forEach(function (w) {
            var sp = document.createElement("span");
            sp.className = "hf-word";
            sp.textContent = String(w.word || "");
            groupDiv.appendChild(sp);
            spanRefs.push({ el: sp, startSec: Math.max(gStart, (w.startMs || 0) / 1000), endSec: Math.max(gStart + 0.08, (w.endMs || 0) / 1000) });
          });
          captionsEl.appendChild(groupDiv);

          master.set(groupDiv, { autoAlpha: 1 }, gStart);
          master.set(groupDiv, { autoAlpha: 0 }, gEnd);
          spanRefs.forEach(function (ref) {
            var activeBg = "${theme}" === "stickman_mentality" ? "#ef4444" : "var(--hf-accent)";
            var activeFg = "${theme}" === "stickman_mentality" ? "#ffffff" : "#090d16";
            var idleBg = "${theme}" === "stickman_mentality" ? "rgba(8, 8, 12, 0.68)" : "rgba(5, 8, 22, 0.88)";
            master.to(ref.el, { backgroundColor: activeBg, color: activeFg, scale: 1.06, duration: 0.06, ease: "none" }, ref.startSec);
            master.to(ref.el, { backgroundColor: idleBg, color: "var(--hf-text)", scale: 1, duration: 0.06, ease: "none" }, Math.min(gEnd, ref.endSec + 0.06));
          });
        }
      }

      master.to({}, { duration: 0.01 }, DURATION);
      window.__timelines["main"] = master;
      master.seek(0);
    }

    function seekVideoElements(timeSec) {
      document.querySelectorAll(".hf-scene video").forEach(function (v) {
        var sceneEl = v.closest(".hf-scene");
        var id = sceneEl ? sceneEl.getAttribute("data-scene-id") : "";
        var meta = SCENES.find(function (s) { return s.sceneId === id; });
        if (!meta) return;
        var localT = Math.max(0, timeSec - meta.startSec);
        if (Number.isFinite(v.duration) && v.duration > 0) {
          v.currentTime = localT % v.duration;
        }
      });
    }

    var currentTimeSec = 0;
    function seekTo(seconds) {
      var clamped = Math.max(0, Math.min(DURATION, Number(seconds) || 0));
      currentTimeSec = clamped;
      if (master) master.seek(clamped, false);
      seekVideoElements(clamped);
      return clamped;
    }

    if (!window.__hf) {
      window.__hf = {
        version: "1.0",
        duration: DURATION,
        getDuration: function () { return DURATION; },
        seek: seekTo,
        play: function () { if (master) master.play(); },
        pause: function () { if (master) master.pause(); },
        getTime: function () { return currentTimeSec; }
      };
    }

    window.addEventListener("message", function (ev) {
      if (!ev || !ev.data || typeof ev.data !== "object") return;
      if (ev.data.type === "hf:seek") seekTo(ev.data.time);
      if (ev.data.type === "hf:play" && master) master.play();
      if (ev.data.type === "hf:pause" && master) master.pause();
    });

    window.__HF_READCHECK__ = function (seconds) {
      if (typeof seconds === "number") seekTo(seconds);
      var selectors = ".hf-h1, .hf-h2, .hf-kicker, .hf-sub, .hf-bullet, .hf-metric-card, #hf-captions .hf-word";
      var boxes = [];
      document.querySelectorAll(selectors).forEach(function (node) {
        var scene = node.closest(".hf-scene");
        var style = window.getComputedStyle(node);
        var sceneAlpha = scene ? Number(window.getComputedStyle(scene).opacity || "1") : 1;
        var alpha = Number(style.opacity || "1") * sceneAlpha;
        if (style.visibility === "hidden" || alpha < 0.45) return;
        var r = node.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1) return;
        boxes.push({
          text: (node.textContent || "").trim(),
          x0: r.left,
          y0: r.top,
          x1: r.right,
          y1: r.bottom,
          alpha: alpha
        });
      });
      return { width: ${width}, height: ${height}, texts: boxes };
    };
  })();
  </script>
</body>
</html>`;

  return { html, durationSec, warnings };
}

