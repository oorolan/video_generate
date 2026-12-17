/**
 * Extract balanced top-level `{ ... }` JSON object substrings from an LLM
 * response using a string-aware brace counter so trailing text or multiple
 * blocks never cause `Unexpected non-whitespace character after JSON`.
 */
export function extractJsonObjects(raw: string): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();

  const pushCandidate = (text: string) => {
    const trimmed = text.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      candidates.push(trimmed);
    }
  };

  const scanBalanced = (source: string) => {
    let depth = 0;
    let start = -1;
    let inString = false;
    let escaped = false;

    for (let i = 0; i < source.length; i++) {
      const ch = source[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
        continue;
      }
      if (ch === "{") {
        if (depth === 0) start = i;
        depth++;
      } else if (ch === "}" && depth > 0) {
        depth--;
        if (depth === 0 && start !== -1) {
          pushCandidate(source.slice(start, i + 1));
          start = -1;
        }
      }
    }
  };

  // Prefer fenced ```json blocks first
  for (const match of raw.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    if (match[1]) {
      scanBalanced(match[1]);
      pushCandidate(match[1]);
    }
  }

  scanBalanced(raw);
  pushCandidate(raw);

  return candidates;
}

function tryJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (firstErr) {
    // Repair common LLM trailing commas before } or ]
    const repaired = text.replace(/,\s*([}\]])/g, "$1");
    if (repaired !== text) {
      return JSON.parse(repaired);
    }
    throw firstErr;
  }
}

/**
 * Parse the first balanced JSON object in `raw` that satisfies an optional validator
 * (or return the first syntactically valid JSON object).
 */
export function parseStructuredJsonResponse<T = unknown>(
  raw: string,
  validate?: (value: unknown) => T,
): T {
  const candidates = extractJsonObjects(raw);
  let lastErr: unknown = new SyntaxError("Empty JSON response");

  for (const candidate of candidates) {
    try {
      const parsed = tryJsonParse(candidate);
      return validate ? validate(parsed) : (parsed as T);
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr;
}
