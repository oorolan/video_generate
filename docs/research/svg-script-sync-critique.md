# Crítica Técnica y de Dirección de Movimiento: Generación de SVGs y Visuales desde el Guion

> **Alcance y evidencia:** Auditoría directa del flujo real que se ejecuta hoy en `main` tras cruzar [`orchestrator.ts`](file:///c:/video-generate/apps/worker/src/orchestrator.ts), [`specializedAgents.ts`](file:///c:/video-generate/apps/worker/src/agents/specializedAgents.ts), [`antiSlideshowGate.ts`](file:///c:/video-generate/apps/worker/src/agents/antiSlideshowGate.ts), [`svg.ts`](file:///c:/video-generate/packages/shared/src/svg.ts), [`ShortVideoComposition.tsx`](file:///c:/video-generate/packages/remotion/src/compositions/ShortVideoComposition.tsx), [`AnimatedStoryV2.tsx`](file:///c:/video-generate/packages/remotion/src/engine/AnimatedStoryV2.tsx), [`MultiLayerSvgStage.tsx`](file:///c:/video-generate/packages/remotion/src/engine/MultiLayerSvgStage.tsx), [`MotionGraphicsOverlay.tsx`](file:///c:/video-generate/packages/remotion/src/engine/MotionGraphicsOverlay.tsx) y [`AnimatedCaptionsV2.tsx`](file:///c:/video-generate/packages/remotion/src/engine/AnimatedCaptionsV2.tsx).

---

## 1. La Verdad de Cómo Funciona Hoy (End-to-End)

1. **Agente 2 (`scriptwriterAgent`)** produce 5 beats generales (`hook`, `context`, `body`, `twist`, `cta`) y `fullNarration` (`specializedAgents.ts:244-252`).
2. **Agente 3 (`scenePlannerAgent`)** divide el guion en 8–14 escenas con tiempos **estimados a ojo** (`startSec..endSec`), una `visualBible` global y metadatos (`shotType`, `cameraMove`, `weather`, `svgMotion`, `motionGraphic`, `calloutBadge`, `sceneProp`).
3. **Ilustrador SVG Secuencial (`enrichScenesWithMultiLayerSvgArt`)** llama escena por escena a Gemini (`model: "gemini-3-flash-preview"` hardcoded en `specializedAgents.ts:592`) pidiéndole generar 4 strings `<svg>` crudos: `sceneBackgroundSvg`, `midgroundSvg`, `svgMarkup` y `foregroundSvg`. Si `svgMarkup` tiene `< 8` primitivas, vuelve a llamarlo (`line 657-662`).
4. **Agente 4 (`assetDirectorAgent`)** en `animated_story` no descarga stock ni imágenes raster (`specializedAgents.ts:746-759`); marca cada escena como `gradient://i` para que mande el motor SVG.
5. **Voz (`runVoiceStage`)** se ejecuta **después** de planificar escenas (`orchestrator.ts:895` vs `950`), generando el MP3 y `words: WordTiming[]`.
6. **`buildRemotionProps`** (`orchestrator.ts:94-121`) ajusta todas las escenas al audio real multiplicando por un único factor global `scaleFactor = durationSec / plannedTotalSec`.
7. **`ShortVideoComposition.tsx:23`** renderiza **`AnimatedStoryV2`** (`AnimatedStoryV2.tsx:76-296`), que usa `MultiLayerSvgStage` + `WeatherAndFx` + `MotionGraphicsOverlay` + `AnimatedCaptionsV2`.

---

## 2. Evaluación Honesta de Experto: Aciertos Reales

1. **Separación en 4 capas con parallax real (`MultiLayerSvgStage.tsx:130-173`):** mover cielo (0.22x), entorno medio (0.55x), sujeto (1.0x) y primer plano (1.28x) da profundidad real y evita el efecto "presentación estática".
2. **Biblia visual (`visualBible`):** fijar paleta y descripción de personajes recurrentes desde la raíz mejora muchísimo la coherencia frente a generar prompts sueltos.
3. **Sanitización con aislamiento de IDs (`svg.ts:51-71`):** prefijar `id` y `url(#...)` con `idPrefix` evita que dos escenas con gradientes `id="sky"` colisionen en el DOM durante transiciones.
4. **Motor determinista de clima, cámara y SFX procedimentales (`WeatherAndFx.tsx`, `sfxSynthesizer.ts`, `MotionGraphicsOverlay.tsx`):** lluvia, hojas, chispas, pisadas y gráficas vectoriales reales en Remotion funcionan frame a frame con precisión de 30fps.

---

## 3. Fallas Críticas Actuales (Lo que Hoy Limita el Salto Profesional)

### Crítica 1 — "Según la palabra que se diga" NO está sincronizado con el habla real
- **Planificación ciega al audio (`orchestrator.ts:895` antes de `950`):** las escenas se cortan antes de generar la voz TTS, y luego `buildRemotionProps` estira o encoge todas proporcionalmente (`scaleFactor = durationSec / plannedTotalSec`, `orchestrator.ts:98`). Si una frase se narra rápido y la siguiente lleva nombres propios o pausas largas, **los cambios de escena se desfasan entre 1s y 4s** del contenido hablado.
- **`words` se ignora dentro de las escenas (`AnimatedStoryV2.tsx:82`):** aparece literalmente `void words;` dentro de `StorySceneV2`. Los timestamps por palabra (`WordTiming[]`) **solo** alimentan los subtítulos (`AnimatedCaptionsV2.tsx`), pero **nunca** disparan un gráfico, ni un zoom `punch_in`, ni una cifra animada, ni un cambio de expresión en el milisegundo exacto en que se pronuncia una palabra clave.
- **Mismo texto para varias escenas (`specializedAgents.ts:541-550`):** `splitLayerPromptText` busca `beat = script.beats.find(b => b.id === scene.beatId)`. Como el guion solo tiene **5 beats** para **10–14 escenas**, 2 o 3 escenas consecutivas reciben exactamente el mismo párrafo (`beat.text`) como `spokenScriptSlice`, en lugar de su frase exacta.

### Crítica 2 — Desajuste de Timeline por `TransitionSeries` (Efecto Desincronización Acumulada)
- En `AnimatedStoryV2.tsx:326-374`, `TransitionSeries` solapa cada corte por `TRANSITION_FRAMES = 8` (`seqDuration = baseDuration + 8`, menos 8 frames de solape real = cada transición acorta la duración neta del visual en `8` frames).
- Mientras tanto:
  - Los `Audio` SFX (`Sequence from={scene.startFrame}`, `line 370`),
  - La pista de voz (`props.audioUrl`, `line 397`), y
  - Los subtítulos (`AnimatedCaptionsV2`, `line 400`)
  usan el timeline lineal **sin solape**. En un video de 13 escenas (`12 * 8 = 96 frames` = **3.2 segundos**), a partir de mitad del video las escenas cambian **antes** de que ocurra el golpe `whoosh` y antes de que termine la frase narrada.

### Crítica 3 — Rigidez de SVG crudo generado por LLM vs Animación Vectorial Real
- **Recortes rígidos ("efecto cartón flotante"):** `MultiLayerSvgStage.tsx` inserta el `svgMarkup` completo con `dangerouslySetInnerHTML` (`line 159`) y solo anima el bloque entero con `subDx`, `subDy`, `subScale` (`hero_entrance`, `float`, `walk_bob`, `pulse`, `shake`). Un personaje dibujado como un único `<svg>` por el LLM **no puede** mover brazos al señalar, parpadear, sincronizar labios al hablar ni mover piernas al caminar.
- **Calidad impredecible en anatomía compleja + costo de latencia/cuota:** generar personajes anatómicos en 14–28 `<path>` calculando coordenadas XY a mano desde un LLM suele producir rostros o extremidades deformes o desalineadas; además [`specializedAgents.ts:592`](file:///c:/video-generate/apps/worker/src/agents/specializedAgents.ts#L592) **hardcodea** `model: "gemini-3-flash-preview"` ignorando el modelo del usuario y disparando 8–28 llamadas secuenciales por video (alta latencia + vulnerabilidad directa a errores `503` y límites de cuota).

### Crítica 4 — Cables desconectados entre Agente 3 y Motores V2
- **Estilos perdidos en el camino:** `scenePlannerAgent` elige `dominantStyle` / `visualStyle` (`flat_vector`, `isometric`, `line_art`, `whiteboard`), **pero `enrichScenesWithMultiLayerSvgArt` (`specializedAgents.ts:581-597`) nunca recibe `visualStyle` ni `dominantStyle` en su `brief`**, hardcodeando `"estilo Kurzgesagt, Vox y novela gráfica cel-shaded"` (`line 593`). Y en `AnimatedStoryV2.tsx:211-227`, si existen capas SVG (`hasSvgLayers`), `SvgMotionStyleBackdrop` queda completamente oculto salvo en `infographics`.
- **Campos huérfanos en runtime:** `scenePlannerAgent` no instruye generar `actionBeats` aunque `StorySceneV2` (`lines 105-109`) los soporta para cambios intra-escena; y aunque el schema incluye `AlexRigV2`, `BiomeStage` y `StoryStageScenarios` (cientos de líneas), `scenePlannerAgent` fuerza `actors: []` y `character: "none"` (`lines 319-321`).
- **Colisión visual superior:** `AnimatedCaptionsV2` cuando está arriba (`top: 11%`), `calloutBadge` (`top: 19%`), `MotionGraphicsOverlay` (`cy: 25%`) y `svgMarkup` (`24%-86%`) compiten por la misma franja superior; y `quote_scroll` corta textos a `48` caracteres sin salto de línea (`MotionGraphicsOverlay.tsx:189`).

---

## 4. Qué Mejoraría por Orden de Impacto Real

1. **P0 — Invertir el orden de Voz antes de Escenas (`Voice -> Scenes` en `orchestrator.ts`) + Anclar a `WordTiming[]`:**
   - Generar primero el audio TTS y las marcas reales de palabras (`WordTiming[]`), **agrupar las frases reales con sus `startSec..endSec` exactos**, y pasarle al Agente 3 los intervalos medidos reales de cada oración (`triggerWord` / `triggerMs`).
   - Resultado: **0 desfase** entre voz, corte de escena y aparición de gráficas o callouts, aunque TTS acelere o haga pausas largas.
2. **P0 — Corregir el desfase de `TransitionSeries` en `AnimatedStoryV2`:**
   - Compensar los `TRANSITION_FRAMES` en `seqDuration` o usar overlay transitions / `frame` global sincronizado para que escena, SFX y subtítulos coincidan hasta el último frame.
3. **P0 — Disparadores por palabra clave dentro de la escena (`Word-Triggered Cues`):**
   - Dejar de hacer `void words;` en `StorySceneV2`: que cada escena pueda declarar un `triggerPhrase` / `triggerWord` dentro de `motionGraphic`, `calloutBadge` y `actionBeats` (ej. cuando la voz dice `"70%"`, `"3 errores"` o `"en 1995"`, el gráfico y el golpe `ding` entran exactamente en ese frame).
4. **P1 — Unir estilos (`isometric`, `whiteboard`, `line_art`, `flat_vector`) con el Ilustrador + quitar hardcode `gemini-3-flash-preview`:**
   - Pasar `visualStyle` real al ilustrador SVG (y exigir batch de 2–3 escenas por llamada o usar el modelo configurado del usuario con el pool de respaldo estable) para bajar latencia y fallos `503`.
   - Dar a cada escena su frase exacta (`spokenSentence`) en vez de repetir el mismo `beat.text` en 3 escenas seguidas.
5. **P1 — Capas SVG con sub-elementos animables por ID (`#wing`, `#arm`, `#glow`, `#prop`) + tipografía sin cortes:**
   - En lugar de animar todo el SVG como un bloque plano o dibujar caras humanas complejas a ciegas con coordenadas LLM, reservar SVG LLM para **escenarios, objetos clave y composición por capas con IDs animables** (`data-anim="bob|pulse|rotate|draw"`) y usar `foreignObject` o multilínea real en `quote_scroll` y zonas seguras exclusivas (subtítulos vs gráficos vs sujeto).
