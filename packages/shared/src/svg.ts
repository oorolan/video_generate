/**
 * Sanitizes and normalizes an AI-generated SVG string for safe inline rendering in Remotion.
 * Returns null if the input does not contain a valid <svg> element.
 */
export function sanitizeVectorSvg(raw: string): string | null {
  if (!raw || typeof raw !== "string") return null;

  const match = raw.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return null;

  let svg = match[0];

  // Strip dangerous tags and external/scripted attributes
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/<image[^>]*href\s*=\s*["']https?:[^"']*["'][^>]*\/?>/gi, "");

  // Ensure viewBox and responsive dimensions exist on root <svg>
  svg = svg.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    let nextAttrs = attrs
      .replace(/\swidth\s*=\s*("[^"]*"|'[^']*')/gi, "")
      .replace(/\sheight\s*=\s*("[^"]*"|'[^']*')/gi, "");
    if (!/viewBox\s*=/i.test(nextAttrs)) {
      nextAttrs += ' viewBox="0 0 400 400"';
    }
    return `<svg${nextAttrs} width="100%" height="100%" preserveAspectRatio="xMidYMid meet">`;
  });

  if (!/<(path|circle|rect|polygon|ellipse|line|polyline|g)\b/i.test(svg)) {
    return null;
  }

  return svg.trim();
}
