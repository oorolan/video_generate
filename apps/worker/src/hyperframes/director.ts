import {
  AdaptiveStickmanActorPlacementSchema,
  HyperframesSceneSpecSchema,
  StickmanCameraFramingSchema,
  StickmanMoodSchema,
  StickmanPaletteMoodSchema,
  StickmanPoseSchema,
  extractAnchorPhraseFromText,
  resolveStickmanStageDimensions,
  type AdaptiveStickmanActorPlacement,
  type HyperframesSceneSpec,
  type ProjectConfig,
  type RemotionSceneProp,
  type RemotionVideoProps,
  type StickmanCameraFraming,
  type StickmanCastMember,
  type StickmanMood,
  type StickmanPaletteMood,
  type StickmanPose,
} from "@video-gen/shared";
import { z } from "zod";
import { generateStructuredJson } from "../agents/geminiClient.js";
import { getActiveUserKeys } from "../userKeysContext.js";

const POSE_SYNONYMS: Record<string, StickmanPose> = {
  standing: "standing_focus",
  idle: "standing_focus",
  stand: "standing_focus",
  running: "sprinting",
  run: "sprinting",
  sprint: "sprinting",
  jogging: "walking",
  walk: "walking",
  sitting: "sitting_anxious",
  sit: "sitting_anxious",
  seated: "enthroned",
  throne: "enthroned",
  praying: "kneeling",
  pray: "kneeling",
  bowing: "kneeling",
  bow: "kneeling",
  kneel: "kneeling",
  shouting: "pointing",
  point: "pointing",
  talking: "conversing",
  speaking: "conversing",
  chatting: "conversing",
  rejoicing: "celebrating",
  jumping: "celebrating",
  chaining: "chained_hunched",
  trapped: "chained_hunched",
  guarding: "shielding",
  defending: "shielding",
  reaching: "reaching_up",
  crying: "kneeling",
  collapsed: "falling",
};

const MOOD_SYNONYMS: Record<string, StickmanMood> = {
  confident: "determined",
  proud: "determined",
  bold: "determined",
  worried: "anxious",
  afraid: "anxious",
  scared: "anxious",
  fearful: "anxious",
  sad: "sorrow",
  grief: "sorrow",
  mourning: "sorrow",
  happy: "triumph",
  joy: "triumph",
  victorious: "triumph",
  amazed: "awe",
  surprised: "awe",
  furious: "angry",
  mad: "angry",
  tired: "sleepy",
  exhausted: "sleepy",
};

function coercePoseEnum(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const clean = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if ((StickmanPoseSchema.options as readonly string[]).includes(clean)) return clean;
  return POSE_SYNONYMS[clean] ?? "standing_focus";
}

function coerceMoodEnum(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const clean = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if ((StickmanMoodSchema.options as readonly string[]).includes(clean)) return clean;
  return MOOD_SYNONYMS[clean] ?? "neutral";
}

function coerceDirectorActor(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const a = raw as Record<string, unknown>;
  const xNum = typeof a.x === "number" && Number.isFinite(a.x) ? a.x : 450;
  const yNum = typeof a.y === "number" && Number.isFinite(a.y) ? a.y : 720;
  return {
    ...a,
    x: Math.max(-100, Math.min(1750, Math.round(xNum))),
    y: Math.max(80, Math.min(1150, Math.round(yNum))),
    startPose: coercePoseEnum(a.startPose),
    endPose: a.endPose !== undefined ? coercePoseEnum(a.endPose) : undefined,
    startMood: a.startMood !== undefined ? coerceMoodEnum(a.startMood) : undefined,
    endMood: a.endMood !== undefined ? coerceMoodEnum(a.endMood) : undefined,
  };
}

function normalizeDirectorPlanRaw(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const root = raw as Record<string, unknown>;
  if (!Array.isArray(root.scenes)) return raw;
  return {
    ...root,
    scenes: root.scenes.map((sc) => {
      if (!sc || typeof sc !== "object") return sc;
      const s = sc as Record<string, unknown>;
      return {
        ...s,
        leftPose: s.leftPose !== undefined ? coercePoseEnum(s.leftPose) : undefined,
        rightPose: s.rightPose !== undefined ? coercePoseEnum(s.rightPose) : undefined,
        endLeftPose: s.endLeftPose !== undefined ? coercePoseEnum(s.endLeftPose) : undefined,
        endRightPose: s.endRightPose !== undefined ? coercePoseEnum(s.endRightPose) : undefined,
        leftMood: s.leftMood !== undefined ? coerceMoodEnum(s.leftMood) : undefined,
        rightMood: s.rightMood !== undefined ? coerceMoodEnum(s.rightMood) : undefined,
        crowdCount:
          typeof s.crowdCount === "number" && Number.isFinite(s.crowdCount)
            ? Math.max(0, Math.min(20, Math.round(s.crowdCount)))
            : s.crowdCount,
        actors: Array.isArray(s.actors) ? s.actors.slice(0, 6).map(coerceDirectorActor) : s.actors,
      };
    }),
  };
}

export const DirectorPlanSchema = z.preprocess(
  normalizeDirectorPlanRaw,
  z.object({
    scenes: z.array(HyperframesSceneSpecSchema).min(1),
  }),
);

const BANNED_CLICHE_REGEX =
  /^(SOBREPENSADOR|OVERTHINKER|EJECUTOR|DOER|POSPONER|ESTR[EÉ]S|MENTALITY\.?|ESCENA\s+\d+)$/i;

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

function inferPaletteMoodFromText(text: string, idx: number): StickmanPaletteMood {
  if (/\b(gloria|reino|trono|luz|cielo|creador|salv|corona|victoria|oro|oro\s+vac[ií]o)\b/i.test(text)) {
    return "gold_glory";
  }
  if (/\b(secreto|ley|abismo|misterio|sistema|sangre|universo|planeta|oc[eé]ano|ciencia)\b/i.test(text)) {
    return "cold_mystery";
  }
  if (/\b(esperanza|elegir|camino|amanecer|futuro|reflexi[oó]n|hermano)\b/i.test(text)) {
    return "warm_dawn";
  }
  if (/\b(ciudad|oficina|trabajo|mercado|calle|contrato|dinero|ahorro|gasto|finanz|econom|invers)\b/i.test(text)) {
    return "urban_neutral";
  }
  const rotation: StickmanPaletteMood[] = ["dark_conflict", "cold_mystery", "gold_glory"];
  return idx % 3 === 0 ? "dark_conflict" : rotation[idx % rotation.length]!;
}

function pickNarrativePosePair(spoken: string, idx: number): {
  poseA: StickmanPose;
  poseB?: StickmanPose;
  endPoseA: StickmanPose;
  moodA: StickmanMood;
  moodB: StickmanMood;
  crowdCount: number;
} {
  if (/\b(trono|rey|coronado|autoridad|reinar|gobierno)\b/i.test(spoken)) {
    return {
      poseA: /\bcaer|entreg|usurpad/i.test(spoken) ? "crowned_standing" : "enthroned",
      poseB: /\bsombra|enemigo|usurpad/i.test(spoken) ? "pointing" : undefined,
      endPoseA: /\bcaer|entreg/i.test(spoken) ? "kneeling" : "enthroned",
      moodA: /\bcaer|entreg/i.test(spoken) ? "sorrow" : "awe",
      moodB: "angry",
      crowdCount: /\bplaneta|mundo|humanidad\b/i.test(spoken) ? 5 : 0,
    };
  }
  if (/\b(encaden|esclav|opresi[oó]n|prisi[oó]n|bancarrota|culpa|pecado|conflicto)\b/i.test(spoken)) {
    return {
      poseA: "chained_hunched",
      poseB: "pointing",
      endPoseA: "kneeling",
      moodA: "sorrow",
      moodB: "determined",
      crowdCount: /\btodos|humanidad|nadie\b/i.test(spoken) ? 4 : 0,
    };
  }
  if (/\b(creador|gloria|cielo|divin|rescate|salv|sacrificio|hermano|amor)\b/i.test(spoken)) {
    return {
      poseA: "reaching_up",
      poseB: "shielding",
      endPoseA: "crowned_standing",
      moodA: "awe",
      moodB: "determined",
      crowdCount: 0,
    };
  }
  if (/\b(ley|juicio|justicia|precio|pagar|elegir|decisi[oó]n)\b/i.test(spoken)) {
    return {
      poseA: "conversing",
      poseB: "thinking",
      endPoseA: "pointing",
      moodA: "focused",
      moodB: "determined",
      crowdCount: 0,
    };
  }

  const cycles: StickmanPose[] = [
    "standing_focus",
    "walking",
    "conversing",
    "thinking",
    "pointing",
    "reaching_up",
  ];
  const poseA = cycles[idx % cycles.length]!;
  return {
    poseA,
    poseB: idx % 2 === 1 ? "watching" : undefined,
    endPoseA: poseA === "walking" ? "standing_focus" : poseA,
    moodA: "focused",
    moodB: "neutral",
    crowdCount: /\bmultitud|todos|gente\b/i.test(spoken) ? 4 : 0,
  };
}

function buildDefaultNarrativeCast(existing?: StickmanCastMember[]): StickmanCastMember[] {
  if (existing && existing.length > 0) return existing;
  return [
    {
      castId: "protagonist",
      name: "Protagonista",
      bodyColor: "#f8fafc",
      accentColor: "#facc15",
      accessories: [],
      scale: 1,
      defaultMood: "focused",
    },
    {
      castId: "counterpart",
      name: "Contraparte",
      bodyColor: "#64748b",
      accentColor: "#38bdf8",
      accessories: [],
      scale: 1,
      defaultMood: "determined",
    },
  ];
}

function clampActorsToStage(
  actors: AdaptiveStickmanActorPlacement[] | undefined,
  stageDims: { width: number; height: number; groundY: number },
  cast: StickmanCastMember[],
  fallbackSpec: HyperframesSceneSpec,
): AdaptiveStickmanActorPlacement[] {
  const validIds = new Set(cast.map((c) => c.castId));
  const defaultCastA = cast[0]?.castId ?? "protagonist";
  const defaultCastB = cast[1]?.castId ?? defaultCastA;
  const list =
    actors && actors.length > 0
      ? actors
      : [
          {
            castId: defaultCastA,
            x: fallbackSpec.rightPose ? Math.round(stageDims.width * 0.34) : Math.round(stageDims.width * 0.5),
            y: Math.round(stageDims.groundY - 96),
            startPose: fallbackSpec.leftPose ?? "standing_focus",
            endPose: fallbackSpec.endLeftPose,
            startMood: fallbackSpec.leftMood ?? "focused",
            endMood: fallbackSpec.rightMood,
            flipX: false,
            lookDir: 1 as const,
          },
          ...(fallbackSpec.rightPose
            ? [
                {
                  castId: defaultCastB,
                  x: Math.round(stageDims.width * 0.66),
                  y: Math.round(stageDims.groundY - 96),
                  startPose: fallbackSpec.rightPose,
                  endPose: fallbackSpec.endRightPose,
                  startMood: fallbackSpec.rightMood ?? "determined",
                  flipX: true,
                  lookDir: -1 as const,
                },
              ]
            : []),
        ];

  return list.slice(0, 5).map((act, idx) => {
    const xMin = 80;
    const xMax = stageDims.width - 80;
    const yMin = 170;
    const yMax = stageDims.height - 75;
    const resolvedCastId =
      act.castId && validIds.has(act.castId)
        ? act.castId
        : idx === 0
          ? defaultCastA
          : defaultCastB;
    return AdaptiveStickmanActorPlacementSchema.parse({
      ...act,
      castId: resolvedCastId,
      x: Math.max(xMin, Math.min(xMax, Math.round(act.x))),
      y: Math.max(yMin, Math.min(yMax, Math.round(act.y))),
    });
  });
}

function buildNarrativeDeterministicSpec(
  scene: RemotionSceneProp,
  idx: number,
  stageDims: { width: number; height: number; viewBox: string; groundY: number },
  cast: StickmanCastMember[],
): HyperframesSceneSpec {
  const spoken = (scene.spokenText || scene.overlayText || `Momento ${idx + 1}`).trim();
  const words = spoken.split(/\s+/).filter(Boolean);
  const headline = words.slice(0, 7).join(" ") || `Momento ${idx + 1}`;
  const paletteMood = inferPaletteMoodFromText(spoken, idx);
  const choreography = pickNarrativePosePair(spoken, idx);
  const framings: StickmanCameraFraming[] = [
    "medium",
    "punch_in",
    "wide",
    "close_up",
    "low_angle",
  ];

  const vsMatch = spoken.match(/\b([A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{3,16})\s+(?:vs\.?|contra)\s+([A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{3,16})\b/i);
  const leftLabel = vsMatch ? vsMatch[1]!.toUpperCase() : undefined;
  const rightLabel = vsMatch ? vsMatch[2]!.toUpperCase() : undefined;

  const baseSpec: HyperframesSceneSpec = {
    sceneId: scene.id,
    blockType: "svg_stage_beat",
    headline: headline.slice(0, 96),
    accentColor: paletteMood === "gold_glory" ? "#FACC15" : paletteMood === "cold_mystery" ? "#22D3EE" : "#38BDF8",
    metrics: [],
    bullets: [],
    leftLabel,
    rightLabel,
    leftPose: choreography.poseA,
    rightPose: choreography.poseB,
    endLeftPose: choreography.endPoseA,
    leftMood: choreography.moodA,
    rightMood: choreography.moodB,
    pivotPhrase: scene.animation?.triggerPhrase || extractAnchorPhraseFromText(spoken),
    cameraFraming: framings[idx % framings.length]!,
    actionIntensity: 1,
    paletteMood,
    crowdCount: choreography.crowdCount,
    omitLabels: !(leftLabel && rightLabel),
    stageBgSvg: scene.animation?.sceneBackgroundSvg,
    stagePropSvg: scene.animation?.svgMarkup,
  };

  return {
    ...baseSpec,
    actors: clampActorsToStage(
      scene.animation?.stickmanActors,
      stageDims,
      cast,
      baseSpec,
    ),
  };
}

function sanitizeAdaptiveStickmanPlan(
  plan: HyperframesSceneSpec[],
  scenes: RemotionSceneProp[],
  stageDims: { width: number; height: number; viewBox: string; groundY: number },
  cast: StickmanCastMember[],
): HyperframesSceneSpec[] {
  const framings: StickmanCameraFraming[] = [
    "medium",
    "punch_in",
    "close_up",
    "wide",
    "low_angle",
    "tracking",
  ];

  return plan.map((spec, idx) => {
    const sc = scenes[idx];
    const spoken = (sc?.spokenText || spec.headline || "").trim();
    const cleanLeft =
      spec.leftLabel && !BANNED_CLICHE_REGEX.test(spec.leftLabel.trim())
        ? spec.leftLabel.trim()
        : undefined;
    const cleanRight =
      spec.rightLabel && !BANNED_CLICHE_REGEX.test(spec.rightLabel.trim())
        ? spec.rightLabel.trim()
        : undefined;
    const cleanTag =
      spec.conceptTag && !BANNED_CLICHE_REGEX.test(spec.conceptTag.trim())
        ? spec.conceptTag.trim()
        : undefined;

    const cleanMetrics = (spec.metrics ?? []).filter(
      (m) => /\d/.test(m.value) && !BANNED_CLICHE_REGEX.test(m.label.trim()),
    );

    const paletteMoodParsed = StickmanPaletteMoodSchema.safeParse(spec.paletteMood);
    const paletteMood = paletteMoodParsed.success
      ? paletteMoodParsed.data
      : inferPaletteMoodFromText(spoken, idx);

    const safeFraming =
      idx > 0 && spec.cameraFraming === plan[idx - 1]?.cameraFraming
        ? framings[(idx + 2) % framings.length]
        : StickmanCameraFramingSchema.catch(framings[idx % framings.length]!).parse(
            spec.cameraFraming ?? framings[idx % framings.length]!,
          );

    const fallbackAnchor = extractAnchorPhraseFromText(spoken);
    const explicitActors = sc?.animation?.stickmanActors;
    const actors = clampActorsToStage(
      explicitActors && explicitActors.length > 0 ? explicitActors : spec.actors,
      stageDims,
      cast,
      spec,
    );

    return {
      ...spec,
      blockType: spec.blockType === "broll_split" ? "broll_split" : "svg_stage_beat",
      kicker: undefined,
      bullets: [],
      leftLabel: cleanLeft && cleanRight ? cleanLeft : undefined,
      rightLabel: cleanLeft && cleanRight ? cleanRight : undefined,
      conceptTag: cleanTag,
      metrics: cleanMetrics,
      omitLabels:
        spec.omitLabels ??
        !(cleanTag || (cleanLeft && cleanRight) || cleanMetrics.length > 0),
      paletteMood,
      cameraFraming: safeFraming,
      pivotPhrase: spec.pivotPhrase || sc?.animation?.triggerPhrase || fallbackAnchor,
      stageBgSvg: spec.stageBgSvg ?? sc?.animation?.sceneBackgroundSvg,
      stagePropSvg: spec.stagePropSvg ?? sc?.animation?.svgMarkup,
      actors,
    };
  });
}

/**
 * Orchestrates multi-character Stickman v2 choreography, atmospheric mood palettes,
 * cast continuity, and camera framing over adaptive script-driven SVG stages.
 */
export async function enrichPropsForHyperframes(params: {
  props: RemotionVideoProps;
  config: ProjectConfig;
  scriptText: string;
  stickmanCast?: StickmanCastMember[];
}): Promise<RemotionVideoProps> {
  if (params.props.scenes.length === 0) {
    return params.props;
  }

  const aspectRatio =
    params.props.width > params.props.height
      ? "16:9"
      : params.props.width === params.props.height
        ? "1:1"
        : "9:16";
  const stageDims = resolveStickmanStageDimensions(aspectRatio);
  const resolvedCast = buildDefaultNarrativeCast(
    params.stickmanCast ?? params.props.stickmanCast,
  );

  const deterministicPlan = params.props.scenes.map((sc, idx) =>
    buildNarrativeDeterministicSpec(sc, idx, stageDims, resolvedCast),
  );

  const activeKeys = getActiveUserKeys();
  if (!activeKeys.geminiApiKey) {
    return {
      ...params.props,
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
      stickmanCast: resolvedCast,
      hyperframesPlan: sanitizeAdaptiveStickmanPlan(
        deterministicPlan,
        params.props.scenes,
        stageDims,
        resolvedCast,
      ),
    };
  }

  const sceneInputs = params.props.scenes.map((sc, idx) => ({
    sceneId: sc.id,
    index: idx,
    spokenText: sc.spokenText || sc.overlayText || "",
    chapterTitle: sc.chapterTitle ?? sc.animation?.narrativeIntent ?? "",
    hasStageArt: Boolean(sc.animation?.sceneBackgroundSvg || sc.animation?.svgMarkup),
  }));

  const scriptSummary = summarizeDirectorScript(params.scriptText, 4200);
  const chunks = chunkDirectorSceneInputs(sceneInputs, 14);
  const byId = new Map<string, HyperframesSceneSpec>();

  for (let start = 0; start < chunks.length; start += 2) {
    const wave = chunks.slice(start, start + 2);
    await Promise.all(
      wave.map(async (chunk, offset) => {
        const chunkIdx = start + offset;
        const firstIdx = chunk[0]?.index ?? 0;
        try {
          const { data } = await generateStructuredJson({
            systemPrompt: `Eres Director Coreográfico de Stickman Studio.
Para cada escena coloca 1 a 4 personajes del ELENCO sobre el escenario SVG (${stageDims.viewBox}, suelo y=${stageDims.groundY}) usando blockType="svg_stage_beat".
REGLAS:
1. Usa castId reales del elenco provisto y coordenadas (x entre 90 y ${stageDims.width - 90}, y alrededor de ${stageDims.groundY - 96}). Cuando la escena involucre interacción, diálogo o confrontación entre 2 personajes del elenco, coloca ambos castId frente a frente (uno a la izquierda con flipX=false y otro a la derecha con flipX=true).
2. Elige paletteMood ("dark_conflict"|"gold_glory"|"cold_mystery"|"warm_dawn"|"urban_neutral"), poses variadas según la acción real (enthroned, crowned_standing, kneeling, reaching_up, pointing, chained_hunched, shielding, conversing, falling, walking, thinking, celebrating, watching, standing_focus) y pivotPhrase literal de spokenText.
3. Deja omitLabels=true y bullets=[] por defecto; SOLO pon leftLabel+rightLabel o conceptTag si spokenText plantea una comparación explícita o métrica numérica. PROHIBIDO escribir "ESCENA X" o dividir palabras sueltas en cajas.`,
            userPrompt: `Tema: ${params.props.title}\nFormato: ${aspectRatio} (${stageDims.viewBox})\nElenco disponible: ${JSON.stringify(resolvedCast)}\nBloque ${chunkIdx + 1}/${chunks.length}\nResumen del guion: ${scriptSummary}\nEscenas:\n${JSON.stringify(chunk)}\nDevuelve exactamente ${chunk.length} elementos en scenes con sceneId idénticos.`,
            schema: DirectorPlanSchema,
            temperature: 0.35,
            maxOutputTokens: 16384,
            timeoutMs: 55_000,
          });
          data.scenes.forEach((s, localIdx) => {
            const target = chunk[localIdx];
            const resolvedId = s.sceneId || target?.sceneId;
            if (resolvedId) {
              byId.set(resolvedId, { ...s, sceneId: resolvedId });
            }
          });
        } catch (err) {
          console.warn(
            `[hyperframes-director] Bloque ${chunkIdx + 1}/${chunks.length} usando coreografía narrativa determinista:`,
            err instanceof Error ? err.message : String(err),
          );
        }
      }),
    );
  }

  const rawMerged = params.props.scenes.map((sc, idx) => byId.get(sc.id) ?? deterministicPlan[idx]!);
  return {
    ...params.props,
    templateId: "hyperframes_motion",
    hyperframesTheme: "stickman_mentality",
    stickmanCast: resolvedCast,
    hyperframesPlan: sanitizeAdaptiveStickmanPlan(
      rawMerged,
      params.props.scenes,
      stageDims,
      resolvedCast,
    ),
  };
}
