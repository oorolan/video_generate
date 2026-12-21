import type {
  SceneActor,
  ScenePlanItem,
  ScenesStageOutput,
  ScreenRegion,
  SemanticEntity,
} from "./schemas.js";
import { extractAnchorPhraseFromText, normalizeSyncToken } from "./speechSync.js";

export interface SemanticValidationResult {
  plan: ScenesStageOutput;
  warnings: string[];
  adjustments: number;
}

export function regionToXPercent(region: ScreenRegion): number {
  switch (region) {
    case "left":
    case "upper_left":
      return 33;
    case "right":
    case "upper_right":
      return 67;
    case "center":
    case "background":
    default:
      return 50;
  }
}

function doesPhraseExistInSpoken(phrase: string | undefined, spoken: string | undefined): boolean {
  if (!phrase || !spoken) return false;
  const pTokens = phrase
    .split(/\s+/)
    .map(normalizeSyncToken)
    .filter(Boolean);
  if (pTokens.length === 0) return false;
  const sSet = new Set(
    spoken
      .split(/\s+/)
      .map(normalizeSyncToken)
      .filter(Boolean),
  );
  return pTokens.some((tok) => sSet.has(tok));
}

function oppositeRegionForProp(charRegion: ScreenRegion): ScreenRegion {
  if (charRegion === "left" || charRegion === "upper_left") return "upper_right";
  if (charRegion === "right" || charRegion === "upper_right") return "upper_left";
  return "upper_right";
}

/**
 * Validates and repairs spatial placement, character-entity alignment, and audio/visual
 * trigger phrases across a planned semantic storyboard prior to rendering.
 */
export function validateSemanticScenePlan(plan: ScenesStageOutput): SemanticValidationResult {
  const warnings: string[] = [];
  let adjustments = 0;

  const fixedScenes: ScenePlanItem[] = plan.scenes.map((scene, index) => {
    const anim = scene.animation;
    if (!anim) return scene;

    let nextAnim = { ...anim };
    let entities: SemanticEntity[] = Array.isArray(anim.entities)
      ? anim.entities.map((e) => ({ ...e }))
      : [];

    // 1. Ensure character actors stay aligned with semantic character entities
    const charEntities = entities.filter((e) => e.kind === "character");
    const hasGraphic = Boolean(nextAnim.motionGraphic && nextAnim.motionGraphic.kind !== "none");
    const hasPropEntity = entities.some((e) => e.kind === "object" || e.kind === "graphic");

    // 2. Resolve collisions between hero characters and props/graphics
    if (charEntities.length > 0 && (hasPropEntity || hasGraphic)) {
      const hero = charEntities[0]!;
      if (hero.region === "center") {
        hero.region = "left";
        adjustments++;
        warnings.push(`${scene.id}: personaje "${hero.label}" movido a left para no tapar objeto/gráfico.`);
      }
      const targetPropRegion = oppositeRegionForProp(hero.region);
      for (const ent of entities) {
        if (
          (ent.kind === "object" || ent.kind === "graphic") &&
          (ent.region === hero.region || ent.region === "center")
        ) {
          ent.region = targetPropRegion;
          adjustments++;
        }
      }
    }

    // 3. Synchronize actors array from semantic character entities (clean non-Alex silhouette default)
    let actors: SceneActor[] = Array.isArray(nextAnim.actors) ? [...nextAnim.actors] : [];
    if (charEntities.length > 0 && actors.length === 0) {
      actors = charEntities.map((ent, idx) => ({
        id: ent.id || `char-${idx + 1}`,
        archetype: ent.archetype && ent.archetype !== "none" && ent.archetype !== "alex" ? ent.archetype : "narrator",
        pose: ent.pose ?? nextAnim.characterPose ?? "explaining",
        emotion: ent.emotion ?? nextAnim.emotion ?? "calm",
        handProp: "none",
        xPercent: regionToXPercent(ent.region),
        yPercent: 70,
        scale: idx === 0 ? 1 : 0.92,
        flipX: ent.region === "right" || ent.region === "upper_right",
      }));
      adjustments++;
    } else if (charEntities.length > 0 && actors.length > 0) {
      const heroRegion = charEntities[0]!.region;
      const desiredX = regionToXPercent(heroRegion);
      if (Math.abs((actors[0]!.xPercent ?? 50) - desiredX) > 20 && (hasPropEntity || hasGraphic)) {
        actors[0] = { ...actors[0]!, xPercent: desiredX };
        adjustments++;
      }
    }
    nextAnim.actors = actors;

    // 3b. Spread multi-prop slots cleanly across screen regions if clustered at center
    if (nextAnim.svgProps && nextAnim.svgProps.length > 1) {
      const slotX = nextAnim.svgProps.length === 2 ? [31, 69] : [24, 50, 76];
      nextAnim.svgProps = nextAnim.svgProps.map((prop, pIdx) => {
        const defaultX = slotX[pIdx] ?? 50;
        const xFromRegion = prop.region !== "center" ? regionToXPercent(prop.region) : defaultX;
        return {
          ...prop,
          xPercent: prop.xPercent === 50 ? xFromRegion : prop.xPercent,
          yPercent: prop.yPercent ?? (prop.region.startsWith("upper") ? 36 : 52),
        };
      });
    }

    // 3c. Normalize cameraBeats windows so startRatio < endRatio cleanly
    if (nextAnim.cameraBeats && nextAnim.cameraBeats.length > 0) {
      nextAnim.cameraBeats = nextAnim.cameraBeats.map((cb) => ({
        ...cb,
        endRatio: Math.max(Math.min(1, cb.startRatio + 0.15), cb.endRatio),
      }));
    }

    // 4. Verify triggerPhrase exists inside spokenText so timed events always fire
    if (scene.spokenText && !doesPhraseExistInSpoken(nextAnim.triggerPhrase, scene.spokenText)) {
      const anchor = extractAnchorPhraseFromText(scene.spokenText);
      if (anchor) {
        nextAnim.triggerPhrase = anchor;
        adjustments++;
      }
    }

    // 5. Ensure opening shot uses hookImpact for immediate retention in first 1.5s
    if (index === 0 && plan.templateId === "animated_story" && nextAnim.hookImpact === undefined) {
      nextAnim.hookImpact = true;
      adjustments++;
    }

    if (entities.length > 0) {
      nextAnim.entities = entities;
    }

    return {
      ...scene,
      animation: nextAnim,
    };
  });

  return {
    plan: { ...plan, scenes: fixedScenes },
    warnings,
    adjustments,
  };
}
