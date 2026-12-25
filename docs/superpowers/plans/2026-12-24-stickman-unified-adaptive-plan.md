# Stickman Unified Adaptive System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Consolidate VideoForge AI onto one flagship visual engine — original exterior-contoured Stickman v2 modular characters acting inside script-adaptive, multi-aspect SVG environments over HyperFrames GSAP + FFmpeg — while eliminating Remotion, the 5 unused HyperFrames themes, redundant UI selectors, and routing `"Video personalizado"` (`custom_media`) to a fast native FFmpeg compositor.

**Architecture:** `@video-gen/shared` normalizes all legacy templates/themes to Stickman Studio, adds an exterior two-pass Stickman v2 SVG rig (`stickmanFaceAndOutfits.ts` + `stickmanRig.ts`), and fixes HyperFrames transition opacity and subtitle safe zones (`hyperframesCompiler.ts`). `@video-gen/worker` generates a persistent cast bible + semantic stage SVG artwork (`specializedAgents.ts`), orchestrates multi-actor Stickman choreography (`hyperframes/director.ts`), and adds `renderCustomMediaWithFfmpeg` (`customMediaRenderer.ts`) so `packages/remotion` can be deleted completely across web, worker, desktop, and CI.

**Tech Stack:** TypeScript monorepo (`@video-gen/shared`, `@video-gen/worker`, `@video-gen/web`, `@video-gen/desktop`), Zod, HyperFrames (`0.10.63`) + GSAP (`3.15.1`), FFmpeg/FFprobe static binaries, Next.js 15 + React 19, Electron 35 + Node `>=22.19`, `node:test`.

**Spec:** [docs/superpowers/specs/2026-12-24-stickman-unified-adaptive-design.md](file:///c:/GitHub/video_generate/docs/superpowers/specs/2026-12-24-stickman-unified-adaptive-design.md)

## Global Constraints

- **Node.js floor:** HyperFrames renders require Node `>=22.19.0`; CI release runs on Node `22`.
- **Single flagship auto style:** Every automated project converges on `templateId = "hyperframes_motion"` and Stickman theme `"stickman_mentality"` (**Stickman Studio**); no multi-engine or 6-theme UI selectors remain.
- **No Remotion dependencies:** `packages/remotion`, `@remotion/*`, `stage/remotion-bundle`, and `build remotion package` CI steps are removed completely; headless Chrome provisioning uses non-Remotion tooling toward `stage/chromium-browser/chrome-headless-shell`.
- **Stickman exterior silhouette & full face:** Zero black strokes inside shoulders, elbows, hips, or knees (two-pass outline-under-fill rig); every character includes expressive eyes, brows, stylized nose, animated mouth, and role accessories.
- **Clean typography & zero dark transitions:** Zero `ESCENA X` headers, zero arbitrary chopped word pill clouds, bottom subtitles by default (honoring user override), and zero `opacity: 0` dark frames on incoming scenes.
- **UI copy & DB compatibility:** Spanish user-facing copy; legacy Supabase `text`/`jsonb` values coerce silently on Zod parse without destructive SQL migrations.

## Review Focus

1. **Legacy Supabase DB rows (`template_id = "animated_story"`, `hyperframesTheme = "editorial_glass"`, legacy `visualPreset`)**: must parse cleanly and coerce to `"hyperframes_motion"` / `"stickman_mentality"` without runtime validation failures (pinned in Task 1).
2. **Offline or partial Gemini fallback on non-productivity scripts (e.g., Biblical/historical narratives)**: deterministic Stickman fallback must build neutral dramatic stages with cast roles and zero productivity clichés (`SOBREPENSADOR`, `EJECUTOR`, `Mentality.`, `iceberg_roots` bamboo, chopped 4-word pills, or `ESCENA X`) (pinned in Task 4).
3. **Malformed or opaque-rect AI scene SVGs**: SVG sanitization for Stickman stages must strip `<script>`, UI `<text>` clutter, opaque full-canvas backdrop `<rect>`s, and accidentally drawn background stick figures without throwing on partial/markdown-fenced SVG (pinned in Task 4).
4. **Multi-aspect bounds (`9:16` `900×1100`, `1:1` `1000×1000`, `16:9` `1600×900`) & subtitle position override bug**: out-of-range AI coordinates clamp inside safe ground bounds and subtitle position honors user config defaulting to `"bottom"` (never silently forced to `"top"`) with zero text collisions (pinned in Task 1, Task 3, and Task 6).
5. **`custom_media` edge inputs (mixed silence-trimmed clips, missing `pipCard`, or no user voiceover + `preserveVideoAudio`)**: `buildCustomMediaFilterGraph` must build valid FFmpeg inputs and `filter_complex` graphs without Chromium fallback or invalid stream labels (pinned in Task 5).

---

## File Structure

- **Modify:** `packages/shared/src/schemas.ts`, `packages/shared/src/index.ts`, `packages/shared/src/stickmanRig.ts`, `packages/shared/src/hyperframesCompiler.ts`, `packages/shared/src/tests/shared.test.ts`
- **Create:** `packages/shared/src/stickmanFaceAndOutfits.ts` (face rig v2, modular role outfits/props, exterior two-pass actor builder — keeps `stickmanRig.ts` focused on stage composition & GSAP runtime)
- **Modify:** `apps/worker/src/agents/specializedAgents.ts`, `apps/worker/src/hyperframes/director.ts`, `apps/worker/src/orchestrator.ts`, `apps/worker/src/media/renderer.ts`, `apps/worker/src/customMediaPipeline.ts`, `apps/worker/package.json`, `apps/worker/src/tests/worker.test.ts`, `apps/worker/scripts/verify-hyperframes.mjs`
- **Create:** `apps/worker/src/media/customMediaRenderer.ts` (direct FFmpeg `filter_complex` compositor for `custom_media`)
- **Modify:** `apps/web/src/components/VideoPreferencesPanel.tsx`, `apps/web/src/app/(app)/studio/page.tsx`, `apps/web/src/app/(app)/projects/[id]/page.tsx`, `apps/web/src/app/api/preferences/route.ts`, `apps/web/src/app/api/ai/create-from-prompt/route.ts`, `apps/web/src/app/api/projects/route.ts`, `apps/web/package.json`
- **Delete:** `apps/web/src/components/RemotionPreview.tsx`, `packages/remotion/**`
- **Modify:** `package.json`, `apps/desktop/scripts/prepare-stage.mjs`, `apps/desktop/main.cjs`, `apps/desktop/package.json`, `.github/workflows/ci.yml`, `.github/workflows/desktop-release.yml`

---

### Task 1: Unified Schemas, Cast Bible & Aspect Stage Bounds (`@video-gen/shared`)

**Files:**
- Modify: `packages/shared/src/schemas.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/src/tests/shared.test.ts`

**Interfaces:**
- Produces:
  - `normalizeTemplateId(raw: unknown): TemplateId` (always returns `"hyperframes_motion"`)
  - `normalizeHyperframesTheme(raw: unknown): HyperframesThemeId` (always returns `"stickman_mentality"`)
  - `StickmanOutfitAccessorySchema`, `StickmanPaletteMoodSchema`, `StickmanCastMemberSchema`, `AdaptiveStickmanActorPlacementSchema`
  - `resolveStickmanStageDimensions(aspectRatio?: VideoAspectRatio): { width: number; height: number; viewBox: string; groundY: number }` (`9:16` -> `900×1100`, `groundY: 840`; `1:1` -> `1000×1000`, `groundY: 770`; `16:9` -> `1600×900`, `groundY: 710`)
  - Extended `VisualBibleSchema` (`cast?: StickmanCastMember[]`), `RemotionVideoPropsSchema` (`stickmanCast?: StickmanCastMember[]`), & `HyperframesSceneSpecSchema` (`paletteMood`, `stageBgSvg`, `stagePropSvg`, `actors`, `crowdCount`, `crowdTint`, `conceptTag`, `omitLabels`)
  - Updated `SubtitleStyleSchema` default `position: "bottom"`

- [ ] **Step 1: Write failing schema tests in `packages/shared/src/tests/shared.test.ts`**

```ts
test("legacy templateId, hyperframesTheme and visualPreset normalize to unified Stickman Studio", () => {
  assert.equal(TemplateIdSchema.parse("animated_story"), "hyperframes_motion");
  assert.equal(TemplateIdSchema.parse("gameplay_pixelated"), "hyperframes_motion");
  assert.equal(HyperframesThemeIdSchema.parse("editorial_glass"), "stickman_mentality");
  const cfg = ProjectConfigSchema.parse({ hyperframesTheme: "paper_halftone" });
  assert.equal(cfg.hyperframesTheme, "stickman_mentality");
  assert.equal(cfg.subtitleStyle.position, "bottom");
  const studio = StudioPreferencesSchema.parse({
    visualPreset: "2d_flat",
    hyperframesTheme: "blueprint_tech",
  });
  assert.equal(studio.hyperframesTheme, "stickman_mentality");
});

test("resolveStickmanStageDimensions adapts viewBox and groundY per aspect ratio", () => {
  assert.deepEqual(resolveStickmanStageDimensions("9:16"), {
    width: 900,
    height: 1100,
    viewBox: "0 0 900 1100",
    groundY: 840,
  });
  assert.deepEqual(resolveStickmanStageDimensions("1:1"), {
    width: 1000,
    height: 1000,
    viewBox: "0 0 1000 1000",
    groundY: 770,
  });
  assert.deepEqual(resolveStickmanStageDimensions("16:9"), {
    width: 1600,
    height: 900,
    viewBox: "0 0 1600 900",
    groundY: 710,
  });
});

test("Stickman v2 cast bible, outfits, poses and actor placements validate cleanly", () => {
  const bible = VisualBibleSchema.parse({
    artStyle: "Stickman Studio",
    palette: ["#07080d", "#facc15", "#f8fafc"],
    cast: [
      {
        castId: "adam",
        name: "Adán",
        bodyColor: "#f8fafc",
        accentColor: "#facc15",
        accessories: ["crown", "royal_robe"],
        scale: 1.05,
        defaultMood: "awe",
      },
    ],
  });
  assert.equal(bible.cast?.length, 1);

  const spec = HyperframesSceneSpecSchema.parse({
    sceneId: "scene_1",
    blockType: "svg_stage_beat",
    headline: "El trono vacío",
    paletteMood: "gold_glory",
    omitLabels: true,
    actors: [
      {
        castId: "adam",
        x: 450,
        y: 840,
        startPose: "enthroned",
        endPose: "kneeling",
        pivotPhrase: "al caer",
        startMood: "awe",
        endMood: "sorrow",
      },
    ],
  });
  assert.equal(spec.actors?.[0]?.startPose, "enthroned");
});
```

- [ ] **Step 2: Run shared tests to verify they fail**

Run: `npm run test --workspace=@video-gen/shared`
Expected: FAIL because `resolveStickmanStageDimensions` is undefined and legacy coercion / new enums do not exist yet.

- [ ] **Step 3: Implement schema extensions & legacy coercions in `packages/shared/src/schemas.ts` and export from `packages/shared/src/index.ts`**

Add:
- `normalizeTemplateId(raw: unknown): "hyperframes_motion"` & wrap `TemplateIdSchema` with `z.preprocess(...)` rejecting non-string non-empty primitives only or mapping known strings cleanly to `"hyperframes_motion"`.
- `normalizeHyperframesTheme(raw: unknown): "stickman_mentality"` & wrap `HyperframesThemeIdSchema` identically.
- `StickmanOutfitAccessorySchema`, `StickmanPaletteMoodSchema`, expanded `StickmanPoseSchema` (+ `enthroned`, `kneeling`, `reaching_up`, `pointing`, `chained_hunched`, `shielding`, `conversing`, `falling`, `crowned_standing`) & `StickmanMoodSchema` (+ `sorrow`, `awe`, `angry`, `determined`).
- `StickmanCastMemberSchema` (`castId`, `name`, `bodyColor`, `accentColor`, `accessories` max 3, `scale` 0.5–1.5, `defaultMood`).
- `AdaptiveStickmanActorPlacementSchema` (`castId?`, `x`, `y`, `scale?`, `flipX?`, `startPose`, `endPose?`, `pivotPhrase?`, `startMood?`, `endMood?`, `propOverride?`, `lookDir?`, `actionIntensity?`).
- Optional `stickmanCast?: StickmanCastMember[]` on `RemotionVideoPropsSchema`, and optional fields on `HyperframesSceneSpecSchema`: `paletteMood`, `stageBgSvg`, `stagePropSvg`, `actors` (max 6), `crowdCount`, `crowdTint`, `conceptTag`, `omitLabels`.
- Update `SubtitleStyleSchema` default `position` from `"center"` to `"bottom"` and `ProjectConfigSchema` / `StudioPreferencesSchema` defaults to `hyperframesTheme: "stickman_mentality"`, `visualPreset: "hyperframes_editorial"`.
- Implement and export `resolveStickmanStageDimensions(aspectRatio: VideoAspectRatio = "9:16")`.

- [ ] **Step 4: Run shared build & tests to verify Task 1 passes**

Run: `npm run build --workspace=@video-gen/shared && npm run test --workspace=@video-gen/shared`
Expected: All existing tests updated/compatible + new Task 1 assertions PASS (update any legacy shared test assertions expecting `gameplay_pixelated` verbatim to assert `"hyperframes_motion"`).

- [ ] **Step 5: Commit Task 1**

```bash
git add packages/shared/src/schemas.ts packages/shared/src/index.ts packages/shared/src/tests/shared.test.ts
git commit -m "feat(shared): unify schemas to Stickman Studio and add cast/aspect specs"
```

---

### Task 2: Original Exterior-Contoured Stickman v2 Rig & Face/Outfit SVG Templates (`@video-gen/shared`)

**Files:**
- Create: `packages/shared/src/stickmanFaceAndOutfits.ts`
- Modify: `packages/shared/src/stickmanRig.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/src/tests/shared.test.ts`

**Interfaces:**
- Consumes from Task 1: `StickmanPose`, `StickmanMood`, `StickmanOutfitAccessory`, `StickmanPaletteMood`, `StickmanCastMember`, `HyperframesSceneSpec`, `resolveStickmanStageDimensions`
- Produces:
  - `renderFaceRigV2Svg(mood: StickmanMood, lookDir?: -1 | 0 | 1): string` (contains `[data-face="eye_l"]`, `[data-face="eye_r"]`, `[data-face="brow_l"]`, `[data-face="brow_r"]`, `[data-face="nose"]`, `[data-face="mouth"]`)
  - `renderOutfitLayerSvg(accessory: StickmanOutfitAccessory, attachTo: "head" | "torso" | "hand", accentColor?: string): string`
  - `renderStickmanActorV2Svg(opts: StickmanActorRenderOptions): string` (renders `<g data-layer="outline">` underneath `<g data-layer="fill">` with zero per-segment internal stroke)
  - `renderAdaptiveStickmanStageHtml(opts: { spec: HyperframesSceneSpec; stageDims: { width: number; height: number; viewBox: string; groundY: number }; castById: Map<string, StickmanCastMember>; kicker?: string; headline?: string; customBgSvg?: string; customPropSvg?: string }): string`

- [ ] **Step 1: Write failing tests in `packages/shared/src/tests/shared.test.ts`**

```ts
test("renderStickmanActorV2Svg renders continuous exterior silhouette with full face and outfits", () => {
  const svg = renderStickmanActorV2Svg({
    x: 450,
    y: 840,
    pose: "enthroned",
    endPose: "kneeling",
    mood: "awe",
    endMood: "sorrow",
    accessories: ["crown", "royal_robe"],
    bodyColor: "#f8fafc",
    accentColor: "#facc15",
    lookDir: 1,
  });

  // Two-pass exterior contour: outline layer + fill layer without per-bone internal borders
  assert.ok(svg.includes('data-layer="outline"'));
  assert.ok(svg.includes('data-layer="fill"'));
  const fillSlice = svg.split('data-layer="fill"')[1] ?? "";
  assert.ok(!fillSlice.includes('data-role="limb-seg" stroke="#0b0b0f"'));

  // Full expressive face: eyes, brows, nose, mouth
  assert.ok(svg.includes('data-face="eye_l"'));
  assert.ok(svg.includes('data-face="brow_l"'));
  assert.ok(svg.includes('data-face="nose"'));
  assert.ok(svg.includes('data-face="mouth"'));

  // Role accessories attached
  assert.ok(svg.includes('data-accessory="crown"'));
  assert.ok(svg.includes('data-accessory="royal_robe"'));
});

test("renderAdaptiveStickmanStageHtml avoids ESCENA X noise, renders multi-cast and custom SVGs", () => {
  const cast = new Map([
    [
      "adam",
      {
        castId: "adam",
        name: "Adán",
        bodyColor: "#f8fafc",
        accentColor: "#facc15",
        accessories: ["crown"] as const,
        scale: 1,
        defaultMood: "awe" as const,
      },
    ],
    [
      "shadow",
      {
        castId: "shadow",
        name: "Sombra",
        bodyColor: "#52525b",
        accentColor: "#ef4444",
        accessories: ["shadow_cloak"] as const,
        scale: 1.08,
        defaultMood: "angry" as const,
      },
    ],
  ]);

  const html = renderAdaptiveStickmanStageHtml({
    spec: {
      sceneId: "scene_1",
      blockType: "svg_stage_beat",
      headline: "El trono vacío",
      accentColor: "#facc15",
      metrics: [],
      bullets: ["ALGUIEN", "SANGRE", "MISMA", "PODÍA"],
      paletteMood: "gold_glory",
      omitLabels: true,
      actors: [
        { castId: "adam", x: 320, y: 840, startPose: "crowned_standing", flipX: false },
        { castId: "shadow", x: 600, y: 840, startPose: "enthroned", flipX: true },
      ],
    },
    stageDims: resolveStickmanStageDimensions("9:16"),
    castById: cast,
    customBgSvg: '<svg viewBox="0 0 900 1100"><circle cx="450" cy="400" r="180" fill="#1e293b"/></svg>',
    customPropSvg: '<svg viewBox="0 0 900 1100"><path data-stage-prop="throne" d="M400 720 L500 720 L480 840 L420 840 Z" fill="#facc15"/></svg>',
  });

  assert.ok(!html.includes("ESCENA 1"));
  assert.ok(!html.includes("Mentality."));
  assert.ok(!html.includes(">SANGRE<"));
  assert.ok(html.includes('data-stage-prop="throne"'));
  assert.equal((html.match(/data-stick-actor="true"/g) ?? []).length, 2);
});
```

*(Also ensure `"crowned_standing"` is included in `StickmanPoseSchema` in Task 1 or map to `standing_focus` / include in pose table! Fix in Task 1 Step 3 & Task 2 consistency check: include `crowned_standing` in `StickmanPoseSchema` or replace with `standing_focus` + `crown` — let's include `crowned_standing` explicitly in Task 1's `StickmanPoseSchema` list so `enthroned`, `kneeling`, `reaching_up`, `pointing`, `chained_hunched`, `shielding`, `conversing`, `falling`, `crowned_standing` are all supported!)*

- [ ] **Step 2: Run shared tests to verify they fail**

Run: `npm run test --workspace=@video-gen/shared`
Expected: FAIL (`renderStickmanActorV2Svg` and `renderAdaptiveStickmanStageHtml` not found).

- [ ] **Step 3: Create `packages/shared/src/stickmanFaceAndOutfits.ts`**

Implement:
- `renderFaceRigV2Svg(mood, lookDir)`: draws outer eye sclera + dark pupil shifted by `lookDir * 1.4`, dynamic brow vectors, minimal L/curve directional nose (`data-face="nose"`), and curved smile/frown/open-O mouth (`data-face="mouth"`).
- `renderOutfitLayerSvg(accessory, attachTo, accentColor)`: crisp original SVG components (`crown`, `fallen_crown`, `halo_aura`, `royal_robe`, `shadow_cloak`, `dark_horns_aura`, `suit_tie`, `hoodie`, `cap`, `headband`, `chains_shackles`, `sword_shield`, `scroll_book`, `staff`, `briefcase`, `glasses`, `apron`), tagged `data-accessory="..."` and mounted to the appropriate head/torso/hand group.
- Two-pass skeleton SVG builder (`renderTwoPassStickmanBody`) writing `data-layer="outline"` first (`fill="#0b0b0f"`, expanded widths `w + 6`) and `data-layer="fill"` second (clean gradient/tint fill, zero internal stroke across joints), preserving identical `data-joint` hierarchy on both layers so GSAP `actor.querySelectorAll('[data-joint="..."]')` drives both silhouette and fill synchronously.

- [ ] **Step 4: Update `packages/shared/src/stickmanRig.ts` and `packages/shared/src/index.ts`**

Update:
- Add IK pose definitions + frame evaluators in `STICKMAN_POSES` and `computeStickPoseFrame` for `enthroned`, `kneeling`, `reaching_up`, `pointing`, `chained_hunched`, `shielding`, `conversing`, `falling`, `crowned_standing`.
- Update GSAP runtime `setupStickmanScene` and `setJointRot` to apply joint transforms across `querySelectorAll('[data-joint="..."]')` (driving both outline and fill passes simultaneously) plus animate pupil look, blink, mouth subtle pulse, and mouth/brow curves for `sorrow`, `awe`, `angry`, `determined`.
- Implement and export `renderStickmanActorV2Svg` (replacing internal per-bone borders) and `renderAdaptiveStickmanStageHtml` (supporting `stageDims`, `paletteMood` lighting gradients, `customBgSvg` + `customPropSvg` layers safely inlined via stripped inner `<svg>` `<g>`, 1–6 foreground actors + optional silhouette `crowdCount`, omitting `ESCENA X` headers & chopped pill clouds, rendering optional clean comparison/stat badge only when `!spec.omitLabels && (spec.conceptTag || (spec.leftLabel && spec.rightLabel))`). Keep existing `renderStickmanCompositionHtml` delegating cleanly for compatibility.

- [ ] **Step 5: Run shared build & tests to verify Task 2 passes**

Run: `npm run build --workspace=@video-gen/shared && npm run test --workspace=@video-gen/shared`
Expected: PASS.

- [ ] **Step 6: Commit Task 2**

```bash
git add packages/shared/src/stickmanFaceAndOutfits.ts packages/shared/src/stickmanRig.ts packages/shared/src/index.ts packages/shared/src/schemas.ts packages/shared/src/tests/shared.test.ts
git commit -m "feat(shared): build exterior-contoured Stickman v2 rig, face and outfits"
```

---

### Task 3: HyperFrames Compiler Transition & Subtitle Layout Fix (`@video-gen/shared`)

**Files:**
- Modify: `packages/shared/src/hyperframesCompiler.ts`
- Test: `packages/shared/src/tests/shared.test.ts`

**Interfaces:**
- Consumes from Tasks 1 & 2: `renderAdaptiveStickmanStageHtml`, `resolveStickmanStageDimensions`, `VisualBible.cast`, `SubtitleStyleSchema` (`position: "bottom"` default)
- Produces: updated `renderHyperframesHtmlDocument(params: RenderHyperframesHtmlParams): RenderedHyperframesHtml`

- [ ] **Step 1: Write failing tests in `packages/shared/src/tests/shared.test.ts`**

```ts
test("renderHyperframesHtmlDocument eliminates opacity-0 hero dark flash and honors aspect-aware bottom subtitles", () => {
  const compiled = renderHyperframesHtmlDocument({
    props: {
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "Historia de prueba",
      width: 1920,
      height: 1080,
      fps: 30,
      durationInFrames: 180,
      subtitleStyle: SubtitleStyleSchema.parse({}),
      words: [
        { word: "Imagina", startMs: 100, endMs: 500 },
        { word: "un", startMs: 500, endMs: 800 },
        { word: "trono", startMs: 800, endMs: 1300 },
      ],
      scenes: [
        {
          id: "s1",
          startFrame: 0,
          endFrame: 90,
          assetType: "gradient",
          assetUrl: "",
          spokenText: "Imagina un trono",
        },
        {
          id: "s2",
          startFrame: 90,
          endFrame: 180,
          assetType: "gradient",
          assetUrl: "",
          spokenText: "Adán cayó",
        },
      ],
      hyperframesPlan: [
        {
          sceneId: "s1",
          blockType: "svg_stage_beat",
          headline: "El trono",
          accentColor: "#facc15",
          metrics: [],
          bullets: [],
          paletteMood: "gold_glory",
          omitLabels: true,
        },
        {
          sceneId: "s2",
          blockType: "svg_stage_beat",
          headline: "La caída",
          accentColor: "#ef4444",
          metrics: [],
          bullets: [],
          paletteMood: "dark_conflict",
          omitLabels: true,
        },
      ],
    },
  });

  // Never fade [data-hf-hero] from opacity 0 over opaque scene background
  assert.ok(!compiled.html.includes("master.fromTo(\n            hero,\n            { y: 38, scale: 0.92, opacity: 0 }"));
  assert.ok(!compiled.html.includes("{ y: 38, scale: 0.92, opacity: 0 }"));
  // 16:9 uses 1600x900 viewBox and bottom captions
  assert.ok(compiled.html.includes('viewBox="0 0 1600 900"'));
  assert.ok(compiled.html.includes("bottom: 6.5%"));
});
```

- [ ] **Step 2: Run shared tests to verify failure**

Run: `npm run test --workspace=@video-gen/shared`
Expected: FAIL (`opacity: 0` hero fade and `0 0 900 1100` hardcoded portrait stage).

- [ ] **Step 3: Refactor `packages/shared/src/hyperframesCompiler.ts`**

Apply:
- Remove unused theme CSS blocks (`paper_halftone`, `blueprint_tech`, `documentary_board`, `cosmos_vector`, `editorial_glass` overrides) and simplify fallback inference (`inferDefaultSpec`) to emit clean `svg_stage_beat` Stickman specs (no `timeline_steps`, no `01 / ESCENA`, no chopped `bullets`).
- Derive `aspectRatio` from `props.width` / `props.height`, call `resolveStickmanStageDimensions(aspectRatio)` and build `castById` map from `props.stickmanCast` (add optional `stickmanCast?: StickmanCastMember[]` to `RemotionVideoPropsSchema` in Task 1!).
- Route Stickman blocks (`svg_stage_beat` when Stickman active, plus legacy block types mapped to Stickman) through `renderAdaptiveStickmanStageHtml` passing `scene.animation?.sceneBackgroundSvg` and `scene.animation?.svgMarkup`.
- Fix scene transition timeline in embedded JS:
  - Keep incoming `.hf-scene` visible cleanly without fading `[data-hf-hero]` or `[data-hf-stage]` from `opacity: 0` over an already opaque background (animate slight settle `scale: 0.985 -> 1` with `opacity: 1` for immediate punch and zero dark/black intermediate frames).
- Adjust `.hf-scene` bottom padding per aspect ratio (`18%` portrait, `14%` square, `11%` `16:9`) and honor `props.subtitleStyle?.position` (`bottom` default, `"top"` / `"center"` supported).

- [ ] **Step 4: Run shared build & tests**

Run: `npm run build --workspace=@video-gen/shared && npm run test --workspace=@video-gen/shared`
Expected: PASS.

- [ ] **Step 5: Commit Task 3**

```bash
git add packages/shared/src/hyperframesCompiler.ts packages/shared/src/schemas.ts packages/shared/src/tests/shared.test.ts
git commit -m "fix(shared): eliminate dark frame transitions and wire adaptive Stickman compiler"
```

---

### Task 4: Persistent Cast Bible, Adaptive Stage SVG & Narrative Director (`@video-gen/worker`)

**Files:**
- Modify: `apps/worker/src/agents/specializedAgents.ts`
- Modify: `apps/worker/src/hyperframes/director.ts`
- Modify: `apps/worker/src/orchestrator.ts`
- Test: `apps/worker/src/tests/worker.test.ts`

**Interfaces:**
- Consumes from Tasks 1–3: `StickmanCastMember`, `resolveStickmanStageDimensions`, `AdaptiveStickmanActorPlacement`, `HyperframesSceneSpec`
- Produces:
  - `enrichStickmanScenesWithStageSvg(params: { scenes: ScenesStageOutput["scenes"]; script: ScriptStageOutput; aspectRatio: VideoAspectRatio; cast: StickmanCastMember[]; customVisualStyle?: string; onProgress?: (done: number, total: number) => Promise<void> }): Promise<Map<string, { sceneBackgroundSvg?: string; svgMarkup?: string }>>`
  - Updated `assetDirectorAgent` (removes `!isStickman` skip; populates Stickman stage SVGs)
  - Updated `director.ts` (`enrichPropsForHyperframes` attaching `stickmanCast` + adaptive per-scene `actors[]`, `paletteMood`, optional minimal `conceptTag`/`leftLabel`/`rightLabel`; narrative fallback with zero productivity clichés or chopped keyword clouds)

- [ ] **Step 1: Write failing worker tests in `apps/worker/src/tests/worker.test.ts`**

```ts
test("Stickman narrative director fallback produces zero productivity clichés or ESCENA labels on Biblical story", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "";
  try {
    const props = RemotionVideoPropsSchema.parse({
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      title: "El Plan Eterno",
      width: 1080,
      height: 1920,
      durationInFrames: 270,
      scenes: [
        {
          id: "sc_1",
          startFrame: 0,
          endFrame: 90,
          assetType: "gradient",
          assetUrl: "",
          spokenText: "Imagina un trono de oro vacío en la cima del mundo",
        },
        {
          id: "sc_2",
          startFrame: 90,
          endFrame: 180,
          assetType: "gradient",
          assetUrl: "",
          spokenText: "El creador hizo lo impensable y dejó su gloria",
        },
        {
          id: "sc_3",
          startFrame: 180,
          endFrame: 270,
          assetType: "gradient",
          assetUrl: "",
          spokenText: "Alguien con la misma sangre podía pagar el rescate",
        },
      ],
    });

    const enriched = await enrichPropsForHyperframes({
      props,
      config: ProjectConfigSchema.parse({}),
      scriptText: props.scenes.map((s) => s.spokenText).join(" "),
    });

    const serialized = JSON.stringify(enriched.hyperframesPlan);
    assert.ok(!serialized.includes("SOBREPENSADOR"));
    assert.ok(!serialized.includes("EJECUTOR"));
    assert.ok(!serialized.includes("iceberg_roots"));
    assert.ok(!serialized.includes("ESCENA 1"));
    assert.ok(!serialized.includes("Mentality."));
    for (const sp of enriched.hyperframesPlan ?? []) {
      assert.equal(sp.bullets.length, 0);
      assert.ok((sp.actors?.length ?? 0) >= 1);
    }
  } finally {
    process.env.GEMINI_API_KEY = prevKey ?? "";
  }
});

test("sanitizeStickmanStageSvg strips full-canvas opaque backdrop rects, scripts and UI text", () => {
  const dirty = '<svg viewBox="0 0 900 1100"><script>bad()</script><rect x="0" y="0" width="900" height="1100" fill="#000"/><text x="20" y="40">ESCENA 1</text><path d="M200 700 L700 700 L650 840 L250 840 Z" fill="#facc15"/></svg>';
  const cleaned = sanitizeVectorSvg(dirty, {
    defaultViewBox: "0 0 900 1100",
    stripUiTextNoise: true,
    stripLayerBackdrop: true,
  });
  assert.ok(cleaned);
  assert.ok(!cleaned.includes("<script>"));
  assert.ok(!cleaned.includes("ESCENA 1"));
  assert.ok(!cleaned.includes('height="1100" fill="#000"'));
  assert.ok(cleaned.includes("#facc15"));
});
```

- [ ] **Step 2: Run worker tests to verify failure**

Run: `npm run test --workspace=@video-gen/worker`
Expected: FAIL (`director.ts` currently returns `cliff_climb`/`iceberg_roots`, `bullets` arrays of 4 words, `ESCENA 1`, and zero `actors` array).

- [ ] **Step 3: Implement Cast Bible + Stage SVG Generator in `apps/worker/src/agents/specializedAgents.ts`**

Apply:
- Remove outdated template/productivity Mentality prompt rules in `scenePlannerAgent` (`stickmanThemeNote` updated to instruct **Stickman Studio**: define recurring story cast in `visualBible.cast` with `accessories`, describe literal scene locations/props in `imagePrompt`, never productivity clichés).
- Implement `enrichStickmanScenesWithStageSvg`:
  - Uses `resolveStickmanStageDimensions(aspectRatio)` (`viewBox` and `groundY`).
  - Batches scenes (4 per chunk, bounded timeout) asking Gemini for `{ backdropSvg, stagePropSvg }` containing ONLY environment/props (throne over Earth, broken chains, light beams, courtroom, city, desk, etc.) anchored to `groundY`, **explicitly forbidden from drawing stickman characters, UI boxes, or text labels inside the SVG**.
  - Sanitizes via `sanitizeVectorSvg(..., { defaultViewBox: stageDims.viewBox, stripUiTextNoise: true, stripLayerBackdrop: true })`.
- Update `assetDirectorAgent`: remove `const isStickman = ... && !isStickman` gate! When `enableSvgFallback !== false`, call `enrichStickmanScenesWithStageSvg` and attach `sceneBackgroundSvg` + `svgMarkup` onto `updatedScenesPlan` so `director.ts` and `hyperframesCompiler.ts` receive real script-tailored stage SVG art.

- [ ] **Step 4: Rewrite `apps/worker/src/hyperframes/director.ts` and wire `stickmanCast` + subtitle default in `apps/worker/src/orchestrator.ts`**

Apply in `director.ts`:
- Export `enrichPropsForHyperframes({ props, config, scriptText, stickmanCast })`.
- Replace hardcoded `NARRATIVE_CONTRAST_ROTATION`, `extractStickmanShortKeywords`, `cliff_climb` / `iceberg_roots` regex matcher, and `ESCENA ${idx+1}` kickers with narrative Stickman choreography:
  - AI planner outputs per-scene `paletteMood`, `actors` (`1..4` referencing `castId`, `(x, y)` clamped inside `resolveStickmanStageDimensions`, `startPose`, `endPose`, `pivotPhrase`, `startMood`, `endMood`), optional `crowdCount`, `omitLabels: true` (set `false` + `leftLabel`/`rightLabel` or `conceptTag` ONLY on true contrast/metric beats), and optional `cameraFraming`.
  - Clean deterministic fallback emits `blockType: "svg_stage_beat"`, empty `bullets: []`, `omitLabels: true`, neutral atmospheric lighting, and 1–3 cast actors in contextually appropriate dramatic poses (`enthroned`, `kneeling`, `walking`, `conversing`, `reaching_up`, `pointing`, `thinking`, `standing_focus`).
- In `orchestrator.ts`:
  - Pass `stickmanCast: scenesPlan.visualBible?.cast` onto `RemotionVideoProps` (`buildRemotionProps`) and into `enrichPropsForHyperframes`.
  - Fix subtitle default (`position`: stop forcing `"center" -> "top"`, default `"bottom"` honoring user explicit `top`/`center`/`bottom`).

- [ ] **Step 5: Run worker build & tests**

Run: `npm run build --workspace=@video-gen/shared && npm run test --workspace=@video-gen/worker`
Expected: PASS.

- [ ] **Step 6: Commit Task 4**

```bash
git add apps/worker/src/agents/specializedAgents.ts apps/worker/src/hyperframes/director.ts apps/worker/src/orchestrator.ts apps/worker/src/tests/worker.test.ts
git commit -m "feat(worker): generate Cast Bible, adaptive Stickman SVG stages and narrative choreography"
```

---

### Task 5: Native FFmpeg Compositor for `custom_media` & Remotion Deletion (`@video-gen/worker` + Root)

**Files:**
- Create: `apps/worker/src/media/customMediaRenderer.ts`
- Modify: `apps/worker/src/media/renderer.ts`
- Modify: `apps/worker/src/customMediaPipeline.ts`
- Modify: `apps/worker/src/orchestrator.ts`
- Modify: `apps/worker/package.json`
- Modify: `package.json`
- Delete: `packages/remotion/**`
- Test: `apps/worker/src/tests/worker.test.ts`

**Interfaces:**
- Consumes from `renderer.ts`: `postProcessRenderedVideo`, `resolveFfmpegPath`, NVENC detection
- Produces:
  - `buildCustomMediaFilterGraph(params: { scenes: Array<{ width?: number; height?: number; durationSec: number; isVideo: boolean; trimStartSec?: number; trimEndSec?: number; cameraEffect?: VideoCameraEffect; jumpCutZoom?: number; chapterTitle?: string; pipOverlayInputIndex?: number; pipPosition?: "left" | "right" | "center" }>; outWidth: number; outHeight: number; fps: number; brandLogoInputIndex?: number; brandLogo?: BrandLogoOverlay }): { filterComplex: string; outVideoLabel: string }`
  - `renderCustomMediaWithFfmpeg(params: { props: RemotionVideoProps; workDir: string; musicDb?: number; voicePolish?: boolean; cinemaFinish?: boolean; burnSubtitles?: boolean; shouldCancel?: () => Promise<boolean>; onProgress?: (pct: number) => void | Promise<void> }): Promise<{ finalVideoPath: string; thumbnailPath: string }>`

- [ ] **Step 1: Write failing tests in `apps/worker/src/tests/worker.test.ts`**

```ts
test("buildCustomMediaFilterGraph builds FFmpeg concat, trim, camera zoom, logo and chapter overlays without Chromium", () => {
  const res = buildCustomMediaFilterGraph({
    outWidth: 1920,
    outHeight: 1080,
    fps: 30,
    brandLogoInputIndex: 2,
    brandLogo: { localUri: "local-asset://logo.png", position: "top_right", opacity: 0.9, scale: 1 },
    scenes: [
      {
        durationSec: 6,
        isVideo: true,
        trimStartSec: 2,
        trimEndSec: 8,
        cameraEffect: "slow_zoom_in",
        chapterTitle: "Introducción",
      },
      {
        durationSec: 4,
        isVideo: false,
        cameraEffect: "punch_in",
      },
    ],
  });

  assert.ok(res.filterComplex.includes("trim="));
  assert.ok(res.filterComplex.includes("concat=n=2:v=1:a=0"));
  assert.ok(res.filterComplex.includes("overlay="));
  assert.ok(res.filterComplex.includes("drawtext="));
  assert.ok(res.outVideoLabel.startsWith("["));
});
```

- [ ] **Step 2: Run worker test to verify failure**

Run: `npm run test --workspace=@video-gen/worker`
Expected: FAIL (`customMediaRenderer.js` does not exist yet).

- [ ] **Step 3: Create `apps/worker/src/media/customMediaRenderer.ts`**

Implement:
- `buildCustomMediaFilterGraph(...)`:
  - Per scene input: applies `trim=start=..:end=..`, `setpts=PTS-STARTPTS`, aspect-fill `scale`/`crop`, optional smooth zoom/punch (`slow_zoom_in` / `slow_zoom_out` / `punch_in`), optional `drawtext` chapter banner in first `2.2s` of chapter change, and `concat=n=N:v=1:a=0` (when no visual clips exist, generates clean gradient canvas via `color=` source).
  - If scene specifies image/video `pipCard` (`pipOverlayInputIndex`), overlays scaled PiP frame onto left/right/center safe corner; if text-only SVG `pipCard` with `title`/`caption`, draws clean translucent box + text via `drawbox` + `drawtext`.
  - If `brandLogo` provided, overlays scaled logo onto requested corner (`top_right`, `top_left`, `bottom_right`, `bottom_left`).
- `renderCustomMediaWithFfmpeg(...)`: executes FFmpeg to produce `raw-custom.mp4`, monitors `shouldCancel`, then chains into `postProcessRenderedVideo` (audio mux + music sidechain ducking + ASS subtitles + LUT + thumbnail).

- [ ] **Step 4: Strip Remotion from `renderer.ts`, `customMediaPipeline.ts`, `orchestrator.ts`, and delete `packages/remotion`**

Apply:
- In `apps/worker/src/media/renderer.ts`: delete `@remotion/bundler`, `@remotion/renderer`, `@video-gen/remotion`, `getRemotionBundle`, `renderAndPostProcessVideo`, and `resolveChromiumGl` (unless kept strictly if tested—update test to reflect Chromium GL helper moving or removal cleanly). Retain `postProcessRenderedVideo`, `buildAssSubtitlesFromWords`, `buildAudioMixFilterGraph`, `buildVoicePolishFilterChain`, `detectNvencSupport`, `resolveFfmpegPath`.
- In `apps/worker/src/customMediaPipeline.ts` and `apps/worker/src/orchestrator.ts`: route `productionMode === "custom_media"` to `renderCustomMediaWithFfmpeg` and all automated Stickman Studio projects to `renderHyperframesVideo`. Update log strings (`"Renderizador FFmpeg directo"` / `"HyperFrames GSAP & FFmpeg Renderer"`).
- Remove `@remotion/bundler`, `@remotion/renderer`, `@video-gen/remotion` from `apps/worker/package.json`; remove `@remotion/player`, `remotion`, `@video-gen/remotion` cleanly once Task 6 finishes (refreshing `package-lock.json` via `npm install --package-lock-only` in Task 6 so `npm ci` in GitHub Actions passes cleanly); remove `@video-gen/remotion` scripts from root `package.json`; remove `packages/remotion` directory (`git rm -r packages/remotion`).

- [ ] **Step 5: Run worker build & tests**

Run: `npm run build --workspace=@video-gen/worker && npm run test --workspace=@video-gen/worker`
Expected: PASS (no Remotion imports remaining).

- [ ] **Step 6: Commit Task 5**

```bash
git add -A package.json apps/worker/ packages/remotion
git commit -m "refactor(worker): replace Remotion with native FFmpeg custom media compositor"
```

---

### Task 6: Simplified Stickman UI & Removal of Remotion Player (`@video-gen/web`)

**Files:**
- Modify: `apps/web/package.json`
- Delete: `apps/web/src/components/RemotionPreview.tsx`
- Modify: `apps/web/src/app/(app)/projects/[id]/page.tsx`
- Modify: `apps/web/src/components/VideoPreferencesPanel.tsx`
- Modify: `apps/web/src/app/(app)/studio/page.tsx`
- Modify: `apps/web/src/app/api/preferences/route.ts`
- Modify: `apps/web/src/app/api/ai/create-from-prompt/route.ts`
- Modify: `apps/web/src/app/api/projects/route.ts`

**Interfaces:**
- Consumes from Tasks 1–3: `TemplateIdSchema`, `HyperframesThemeIdSchema`, `StudioPreferencesSchema`, `renderHyperframesHtmlDocument` (via `HyperframesPreview`)

- [ ] **Step 1: Add UI/API regression check (or run typecheck baseline check) and inspect `create-from-prompt` + `projects` routes**

Verify all web routes stop referencing `animated_story`, `gameplay_pixelated`, `editorial_glass`, or `RemotionPreview`. Also inspect `apps/web/src/app/api/projects/route.ts` before editing so no default `animated_story` leaks.

- [ ] **Step 2: Remove `@remotion/player`, `remotion`, `@video-gen/remotion` and `RemotionPreview.tsx` in `@video-gen/web`**

Apply:
- Remove `@remotion/player`, `remotion`, and `@video-gen/remotion` from `apps/web/package.json` and remove `npm ... --workspace=@video-gen/remotion` from its `vercel-build` script.
- Delete `apps/web/src/components/RemotionPreview.tsx`.
- Update `apps/web/src/app/(app)/projects/[id]/page.tsx`: remove `LazyRemotionPreview` import and always render `<HyperframesPreview props={livePreview.props} />` when `livePreview` is active on auto projects (and show a clean info note / scene list when previewing `custom_media` before MP4 completion, or final `<video>` once ready).

- [ ] **Step 3: Clean `VideoPreferencesPanel.tsx`, `studio/page.tsx`, and API routes**

Apply:
- In `VideoPreferencesPanel.tsx`: remove the `Remotion vs HyperFrames` engine switcher cards, remove the 6-theme HyperFrames picker (`editorial_glass`, `paper_halftone`, etc.) and pixel/CRT controls; keep a single clean status banner: **"Estilo activo: Stickman Studio (Animación SVG adaptativa al guion)"**, retaining **Formato y resolución**, **Nicho y tono**, **Voz TTS, música y SFX**, **Ritmo de edición**, **Subtítulos** (allowing `top` / `center` / `bottom` defaulting to `bottom`), and **Publicación**.
- In `studio/page.tsx`: remove `engineMode` and `hyperframesTheme` state/pills from quick creation while keeping the **Crear con IA (Stickman)** and **Video personalizado** tabs intact.
- In `apps/web/src/app/api/preferences/route.ts`, `ai/create-from-prompt/route.ts`, `projects/route.ts`: remove hardcoded `position: "top"` override in `preferences/route.ts` (`position: SubtitleStyleSchema.parse(raw).position || "bottom"`), default created projects to `templateId: "hyperframes_motion"` + `hyperframesTheme: "stickman_mentality"`.

- [ ] **Step 4: Run web typecheck & production build**

Run: `npm run typecheck --workspace=@video-gen/web && npm run build --workspace=@video-gen/web`
Expected: `tsc --noEmit` and `next build` pass with exit code 0 and zero Remotion references.

- [ ] **Step 5: Commit Task 6**

```bash
git add apps/web/
git commit -m "refactor(web): unify UI on Stickman Studio and remove Remotion Player"
```

---

### Task 7: Desktop Chromium Provisioning, CI Cleanup & Real Render Verification (`@video-gen/desktop` + E2E)

**Files:**
- Modify: `apps/desktop/package.json`
- Modify: `apps/desktop/scripts/prepare-stage.mjs`
- Modify: `apps/desktop/main.cjs`
- Modify: `.github/workflows/ci.yml`
- Modify: `.github/workflows/desktop-release.yml`
- Modify: `apps/worker/scripts/verify-hyperframes.mjs`

**Interfaces:**
- Consumes from Tasks 1–6: built workspaces `@video-gen/shared`, `@video-gen/worker`, `@video-gen/web` (no `@video-gen/remotion`)

- [ ] **Step 1: Replace `@remotion/renderer` Chrome lookup in `apps/desktop/scripts/prepare-stage.mjs` & `apps/desktop/main.cjs`**

Apply:
- Remove Step 3 (`Pre-empaquetando composición Remotion` / `stage/remotion-bundle`) and `@video-gen/remotion` copy logic from `prepare-stage.mjs` and `apps/desktop/main.cjs` (`remotionBundleDir`, `REMOTION_SERVE_URL`, `REMOTION_BROWSER_EXECUTABLE`).
- Download/stage `chrome-headless-shell.exe` using Puppeteer/HyperFrames' browser cache or direct Google Chrome for Testing `win64` headless-shell zip download via Node `fetch` + PowerShell `Expand-Archive` to `stage/chromium-browser/chrome-headless-shell` without requiring `@remotion/renderer` or new unsigned npm lockfile dependencies.
- Refresh `package-lock.json` (`npm install --package-lock-only`) and verify `npm ci` stays consistent after removing `packages/remotion` and `@remotion/*`.
- Update `apps/desktop/main.cjs` line 478 to look up `path.join(runtimeRoot, "chromium-browser")` -> `chrome-headless-shell.exe` and pass `HYPERFRAMES_BROWSER_PATH: chromeExe`.
- Update `.github/workflows/ci.yml` (remove `Build remotion package` step) and `.github/workflows/desktop-release.yml` (remove `build --workspace=@video-gen/remotion` and check `apps/desktop/stage/chromium-browser/chrome-headless-shell/chrome-headless-shell.exe`).

- [ ] **Step 2: Update `apps/worker/scripts/verify-hyperframes.mjs` with a Biblical/narrative multi-character test script & run all unit/typecheck suites**

Add a multi-character narrative preset (`narrative_throne` testing *"Imagina un trono de oro vacío... Adán fue coronado... una sombra oscura..."* with Cast Bible + v2 Stickman rigs + adaptive stage SVGs). Then run:
```powershell
npm run build --workspace=@video-gen/shared;
npm run build --workspace=@video-gen/worker;
npm run test --workspace=@video-gen/shared;
npm run test --workspace=@video-gen/worker;
npm run test --workspace=@video-gen/desktop;
npm run typecheck --workspace=@video-gen/web
```
Expected: ALL pass with exit code 0.

- [ ] **Step 3: Verify rendered MP4 frames visually**

Run:
```powershell
node apps/worker/scripts/verify-hyperframes.mjs narrative_throne
ffmpeg -y -i renders\smoke-hyperframes\final.mp4 -vf fps=0.5 renders\smoke-hyperframes\check_%03d.png
```
Inspect extracted PNGs with `read_file` and confirm:
1. Smooth outer Stickman silhouettes with ZERO internal black borders cutting across joints.
2. Expressive eyes/brows/nose/mouth + distinct role outfits (crown/robe vs shadow cloak).
3. Stage SVG matches script concepts (no bamboo, no gym cliffs, no `ESCENA X`, no chopped word boxes).
4. Zero black/dim frames across scene changes.

- [ ] **Step 4: Commit Task 7**

```bash
git add apps/desktop/ .github/workflows/ apps/worker/scripts/verify-hyperframes.mjs
git commit -m "chore(desktop,ci): remove Remotion staging, provision Chromium cleanly and verify Stickman v2 render"
```
