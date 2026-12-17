/**
 * Word-level script alignment & anti-orphan caption chunking.
 * Ported to TypeScript from MIT-licensed `06pratyush/ai-video-pipeline`
 * (`app/backend/pipeline/story_edit.py`, Copyright (c) 2026 Hallucinated Lab).
 */
import type { WordTiming } from "@video-gen/shared";

export function normalizeWordToken(word: string): string {
  return word
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9']/g, "");
}

/**
 * Longest common subsequence matching blocks between normalized script tokens `a`
 * and ASR/TTS tokens `b`. Returns matched `(aIndex, bIndex)` index pairs in order.
 */
function findMatchingPairs(a: string[], b: string[]): Array<[number, number]> {
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) return [];

  // Guard DP memory for unusually long transcripts
  if (n * m > 250_000) {
    return [];
  }

  const dp = new Int32Array((n + 1) * (m + 1));
  const stride = m + 1;

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] && a[i] === b[j]) {
        dp[i * stride + j] = 1 + dp[(i + 1) * stride + (j + 1)];
      } else {
        const down = dp[(i + 1) * stride + j];
        const right = dp[i * stride + (j + 1)];
        dp[i * stride + j] = down >= right ? down : right;
      }
    }
  }

  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] && a[i] === b[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
      i++;
    } else {
      j++;
    }
  }
  return pairs;
}

/**
 * Transfer Whisper / TTS timestamps onto the *exact* words of `scriptText`,
 * preventing ASR mishearings or missing accents from appearing in captions.
 * Unmatched spans are interpolated smoothly by alphanumeric character weight.
 */
export function alignWordsToScript(
  scriptText: string,
  heard: WordTiming[],
  durationSec: number,
): WordTiming[] {
  const scriptWords = scriptText.trim().split(/\s+/).filter(Boolean);
  if (scriptWords.length === 0) return [];

  const totalMs = Math.max(1000, Math.round(durationSec * 1000));
  const times: Array<[number, number] | null> = new Array(scriptWords.length).fill(null);

  if (heard.length > 0) {
    const normA = scriptWords.map(normalizeWordToken);
    const normB = heard.map((h) => normalizeWordToken(h.word));
    const pairs = findMatchingPairs(normA, normB);
    for (const [aIdx, bIdx] of pairs) {
      const h = heard[bIdx];
      times[aIdx] = [Math.max(0, h.startMs), Math.max(h.startMs + 50, h.endMs)];
    }
  }

  const weights = scriptWords.map((w) => Math.max(1, normalizeWordToken(w).length));
  let i = 0;
  while (i < scriptWords.length) {
    if (times[i] !== null) {
      i++;
      continue;
    }
    let j = i;
    while (j < scriptWords.length && times[j] === null) {
      j++;
    }

    const left = i > 0 && times[i - 1] ? times[i - 1]![1] : 0;
    const rawRight = j < scriptWords.length && times[j] ? times[j]![0] : totalMs;
    const right = Math.max(rawRight, left + 50 * (j - i));
    const totalWeight = weights.slice(i, j).reduce((sum, w) => sum + w, 0) || 1;

    let cursor = left;
    for (let k = i; k < j; k++) {
      const span = ((right - left) * weights[k]) / totalWeight;
      const startMs = Math.round(cursor);
      const endMs = Math.max(startMs + 50, Math.round(cursor + span));
      times[k] = [startMs, endMs];
      cursor += span;
    }
    i = j;
  }

  return scriptWords.map((word, idx) => {
    const [startMs, endMs] = times[idx] ?? [0, 80];
    return {
      word,
      startMs: Math.max(0, startMs),
      endMs: Math.max(startMs + 50, Math.min(totalMs, endMs)),
    };
  });
}

/**
 * Group caption words into chunks of at most `maxWordsPerLine`, breaking early
 * on sentence punctuation and merging lone 1-word orphans with their nearest neighbor.
 */
export function chunkWordsForCaptions(words: WordTiming[], maxWordsPerLine = 3): WordTiming[][] {
  if (words.length === 0) return [];
  const limit = Math.max(1, maxWordsPerLine);
  const chunks: WordTiming[][] = [];
  let cur: WordTiming[] = [];

  for (const w of words) {
    cur.push(w);
    const lastChar = w.word.slice(-1);
    if (cur.length >= limit || (limit > 1 && ".!?;:".includes(lastChar))) {
      chunks.push(cur);
      cur = [];
    }
  }
  if (cur.length > 0) chunks.push(cur);

  if (limit === 1) return chunks;

  const merged: WordTiming[][] = [];
  for (const ch of chunks) {
    if (
      ch.length === 1 &&
      merged.length > 0 &&
      ch[0].startMs - merged[merged.length - 1][merged[merged.length - 1].length - 1].endMs < 600
    ) {
      merged[merged.length - 1] = [...merged[merged.length - 1], ...ch];
    } else {
      merged.push(ch);
    }
  }

  const result: WordTiming[][] = [];
  for (let k = 0; k < merged.length; k++) {
    const ch = merged[k];
    if (ch.length === 1 && k + 1 < merged.length) {
      merged[k + 1] = [...ch, ...merged[k + 1]];
    } else {
      result.push(ch);
    }
  }
  return result;
}
