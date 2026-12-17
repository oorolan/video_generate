export interface TextLengthAnalysis {
  wordCount: number;
  charCount: number;
  estimatedSeconds: number;
  formattedDuration: string;
  isLongText: boolean;
  maxShortsPossible: number;
  recommendedSeriesCount: number;
}

export interface ContinuousScriptPart {
  index: number;
  total: number;
  text: string;
  wordCount: number;
  estimatedSeconds: number;
  formattedDuration: string;
}

/** Average conversational Spanish TTS speed (~144 words/min = 2.4 words/sec). */
const WORDS_PER_SECOND = 2.4;

/** Threshold where pasting long text triggers the friendly Series vs Summary vs Full prompt. */
export const LONG_TEXT_WORD_THRESHOLD = 220;

export function formatDurationLabel(totalSeconds: number): string {
  const secs = Math.max(1, Math.round(totalSeconds));
  if (secs < 60) return `${secs} s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  if (rem < 5 || mins >= 10) return `${mins} min`;
  return `${mins} min ${rem} s`;
}

export function analyzeTextLength(rawText: string): TextLengthAnalysis {
  const cleanSpoken = rawText.replace(/https?:\/\/\S+/gi, " ").trim();
  const words = cleanSpoken.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const charCount = rawText.trim().length;
  const estimatedSeconds = Math.max(1, Math.round(wordCount / WORDS_PER_SECOND));
  const isLongText = wordCount >= LONG_TEXT_WORD_THRESHOLD;
  const maxShortsPossible = Math.max(2, Math.round(estimatedSeconds / 50));
  const recommendedSeriesCount = Math.min(5, Math.max(2, maxShortsPossible));

  return {
    wordCount,
    charCount,
    estimatedSeconds,
    formattedDuration: formatDurationLabel(estimatedSeconds),
    isLongText,
    maxShortsPossible,
    recommendedSeriesCount,
  };
}

/**
 * Split a long script sequentially along sentence boundaries into `partsCount`
 * continuous chapters so narrative order is preserved across a multi-video series.
 */
export function splitScriptIntoContinuousParts(
  script: string,
  partsCount: number,
): ContinuousScriptPart[] {
  const clean = script.replace(/\s+/g, " ").trim();
  if (!clean) return [];

  const targetCount = Math.max(1, Math.min(12, Math.round(partsCount)));
  const sentences = clean
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length < targetCount) {
    // Fallback to word-level sequential splitting if text lacks sentence punctuation
    const allWords = clean.split(/\s+/).filter(Boolean);
    const actualCount = Math.min(targetCount, Math.max(1, allWords.length));
    const out: ContinuousScriptPart[] = [];
    for (let i = 0; i < actualCount; i++) {
      const start = Math.floor((i * allWords.length) / actualCount);
      const end = Math.floor(((i + 1) * allWords.length) / actualCount);
      const chunk = allWords.slice(start, end).join(" ").trim();
      const wc = end - start;
      const sec = Math.max(5, Math.round(wc / WORDS_PER_SECOND));
      out.push({
        index: i + 1,
        total: actualCount,
        text: chunk,
        wordCount: wc,
        estimatedSeconds: sec,
        formattedDuration: formatDurationLabel(sec),
      });
    }
    return out;
  }

  const out: ContinuousScriptPart[] = [];
  let cursor = 0;

  for (let i = 0; i < targetCount; i++) {
    const remainingParts = targetCount - i;
    if (remainingParts === 1) {
      const rest = sentences.slice(cursor).join(" ").trim();
      const wc = rest.split(/\s+/).filter(Boolean).length;
      const sec = Math.max(5, Math.round(wc / WORDS_PER_SECOND));
      out.push({
        index: i + 1,
        total: targetCount,
        text: rest,
        wordCount: wc,
        estimatedSeconds: sec,
        formattedDuration: formatDurationLabel(sec),
      });
      break;
    }

    const remainingChars = sentences
      .slice(cursor)
      .reduce((sum, s) => sum + s.length, 0);
    const targetChunkChars = remainingChars / remainingParts;
    const maxAllowedCursor = sentences.length - (remainingParts - 1);

    const picked: string[] = [];
    let accChars = 0;
    while (cursor < maxAllowedCursor) {
      const next = sentences[cursor];
      if (picked.length > 0 && accChars + next.length * 0.5 > targetChunkChars) {
        break;
      }
      picked.push(next);
      accChars += next.length;
      cursor++;
    }

    const chunkText = picked.join(" ").trim();
    const wc = chunkText.split(/\s+/).filter(Boolean).length;
    const sec = Math.max(5, Math.round(wc / WORDS_PER_SECOND));
    out.push({
      index: i + 1,
      total: targetCount,
      text: chunkText,
      wordCount: wc,
      estimatedSeconds: sec,
      formattedDuration: formatDurationLabel(sec),
    });
  }

  return out;
}
