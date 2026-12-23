import {
  HyperframesBlockTypeSchema,
  HyperframesSceneSpecSchema,
  type HyperframesSceneSpec,
  type HyperframesThemeId,
  type ProjectConfig,
  type RemotionSceneProp,
  type RemotionVideoProps,
  type StickmanEnvironment,
  type StickmanPose,
} from "@video-gen/shared";
import { z } from "zod";
import { getActiveUserKeys } from "../userKeysContext.js";
import { generateStructuredJson } from "./../agents/geminiClient.js";

const DirectorPlanSchema = z.object({
  scenes: z.array(HyperframesSceneSpecSchema).min(1),
});

function inferStickmanContrast(spoken: string): {
  leftLabel: string;
  rightLabel: string;
  leftPose: StickmanPose;
  rightPose: StickmanPose;
  environment: StickmanEnvironment;
  metricLabel: string;
  calloutTag: string;
  topBubble?: string;
} {
  if (/alarma|dormir|cama|posponer|snooze|sobrepens|overthink|doer|despert/i.test(spoken)) {
    return {
      leftLabel: "OVERTHINKER",
      rightLabel: "DOER",
      leftPose: "lying_bed",
      rightPose: "drinking_water",
      environment: "bedroom",
      metricLabel: "DOLOR",
      calloutTag: "POSPONER",
      topBubble: "¿POR QUÉ?!",
    };
  }
  if (/motivaci[oó]n|disciplina|gimnasio|entrenar|h[aá]bito/i.test(spoken)) {
    return {
      leftLabel: "MOTIVACIÓN",
      rightLabel: "DISCIPLINA",
      leftPose: "sitting_anxious",
      rightPose: "lifting",
      environment: "gym",
      metricLabel: "DOLOR",
      calloutTag: "EXCUSAS",
      topBubble: "HOY NO...",
    };
  }
  if (/perfeccionista|acci[oó]n|pensar|hacer|dudar|ejecut/i.test(spoken)) {
    return {
      leftLabel: "PERFECCIONISTA",
      rightLabel: "TOMADOR DE ACCIÓN",
      leftPose: "sitting_anxious",
      rightPose: "typing",
      environment: "desk",
      metricLabel: "ESTRÉS",
      calloutTag: "DUDAS",
      topBubble: "AÚN NO",
    };
  }
  if (/ganar|correr|compet|meta|r[aá]pido/i.test(spoken)) {
    return {
      leftLabel: "OBLIGACIÓN",
      rightLabel: "DETERMINACIÓN",
      leftPose: "watching",
      rightPose: "sprinting",
      environment: "track",
      metricLabel: "ESFUERZO",
      calloutTag: "RITMO",
    };
  }
  return {
    leftLabel: "INICIADOR",
    rightLabel: "TERMINADOR",
    leftPose: "digging",
    rightPose: "digging",
    environment: "soil",
    metricLabel: "RESULTADO",
    calloutTag: "ENFOQUE",
  };
}

function pickDeterministicBlock(
  scene: RemotionSceneProp,
  idx: number,
  theme?: HyperframesThemeId,
): HyperframesSceneSpec {
  const spoken = (scene.spokenText || scene.overlayText || `Escena ${idx + 1}`).trim();
  const words = spoken.split(/\s+/).filter(Boolean);
  const numberMatch = spoken.match(/(\d+(?:[.,]\d+)?\s*(?:%|x|ms|s|k|M|B)?)/i);
  const hasSvg = Boolean(scene.animation?.svgMarkup || scene.animation?.sceneBackgroundSvg);
  const hasMedia = Boolean(scene.assetUrl && (scene.assetType === "image" || scene.assetType === "video"));

  const headline = (scene.overlayText || words.slice(0, 7).join(" ") || `Escena ${idx + 1}`).slice(0, 96);
  const subline = words.length > 7 ? words.slice(7, 22).join(" ") : undefined;

  if (theme === "stickman_mentality") {
    let blockType: z.infer<typeof HyperframesBlockTypeSchema> = "spotlight_desk";
    if (/\b(alarma|dormir|cama|posponer|snooze|sobrepens|overthink|doer|ma[nñ]ana)\b/i.test(spoken)) {
      blockType = "stacked_split";
    } else if (/\b(vs\.?|contra|iniciador|terminador|motivaci[oó]n|disciplina|perfeccionista|acci[oó]n|antes|despu[eé]s)\b/i.test(spoken)) {
      blockType = idx % 2 === 0 ? "stacked_split" : "versus_split";
    } else if (/\b(ra[ií]ces?|bamb[uú]|invisible|subterr[aá]ne|paciencia|proceso|nada pasa|tiempo)\b/i.test(spoken)) {
      blockType = "iceberg_roots";
    } else if (/\b(cima|escalar|acantilado|[eé]xito|multitud|meta|pelda[nñ]o|subir|bandera)\b/i.test(spoken)) {
      blockType = "cliff_climb";
    } else {
      const cycle: Array<z.infer<typeof HyperframesBlockTypeSchema>> = [
        "stacked_split",
        "versus_split",
        "iceberg_roots",
        "cliff_climb",
        "spotlight_desk",
      ];
      blockType = cycle[idx % cycle.length]!;
    }
    const contrast = inferStickmanContrast(spoken);
    const soloPose: StickmanPose =
      blockType === "iceberg_roots"
        ? "standing_focus"
        : blockType === "cliff_climb"
          ? "climbing"
          : /ansied|miedo|duda|pensar/i.test(spoken)
            ? "sitting_anxious"
            : /correr|sprint|r[aá]pido/i.test(spoken)
              ? "sprinting"
              : /gimnasio|fuerza|disciplina/i.test(spoken)
                ? "lifting"
                : "typing";
    return {
      sceneId: scene.id,
      blockType,
      kicker: (scene.chapterTitle || "MENTALIDAD").slice(0, 40),
      headline,
      subline,
      accentColor: "#22D3EE",
      metrics: [],
      bullets: words
        .slice(0, 18)
        .join(" ")
        .split(/[,.;]+/)
        .map((p) => p.trim())
        .filter((p) => p.length >= 3)
        .slice(0, 4),
      leftLabel: contrast.leftLabel,
      rightLabel: contrast.rightLabel,
      leftPose: blockType === "stacked_split" || blockType === "versus_split" ? contrast.leftPose : soloPose,
      rightPose: blockType === "stacked_split" || blockType === "versus_split" ? contrast.rightPose : "standing_focus",
      anchorWord: "Mentality.",
      environment: contrast.environment,
      metricLabel: contrast.metricLabel,
      calloutTag: contrast.calloutTag,
      topBubble: contrast.topBubble,
      counterSteps: ["×1", "×2", "×3", "×4", "×5"],
    };
  }

  let blockType: z.infer<typeof HyperframesBlockTypeSchema> = "typography_hero";
  if (hasSvg) {
    blockType = "svg_stage_beat";
  } else if (hasMedia) {
    blockType = idx % 2 === 1 ? "evidence_board" : "broll_split";
  } else if (numberMatch && numberMatch[1]) {
    blockType = idx % 2 === 0 ? "animated_counter" : "stat_callout";
  } else if (/\b(paso|pasos|primero|segundo|tercero|regla|punto)\b/i.test(spoken)) {
    blockType = "timeline_steps";
  } else if (/\b(documento|archivo|prueba|historia|evidencia|origen|caso)\b/i.test(spoken)) {
    blockType = "evidence_board";
  } else if (idx % 3 === 1) {
    blockType = "ui_feature_card";
  } else if (idx % 4 === 3) {
    blockType = "quote_frame";
  }

  const accentPalette = ["#38BDF8", "#FACC15", "#34D399", "#A78BFA"];

  return {
    sceneId: scene.id,
    blockType,
    kicker: `${String(idx + 1).padStart(2, "0")} / ${scene.chapterTitle || "BLOQUE"}`.slice(0, 40),
    headline,
    subline,
    accentColor: scene.animation?.accentColor || accentPalette[idx % accentPalette.length]!,
    metrics:
      numberMatch && numberMatch[1]
        ? [{ label: "DATO CLAVE", value: numberMatch[1].trim().slice(0, 20) }]
        : (scene.animation?.infographicData ?? []).slice(0, 2).map((d) => ({
            label: d.label,
            value: `${d.value}${d.unit ?? ""}`,
          })),
    bullets:
      blockType === "timeline_steps" || blockType === "ui_feature_card"
        ? words
            .slice(0, 18)
            .join(" ")
            .split(/[,.;]+/)
            .map((p) => p.trim())
            .filter((p) => p.length >= 4)
            .slice(0, 3)
        : [],
  };
}

/**
 * Generates editorial HyperFrames GSAP block plans (`hyperframesPlan`) matched to each
 * scene's spoken script, falling back deterministically when offline or without Gemini API key.
 */
export async function enrichPropsForHyperframes(params: {
  props: RemotionVideoProps;
  config: ProjectConfig;
  scriptText: string;
}): Promise<RemotionVideoProps> {
  if (params.props.scenes.length === 0) {
    return params.props;
  }

  const activeTheme = params.config.hyperframesTheme ?? "editorial_glass";
  const deterministicPlan = params.props.scenes.map((sc, idx) =>
    pickDeterministicBlock(sc, idx, activeTheme),
  );
  const activeKeys = getActiveUserKeys();
  if (!activeKeys.geminiApiKey) {
    return {
      ...params.props,
      hyperframesPlan: deterministicPlan,
    };
  }

  try {
    const sceneInputs = params.props.scenes.map((sc, idx) => ({
      sceneId: sc.id,
      index: idx,
      spokenText: sc.spokenText || sc.overlayText || "",
      hasMedia: Boolean(sc.assetUrl && (sc.assetType === "image" || sc.assetType === "video")),
      hasSvg: Boolean(sc.animation?.svgMarkup),
    }));

    const isStickman = activeTheme === "stickman_mentality";
    const blockGuide = isStickman
      ? "USA EXCLUSIVAMENTE blockType visuales de Stickman Mentality: stacked_split (comparación arriba vs abajo en habitaciones con medidor dual animado en rojo, calloutTag, counterSteps ['×1'..'×5'], topBubble corta tipo '¿POR QUÉ?!' y environment='bedroom'|'desk'|'gym'), versus_split (comparaciones lado a lado con pala/pesas), iceberg_roots (esfuerzo invisible / paciencia / raíces), cliff_climb (subida a meta con 3-4 bullets como peldaños y multitud abajo), spotlight_desk (persona enfocada/ansiosa bajo foco cálido). Poses válidas: lying_bed, reaching_alarm, drinking_water, digging, typing, lifting, climbing, sprinting, sitting_anxious, standing_focus, watching. Incluye anchorWord corto y metricLabel (ej. 'DOLOR' o 'ESTRÉS')."
      : "Usa blockType variado (typography_hero, ui_feature_card, stat_callout, animated_counter cuando haya cifras clave, timeline_steps, evidence_board para hechos/archivos/recortes, svg_stage_beat cuando hasSvg=true, broll_split cuando hasMedia=true, quote_frame).";

    const { data } = await generateStructuredJson({
      systemPrompt: isStickman
        ? "Eres director visual de videos virales Stickman Mentality (noir minimalista oscuro, personajes stickman blancos con halo, focos cálidos y comparaciones psicológicas directas). Devuelve titulares cortos en mayúsculas y metáforas de contraste."
        : "Eres director de motion graphics editorial en HyperFrames (GSAP). Diseña cada escena con bloques visuales variados, titulares breves de alto impacto (2-7 palabras), métricas reales si el texto menciona cifras, y viñetas cortas.",
      userPrompt: `Tema: ${params.props.title}\nEstilo visual activo: ${activeTheme}\nFormato: ${params.config.aspectRatio}\nGuion: ${params.scriptText.slice(0, 3000)}\nEscenas JSON:\n${JSON.stringify(sceneInputs)}\n\nDevuelve un array scenes con exactamente ${sceneInputs.length} elementos usando sceneId idénticos. ${blockGuide}`,
      schema: DirectorPlanSchema,
      temperature: 0.45,
      maxOutputTokens: 4096,
      timeoutMs: 45_000,
    });

    const byId = new Map(data.scenes.map((s) => [s.sceneId, s]));
    const merged = params.props.scenes.map(
      (sc, idx) => byId.get(sc.id) ?? deterministicPlan[idx]!,
    );
    return {
      ...params.props,
      hyperframesPlan: merged,
    };
  } catch (err) {
    console.warn(
      "[hyperframes-director] Usando layout determinístico por error Gemini:",
      err instanceof Error ? err.message : String(err),
    );
    return {
      ...params.props,
      hyperframesPlan: deterministicPlan,
    };
  }
}

