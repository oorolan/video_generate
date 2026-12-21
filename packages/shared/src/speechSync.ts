import type { WordTiming } from "./schemas.js";

export interface SpokenSceneWindow {
  index: number;
  startSec: number;
  endSec: number;
  startMs: number;
  endMs: number;
  spokenText: string;
  words: WordTiming[];
}

export interface ResolvePhraseTriggerParams {
  words: WordTiming[];
  sceneStartMs: number;
  sceneEndMs: number;
  triggerPhrase?: string | null;
  fps: number;
  defaultDelayFrames?: number;
  minFrame?: number;
}

const STOPWORDS = new Set([
  "el",
  "la",
  "los",
  "las",
  "un",
  "una",
  "unos",
  "unas",
  "de",
  "del",
  "en",
  "y",
  "o",
  "a",
  "que",
  "con",
  "por",
  "para",
  "sin",
  "su",
  "sus",
  "al",
  "es",
  "era",
  "fue",
  "son",
  "como",
  "mas",
  "pero",
  "no",
  "si",
  "se",
  "le",
  "lo",
  "the",
  "and",
  "of",
  "in",
  "to",
  "is",
  "are",
  "was",
  "for",
  "with",
]);

export function normalizeSyncToken(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function tokenizePhrase(phrase: string): string[] {
  return phrase
    .trim()
    .split(/\s+/)
    .map(normalizeSyncToken)
    .filter((t) => t.length > 0);
}

function endsWithSentencePunct(word: string): boolean {
  return /[.!?…]["'”»)\]]*$/.test(word.trim());
}

function endsWithClausePunct(word: string): boolean {
  return /[,;:—–]["'”»)\]]*$/.test(word.trim());
}

function clampInt(value: number, min: number, max: number): number {
  if (max <= min) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * Segments measured TTS `WordTiming[]` into contiguous scene windows anchored at
 * natural spoken sentence/clause boundaries and real breath pauses.
 */
export function buildSpokenSentenceWindows(
  words: WordTiming[],
  targetSceneCount?: number,
  totalDurationSec?: number,
): SpokenSceneWindow[] {
  const cleanWords = words
    .filter((w) => w.word.trim().length > 0)
    .map((w) => ({
      word: w.word.trim(),
      startMs: Math.max(0, w.startMs),
      endMs: Math.max(w.startMs + 20, w.endMs),
    }))
    .sort((a, b) => a.startMs - b.startMs);

  if (cleanWords.length === 0) return [];

  // 1. Build initial natural clause/sentence groups
  const groups: WordTiming[][] = [];
  let current: WordTiming[] = [];

  for (let i = 0; i < cleanWords.length; i += 1) {
    const word = cleanWords[i]!;
    current.push(word);

    if (i === cleanWords.length - 1) {
      groups.push(current);
      current = [];
      break;
    }

    const next = cleanWords[i + 1]!;
    const gapMs = next.startMs - word.endMs;
    const isSentenceEnd = endsWithSentencePunct(word.word);
    const isClauseBreak = endsWithClausePunct(word.word);

    if (
      isSentenceEnd ||
      (current.length >= 5 && (isClauseBreak || gapMs >= 260)) ||
      current.length >= 16
    ) {
      groups.push(current);
      current = [];
    }
  }

  // 2. Rebalance toward targetSceneCount strictly along word boundaries
  if (typeof targetSceneCount === "number" && Number.isFinite(targetSceneCount) && targetSceneCount >= 1) {
    const desiredCount = Math.max(1, Math.min(Math.round(targetSceneCount), cleanWords.length));

    while (groups.length > desiredCount) {
      let bestIdx = 0;
      let bestCost = Number.POSITIVE_INFINITY;

      for (let i = 0; i < groups.length - 1; i += 1) {
        const left = groups[i]!;
        const right = groups[i + 1]!;
        const combinedDurationMs = right[right.length - 1]!.endMs - left[0]!.startMs;
        const crossesSentence = endsWithSentencePunct(left[left.length - 1]!.word) ? 1200 : 0;
        const cost = combinedDurationMs + crossesSentence;
        if (cost < bestCost) {
          bestCost = cost;
          bestIdx = i;
        }
      }

      const merged = [...groups[bestIdx]!, ...groups[bestIdx + 1]!];
      groups.splice(bestIdx, 2, merged);
    }

    while (groups.length < desiredCount) {
      let longestIdx = -1;
      let longestLen = 3; // Need >= 4 words to split into 2 meaningful fragments

      for (let i = 0; i < groups.length; i += 1) {
        if (groups[i]!.length > longestLen) {
          longestLen = groups[i]!.length;
          longestIdx = i;
        }
      }

      if (longestIdx === -1) break;
      const target = groups[longestIdx]!;
      let bestSplit = Math.floor(target.length / 2);
      let bestScore = Number.NEGATIVE_INFINITY;

      for (let k = 2; k <= target.length - 2; k += 1) {
        const prev = target[k - 1]!;
        const next = target[k]!;
        const gap = Math.max(0, next.startMs - prev.endMs);
        const punctBonus = endsWithClausePunct(prev.word) ? 300 : 0;
        const centerPenalty = Math.abs(k - target.length / 2) * 80;
        const score = gap + punctBonus - centerPenalty;
        if (score > bestScore) {
          bestScore = score;
          bestSplit = k;
        }
      }

      groups.splice(longestIdx, 1, target.slice(0, bestSplit), target.slice(bestSplit));
    }
  }

  // 3. Emit strictly contiguous millisecond & second windows
  const lastAudioWordEndMs = cleanWords[cleanWords.length - 1]!.endMs;
  const totalSec = Math.max(
    lastAudioWordEndMs / 1000,
    totalDurationSec && Number.isFinite(totalDurationSec) ? totalDurationSec : 0,
  );
  const totalMs = Math.max(lastAudioWordEndMs, Math.round(totalSec * 1000));

  const windows: SpokenSceneWindow[] = [];
  let prevEndMs = 0;
  let prevEndSec = 0;

  for (let i = 0; i < groups.length; i += 1) {
    const groupWords = groups[i]!;
    const startMs = i === 0 ? 0 : prevEndMs;
    const startSec = i === 0 ? 0 : prevEndSec;

    let endMs: number;
    let endSec: number;

    if (i === groups.length - 1) {
      endMs = totalMs;
      endSec = Number(totalSec.toFixed(3));
    } else {
      const curLast = groupWords[groupWords.length - 1]!.endMs;
      const nextFirst = groups[i + 1]![0]!.startMs;
      const rawBoundary =
        nextFirst >= curLast
          ? Math.round((curLast + nextFirst) / 2)
          : Math.max(startMs + 200, Math.round(nextFirst));
      endMs = Math.max(startMs + 200, Math.min(totalMs - (groups.length - 1 - i) * 200, rawBoundary));
      endSec = Number((endMs / 1000).toFixed(3));
    }

    windows.push({
      index: i,
      startSec,
      endSec: Math.max(startSec + 0.05, endSec),
      startMs,
      endMs,
      spokenText: groupWords.map((w) => w.word).join(" "),
      words: groupWords,
    });

    prevEndMs = endMs;
    prevEndSec = Math.max(startSec + 0.05, endSec);
  }

  return windows;
}

/**
 * Resolves the exact local frame within `[sceneStartMs, sceneEndMs]` when the narrator
 * speaks `triggerPhrase`. Falls back safely to `defaultDelayFrames` if unmatched.
 */
export function resolvePhraseTriggerFrame(params: ResolvePhraseTriggerParams): number {
  const { words, sceneStartMs, sceneEndMs, triggerPhrase, fps, minFrame = 0 } = params;
  const durationMs = Math.max(100, sceneEndMs - sceneStartMs);
  const durationFrames = Math.max(1, Math.round((durationMs / 1000) * fps));
  const maxAllowed = Math.max(minFrame, durationFrames - 4);
  const defaultDelay = clampInt(
    params.defaultDelayFrames ?? Math.round(durationFrames * 0.14),
    minFrame,
    maxAllowed,
  );

  if (!triggerPhrase || words.length === 0) return defaultDelay;
  const phraseTokens = tokenizePhrase(triggerPhrase);
  if (phraseTokens.length === 0) return defaultDelay;

  const sceneWords = words
    .filter((w) => w.endMs > sceneStartMs && w.startMs < sceneEndMs)
    .map((w) => ({
      timing: w,
      norm: normalizeSyncToken(w.word),
    }))
    .filter((entry) => entry.norm.length > 0)
    .sort((a, b) => a.timing.startMs - b.timing.startMs);

  if (sceneWords.length === 0) return defaultDelay;

  const matchesToken = (wordNorm: string, target: string): boolean => {
    if (wordNorm === target) return true;
    if (/^\d+$/.test(target) && /^\d+$/.test(wordNorm)) return wordNorm === target;
    if (target.length >= 4 && wordNorm.startsWith(target)) return true;
    if (wordNorm.length >= 4 && target.startsWith(wordNorm)) return true;
    return false;
  };

  let matchedWord: WordTiming | null = null;

  // 1. Contiguous subsequence match for multi-word trigger phrases
  if (phraseTokens.length > 1 && sceneWords.length >= phraseTokens.length) {
    for (let i = 0; i <= sceneWords.length - phraseTokens.length; i += 1) {
      let allMatch = true;
      for (let j = 0; j < phraseTokens.length; j += 1) {
        if (!matchesToken(sceneWords[i + j]!.norm, phraseTokens[j]!)) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) {
        matchedWord = sceneWords[i]!.timing;
        break;
      }
    }
  }

  // 2. Single distinctive content word or number match (skipping weak stopwords when possible)
  if (!matchedWord) {
    const prioritizedTokens = [
      ...phraseTokens.filter((t) => /^\d+$/.test(t)),
      ...phraseTokens.filter((t) => !STOPWORDS.has(t) && !/^\d+$/.test(t) && t.length >= 4),
      ...phraseTokens.filter((t) => !STOPWORDS.has(t) && !/^\d+$/.test(t) && t.length < 4),
      ...phraseTokens.filter((t) => STOPWORDS.has(t)),
    ];

    for (const token of prioritizedTokens) {
      const hit = sceneWords.find((entry) => matchesToken(entry.norm, token));
      if (hit) {
        matchedWord = hit.timing;
        break;
      }
    }
  }

  if (!matchedWord) return defaultDelay;

  const offsetMs = Math.max(0, matchedWord.startMs - sceneStartMs);
  const frame = Math.round((offsetMs / 1000) * fps);
  return clampInt(frame, minFrame, maxAllowed);
}

/**
 * Extracts a short 1-2 word visual anchor phrase (preferring numbers or strong nouns/verbs)
 * from a scene's spoken sentence as a deterministic fallback when no LLM triggerPhrase exists.
 */
export function extractAnchorPhraseFromText(text: string): string | undefined {
  const cleaned = text.trim();
  if (!cleaned) return undefined;
  const rawTokens = cleaned.split(/\s+/);
  for (const raw of rawTokens) {
    const norm = normalizeSyncToken(raw);
    if (/^\d+$/.test(norm)) {
      return raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    }
  }
  const candidate = rawTokens.find((raw) => {
    const norm = normalizeSyncToken(raw);
    return norm.length >= 5 && !STOPWORDS.has(norm);
  });
  return candidate ? candidate.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "") : undefined;
}
