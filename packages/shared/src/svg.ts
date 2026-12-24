export interface SanitizeVectorSvgOptions {
  defaultViewBox?: string;
  preserveAspectRatio?: "xMidYMid meet" | "xMidYMid slice";
  idPrefix?: string;
  stripUiTextNoise?: boolean;
}

/**
 * Counts drawable vector primitives inside an SVG string for complexity/quality checks.
 */
export function countSvgPrimitives(svg: string | undefined | null): number {
  if (!svg || typeof svg !== "string") return 0;
  return (svg.match(/<(path|circle|ellipse|rect|polygon|polyline|line|use)\b/gi) ?? []).length;
}

/**
 * Checks whether an SVG string declares at least `minCount` internal SMIL animations
 * (`<animate>`, `<animateTransform>`, or `<animateMotion>`).
 */
export function countSvgInternalAnimations(svg: string | undefined | null): number {
  if (!svg || typeof svg !== "string") return 0;
  return (svg.match(/<(animate|animateTransform|animateMotion)\b/gi) ?? []).length;
}

/**
 * Sanitizes and normalizes an AI-generated SVG string for safe inline rendering in Remotion.
 * Preserves SMIL `<animate*>` tags and gradients while stripping scripts/event handlers and
 * optionally scoping internal `<defs>` IDs to prevent collisions across multi-layer SVGs.
 */
export function sanitizeVectorSvg(
  raw: string,
  options: SanitizeVectorSvgOptions = {},
): string | null {
  if (!raw || typeof raw !== "string") return null;

  const match = raw.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return null;

  let svg = match[0];

  // Strip dangerous tags and external/scripted attributes while keeping safe SMIL <animate*>
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/<image[^>]*href\s*=\s*["']https?:[^"']*["'][^>]*\/?>/gi, "")
    .replace(/\s(?:xlink:)?href\s*=\s*(["'])\s*https?:[^"']*\1/gi, "");

  if (options.stripUiTextNoise) {
    svg = svg.replace(/<text\b[^>]*>[\s\S]*?<\/text>/gi, "");
  }

  const defaultViewBox = options.defaultViewBox || "0 0 400 400";
  const aspect = options.preserveAspectRatio || "xMidYMid meet";

  // Ensure viewBox and responsive dimensions exist on root <svg>
  svg = svg.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    let nextAttrs = attrs
      .replace(/\swidth\s*=\s*("[^"]*"|'[^']*')/gi, "")
      .replace(/\sheight\s*=\s*("[^"]*"|'[^']*')/gi, "")
      .replace(/\spreserveAspectRatio\s*=\s*("[^"]*"|'[^']*')/gi, "");
    if (!/viewBox\s*=/i.test(nextAttrs)) {
      nextAttrs += ` viewBox="${defaultViewBox}"`;
    }
    return `<svg${nextAttrs} width="100%" height="100%" preserveAspectRatio="${aspect}">`;
  });

  if (!/<(path|circle|rect|polygon|ellipse|line|polyline|g)\b/i.test(svg)) {
    return null;
  }

  // Scope internal id="..." and url(#...) / href="#..." to avoid DOM gradient/clip collisions
  if (options.idPrefix) {
    const cleanPrefix = options.idPrefix.replace(/[^a-zA-Z0-9_-]/g, "_");
    const ids = new Set<string>();
    svg.replace(/\bid\s*=\s*["']([^"']+)["']/gi, (_m, idVal: string) => {
      if (idVal) ids.add(idVal);
      return "";
    });
    if (ids.size > 0) {
      svg = svg.replace(/\bid\s*=\s*(["'])([^"']+)\1/gi, (_m, q: string, idVal: string) =>
        ids.has(idVal) ? `id=${q}${cleanPrefix}-${idVal}${q}` : _m,
      );
      svg = svg.replace(/url\(\s*#([^)\s"']+)\s*\)/gi, (_m, ref: string) =>
        ids.has(ref) ? `url(#${cleanPrefix}-${ref})` : _m,
      );
      svg = svg.replace(
        /\b((?:xlink:)?href)\s*=\s*(["'])#([^"']+)\2/gi,
        (_m, attr: string, q: string, ref: string) =>
          ids.has(ref) ? `${attr}=${q}#${cleanPrefix}-${ref}${q}` : _m,
      );
    }
  }

  return svg.trim();
}
