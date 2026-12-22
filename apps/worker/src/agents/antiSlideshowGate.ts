import type { ScenesStageOutput } from "@video-gen/shared";

export interface SlideshowRiskReport {
  score: number;
  verdict: "strong" | "acceptable" | "revise";
  reasons: string[];
}

function dominantRatio(values: string[]): { value: string; ratio: number } {
  if (values.length === 0) return { value: "none", ratio: 0 };
  const counts = new Map<string, number>();
  for (const v of values) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let topVal = "none";
  let topCount = 0;
  for (const [k, count] of counts.entries()) {
    if (count > topCount) {
      topVal = k;
      topCount = count;
    }
  }
  return { value: topVal, ratio: topCount / values.length };
}

/**
 * Cleanroom deterministic scorer checking whether a scene plan risks feeling
 * like a repetitive static slideshow instead of dynamic YouTube Shorts pacing.
 */
export function evaluateSlideshowRisk(plan: ScenesStageOutput): SlideshowRiskReport {
  const scenes = plan.scenes;
  if (scenes.length === 0) {
    return { score: 5, verdict: "revise", reasons: ["Sin escenas planificadas."] };
  }

  let score = 0;
  const reasons: string[] = [];

  // 1. Camera movement variety (inspect cameraBeats / cameraIntent / legacy cameraMove)
  const cameraMoves = scenes.map(
    (s) =>
      s.animation?.cameraBeats?.[0]?.move ||
      s.animation?.cameraIntent?.move ||
      s.animation?.cameraMove ||
      "parallax_float",
  );
  const topCam = dominantRatio(cameraMoves);
  if (scenes.length >= 4 && topCam.ratio > 0.65) {
    score += 1.6;
    reasons.push(`Movimiento de cámara repetitivo (${topCam.value} en ${Math.round(topCam.ratio * 100)}%).`);
  }

  // 2. Shot framing variety & cinematic FX presence (animated_story / narrative_scenes)
  if (plan.templateId !== "gameplay_pixelated") {
    const shotTypes = scenes.map((s) => s.animation?.shotType || "medium_shot");
    const topShot = dominantRatio(shotTypes);
    if (scenes.length >= 5 && topShot.ratio > 0.65) {
      score += 1.4;
      reasons.push(`Encuadre repetitivo (${topShot.value} en ${Math.round(topShot.ratio * 100)}%). Alterna establishing_wide, close_up, two_shot y low_angle_hero.`);
    }

    const emptyFx = scenes.filter((s) => {
      const hasMotion =
        (s.animation?.svgMotion && s.animation.svgMotion !== "none") ||
        (s.animation?.weather && s.animation.weather !== "clear") ||
        (s.animation?.actors?.length ?? 0) > 0 ||
        (s.animation?.svgProps?.length ?? 0) > 0 ||
        Boolean(s.animation?.svgMarkup) ||
        (s.animation?.cameraBeats?.length ?? 0) > 0 ||
        Boolean(s.animation?.motionGraphic && s.animation.motionGraphic.kind !== "none");
      const hasFx = s.animation?.visualFx && s.animation.visualFx !== "none";
      return !hasMotion && !hasFx;
    });
    if (emptyFx.length / scenes.length > 0.6) {
      score += 1.0;
      reasons.push("Agrega visualFx, clima o svgMotion en las escenas para mayor dinamismo.");
    }

    if (plan.templateId === "animated_story") {
      const hasSemanticRichness = scenes.some(
        (s) =>
          (s.animation?.entities?.length ?? 0) > 0 ||
          (s.animation?.svgProps?.length ?? 0) > 0 ||
          (s.animation?.actors?.length ?? 0) > 0 ||
          Boolean(s.animation?.svgMarkup) ||
          Boolean(s.animation?.motionGraphic && s.animation.motionGraphic.kind !== "none"),
      );
      if (!hasSemanticRichness && !plan.visualBible) {
        const motifs = scenes.map((s) => s.animation?.svgMotif || "story_spark");
        const topMotif = dominantRatio(motifs);
        if (scenes.length >= 5 && topMotif.ratio > 0.65) {
          score += 1.3;
          reasons.push(`svgMotif repetitivo (${topMotif.value} en ${Math.round(topMotif.ratio * 100)}%). Varía entre city_network, growth_rocket, brain_idea, time_clock, global_world, team_collab, etc.`);
        }
      }

      const first = scenes[0];
      if (first && first.animation && !first.animation.hookImpact && first.animation.cameraMove === "parallax_float") {
        score += 0.55;
        reasons.push("La escena 1 debe arrancar con hookImpact=true o movimiento de cámara activo en los primeros 1.5s.");
      }

      const motions = scenes.map((s) => s.animation?.svgMotion || s.animation?.emotion || "hero_entrance");
      const topMotion = dominantRatio(motions);
      if (scenes.length >= 6 && topMotion.ratio > 0.8) {
        score += 0.8;
        reasons.push(`Animación repetitiva (${topMotion.value} en ${Math.round(topMotion.ratio * 100)}%). Alterna hero_entrance, float, walk_bob, pulse y shake según el guion.`);
      }

      let repeatedAdjacent = 0;
      for (let i = 1; i < scenes.length; i++) {
        const prev = scenes[i - 1]?.animation;
        const curr = scenes[i]?.animation;
        if (
          prev &&
          curr &&
          prev.shotType === curr.shotType &&
          prev.cameraMove === curr.cameraMove &&
          prev.weather === curr.weather
        ) {
          repeatedAdjacent++;
        }
      }
      if (repeatedAdjacent >= 2) {
        score += 1.1;
        reasons.push(`${repeatedAdjacent} cortes consecutivos repiten exactamente encuadre, cámara y clima.`);
      }
    }
  }

  // 3. Unique search queries / prompt diversity
  const promptHeads = new Set(scenes.map((s) => s.imagePrompt.trim().toLowerCase().slice(0, 48)));
  if (scenes.length >= 4 && promptHeads.size / scenes.length < 0.6) {
    score += 1.2;
    reasons.push("Prompts visuales demasiado similares entre escenas.");
  }

  // 4. Retention pacing cadence for Shorts
  if (plan.templateId === "animated_story") {
    const totalDur = Math.max(1, scenes[scenes.length - 1].endSec - scenes[0].startSec);
    const avgSceneDur = totalDur / scenes.length;
    if (scenes.length < 5 || (totalDur >= 35 && scenes.length < 7) || avgSceneDur > 6.5) {
      score += 1.4;
      reasons.push(`Ritmo lento para Shorts (${scenes.length} escenas en ${totalDur.toFixed(0)}s, promedio ${avgSceneDur.toFixed(1)}s).`);
    }
  }

  const finalScore = Number(Math.min(5, score).toFixed(2));
  const verdict: SlideshowRiskReport["verdict"] =
    finalScore < 2.0 ? "strong" : finalScore < 3.5 ? "acceptable" : "revise";

  return { score: finalScore, verdict, reasons };
}
