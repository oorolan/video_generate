import {
  HyperframesBlockTypeSchema,
  HyperframesSceneSpecSchema,
  extractAnchorPhraseFromText,
  type HyperframesSceneSpec,
  type HyperframesThemeId,
  type ProjectConfig,
  type RemotionSceneProp,
  type RemotionVideoProps,
  type StickmanCameraFraming,
  type StickmanEnvironment,
  type StickmanMood,
  type StickmanPose,
} from "@video-gen/shared";
import { z } from "zod";
import { getActiveUserKeys } from "../userKeysContext.js";
import { generateStructuredJson } from "./../agents/geminiClient.js";

const DirectorPlanSchema = z.object({
  scenes: z.array(HyperframesSceneSpecSchema).min(1),
});

const STICKMAN_STOPWORDS = new Set([
  "para", "pero", "como", "entre", "sobre", "desde", "hacia", "hasta", "mientras",
  "cuando", "donde", "porque", "aunque", "todo", "todos", "todas", "esta", "este",
  "estos", "estas", "algo", "nada", "solo", "cada", "tiene", "tienen", "puede",
  "hacer", "había", "habia", "luego", "entonces", "ellos", "ellas", "otros", "otras",
  "sobre", "bajo", "ante", "sin", "con", "por", "del", "las", "los", "una", "uno",
]);

function extractStickmanShortKeywords(spoken: string, count = 4): string[] {
  const words = spoken
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 4 && w.length <= 11 && !STICKMAN_STOPWORDS.has(w.toLowerCase()));
  const unique: string[] = [];
  for (const w of words) {
    const up = w.toUpperCase();
    if (!unique.includes(up)) unique.push(up);
    if (unique.length >= count) break;
  }
  return unique;
}

const NARRATIVE_CONTRAST_ROTATION: Array<[string, string, StickmanPose, StickmanPose]> = [
  ["APARIENCIA", "VERDAD", "watching", "standing_focus"],
  ["IMPULSO", "CONSECUENCIA", "thinking", "exhausted"],
  ["SECRETO", "JUICIO", "sitting_anxious", "standing_focus"],
  ["PROMESA", "TRAICIÓN", "walking", "watching"],
  ["SILENCIO", "GIRO", "standing_focus", "sprinting"],
];

function inferStickmanContrast(
  spoken: string,
  title = "",
  idx = 0,
  fullContext = "",
): {
  leftLabel: string;
  rightLabel: string;
  leftPose: StickmanPose;
  rightPose: StickmanPose;
  environment: StickmanEnvironment;
  metricLabel: string;
  calloutTag?: string;
  counterSteps?: string[];
  topBubble?: string;
} {
  const cleanRight = (raw?: string) =>
    raw
      ?.split(/\s+(?:en|con|para|sobre|cada|hoy|siempre|mientras)\b/i)[0]
      ?.trim()
      .toUpperCase();
  const vsParts = spoken.match(/\b([^,.;:]{3,28}?)\s+(?:vs\.?|contra)\s+([^,.;:]{3,28})/i);
  const extractedLeft = vsParts?.[1]?.trim().toUpperCase();
  const extractedRight = cleanRight(vsParts?.[2]);

  const detectEnv = (text: string): StickmanEnvironment | "narrative" | null => {
    if (/alarma|dormir|cama|posponer|snooze|sobrepens|overthink|\bdoer\b|despert/i.test(text)) return "bedroom";
    if (/dinero|ahorr|invers|riqueza|deuda|\bpobre|\brico\b|gast|financ|banco/i.test(text)) return "finance";
    if (/\bred(?:es)?\b|celular|tel[eé]fono|notificaci|ansiedad social|comparaci[oó]n/i.test(text)) return "social";
    if (/motivaci[oó]n|disciplina|gimnasio|entrenar|m[uú]sculo|ejercicio/i.test(text)) return "gym";
    if (/perfeccionist|computador|laptop|escritorio|oficina|c[oó]digo|programar/i.test(text)) return "desk";
    if (/ganar|marat[oó]n|compet|\bsprint\b|atleta/i.test(text)) return "track";
    return null;
  };
  const env = detectEnv(spoken) ?? detectEnv(title) ?? detectEnv(fullContext) ?? "narrative";

  if (env === "bedroom") {
    return {
      leftLabel: extractedLeft || "OVERTHINKER",
      rightLabel: extractedRight || "DOER",
      leftPose: "lying_bed",
      rightPose: "drinking_water",
      environment: "bedroom",
      metricLabel: "DOLOR",
      calloutTag: "POSPONER",
      counterSteps: ["×1", "×2", "×3", "×4", "×5"],
      topBubble: "¿POR QUÉ?!",
    };
  }
  if (env === "finance") {
    return {
      leftLabel: extractedLeft || "GASTO IMPULSIVO",
      rightLabel: extractedRight || "ESTRATEGIA",
      leftPose: "sitting_anxious",
      rightPose: "standing_focus",
      environment: "finance",
      metricLabel: "RIESGO",
    };
  }
  if (env === "social") {
    return {
      leftLabel: extractedLeft || "DISTRACCIÓN",
      rightLabel: extractedRight || "ENFOQUE",
      leftPose: "sitting_anxious",
      rightPose: "standing_focus",
      environment: "social",
      metricLabel: "RUIDO",
    };
  }
  if (env === "gym") {
    return {
      leftLabel: extractedLeft || "MOTIVACIÓN",
      rightLabel: extractedRight || "DISCIPLINA",
      leftPose: "sitting_anxious",
      rightPose: "lifting",
      environment: "gym",
      metricLabel: "DOLOR",
    };
  }
  if (env === "track") {
    return {
      leftLabel: extractedLeft || "DUDA",
      rightLabel: extractedRight || "DETERMINACIÓN",
      leftPose: "watching",
      rightPose: "sprinting",
      environment: "track",
      metricLabel: "RITMO",
    };
  }
  if (env === "desk") {
    return {
      leftLabel: extractedLeft || "PERFECCIONISMO",
      rightLabel: extractedRight || "AVANCE",
      leftPose: "sitting_anxious",
      rightPose: "typing",
      environment: "desk",
      metricLabel: "IMPACTO",
    };
  }

  const pair = NARRATIVE_CONTRAST_ROTATION[idx % NARRATIVE_CONTRAST_ROTATION.length]!;
  return {
    leftLabel: extractedLeft || pair[0],
    rightLabel: extractedRight || pair[1],
    leftPose: pair[2],
    rightPose: pair[3],
    environment: "social",
    metricLabel: "IMPACTO",
  };
}

/**
 * Splits HyperFrames director scene payloads into bounded chunks so 40-100 scene
 * plans never hit LLM structured-output token limits.
 */
export function chunkDirectorSceneInputs<T>(items: T[], maxPerChunk = 14): T[][] {
  const safeSize = Math.max(1, Math.floor(maxPerChunk));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

function summarizeDirectorScript(text: string, maxChars = 4200): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  const head = Math.round(maxChars * 0.6);
  const tail = Math.round(maxChars * 0.32);
  return `${clean.slice(0, head)}\n[...]\n${clean.slice(-tail)}`;
}

function pickDeterministicBlock(
  scene: RemotionSceneProp,
  idx: number,
  theme?: HyperframesThemeId,
  projectTitle = "",
  prevBlockType?: z.infer<typeof HyperframesBlockTypeSchema>,
  fullContext = "",
): HyperframesSceneSpec {
  const spoken = (scene.spokenText || scene.overlayText || `Escena ${idx + 1}`).trim();
  const words = spoken.split(/\s+/).filter(Boolean);
  const numberMatch = spoken.match(/(\d+(?:[.,]\d+)?\s*(?:%|x|ms|s|k|M|B)?)/i);
  const hasSvg = Boolean(scene.animation?.svgMarkup || scene.animation?.sceneBackgroundSvg);
  const hasMedia = Boolean(scene.assetUrl && (scene.assetType === "image" || scene.assetType === "video"));

  const headline = (scene.overlayText || scene.animation?.calloutBadge || words.slice(0, 7).join(" ") || `Escena ${idx + 1}`).slice(0, 96);
  const subline = words.length > 7 ? words.slice(7, 22).join(" ") : undefined;

  if (theme === "stickman_mentality") {
    const contrast = inferStickmanContrast(spoken, projectTitle, idx, fullContext);
    let blockType: z.infer<typeof HyperframesBlockTypeSchema> = "spotlight_desk";
    if (/\b(alarma|dormir|cama|posponer|snooze|sobrepens|overthink|doer)\b/i.test(spoken)) {
      blockType = "stacked_split";
    } else if (/\b(vs\.?|contra|iniciador|terminador|motivaci[oó]n|disciplina|perfeccionista|dinero|gasto|ahorr|tentaci[oó]n|lealtad|traici[oó]n)\b/i.test(spoken)) {
      blockType = idx % 2 === 0 ? "stacked_split" : "versus_split";
    } else if (/\b(domin[oó]|efecto compuesto|cadena|peque[nñ]a acci[oó]n|bola de nieve|plan)\b/i.test(spoken)) {
      blockType = "domino_chain";
    } else if (/\b(multitud|masa|reban[oó]|en fila|mayor[ií]a|romper el patr[oó]n|frente|guerra|ej[eé]rcito)\b/i.test(spoken) && !/\bescal|cima|acantilado\b/i.test(spoken)) {
      blockType = "crowd_breakout";
    } else if (/\b(balanza|placer inmediato|recompensa|sacrificio|equilibrio|costo|beneficio|moral|juicio|consecuencia)\b/i.test(spoken)) {
      blockType = "scale_balance";
    } else if (/\b(t[uú]nel|foco absoluto|enfoque absoluto|concentraci[oó]n|ignorando distracciones|ceguera|deseo)\b/i.test(spoken)) {
      blockType = "tunnel_focus";
    } else if (/\b(ra[ií]ces?|bamb[uú]|invisible|subterr[aá]ne|paciencia|proceso|nada pasa|tiempo|crecimiento)\b/i.test(spoken)) {
      blockType = "iceberg_roots";
    } else if (/\b(cima|escalar|acantilado|[eé]xito|meta|pelda[nñ]o|subir|bandera|trono|reino)\b/i.test(spoken)) {
      blockType = "cliff_climb";
    } else {
      const cycle: Array<z.infer<typeof HyperframesBlockTypeSchema>> = [
        "spotlight_desk",
        "versus_split",
        "domino_chain",
        "crowd_breakout",
        "scale_balance",
        "tunnel_focus",
        "cliff_climb",
        "stacked_split",
        "iceberg_roots",
      ];
      let picked = cycle[idx % cycle.length]!;
      if (prevBlockType && picked === prevBlockType) {
        picked = cycle[(idx + 1) % cycle.length]!;
      }
      blockType = picked;
    }
    if (prevBlockType && blockType === prevBlockType) {
      const altCycle: Array<z.infer<typeof HyperframesBlockTypeSchema>> = [
        "versus_split",
        "domino_chain",
        "crowd_breakout",
        "scale_balance",
        "tunnel_focus",
        "spotlight_desk",
        "cliff_climb",
        "stacked_split",
        "iceberg_roots",
      ];
      blockType = altCycle.find((b) => b !== prevBlockType) ?? blockType;
    }
    const soloPose: StickmanPose =
      blockType === "iceberg_roots"
        ? "standing_focus"
        : blockType === "cliff_climb"
          ? "climbing"
          : blockType === "domino_chain"
            ? "pushing_domino"
            : blockType === "scale_balance"
              ? "balancing"
              : blockType === "tunnel_focus"
                ? "walking"
                : /\b(ansied|miedo|duda|culpa|secreto|sufr)\b/i.test(spoken)
                  ? "sitting_anxious"
                  : /\b(pensar|reflexion|plan|estrateg|decisi[oó]n)\b/i.test(spoken)
                    ? "thinking"
                    : /\b(ver|mir[oó]|vio|observ|testigo)\b/i.test(spoken)
                      ? "watching"
                      : /\b(camin|paso|marcha|viaj|mensajero)\b/i.test(spoken)
                        ? "walking"
                        : /\b(correr|sprint|r[aá]pido|huir)\b/i.test(spoken)
                          ? "sprinting"
                          : /\b(ruina|ca[ií]da|destru|fatal|derrota|muert)\b/i.test(spoken)
                            ? "exhausted"
                            : contrast.environment === "desk"
                              ? "typing"
                              : /\b(gimnasio|fuerza|pesas)\b/i.test(spoken)
                                ? "lifting"
                                : "standing_focus";

    const leftPose: StickmanPose =
      blockType === "stacked_split" || blockType === "versus_split" ? contrast.leftPose : soloPose;
    const rightPose: StickmanPose =
      blockType === "stacked_split" || blockType === "versus_split"
        ? contrast.rightPose
        : blockType === "crowd_breakout"
          ? "walking"
          : "standing_focus";
    const endLeftPose: StickmanPose =
      blockType === "domino_chain" || blockType === "scale_balance"
        ? "celebrating"
        : blockType === "tunnel_focus"
          ? "standing_focus"
          : blockType === "versus_split" && leftPose === "digging"
            ? "exhausted"
            : leftPose === "sitting_anxious"
              ? "thinking"
              : leftPose === "watching"
                ? "thinking"
                : leftPose;
    const endRightPose: StickmanPose =
      blockType === "crowd_breakout" ? "sprinting" : rightPose;

    const cameraFraming: StickmanCameraFraming =
      blockType === "cliff_climb"
        ? "tracking"
        : blockType === "domino_chain" || blockType === "tunnel_focus"
          ? "punch_in"
          : blockType === "crowd_breakout"
            ? "wide"
            : idx % 4 === 2
              ? "close_up"
              : "medium";
    const leftMood: StickmanMood =
      leftPose === "sitting_anxious" || leftPose === "thinking" || leftPose === "exhausted"
        ? "anxious"
        : leftPose === "lying_bed"
          ? "sleepy"
          : leftPose === "digging" || leftPose === "lifting"
            ? "strain"
            : "focused";
    const rightMood: StickmanMood =
      rightPose === "lifting" || rightPose === "sprinting" ? "triumph" : "focused";
    const pivotPhrase = scene.animation?.triggerPhrase || extractAnchorPhraseFromText(spoken);
    const rawKicker = scene.chapterTitle || scene.animation?.calloutBadge || `ESCENA ${idx + 1}`;
    const kicker =
      headline.toUpperCase().includes(rawKicker.trim().toUpperCase())
        ? `ESCENA ${idx + 1}`
        : rawKicker.slice(0, 40);

    return {
      sceneId: scene.id,
      blockType,
      kicker,
      headline,
      subline,
      accentColor: "#22D3EE",
      metrics: [],
      bullets: extractStickmanShortKeywords(spoken, 4),
      leftLabel: contrast.leftLabel,
      rightLabel: contrast.rightLabel,
      leftPose,
      rightPose,
      endLeftPose,
      endRightPose,
      pivotPhrase,
      leftMood,
      rightMood,
      cameraFraming,
      actionIntensity: blockType === "cliff_climb" || blockType === "domino_chain" ? 1.2 : 1,
      environment: contrast.environment,
      metricLabel: contrast.metricLabel,
      calloutTag: contrast.calloutTag,
      topBubble: contrast.topBubble,
      counterSteps: contrast.counterSteps,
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
  if (!hasSvg && prevBlockType && blockType === prevBlockType) {
    const editorialCycle: Array<z.infer<typeof HyperframesBlockTypeSchema>> = [
      "typography_hero",
      "ui_feature_card",
      "timeline_steps",
      "quote_frame",
      "evidence_board",
    ];
    blockType = editorialCycle.find((b) => b !== prevBlockType) ?? blockType;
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

function sanitizeStickmanPlanConsistency(
  plan: HyperframesSceneSpec[],
  fullScript: string,
  scenes: RemotionSceneProp[],
): HyperframesSceneSpec[] {
  const allowTechDesk = /computador|laptop|oficina|escritorio|c[oó]digo|programar|teclado|\bpc\b|software/i.test(fullScript);
  const allowBed = /alarma|dormir|cama|posponer|snooze|despert/i.test(fullScript);
  const allowGym = /gimnasio|entrenar|m[uú]sculo|pesas|motivaci[oó]n|disciplina/i.test(fullScript);
  const allowSelfHelp = /sobrepens|overthink|\bdoer\b|procrastin|productividad|\bduda\b|estr[eé]s|motivaci[oó]n|disciplina/i.test(fullScript);

  const stickBlocks: Array<z.infer<typeof HyperframesBlockTypeSchema>> = [
    "spotlight_desk",
    "versus_split",
    "domino_chain",
    "crowd_breakout",
    "scale_balance",
    "tunnel_focus",
    "cliff_climb",
    "stacked_split",
    "iceberg_roots",
  ];
  const framings: StickmanCameraFraming[] = [
    "medium",
    "punch_in",
    "close_up",
    "wide",
    "low_angle",
    "tracking",
  ];
  const bannedCliche = /^(SOBREPENSADOR|OVERTHINKER|EJECUTOR|DOER|DUDA|ACCI[OÓ]N|POSPONER|ESTR[EÉ]S)$/i;

  const cleanPose = (p: StickmanPose | undefined, fallback: StickmanPose): StickmanPose => {
    const val = p ?? fallback;
    if (!allowTechDesk && val === "typing") return "thinking";
    if (!allowBed && (val === "lying_bed" || val === "reaching_alarm")) return "exhausted";
    if (!allowGym && val === "lifting") return "standing_focus";
    return val;
  };

  let prevBlock: z.infer<typeof HyperframesBlockTypeSchema> | undefined;
  return plan.map((spec, idx) => {
    const spoken = scenes[idx]?.spokenText || spec.headline || "";
    const pair = NARRATIVE_CONTRAST_ROTATION[idx % NARRATIVE_CONTRAST_ROTATION.length]!;
    let blockType = stickBlocks.includes(spec.blockType) ? spec.blockType : stickBlocks[idx % stickBlocks.length]!;
    if (prevBlock && blockType === prevBlock) {
      blockType = stickBlocks.find((b) => b !== prevBlock && b !== plan[idx + 1]?.blockType) ?? stickBlocks[(idx + 1) % stickBlocks.length]!;
    }
    prevBlock = blockType;

    const headline = (spec.headline || "").trim();
    const rawKicker = (spec.kicker || "").trim();
    const kicker =
      !rawKicker ||
      headline.toUpperCase().includes(rawKicker.toUpperCase()) ||
      rawKicker.toUpperCase().includes(headline.toUpperCase())
        ? `ESCENA ${idx + 1}`
        : rawKicker;

    const env: StickmanEnvironment | undefined =
      !allowBed && spec.environment === "bedroom"
        ? "social"
        : !allowGym && spec.environment === "gym"
          ? "social"
          : !allowTechDesk && spec.environment === "desk"
            ? "social"
            : spec.environment;

    const leftLabel =
      !allowSelfHelp && spec.leftLabel && bannedCliche.test(spec.leftLabel.trim())
        ? pair[0]
        : spec.leftLabel;
    const rightLabel =
      !allowSelfHelp && spec.rightLabel && bannedCliche.test(spec.rightLabel.trim())
        ? pair[1]
        : spec.rightLabel;
    const metricLabel =
      !allowSelfHelp && spec.metricLabel && /ESTR[EÉ]S|DOLOR/i.test(spec.metricLabel)
        ? "IMPACTO"
        : spec.metricLabel;
    const calloutTag = !allowBed && spec.calloutTag === "POSPONER" ? undefined : spec.calloutTag;
    const anchorWord =
      spec.anchorWord && /mentality\.?/i.test(spec.anchorWord.trim())
        ? undefined
        : spec.anchorWord;

    const cleanBullets = (spec.bullets ?? [])
      .map((b) => b.trim())
      .filter((b) => b.length >= 2 && b.length <= 12)
      .slice(0, 4);
    const bullets = cleanBullets.length > 0 ? cleanBullets : extractStickmanShortKeywords(spoken, 4);

    return {
      ...spec,
      blockType,
      kicker,
      headline,
      leftLabel,
      rightLabel,
      leftPose: cleanPose(spec.leftPose, pair[2]),
      rightPose: cleanPose(spec.rightPose, pair[3]),
      endLeftPose: cleanPose(spec.endLeftPose, "standing_focus"),
      endRightPose: cleanPose(spec.endRightPose, "standing_focus"),
      environment: env,
      metricLabel,
      calloutTag,
      anchorWord,
      bullets,
      cameraFraming:
        idx > 0 && spec.cameraFraming === plan[idx - 1]?.cameraFraming
          ? framings[(idx + 2) % framings.length]
          : spec.cameraFraming ?? framings[idx % framings.length],
    };
  });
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
  const fullContext = `${params.props.title} ${params.scriptText}`;
  const deterministicPlan: HyperframesSceneSpec[] = [];
  for (let idx = 0; idx < params.props.scenes.length; idx++) {
    const prevBlockType = idx > 0 ? deterministicPlan[idx - 1]?.blockType : undefined;
    deterministicPlan.push(
      pickDeterministicBlock(
        params.props.scenes[idx]!,
        idx,
        activeTheme,
        params.props.title,
        prevBlockType,
        fullContext,
      ),
    );
  }
  const activeKeys = getActiveUserKeys();
  if (!activeKeys.geminiApiKey) {
    const finalDet =
      activeTheme === "stickman_mentality"
        ? sanitizeStickmanPlanConsistency(deterministicPlan, fullContext, params.props.scenes)
        : deterministicPlan;
    return {
      ...params.props,
      hyperframesPlan: finalDet,
    };
  }

  const sceneInputs = params.props.scenes.map((sc, idx) => ({
    sceneId: sc.id,
    index: idx,
    spokenText: sc.spokenText || sc.overlayText || "",
    narrativeIntent: sc.animation?.narrativeIntent,
    calloutBadge: sc.animation?.calloutBadge,
    infographicData: sc.animation?.infographicData,
    entities: sc.animation?.entities?.map((e) => e.label),
    hasMedia: Boolean(sc.assetUrl && (sc.assetType === "image" || sc.assetType === "video")),
    hasSvg: Boolean(sc.animation?.svgMarkup),
  }));

  const isStickman = activeTheme === "stickman_mentality";
  const blockGuide = isStickman
    ? "USA EXCLUSIVAMENTE blockType de Stickman Mentality fieles al GUION Y TEMA REAL (si el guion es una historia, relato histórico/bíblico/drama y NO habla de computadoras ni camas ni gimnasio, QUEDA PROHIBIDO usar 'SOBREPENSADOR', 'EJECUTOR', 'DUDA/ACCIÓN', 'POSPONER', 'ESTRÉS', 'Mentality.', pose 'typing', pose 'lying_bed' o pose 'lifting'): stacked_split (contraste arriba vs abajo en environment acorde), versus_split (duelo lado a lado con leftLabel/rightLabel literales de 1-2 palabras reales de la historia), iceberg_roots (lo visible arriba vs consecuencias/raíces abajo), cliff_climb (meta/juicio en lo alto con bullets de MAX 10 chars palabras enteras), domino_chain (efecto dominó con bullets de MAX 10 chars palabras enteras), crowd_breakout (multitud vs protagonista), scale_balance (balanza moral/decisión con leftLabel/rightLabel reales), tunnel_focus (distracciones en bullets de MAX 10 chars), spotlight_desk (plano dramático individual). NUNCA repitas el mismo texto en kicker y headline ni repitas el mismo blockType en escenas consecutivas. COREOGRAFÍA OBLIGATORIA: define leftPose/rightPose (inicio), endLeftPose/endRightPose (tras el giro), pivotPhrase (1-3 palabras EXACTAS de spokenText), leftMood/rightMood, cameraFraming ('wide'|'medium'|'close_up'|'punch_in'|'tracking'|'low_angle') y actionIntensity."
    : "REGLA DE FIDELIDAD AL GUION Y CONTEXTO: cuando hasSvg=true usa 'svg_stage_beat' o 'evidence_board' para NO perder la ilustración SVG del guion; cuando infographicData/cifras tenga valores reales usa 'animated_counter' o 'stat_callout'; para comparaciones o pasos usa 'timeline_steps'/'ui_feature_card'; para clips reales usa 'broll_split'. Extrae titulares, kickers, métricas y bullets estrictamente de spokenText y calloutBadge.";

  const systemPrompt = isStickman
    ? "Eres director de animación y coreografía cinematográfica Stickman (noir oscuro, personajes articulados 2.5D con cinemática inversa, planos dinámicos y arcos de actuación sincronizados a la voz). Adapta metáfora, poses iniciales/finales, pivotPhrase exacto, estado emocional y encuadre de cámara al significado real de cada frase SIN clichés de productividad si es una historia narrativa."
    : "Eres director de motion graphics editorial en HyperFrames (GSAP). Diseña cada escena respetando literalmente el tema, las entidades, los datos y la ilustración de cada frase del guion.";

  const scriptSummary = summarizeDirectorScript(params.scriptText, 4200);
  const chunks = chunkDirectorSceneInputs(sceneInputs, 14);
  const byId = new Map<string, HyperframesSceneSpec>();

  for (let start = 0; start < chunks.length; start += 2) {
    const wave = chunks.slice(start, start + 2);
    await Promise.all(
      wave.map(async (chunk, offset) => {
        const chunkIdx = start + offset;
        const firstIdx = chunk[0]?.index ?? 0;
        const prevAnchor = firstIdx > 0 ? byId.get(sceneInputs[firstIdx - 1]!.sceneId) ?? deterministicPlan[firstIdx - 1] : undefined;
        try {
          const { data } = await generateStructuredJson({
            systemPrompt,
            userPrompt: `Tema: ${params.props.title}\nEstilo visual activo: ${activeTheme}\nFormato: ${params.config.aspectRatio}\nBloque ${chunkIdx + 1} de ${chunks.length} (escenas ${firstIdx + 1}..${firstIdx + chunk.length} de ${sceneInputs.length})${prevAnchor ? `\nContinuidad previa: blockType="${prevAnchor.blockType}", cameraFraming="${prevAnchor.cameraFraming ?? "medium"}", environment="${prevAnchor.environment ?? "social"}"` : ""}\nResumen del guion: ${scriptSummary}\nEscenas JSON:\n${JSON.stringify(chunk)}\n\nDevuelve un array scenes con exactamente ${chunk.length} elementos usando sceneId idénticos. ${blockGuide}`,
            schema: DirectorPlanSchema,
            temperature: 0.4,
            maxOutputTokens: 16384,
            timeoutMs: 55_000,
          });
          data.scenes.forEach((s, localIdx) => {
            const targetInput = chunk[localIdx];
            const resolvedId = s.sceneId || targetInput?.sceneId;
            if (resolvedId) {
              byId.set(resolvedId, { ...s, sceneId: resolvedId });
            }
          });
        } catch (err) {
          console.warn(
            `[hyperframes-director] Bloque ${chunkIdx + 1}/${chunks.length} usando layout determinístico por error Gemini:`,
            err instanceof Error ? err.message : String(err),
          );
        }
      }),
    );
  }

  const rawMerged = params.props.scenes.map((sc, idx) => byId.get(sc.id) ?? deterministicPlan[idx]!);
  const merged =
    activeTheme === "stickman_mentality"
      ? sanitizeStickmanPlanConsistency(rawMerged, fullContext, params.props.scenes)
      : rawMerged;
  return {
    ...params.props,
    hyperframesPlan: merged,
  };
}

