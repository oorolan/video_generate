/**
 * Deterministic SHA-256 fingerprint helpers for idempotent asset caching.
 * Adapted from MIT-licensed `06pratyush/ai-video-pipeline`
 * (`app/backend/services/generation_cache.py`, Copyright (c) 2026 Hallucinated Lab).
 */
import { createHash } from "node:crypto";

export interface AssetFingerprintInput {
  engine: string;
  prompt: string;
  style?: string;
  aspectRatio?: string;
  seed?: number;
}

export function computeAssetFingerprintKey(input: AssetFingerprintInput): string {
  const normalized = {
    engine: input.engine.trim().toLowerCase(),
    prompt: input.prompt.trim().replace(/\s+/g, " "),
    style: (input.style || "").trim().toLowerCase(),
    aspectRatio: input.aspectRatio || "9:16",
    seed: input.seed ?? 0,
  };
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

export function buildCachedAssetTag(fingerprintKey: string): string {
  return `cache:${fingerprintKey.slice(0, 32)}`;
}
