# HyperFrames + FFmpeg + Whisper.cpp (Phase 1 Local Integration) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Integrate **HyperFrames (`0.10.63`)**, upgraded **FFmpeg/FFprobe**, and offline **Whisper.cpp (`ggml-small`)** into the local Windows development environment and VideoForge pipeline as a selectable hybrid motion-graphics engine (`hyperframes_motion`) without breaking any existing Remotion templates.

**Architecture:**
1. Keep existing Remotion templates (`animated_story`, `narrative_scenes`, `gameplay_pixelated`) untouched and add `hyperframes_motion` as a new selectable `TemplateId` / visual preset.
2. Add an offline `whisper.cpp` execution layer (16kHz mono WAV transcoding via FFmpeg, `-l <lang>`, word-level JSON parsing) across both `whisper.ts` (TTS narration) and `localMediaProcessor.ts` (`custom_media` uploads), feeding word timestamps into both subtitles and GSAP animation beats.
3. Add a structured HyperFrames Director + HTML/CSS/GSAP Compiler (`apps/worker/src/hyperframes/`) that compiles curated motion-graphics blocks (kinetic typography, UI cards, charts/steps, beat-synced SVGs, B-roll splits) into a `window.__hf` seekable composition, rendered via an isolated Node `>=22.19` subprocess runner with `FFMPEG_PATH`/`FFPROBE_PATH` injected, followed by a shared FFmpeg post-processing pipeline (voice EQ/compression, sidechain ducking, SFX bed, `-14 LUFS`, optional ASS subtitles, optional subtle cinema finish), plus a live interactive `HyperframesPreview` iframe in the Next.js Storyboard.

**Tech Stack:** TypeScript, Node.js `>=22.22 LTS`, `hyperframes@0.10.63` + GSAP, FFmpeg / FFprobe, `whisper.cpp` (`whisper-cli.exe` + `ggml-small.bin`), Zod, Next.js 15 / React, `node:test`.

**Spec:** Approved `/grill-me` design decision tree in conversation (`e2a9fe41-e820-4c37-9896-6ee759af3c12`).

## Global Constraints

- Do NOT modify or break existing Remotion templates (`animated_story`, `narrative_scenes`, `gameplay_pixelated`).
- HyperFrames requires Node.js `>=22.19.0`; local machine runs Windows x64 (`AMD64`) and Electron Desktop (`apps/desktop`) embeds Node 20, so HyperFrames execution MUST be isolated in a spawned Node `>=22.19` subprocess (`HYPERFRAMES_NODE_BIN` / system Node) rather than assuming in-process Electron Node.
- Phase 1 targets local Windows development validation first (no changes to `apps/desktop` `.exe` packaging or GitHub Actions until Phase 1 renders are validated).
- Local Whisper (`whisper.cpp`) must run completely offline with zero API cost using `ggml-small` by default (configurable via `.env.local` to `base`).
- Do NOT commit `.tools/` binaries/models or `.env.local` secrets to git.

## Review Focus

- **Node version gate (`>=22.19.0`) when invoked from older Node or Electron:** Reject early with a clear remediation message or route via `HYPERFRAMES_NODE_BIN`; pinned by `assertCompatibleHyperframesNodeVersion` test in Task 5.
- **MP3/AAC inputs passed directly to `whisper-cli.exe`:** `whisper.cpp` rejects compressed formats unless decoded first; FFmpeg must transcode to 16kHz mono `pcm_s16le` `.wav` in a temp dir before spawning `whisper-cli.exe`, pinned by `transcribeWithWhisperCpp` unit test in Task 2.
- **Local asset URI (`local://...`) resolution inside HTML compositions & browser preview:** Compiler rewrites local URIs to staged file paths/relative URLs for headless Chromium render AND `/api/assets?uri=...` (via `toBrowserLocalMediaUrl`) for `HyperframesPreview` iframe, pinned by compiler test in Task 4.
- **Untrusted/LLM text breaking generated HTML/GSAP scripts or scene timings:** Curated block compiler escapes HTML text, clamps total timeline duration to exact `durationInFrames / fps`, and sanitizes embedded SVGs with `sanitizeVectorSvg`, pinned by compiler sanitization test in Task 4.
- **User cancellation (`shouldCancel`) during HyperFrames render:** Spawned Node child process receives termination on cancel signal and cleans temp project directories in `finally`, pinned by runner cancellation test in Task 5.

---

### Task 1: Local Windows Toolchain Bootstrap (Node >=22.22, FFmpeg/FFprobe, Whisper.cpp, HyperFrames)

**Files:**
- Modify: `.gitignore` (ignore `.tools/` if not already ignored)
- Modify: `.env.local` (user local env: `WHISPER_MODE=local_whisper`, `WHISPER_CPP_BIN`, `WHISPER_CPP_MODEL`, optional `FFMPEG_PATH`/`FFPROBE_PATH`)
- Modify: `apps/worker/package.json` (add `hyperframes` dependency or verify local install strategy)

**Interfaces:**
- Produces: Local verified executables (`node >=22.19.0`, `ffmpeg`, `ffprobe`, `.tools/whisper/whisper-cli.exe`, `.tools/whisper/ggml-small.bin`) + `hyperframes` installed.

- [ ] **Step 1: Ensure `.tools/` is gitignored and inspect `.env.local` keys (without printing secrets)**
  Verify `.gitignore` excludes `.tools/` and check current `WHISPER_MODE` in `.env.local`.

- [ ] **Step 2: Upgrade local Windows Node.js from `v22.15.0` to `>=22.22 LTS` (official Node x64 `.msi` or portable LTS zip)**
  Run: `node -v`
  Expected: `v22.22.x` (or newer `>=22.19.0`).

- [ ] **Step 3: Install Windows FFmpeg + FFprobe (e.g., BtbN / Gyan.dev essentials x64 zip under `.tools/ffmpeg/` + expose in User PATH / `.env.local`)**
  Run: `ffmpeg -version; ffprobe -version`
  Expected: Both exit `0` and report `ffmpeg version ...`.

- [ ] **Step 4: Install prebuilt `whisper.cpp` Windows x64 (`whisper-cli.exe`) + `ggml-small.bin` into `.tools/whisper/` and verify against a 2-second test WAV**
  Run: `.tools/whisper/whisper-cli.exe -h`
  Expected: Exit `0`, prints usage including `-ojf` and `-l`.

- [ ] **Step 5: Install `hyperframes` (`^0.10.63`) and `gsap` in `apps/worker` and run `npx hyperframes doctor` (and browser ensure if needed)**
  Run: `npx --workspace=@video-gen/worker hyperframes doctor`
  Expected: Node `>=22.19`, FFmpeg, FFprobe, and browser checks pass.

- [ ] **Step 6: Update `.env.local` for offline Whisper & commit `.gitignore` / `package.json` / lockfile**
  Commit: `chore(worker): add hyperframes dependency and ignore .tools local binaries`

---

### Task 2: FFmpeg / FFprobe Paths, Whisper.cpp Transcoding & Post-Process Polish

**Files:**
- Modify: `apps/worker/src/media/ffmpegPath.ts`
- Modify: `apps/worker/src/media/whisper.ts`
- Modify: `apps/worker/src/media/localMediaProcessor.ts`
- Modify: `apps/worker/src/media/renderer.ts`
- Modify: `apps/worker/src/orchestrator.ts` (pass `language` into `alignAudioSubtitles`)
- Test: `apps/worker/src/tests/worker.test.ts`

**Interfaces:**
- Consumes: `resolveFfmpegPath`, `workerEnv` (`whisperMode`, `whisperCppBin`, `whisperCppModel`), `alignWordsToScript`.
- Produces:
  - `resolveFfprobePath(ffmpegPath?: string, fileExists?: (p: string) => boolean, envPath?: string): string` in `apps/worker/src/media/ffmpegPath.ts`
  - `transcribeAudioWithWhisperCpp(params: { audioPath: string; language?: string; binPath?: string; modelPath?: string }): Promise<{ text: string; words: WordTiming[] } | null>` in `apps/worker/src/media/whisper.ts`
  - Updated `alignAudioSubtitles(params: { audioPath: string; text: string; durationSec: number; wordBoundaries: WordTiming[]; language?: string })`
  - Updated `transcribeAudioChunksToWords(...)` using `local_whisper` when configured before Gemini fallback
  - `buildAssSubtitlesFromWords(words: WordTiming[], width: number, height: number, style?: SubtitleStyle): string` and `postProcessRenderedVideo(...)` extracted cleanly in `apps/worker/src/media/renderer.ts` (reusable by both Remotion and HyperFrames!).

- [ ] **Step 1: Write failing tests in `apps/worker/src/tests/worker.test.ts`**
  Add tests for:
  - `resolveFfprobePath` (honors `FFPROBE_PATH`, derives sibling `ffprobe(.exe)` next to explicit `ffmpeg.exe`, falls back to `"ffprobe"`).
  - `parseWhisperCppJsonTokens` (parses `transcription[].tokens` filtering `[BLANK_AUDIO]`/`[_TT_...]`, converting offsets to valid `WordTiming[]`).
  - `buildAssSubtitlesFromWords` (outputs `[Script Info]`, `[V4+ Styles]`, and valid `Dialogue:` lines with karaoke/word timing and `PlayResX`/`PlayResY`).
  - `buildAudioMixFilterGraph` / voice polish filter option.

- [ ] **Step 2: Run tests to verify failure**
  Run: `npm run test --workspace=@video-gen/worker`
  Expected: FAIL on missing exports `resolveFfprobePath`, `parseWhisperCppJsonTokens`, `buildAssSubtitlesFromWords`.

- [ ] **Step 3: Implement `resolveFfprobePath` in `apps/worker/src/media/ffmpegPath.ts`**
  Also verify bundled `ffmpeg-static` or `FFMPEG_PATH` resolution handles `ffprobe` sibling lookup cleanly.

- [ ] **Step 4: Implement `transcribeAudioWithWhisperCpp` + WAV conversion in `apps/worker/src/media/whisper.ts` and hook into `localMediaProcessor.ts` + `orchestrator.ts`**
  - Always decode audio to temp `16kHz` mono `pcm_s16le` WAV via FFmpeg before running `whisperCppBin` with `-m <model> -l <lang> -f <wav> -ojf -of <outBase>`, then clean temp WAV/JSON in `finally`.
  - Pass `language: params.config.language` from `orchestrator.ts` to `alignAudioSubtitles`.
  - Update `transcribeAudioChunksToWords` return union to include `"whisper_cpp"` and try `transcribeAudioWithWhisperCpp` first when `workerEnv.whisperMode === "local_whisper"` (and `whisperCppBin`/`whisperCppModel` exist on disk), falling back to OpenAI/Gemini only if missing or failed.

- [ ] **Step 5: Extract `postProcessRenderedVideo` & add ASS / Voice EQ / Cinema finish in `apps/worker/src/media/renderer.ts`**
  - Factor the FFmpeg post-process block (audio mix, ducking, SFX bed, `loudnorm=I=-14:TP=-1.5:LRA=11`, NVENC probe, thumbnail generation) into `export async function postProcessRenderedVideo(...)` so both `renderAndPostProcessVideo` (Remotion) and `renderHyperframesVideo` (Task 5) share one path.
  - Add optional `voicePolish` filter chain (`highpass=f=75,equalizer=f=3200:t=q:w=1.2:g=2,acompressor=threshold=-18dB:ratio=3:attack=10:release=120`) on `0:a` before ducking/mixing, optional ASS burn-in filter (`subtitles=...`) when `burnSubtitles` is enabled, and optional subtle cinema polish (`eq=contrast=1.03:saturation=1.05`).

- [ ] **Step 6: Run worker unit tests & typecheck**
  Run: `npm run test --workspace=@video-gen/worker && npm run typecheck --workspace=@video-gen/worker`
  Expected: All tests pass, zero TypeScript errors.

- [ ] **Step 7: Commit Task 2**
  Commit: `feat(worker): add offline whisper.cpp pipeline, ffprobe resolution, and shared FFmpeg post-processing`

---

### Task 3: Shared Schema Contracts & Pure HyperFrames Block Compiler (`packages/shared`)

**Files:**
- Modify: `packages/shared/src/schemas.ts`
- Modify: `packages/shared/package.json` / `packages/shared/src/index.ts` (export HyperFrames helpers)
- Create: `packages/shared/src/hyperframesCompiler.ts` (pure browser-safe & worker-shared curated HTML/CSS/GSAP block templates, SVG sanitizer integration, XSS escaping, and `window.__hf` timeline script)
- Test: `apps/worker/src/tests/worker.test.ts`

**Interfaces:**
- Consumes: Zod schemas in `packages/shared/src/schemas.ts`, `sanitizeVectorSvg` in `packages/shared/src/svg.ts`.
- Produces:
  - `TemplateIdSchema` extended with `"hyperframes_motion"`
  - `VisualPresetIdSchema` extended with `"hyperframes_editorial"` -> `resolveVisualPresetMapping("hyperframes_editorial")` returns `{ templateId: "hyperframes_motion", dominantStyle: "motion_graphics", pixelIntensity: 0 }`
  - `HyperframesBlockTypeSchema` (`"typography_hero" | "ui_feature_card" | "stat_callout" | "timeline_steps" | "svg_stage_beat" | "broll_split" | "quote_frame"`)
  - `HyperframesSceneSpecSchema` + optional `hyperframesPlan` on `RemotionVideoPropsSchema` / `ScenesStageOutputSchema`
  - Optional post-process booleans on `ProjectConfigSchema` (`voicePolish`, `cinemaFinish`, `burnSubtitles`, safe defaults)
  - `renderHyperframesHtmlDocument(params: { props: RemotionVideoProps; rewriteAssetUrl: (uri: string) => string; gsapInlineCode?: string; gsapScriptSrc?: string }): { html: string; durationSec: number; warnings: string[] }`

- [ ] **Step 1: Write failing schema & compiler tests in `apps/worker/src/tests/worker.test.ts`**
  Verify `TemplateIdSchema.parse("hyperframes_motion")`, `resolveVisualPresetMapping("hyperframes_editorial")`, backward compatibility of `ProjectConfigSchema.parse({})`, and `renderHyperframesHtmlDocument` output (`data-start`, `gsap.timeline({ paused: true })`, `window.__hf`, HTML escaping of `<script>`, sanitized SVG, exact `--hf-width`/`--hf-height` for 9:16 & 16:9).

- [ ] **Step 2: Run tests to verify failure**
  Run: `npm run test --workspace=@video-gen/worker`
  Expected: FAIL on missing `"hyperframes_motion"` and `renderHyperframesHtmlDocument`.

- [ ] **Step 3: Implement schemas & `packages/shared/src/hyperframesCompiler.ts`**
  Implement pure deterministic block templates (`typography_hero`, `ui_feature_card`, `stat_callout`, `timeline_steps`, `svg_stage_beat`, `broll_split`, `quote_frame`), kinetic word emphasis matched to `props.words`, smooth GSAP easing, and `window.__hf` (`seek`, `getDuration`, `play`, `pause`) without Node-only imports so both `apps/worker` and `apps/web` share the exact same renderer output.

- [ ] **Step 4: Build `@video-gen/shared` and run tests**
  Run: `npm run build --workspace=@video-gen/shared && npm run test --workspace=@video-gen/worker`
  Expected: PASS.

- [ ] **Step 5: Commit Task 3**
  Commit: `feat(shared): add hyperframes_motion schemas and shared HTML/GSAP block compiler`

---

### Task 4: HyperFrames Hybrid Director Agent & Disk Staging (`apps/worker/src/hyperframes/`)

**Files:**
- Create: `apps/worker/src/hyperframes/staging.ts` (stages `index.html`, localized local/remote assets, and bundled local `gsap.min.js` on disk for offline Chromium rendering)
- Create: `apps/worker/src/hyperframes/director.ts` (`enrichPropsForHyperframes`)
- Test: `apps/worker/src/tests/worker.test.ts`

**Interfaces:**
- Consumes: `renderHyperframesHtmlDocument`, `RemotionVideoProps`, `generateStructuredJson`, `resolveLocalAssetFsPath`, `workerEnv`.
- Produces:
  - `stageHyperframesProjectDir(params: { props: RemotionVideoProps; outDir: string }): Promise<{ projectDir: string; indexPath: string; durationSec: number; warnings: string[] }>`
  - `enrichPropsForHyperframes(params: { props: RemotionVideoProps; config: ProjectConfig; scriptText: string }): Promise<RemotionVideoProps>`

- [ ] **Step 1: Write failing unit tests in `apps/worker/src/tests/worker.test.ts`**
  Test:
  - `stageHyperframesProjectDir` writes `index.html` with inlined/local `gsap.min.js` (no external CDN dependency), copies `local://` assets into `outDir/assets/`, and rewrites references to relative `assets/...` paths.
  - `enrichPropsForHyperframes` deterministic fallback produces valid `hyperframesPlan` scenes aligned to audio duration even without Gemini API key.

- [ ] **Step 2: Run tests to verify failure**
  Run: `npm run test --workspace=@video-gen/worker`
  Expected: FAIL (`Cannot find module '../hyperframes/staging.js'`).

- [ ] **Step 3: Implement `staging.ts` and `director.ts`**
  Implement asset staging (`assets/` copy + relative URL rewriting) and AI structured scene planner (mapping script beats to curated `HyperframesBlockType` layouts, accent colors, metrics, UI callouts, and SVG cues with deterministic fallback).

- [ ] **Step 4: Run tests & typecheck**
  Run: `npm run test --workspace=@video-gen/worker && npm run typecheck --workspace=@video-gen/worker`
  Expected: PASS.

- [ ] **Step 5: Commit Task 4**
  Commit: `feat(worker): add HyperFrames director agent and offline disk staging`

---

### Task 5: Isolated Node `>=22.19` HyperFrames Runner & Worker Pipeline Wiring

**Files:**
- Create: `apps/worker/src/media/hyperframesRenderer.ts`
- Modify: `apps/worker/src/orchestrator.ts`
- Modify: `apps/worker/src/media/qaValidator.ts` (if preflight needs to allow `hyperframes_motion` HTML specs without requiring raster/Remotion fallback warnings)
- Test: `apps/worker/src/tests/worker.test.ts`

**Interfaces:**
- Consumes: `stageHyperframesProjectDir`, `postProcessRenderedVideo`, `resolveFfmpegPath`, `resolveFfprobePath`, `workerEnv`.
- Produces:
  - `resolveHyperframesNodeBinary(opts?: { envBin?: string; currentVersion?: string; currentExecPath?: string }): string`
  - `assertCompatibleHyperframesNodeVersion(versionStr: string): boolean`
  - `renderHyperframesVideo(params: { props: RemotionVideoProps; workDir: string; musicDb?: number; shouldCancel?: () => Promise<boolean>; onProgress?: (pct: number) => void | Promise<void> }): Promise<{ finalVideoPath: string; thumbnailPath: string }>`

- [ ] **Step 1: Write failing tests in `apps/worker/src/tests/worker.test.ts`**
  Test:
  - `assertCompatibleHyperframesNodeVersion` (`22.19.0` -> `true`, `22.22.0` -> `true`, `24.0.0` -> `true`, `22.15.0` -> `false`, `20.18.1` -> `false`).
  - `resolveHyperframesNodeBinary` (honors `HYPERFRAMES_NODE_BIN`, uses current `execPath` when `>=22.19.0`, throws descriptive error when running under Electron Node 20 without `HYPERFRAMES_NODE_BIN`).
  - `buildHyperframesCliArgs` (passes composition directory, `--output`, exact dimensions/fps, and injects `FFMPEG_PATH`/`FFPROBE_PATH`).

- [ ] **Step 2: Run tests to verify failure**
  Run: `npm run test --workspace=@video-gen/worker`
  Expected: FAIL (`Cannot find module '../media/hyperframesRenderer.js'`).

- [ ] **Step 3: Implement `apps/worker/src/media/hyperframesRenderer.ts` & wire `orchestrator.ts`**
  - In `renderHyperframesVideo`: compile composition to `workDir/hf-project`, spawn Node `>=22.19` executing the resolved HyperFrames CLI entrypoint (`node_modules/hyperframes/bin/hyperframes.mjs render ...`) with `FFMPEG_PATH` and `FFPROBE_PATH` in `env`, wire `shouldCancel` polling to kill child process cleanly, then invoke `postProcessRenderedVideo` for voice polish, ducking, SFX, loudnorm, optional ASS/cinema polish, and thumbnail.
  - In `apps/worker/src/orchestrator.ts`: route `params.props.templateId === "hyperframes_motion"` (in `runRenderStage`) to `renderHyperframesVideo` while leaving Remotion untouched for all other templates, and trigger `enrichPropsForHyperframes` during scene/render prop preparation when `templateId === "hyperframes_motion"`.

- [ ] **Step 4: Run tests & build worker**
  Run: `npm run build --workspace=@video-gen/worker && npm run test --workspace=@video-gen/worker`
  Expected: PASS.

- [ ] **Step 5: Commit Task 5**
  Commit: `feat(worker): isolate HyperFrames Node >=22.19 render runner and integrate with orchestrator`

---

### Task 6: Web UI Template Selector, `HyperframesPreview` & Real Local End-to-End Validation

**Files:**
- Create: `apps/web/src/components/HyperframesPreview.tsx`
- Modify: `apps/web/src/app/(app)/projects/[id]/page.tsx`
- Modify: `apps/web/src/app/(app)/studio/page.tsx` (and Studio preset selector / `api/ai/create-from-prompt` if template list is hardcoded)
- Test: `apps/web/package.json` (`npm run build --workspace=@video-gen/web` / `typecheck`) + Real local CLI render validation script in worker.

**Interfaces:**
- Consumes: `RemotionVideoProps` (with `templateId === "hyperframes_motion"`) and `renderHyperframesHtmlDocument` from `@video-gen/shared`.
- Note on client bundling: `renderHyperframesHtmlDocument` lives in `@video-gen/shared` with zero Node-only APIs, and `apps/web/public/vendor/gsap.min.js` serves local GSAP to the preview iframe offline.

- [ ] **Step 1: Verify where templates/presets are listed in `apps/web`**
  Check `apps/web/src/app/(app)/studio/page.tsx`, `apps/web/src/app/(app)/settings/page.tsx`, and API routes (`create-from-prompt`, `preferences`) so `"hyperframes_motion"` appears cleanly alongside existing presets.

- [ ] **Step 2: Serve local `gsap.min.js` in `apps/web/public/vendor/` and build `apps/web/src/components/HyperframesPreview.tsx`**
  Render a sandboxed `<iframe>` (`sandbox="allow-scripts allow-same-origin"`) powered by `renderHyperframesHtmlDocument({ props, rewriteAssetUrl: toBrowserLocalMediaUrl, gsapScriptSrc: "/vendor/gsap.min.js" })` with play/pause, scrubber (`window.__hf.seek(t)`), aspect-ratio sizing (`9:16` / `16:9`), and synchronized `<audio>` playback.

- [ ] **Step 3: Wire `HyperframesPreview` in `apps/web/src/app/(app)/projects/[id]/page.tsx` and template option in Studio/Settings**
  Switch between `<HyperframesPreview props={livePreview.props} />` when `livePreview.props.templateId === "hyperframes_motion"` and `<LazyRemotionPreview props={livePreview.props} />` otherwise.

- [ ] **Step 4: Build & typecheck `@video-gen/shared`, `@video-gen/worker`, and `@video-gen/web`**
  Run: `npm run build --workspace=@video-gen/shared && npm run test --workspace=@video-gen/worker && npm run typecheck --workspace=@video-gen/web`
  Expected: Zero errors across all packages.

- [ ] **Step 5: Run real local end-to-end validation (FFmpeg + `whisper.cpp` `ggml-small` + HyperFrames MP4 render)**
  Execute a local verification render generating voiceover (or sample Spanish audio) -> transcribing real word timestamps with `whisper-cli.exe` + `ggml-small.bin` -> compiling HyperFrames HTML/GSAP composition -> rendering MP4 via Node `>=22.19` + post-processing with FFmpeg -> probing output video stream/duration/audio LUFS with `ffprobe`/`ffmpeg` + extracting frame PNGs to visually inspect quality.

- [ ] **Step 6: Final Commit**
  Commit: `feat(web): add HyperframesPreview and Studio option for hyperframes_motion`
