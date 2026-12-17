# SVG Motion Styles & Agent Choreography Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform `animated_story` videos into true animated SVG motion graphics supporting all 6 visual styles (`flat_vector`, `isometric`, `line_art`, `infographics`, `whiteboard`, `vector_characters`) with Option A (coherent `dominantStyle` per video + targeted infographic/line-art cutaways) and articulated full-body characters.

**Architecture:** Parametric Remotion SVG components (`SvgMotionStyles.tsx` + upgraded full-body `AnimatedCharacter.tsx`) driven by structured scene JSON from `scenePlannerAgent` and validated in `antiSlideshowGate.ts`, bypassing raster AI paintings in `assetDirectorAgent` for `animated_story`.

**Tech Stack:** TypeScript, Zod (`@video-gen/shared`), Remotion (`@video-gen/remotion`), Node.js worker (`@video-gen/worker`), `node:test`.

## Global Constraints
- Option A style coherence: every `animated_story` plan selects one `dominantStyle` matching the topic and maintains it across scenes (with targeted `infographics` cutaways only for numeric/comparison beats).
- Never ask the LLM to emit raw SVG XML strings; all 6 styles render via deterministic, animated 30fps Remotion React SVG components.
- Full-body characters must render articulated legs/arms and animate locomotion (`walking`, `running`, `jumping`) plus gestures (`pointing`, `explaining`, `celebrating`, `thinking`, `working`, `floating`).
- Subtitles (`AnimatedCaptions`) must stay high-contrast on light `whiteboard` scenes as well as dark scenes.

## Review Focus
- `infographics` scenes with empty `infographicData` must render graceful default bars/rings without NaN or divide-by-zero.
- `whiteboard` scenes have light paper backgrounds (`#FAF8F5`); subtitles must remain legible without blending into white.
- Legacy projects in Supabase without `visualStyle`, `dominantStyle`, or `svgMotif` must parse cleanly with schema defaults.
- `narrative_scenes` and `gameplay_pixelated` must retain stock/AI media behavior unaffected by `animated_story`'s pure SVG mode.
- Articulated character `walking`/`running`/`jumping` cycles must render smoothly at `frame=0` and across multi-second scenes without visual clipping.

---

### Task 1: Shared Schemas for 6 SVG Styles, Motifs, and Articulated Poses

**Files:**
- Modify: `packages/shared/src/schemas.ts`
- Test: `packages/shared/src/tests/shared.test.ts`

- [ ] **Step 1: Add failing schema test in `packages/shared/src/tests/shared.test.ts`** verifying `MotionVisualStyleSchema`, `dominantStyle`, new poses (`walking`, `running`, `jumping`, `working`), `infographicData`, and backward-compatibility with legacy `ScenesStageOutput` payloads lacking `visualStyle`.
- [ ] **Step 2: Run `@video-gen/shared` test** (`npm.cmd test --workspace=@video-gen/shared`) to verify failure.
- [ ] **Step 3: Implement schemas in `packages/shared/src/schemas.ts`** (`MotionVisualStyleSchema`, `SvgMotifSchema`, `InfographicDatumSchema`, extended `CharacterPoseSchema`, `SceneAnimationSpecSchema`, `ScenesStageOutputSchema`).
- [ ] **Step 4: Run `@video-gen/shared` test** to verify pass.

### Task 2: 6 Parametric SVG Motion Engines & Full-Body Vector Character Rig

**Files:**
- Create: `packages/remotion/src/components/SvgMotionStyles.tsx`
- Modify: `packages/remotion/src/components/AnimatedCharacter.tsx`
- Modify: `packages/remotion/src/components/AnimatedCaptions.tsx`
- Modify: `packages/remotion/src/compositions/AnimatedStory.tsx`

- [ ] **Step 1: Upgrade `AnimatedCharacter.tsx`** to full-body articulated SVG (`viewBox="0 0 340 480"`) with upper/lower arms, hip/knee/leg animation (`walking`, `running`, `jumping`, idle breathing) + shadow.
- [ ] **Step 2: Create `SvgMotionStyles.tsx`** implementing `FlatVectorCanvas`, `IsometricCanvas`, `LineArtCanvas`, `InfographicsCanvas`, and `WhiteboardCanvas`, exporting `SvgMotionStyleBackdrop`.
- [ ] **Step 3: Update `AnimatedCaptions.tsx` and `AnimatedStory.tsx`** to render `SvgMotionStyleBackdrop` for `animated_story`, pass `lightBackground` on `whiteboard`, and position full-body characters cleanly without clipping.
- [ ] **Step 4: Build `@video-gen/shared` and `@video-gen/remotion`** (`npm.cmd run build --workspace=@video-gen/shared && npm.cmd run build --workspace=@video-gen/remotion`) to verify zero TypeScript errors.

### Task 3: Agent Prompt Alignment, Anti-Slideshow Validation & Pure-SVG Asset Routing

**Files:**
- Modify: `apps/worker/src/agents/specializedAgents.ts`
- Modify: `apps/worker/src/agents/antiSlideshowGate.ts`
- Modify: `apps/worker/src/orchestrator.ts`
- Test: `apps/worker/src/tests/worker.test.ts`

- [ ] **Step 1: Write failing tests in `apps/worker/src/tests/worker.test.ts`** verifying:
  - `buildRemotionProps` preserves `visualStyle`, `svgMotif`, `infographicData`, and `walking` pose.
  - `evaluateSlideshowRisk` checks motif/pose/style motion richness for `animated_story`.
  - `assetDirectorAgent` or pure-SVG helper keeps `animated_story` scenes clean (`gradient` canvas for SVG motion) when no custom user upload exists.
- [ ] **Step 2: Update `scenePlannerAgent`, `assetDirectorAgent`, `antiSlideshowGate.ts`, and `orchestrator.ts`** for Option A (`dominantStyle`, 6-style choreography, infographic data extraction, full-body poses, and skipping raster AI generation on `animated_story`).
- [ ] **Step 3: Run full build & tests** (`npm.cmd run build; if ($LASTEXITCODE -eq 0) { npm.cmd test }`).
- [ ] **Step 4: Restart `dev:web` and `dev:worker`, commit and push to `origin/main`** so Vercel picks up both the fix and upgraded agents.
