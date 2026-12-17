# Third-Party Notices & Attributions

This project incorporates algorithms, technical patterns, and prompt rubrics ported or adapted strictly from MIT-licensed open-source repositories:

1. **06pratyush/ai-video-pipeline** (MIT License, Copyright (c) 2026 Hallucinated Lab)
   - Word-level ASR-to-script reconciliation (`alignWordsToScript`) and anti-orphan caption chunking (`chunkWordsForCaptions`) in `apps/worker/src/media/captionAligner.ts`, ported from `app/backend/pipeline/story_edit.py`.
   - FFmpeg `sidechaincompress` + `-14 LUFS` mixing filtergraph (`buildAudioMixFilterGraph`) and real NVENC probe (`detectNvencSupport`) in `apps/worker/src/media/renderer.ts`.
   - Deterministic SHA-256 asset fingerprint keying (`packages/shared/src/cacheKey.ts`) and scene-count clamping (`clampScenePlanCount`), adapted from `app/backend/services/generation_cache.py` and `app/backend/pipeline/gemma_client.py`.

2. **SamurAIGPT/open-ai-video-agent** (MIT License, Copyright (c) 2026 Agency Agents OS contributors)
   - Short-form video quality assurance checklists and prompt-level review gates in `apps/worker/src/agents/specializedAgents.ts` (`copywriterQaAgent`), derived from `references/video-qa.md`.
