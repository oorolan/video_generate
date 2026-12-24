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

function inferStickmanContrast(spoken: string, title = ""): {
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

  const detectEnv = (text: string): StickmanEnvironment | null => {
    if (/alarma|dormir|cama|posponer|snooze|sobrepens|overthink|doer|despert/i.test(text)) return "bedroom";
    if (/dinero|ahorr|invers|riqueza|deuda|pobre|rico|gast|financ|banco/i.test(text)) return "finance";
    if (/red(es)?|celular|tel[eé]fono|notificaci|ansiedad social|comparaci[oó]n|multitud/i.test(text)) return "social";
    if (/motivaci[oó]n|disciplina|gimnasio|entrenar|h[aá]bito/i.test(text)) return "gym";
    if (/perfeccionista|acci[oó]n|pensar|hacer|dudar|ejecut|estudi|trabaj|proyect/i.test(text)) return "desk";
    if (/ganar|correr|compet|meta|r[aá]pido/i.test(text)) return "track";
    return null;
  };
  const env = detectEnv(spoken) ?? detectEnv(title) ?? "desk";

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
      leftLabel: extractedLeft || "OBLIGACIÓN",
      rightLabel: extractedRight || "DETERMINACIÓN",
      leftPose: "watching",
      rightPose: "sprinting",
      environment: "track",
      metricLabel: "ESFUERZO",
    };
  }
  return {
    leftLabel: extractedLeft || "DUDA",
    rightLabel: extractedRight || "ACCIÓN",
    leftPose: "sitting_anxious",
    rightPose: "typing",
    environment: "desk",
    metricLabel: "ESTRÉS",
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
): HyperframesSceneSpec {
  const spoken = (scene.spokenText || scene.overlayText || `Escena ${idx + 1}`).trim();
  const words = spoken.split(/\s+/).filter(Boolean);
  const numberMatch = spoken.match(/(\d+(?:[.,]\d+)?\s*(?:%|x|ms|s|k|M|B)?)/i);
  const hasSvg = Boolean(scene.animation?.svgMarkup || scene.animation?.sceneBackgroundSvg);
  const hasMedia = Boolean(scene.assetUrl && (scene.assetType === "image" || scene.assetType === "video"));

  const headline = (scene.overlayText || scene.animation?.calloutBadge || words.slice(0, 7).join(" ") || `Escena ${idx + 1}`).slice(0, 96);
  const subline = words.length > 7 ? words.slice(7, 22).join(" ") : undefined;

  if (theme === "stickman_mentality") {
    let blockType: z.infer<typeof HyperframesBlockTypeSchema> = "spotlight_desk";
    if (/\b(alarma|dormir|cama|posponer|snooze|sobrepens|overthink|doer)\b/i.test(spoken)) {
      blockType = "stacked_split";
    } else if (/\b(vs\.?|contra|iniciador|terminador|motivaci[oó]n|disciplina|perfeccionista|acci[oó]n|antes|despu[eé]s|dinero|gasto|ahorr|distracci[oó]n)\b/i.test(spoken)) {
      blockType = idx % 2 === 0 ? "stacked_split" : "versus_split";
    } else if (/\b(domin[oó]|efecto compuesto|cadena|peque[nñ]a acci[oó]n|bola de nieve)\b/i.test(spoken)) {
      blockType = "domino_chain";
    } else if (/\b(multitud|masa|reban[oó]|en fila|mayoria|mayor[ií]a|romper el patr[oó]n|destacar|sobresalir)\b/i.test(spoken) && !/\bescal|cima|acantilado\b/i.test(spoken)) {
      blockType = "crowd_breakout";
    } else if (/\b(balanza|placer inmediato|recompensa|sacrificio|equilibrio|costo|beneficio)\b/i.test(spoken)) {
      blockType = "scale_balance";
    } else if (/\b(t[uú]nel|foco absoluto|enfoque absoluto|concentraci[oó]n|ignorando distracciones)\b/i.test(spoken)) {
      blockType = "tunnel_focus";
    } else if (/\b(ra[ií]ces?|bamb[uú]|invisible|subterr[aá]ne|paciencia|proceso|nada pasa|tiempo|crecimiento|compuest)\b/i.test(spoken)) {
      blockType = "iceberg_roots";
    } else if (/\b(cima|escalar|acantilado|[eé]xito|multitud|meta|pelda[nñ]o|subir|bandera|paso)\b/i.test(spoken)) {
      blockType = "cliff_climb";
    } else {
      const cycle: Array<z.infer<typeof HyperframesBlockTypeSchema>> = [
        "stacked_split",
        "iceberg_roots",
        "cliff_climb",
        "domino_chain",
        "crowd_breakout",
        "scale_balance",
        "tunnel_focus",
        "spotlight_desk",
        "versus_split",
      ];
      let picked = cycle[idx % cycle.length]!;
      if (prevBlockType && picked === prevBlockType) {
        picked = cycle[(idx + 1) % cycle.length]!;
      }
      blockType = picked;
    }
    if (prevBlockType && blockType === prevBlockType && !/\b(alarma|dormir|cama|posponer|snooze|domin[oó]|multitud|t[uú]nel|cima)\b/i.test(spoken)) {
      const altCycle: Array<z.infer<typeof HyperframesBlockTypeSchema>> = [
        "versus_split",
        "stacked_split",
        "spotlight_desk",
        "scale_balance",
        "iceberg_roots",
      ];
      blockType = altCycle.find((b) => b !== prevBlockType) ?? blockType;
    }
    const contrast = inferStickmanContrast(spoken, projectTitle);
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
                : /ansied|miedo|duda|pensar/i.test(spoken)
                  ? "sitting_anxious"
                  : /correr|sprint|r[aá]pido/i.test(spoken)
                    ? "sprinting"
                    : /gimnasio|fuerza|disciplina/i.test(spoken)
                      ? "lifting"
                      : "typing";

    const leftPose: StickmanPose =
      blockType === "stacked_split" || blockType === "versus_split" ? contrast.leftPose : soloPose;
    const rightPose: StickmanPose =
      blockType === "stacked_split" || blockType === "versus_split"
        ? contrast.rightPose
        : blockType === "crowd_breakout"
          ? "standing_focus"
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
      leftPose === "sitting_anxious" || leftPose === "thinking"
        ? "anxious"
        : leftPose === "lying_bed"
          ? "sleepy"
          : leftPose === "digging" || leftPose === "lifting"
            ? "strain"
            : "focused";
    const rightMood: StickmanMood =
      rightPose === "lifting" || rightPose === "sprinting" ? "triumph" : "focused";
    const pivotPhrase = scene.animation?.triggerPhrase || extractAnchorPhraseFromText(spoken);

    return {
      sceneId: scene.id,
      blockType,
      kicker: (scene.chapterTitle || scene.animation?.calloutBadge || words.slice(0, 3).join(" ") || "HISTORIA").slice(0, 40),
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
  const deterministicPlan: HyperframesSceneSpec[] = [];
  for (let idx = 0; idx < params.props.scenes.length; idx++) {
    const prevBlockType = idx > 0 ? deterministicPlan[idx - 1]?.blockType : undefined;
    deterministicPlan.push(
      pickDeterministicBlock(params.props.scenes[idx]!, idx, activeTheme, params.props.title, prevBlockType),
    );
  }
  const activeKeys = getActiveUserKeys();
  if (!activeKeys.geminiApiKey) {
    return {
      ...params.props,
      hyperframesPlan: deterministicPlan,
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
    ? "USA EXCLUSIVAMENTE blockType de Stickman Mentality fieles al GUION Y TEMA REAL (nunca inventes alarmas ni camas si el guion habla de dinero, estudio, historia u otro tema): stacked_split (contraste arriba vs abajo en environment='bedroom'|'desk'|'gym'|'finance'|'social'|'track', con leftLabel/rightLabel y metricLabel sacados literalmente de la frase; incluye topBubble/calloutTag/counterSteps solo si hay diálogo interno o repeticiones), versus_split (duelo lado a lado), iceberg_roots (progreso invisible/raíces), cliff_climb (escalada con 3-4 bullets literales), domino_chain (efecto compuesto/dominó), crowd_breakout (romper la fila de la multitud), scale_balance (balanza de decisiones/sacrificio), tunnel_focus (eliminar distracciones en túnel de foco), spotlight_desk (plano individual). COREOGRAFÍA OBLIGATORIA EN CADA ESCENA: define leftPose/rightPose (inicio), endLeftPose/endRightPose (después del giro de la frase), pivotPhrase (1-3 palabras EXACTAS sacadas de spokenText donde cambia la postura o golpea la cámara), leftMood/rightMood ('neutral'|'anxious'|'focused'|'strain'|'triumph'|'sleepy'), cameraFraming ('wide'|'medium'|'close_up'|'punch_in'|'tracking'|'low_angle') y actionIntensity (0.7..1.6). Poses válidas: lying_bed, reaching_alarm, drinking_water, digging, typing, lifting, climbing, sprinting, sitting_anxious, standing_focus, watching, thinking, celebrating, exhausted, walking, pushing_domino, balancing. Evita repetir el mismo blockType o encuadre dos escenas seguidas salvo continuidad dramática explícita."
    : "REGLA DE FIDELIDAD AL GUION Y CONTEXTO: cuando hasSvg=true usa 'svg_stage_beat' o 'evidence_board' para NO perder la ilustración SVG del guion; cuando infographicData/cifras tenga valores reales usa 'animated_counter' o 'stat_callout'; para comparaciones o pasos usa 'timeline_steps'/'ui_feature_card'; para clips reales usa 'broll_split'. Extrae titulares, kickers, métricas y bullets estrictamente de spokenText y calloutBadge.";

  const systemPrompt = isStickman
    ? "Eres director de animación y coreografía cinematográfica Stickman Mentality (noir oscuro, personajes articulados 2.5D con cinemática inversa, planos dinámicos y arcos de actuación sincronizados a la voz). Adapta metáfora, poses iniciales/finales, pivotPhrase exacto, estado emocional y encuadre de cámara al significado real de cada frase."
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
            userPrompt: `Tema: ${params.props.title}\nEstilo visual activo: ${activeTheme}\nFormato: ${params.config.aspectRatio}\nBloque ${chunkIdx + 1} de ${chunks.length} (escenas ${firstIdx + 1}..${firstIdx + chunk.length} de ${sceneInputs.length})${prevAnchor ? `\nContinuidad previa: blockType="${prevAnchor.blockType}", cameraFraming="${prevAnchor.cameraFraming ?? "medium"}", environment="${prevAnchor.environment ?? "desk"}"` : ""}\nResumen del guion: ${scriptSummary}\nEscenas JSON:\n${JSON.stringify(chunk)}\n\nDevuelve un array scenes con exactamente ${chunk.length} elementos usando sceneId idénticos. ${blockGuide}`,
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

  const merged = params.props.scenes.map((sc, idx) => byId.get(sc.id) ?? deterministicPlan[idx]!);
  return {
    ...params.props,
    hyperframesPlan: merged,
  };
}

