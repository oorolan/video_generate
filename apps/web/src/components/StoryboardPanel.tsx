"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Eye,
  Film,
  Loader2,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
} from "lucide-react";
import type {
  CameraMove,
  CharacterEmotion,
  CharacterPose,
  RemotionVideoProps,
  ScenePlanItem,
  ScenesStageOutput,
  StoryAtmosphere,
  WeatherEffect,
} from "@video-gen/shared";
import { RemotionPreview } from "./RemotionPreview";

const BIOMES: { value: StoryAtmosphere; label: string }[] = [
  { value: "nature_horizon", label: "Naturaleza / Pradera" },
  { value: "space_cosmos", label: "Espacio / Cosmos" },
  { value: "city_modern", label: "Ciudad moderna" },
  { value: "night_camp", label: "Noche / Campamento" },
  { value: "ancient_gate", label: "Muralla / Antigua" },
  { value: "dawn_battle", label: "Atardecer épico" },
  { value: "sacred_light", label: "Luz celestial" },
];

const POSES: { value: CharacterPose; label: string }[] = [
  { value: "explaining", label: "Explicando" },
  { value: "pointing", label: "Señalando" },
  { value: "walking", label: "Caminando" },
  { value: "running", label: "Corriendo" },
  { value: "jumping", label: "Saltando" },
  { value: "looking_up", label: "Mirando arriba" },
  { value: "thinking", label: "Pensando" },
  { value: "sitting", label: "Sentado" },
  { value: "working", label: "Trabajando" },
  { value: "celebrating", label: "Celebrando" },
  { value: "floating", label: "Flotando" },
  { value: "idle", label: "Quieto" },
];

const EMOTIONS: { value: CharacterEmotion; label: string }[] = [
  { value: "calm", label: "Calma" },
  { value: "happy", label: "Feliz" },
  { value: "curious", label: "Curioso" },
  { value: "surprised", label: "Sorprendido" },
  { value: "fear", label: "Miedo" },
  { value: "worried", label: "Preocupado" },
  { value: "determined", label: "Determinado" },
  { value: "sad", label: "Triste" },
  { value: "angry", label: "Enojado" },
  { value: "confused", label: "Confundido" },
  { value: "laugh", label: "Riendo" },
];

const CAMERAS: { value: CameraMove; label: string }[] = [
  { value: "parallax_float", label: "Parallax suave" },
  { value: "punch_in", label: "Zoom in" },
  { value: "zoom_out", label: "Zoom out" },
  { value: "pan_left", label: "Paneo izquierda" },
  { value: "pan_right", label: "Paneo derecha" },
  { value: "shake_impact", label: "Impacto / Temblor" },
];

const WEATHERS: { value: WeatherEffect; label: string }[] = [
  { value: "clear", label: "Despejado" },
  { value: "windy", label: "Viento" },
  { value: "leaves", label: "Hojas al viento" },
  { value: "rain", label: "Lluvia" },
  { value: "snow", label: "Nieve" },
  { value: "embers", label: "Brasas" },
  { value: "sparks", label: "Chispas / Polvo" },
];

interface StoryboardPanelProps {
  projectId: string;
  projectTitle: string;
  templateId: string;
  baseProps?: RemotionVideoProps | null;
  scenesPlan: ScenesStageOutput | null;
  renderQa?: {
    resolution?: string | null;
    motion?: { meanFrameDiff: number; nearFrozenPct: number };
    warnings?: string[];
  } | null;
  busy: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (msg: { type: "ok" | "err"; text: string }) => void;
}

export function StoryboardPanel({
  projectId,
  projectTitle,
  templateId,
  baseProps,
  scenesPlan,
  renderQa,
  busy,
  onRefresh,
  onNotify,
}: StoryboardPanelProps) {
  const [draftScenes, setDraftScenes] = useState<ScenePlanItem[]>(scenesPlan?.scenes ?? []);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewSceneId, setPreviewSceneId] = useState<string | "all" | null>(null);
  const [sceneFeedback, setSceneFeedback] = useState<Record<string, string>>({});

  useEffect(() => {
    setDraftScenes(scenesPlan?.scenes ?? []);
    setDirty(false);
  }, [scenesPlan]);

  const updateScene = (
    sceneId: string,
    patch: Partial<{
      atmosphere: StoryAtmosphere;
      pose: CharacterPose;
      emotion: CharacterEmotion;
      cameraMove: CameraMove;
      weather: WeatherEffect;
    }>,
  ) => {
    setDirty(true);
    setDraftScenes((prev) =>
      prev.map((sc) => {
        if (sc.id !== sceneId) return sc;
        const anim = sc.animation ?? {
          narratorVisible: false,
          character: "alex" as const,
          characterPose: "explaining" as const,
          actors: [],
          visualStyle: "vector_characters" as const,
          celestialBody: "sun_rays" as const,
          sceneProp: "none" as const,
          crowdCount: 0,
          svgMotif: "story_spark" as const,
          infographicData: [],
          mood: "dramatic" as const,
          accentColor: "#FACC15",
          cameraMove: "parallax_float" as const,
          sfxCue: "whoosh" as const,
          visualFx: "none" as const,
        };
        const actors =
          anim.actors.length > 0
            ? anim.actors.map((a, idx) =>
                idx === 0
                  ? {
                      ...a,
                      pose: patch.pose ?? a.pose,
                      emotion: patch.emotion ?? a.emotion,
                    }
                  : a,
              )
            : [
                {
                  id: "alex-1",
                  archetype: "alex" as const,
                  pose: patch.pose ?? anim.characterPose,
                  emotion: patch.emotion ?? anim.emotion ?? "calm",
                  handProp: "none" as const,
                  xPercent: 48,
                  yPercent: 70,
                  scale: 1,
                  flipX: false,
                },
              ];

        return {
          ...sc,
          animation: {
            ...anim,
            atmosphere: patch.atmosphere ?? anim.atmosphere,
            characterPose: patch.pose ?? anim.characterPose,
            emotion: patch.emotion ?? anim.emotion,
            cameraMove: patch.cameraMove ?? anim.cameraMove,
            weather: patch.weather ?? anim.weather,
            actors,
          },
        };
      }),
    );
  };

  const previewProps: RemotionVideoProps | null = useMemo(() => {
    if (!previewSceneId || draftScenes.length === 0) return null;
    const fps = baseProps?.fps ?? 30;
    const chosen =
      previewSceneId === "all"
        ? draftScenes
        : draftScenes.filter((s) => s.id === previewSceneId);
    if (chosen.length === 0) return null;

    let cursor = 0;
    const mapped = chosen.map((sc, idx) => {
      const durFrames = Math.max(30, Math.round((sc.endSec - sc.startSec) * fps));
      const startFrame = cursor;
      const endFrame = cursor + durFrames;
      cursor = endFrame;
      return {
        id: sc.id,
        startFrame,
        endFrame,
        assetType: "gradient" as const,
        assetUrl: `gradient://${idx}`,
        fallbackColors: ["#0f172a", "#312e81"] as [string, string],
        transition: sc.transition,
        pixelEffect: false,
        animation: sc.animation,
      };
    });

    const baseOffsetMs = previewSceneId === "all" ? 0 : chosen[0]!.startSec * 1000;
    const words = (baseProps?.words ?? [])
      .filter((w) => previewSceneId === "all" || (w.startMs >= baseOffsetMs && w.endMs <= chosen[0]!.endSec * 1000 + 300))
      .map((w) => ({
        word: w.word,
        startMs: Math.max(0, w.startMs - baseOffsetMs),
        endMs: Math.max(60, w.endMs - baseOffsetMs),
      }));

    return {
      templateId: (baseProps?.templateId ?? templateId) as RemotionVideoProps["templateId"],
      animationLevel: baseProps?.animationLevel ?? "animated_v2",
      title: projectTitle,
      width: baseProps?.width ?? 1080,
      height: baseProps?.height ?? 1920,
      fps,
      durationInFrames: Math.max(30, cursor),
      musicVolume: baseProps?.musicVolume ?? 0.14,
      sfxVolume: baseProps?.sfxVolume ?? 0.28,
      pixelIntensity: 0,
      crtEffect: false,
      subtitleStyle: baseProps?.subtitleStyle ?? {
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 64,
        highlightColor: "#FACC15",
        textColor: "#FFFFFF",
        strokeColor: "#000000",
        backgroundColor: "rgba(0,0,0,0.45)",
        position: "bottom",
        wordsPerLine: 3,
        uppercase: true,
      },
      words,
      scenes: mapped,
    };
  }, [previewSceneId, draftScenes, baseProps, templateId, projectTitle]);

  async function handleSaveEdits() {
    if (!scenesPlan) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/stages/scenes`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userEdits: {
            ...scenesPlan,
            scenes: draftScenes,
          },
        }),
      });
      if (!res.ok) throw new Error("No se pudieron guardar los ajustes del storyboard");
      setDirty(false);
      onNotify({ type: "ok", text: "Storyboard guardado. Haz clic en Re-renderizar MP4 para aplicar." });
      await onRefresh();
    } catch (err) {
      onNotify({ type: "err", text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  async function handleRegenerateSingleScene(sceneId: string) {
    setSaving(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/stages/scenes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sceneId,
          feedbackPrompt: sceneFeedback[sceneId]?.trim() || undefined,
        }),
      });
      if (!res.ok) throw new Error("No se pudo regenerar la escena");
      setSceneFeedback((prev) => ({ ...prev, [sceneId]: "" }));
      onNotify({ type: "ok", text: `Regenerando escena ${sceneId} con IA...` });
      await onRefresh();
    } catch (err) {
      onNotify({ type: "err", text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  async function handleRenderNow() {
    if (dirty) await handleSaveEdits();
    setSaving(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/stages/render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("No se pudo iniciar el renderizado del MP4");
      onNotify({ type: "ok", text: "Renderizando el MP4 actualizado con los cambios del storyboard..." });
      await onRefresh();
    } catch (err) {
      onNotify({ type: "err", text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  if (!scenesPlan || draftScenes.length === 0) return null;

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-gray-900">
            <Sliders className="h-4 w-4 text-blue-600" />
            Storyboard y Dirección ({draftScenes.length} escenas)
          </h2>
          {renderQa?.motion && (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-gray-600">
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                QA movimiento: {renderQa.motion.meanFrameDiff} diff · {renderQa.motion.nearFrozenPct}% estáticos
              </span>
              {renderQa.resolution && <span>· {renderQa.resolution}</span>}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPreviewSceneId((cur) => (cur === "all" ? null : "all"))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-50"
          >
            <Eye className="h-3.5 w-3.5" />
            {previewSceneId === "all" ? "Cerrar preview" : "Previsualizar todo"}
          </button>

          {dirty && (
            <button
              type="button"
              disabled={busy || saving}
              onClick={() => void handleSaveEdits()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-600 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              Guardar cambios
            </button>
          )}

          <button
            type="button"
            disabled={busy || saving}
            onClick={() => void handleRenderNow()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
            Re-renderizar MP4
          </button>
        </div>
      </div>

      {previewProps && (
        <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50/70 p-4">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold text-gray-700">
            <span>
              Vista previa en vivo ({previewSceneId === "all" ? "Video completo" : `Escena ${previewSceneId}`})
            </span>
            <button
              type="button"
              onClick={() => setPreviewSceneId(null)}
              className="text-gray-500 hover:text-gray-900"
            >
              Cerrar
            </button>
          </div>
          <RemotionPreview props={previewProps} />
        </div>
      )}

      <div className="mt-4 space-y-3">
        {draftScenes.map((sc, idx) => {
          const anim = sc.animation;
          const pose = anim?.actors?.[0]?.pose ?? anim?.characterPose ?? "explaining";
          const emotion = anim?.actors?.[0]?.emotion ?? anim?.emotion ?? "calm";
          const biome = anim?.atmosphere ?? "nature_horizon";
          const cameraMove = anim?.cameraMove ?? "parallax_float";
          const weather = anim?.weather ?? "clear";

          return (
            <div
              key={sc.id}
              className="rounded-xl border border-gray-200 bg-gray-50/50 p-3.5 transition hover:border-gray-300"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-gray-900">
                    <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] text-white">
                      #{idx + 1}
                    </span>
                    <span className="font-mono text-gray-500">
                      {sc.startSec.toFixed(1)}s–{sc.endSec.toFixed(1)}s
                    </span>
                    {anim?.motionGraphic?.kind && anim.motionGraphic.kind !== "none" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                        <Sparkles className="h-3 w-3" />
                        Gráfico: {anim.motionGraphic.kind}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-gray-700">{sc.imagePrompt}</p>
                </div>

                <button
                  type="button"
                  onClick={() => setPreviewSceneId((cur) => (cur === sc.id ? null : sc.id))}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-100"
                >
                  <Eye className="h-3 w-3" />
                  Previsualizar
                </button>
              </div>

              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                <label className="text-[11px] font-medium text-gray-600">
                  Escenario
                  <select
                    value={biome}
                    onChange={(e) => updateScene(sc.id, { atmosphere: e.target.value as StoryAtmosphere })}
                    className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs text-gray-900"
                  >
                    {BIOMES.map((b) => (
                      <option key={b.value} value={b.value}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-[11px] font-medium text-gray-600">
                  Movimiento / Pose
                  <select
                    value={pose}
                    onChange={(e) => updateScene(sc.id, { pose: e.target.value as CharacterPose })}
                    className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs text-gray-900"
                  >
                    {POSES.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-[11px] font-medium text-gray-600">
                  Expresión
                  <select
                    value={emotion}
                    onChange={(e) => updateScene(sc.id, { emotion: e.target.value as CharacterEmotion })}
                    className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs text-gray-900"
                  >
                    {EMOTIONS.map((em) => (
                      <option key={em.value} value={em.value}>
                        {em.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-[11px] font-medium text-gray-600">
                  Cámara
                  <select
                    value={cameraMove}
                    onChange={(e) => updateScene(sc.id, { cameraMove: e.target.value as CameraMove })}
                    className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs text-gray-900"
                  >
                    {CAMERAS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-[11px] font-medium text-gray-600">
                  Clima
                  <select
                    value={weather}
                    onChange={(e) => updateScene(sc.id, { weather: e.target.value as WeatherEffect })}
                    className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs text-gray-900"
                  >
                    {WEATHERS.map((w) => (
                      <option key={w.value} value={w.value}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={sceneFeedback[sc.id] || ""}
                  onChange={(e) =>
                    setSceneFeedback((prev) => ({ ...prev, [sc.id]: e.target.value }))
                  }
                  placeholder="Indicación opcional para esta escena (ej. haz que Alex corra con tormenta)"
                  className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900 placeholder-gray-400"
                />
                <button
                  type="button"
                  disabled={busy || saving}
                  onClick={() => void handleRegenerateSingleScene(sc.id)}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-100 disabled:opacity-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  Regenerar escena
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
