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
  RemotionVideoProps,
  ScenePlanItem,
  ScenesStageOutput,
  SvgSubjectMotion,
  VisualFx,
  WeatherEffect,
} from "@video-gen/shared";

const SVG_MOTIONS: { value: SvgSubjectMotion; label: string }[] = [
  { value: "hero_entrance", label: "Entrada y respiro" },
  { value: "float", label: "Flotación suave" },
  { value: "walk_bob", label: "Caminata / avance" },
  { value: "pulse", label: "Pulso de energía" },
  { value: "shake", label: "Temblor / impacto" },
  { value: "none", label: "Fijo (solo cámara)" },
];

const VISUAL_FX_OPTIONS: { value: VisualFx; label: string }[] = [
  { value: "none", label: "Sin efecto extra" },
  { value: "light_burst", label: "Destello de luz" },
  { value: "speed_lines", label: "Líneas de velocidad" },
  { value: "floating_embers", label: "Brasas flotantes" },
  { value: "shockwave_ring", label: "Onda expansiva" },
  { value: "lightning", label: "Relámpago" },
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
  onPreviewChange?: (preview: { label: string; props: RemotionVideoProps } | null) => void;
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
  onPreviewChange,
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
      imagePrompt: string;
      svgMotion: SvgSubjectMotion;
      visualFx: VisualFx;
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
          character: "none" as const,
          characterPose: "explaining" as const,
          actors: [],
          visualStyle: "flat_vector" as const,
          celestialBody: "none" as const,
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

        return {
          ...sc,
          imagePrompt: patch.imagePrompt ?? sc.imagePrompt,
          animation: {
            ...anim,
            character: "none" as const,
            actors: [],
            svgMotion: patch.svgMotion ?? anim.svgMotion,
            visualFx: patch.visualFx ?? anim.visualFx,
            cameraMove: patch.cameraMove ?? anim.cameraMove,
            weather: patch.weather ?? anim.weather,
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
      const baseScene = baseProps?.scenes?.find((b) => b.id === sc.id);
      return {
        ...(baseScene ?? {}),
        id: sc.id,
        startFrame,
        endFrame,
        assetType: baseScene?.assetType ?? ("gradient" as const),
        assetUrl: baseScene?.assetUrl ?? `gradient://${idx}`,
        fallbackColors: baseScene?.fallbackColors ?? (["#0f172a", "#312e81"] as [string, string]),
        transition: sc.transition,
        pixelEffect: false,
        spokenText: baseScene?.spokenText ?? sc.spokenText,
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

    const filteredPlan = baseProps?.hyperframesPlan?.filter((hp) =>
      chosen.some((c) => c.id === hp.sceneId),
    );

    return {
      templateId: "hyperframes_motion",
      hyperframesTheme: "stickman_mentality",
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
      stickmanCast: baseProps?.stickmanCast,
      hyperframesPlan: filteredPlan?.length ? filteredPlan : undefined,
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

  useEffect(() => {
    if (!onPreviewChange) return;
    if (!previewProps || !previewSceneId) {
      onPreviewChange(null);
      return;
    }
    onPreviewChange({
      label: previewSceneId === "all" ? "Video completo" : `Escena ${previewSceneId}`,
      props: previewProps,
    });
  }, [previewProps, previewSceneId, onPreviewChange]);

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

      {scenesPlan.visualBible && (
        <div className="mt-3 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3 text-xs text-indigo-950">
          <div className="font-semibold">Biblia visual del guion: {scenesPlan.visualBible.artStyle}</div>
          {scenesPlan.visualBible.characters.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {scenesPlan.visualBible.characters.map((ch) => (
                <span
                  key={ch.name}
                  className="rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-indigo-900"
                  title={ch.appearance}
                >
                  {ch.name}: {ch.appearance}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="mt-4 space-y-3">
        {draftScenes.map((sc, idx) => {
          const anim = sc.animation;
          const svgMotion = anim?.svgMotion ?? "hero_entrance";
          const visualFx = anim?.visualFx ?? "none";
          const cameraMove = anim?.cameraMove ?? "parallax_float";
          const weather = anim?.weather ?? "clear";
          const layerCount = [
            anim?.sceneBackgroundSvg,
            anim?.midgroundSvg,
            anim?.svgMarkup,
            anim?.foregroundSvg,
          ].filter(Boolean).length;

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
                    {layerCount > 0 && (
                      <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-900">
                        {layerCount} capas SVG
                      </span>
                    )}
                    {anim?.motionGraphic?.kind && anim.motionGraphic.kind !== "none" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                        <Sparkles className="h-3 w-3" />
                        Gráfico: {anim.motionGraphic.kind}
                      </span>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    value={sc.imagePrompt}
                    onChange={(e) => updateScene(sc.id, { imagePrompt: e.target.value })}
                    className="mt-1.5 w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs leading-relaxed text-gray-800 focus:border-blue-600"
                  />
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

              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <label className="text-[11px] font-medium text-gray-600">
                  Animación SVG
                  <select
                    value={svgMotion}
                    onChange={(e) => updateScene(sc.id, { svgMotion: e.target.value as SvgSubjectMotion })}
                    className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs text-gray-900"
                  >
                    {SVG_MOTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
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
                  Clima / Partículas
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

                <label className="text-[11px] font-medium text-gray-600">
                  Efecto visual
                  <select
                    value={visualFx}
                    onChange={(e) => updateScene(sc.id, { visualFx: e.target.value as VisualFx })}
                    className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs text-gray-900"
                  >
                    {VISUAL_FX_OPTIONS.map((fx) => (
                      <option key={fx.value} value={fx.value}>
                        {fx.label}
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
                  placeholder="Indicación opcional para regenerar esta escena (ej. muestra dos marineros en una barca con tormenta)"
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
