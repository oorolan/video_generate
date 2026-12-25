# Diseño Unificado: Sistema Stickman v2 con Escenarios SVG Adaptativos (Sin Remotion)

**Fecha:** 2026-12-24  
**Estado:** Aprobado por el usuario (2026-12-24)  
**Enfoque elegido:** Enfoque A — Cast Modular Stickman v2 + Escenografía SVG Adaptativa por IA sobre HyperFrames GSAP + FFmpeg (Cero Remotion)

---

## 1. Intención y Diagnóstico de Origen

### Problema observado en producción
Al inspeccionar fotograma por fotograma un video generado real (`1798165285519-final.mp4`, 54.5 s, 1080×1920, guion narrativo bíblico sobre el trono, Adán, la caída y el rescate), se confirmaron tres fallos estructurales:

1. **Bocetos genéricos repetidos sin relación con el guion:**
   - En `apps/worker/src/hyperframes/director.ts`, `pickDeterministicBlock` y `sanitizeStickmanPlanConsistency` encajan cualquier historia dentro de 9 plantillas cerradas de productividad (`cliff_climb`, `iceberg_roots` con bambú y regadera, `versus_split` con hoyos de tierra, `domino_chain`, etc.), cortando palabras sueltas del texto con `extractStickmanShortKeywords` para rellenar carteles (`CIMA / VACÍO / TRONO / IMAGINA`, `ALGUIEN / SANGRE / MISMA / PODÍA`) y anteponiendo rótulos tipo `ESCENA 6`.
   - En `apps/worker/src/agents/specializedAgents.ts`, `assetDirectorAgent` excluye explícitamente a Stickman de generar arte SVG escenográfico (`const shouldResolveVisualMedia = !isStickman && ...`), dejando cada escena sin escenografía propia del guion.
2. **Anatomía del Stickman con líneas negras internas y rostro pobre:**
   - En `packages/shared/src/stickmanRig.ts`, `renderShadedLimbSegment` dibuja cada segmento (`arm_*`, `forearm_*`, `leg_*`, `shin_*`, torso) como una cápsula individual con `stroke="#0b0b0f"`. Al superponerse en hombros, codos, cadera y rodillas, el contorno negro cruza el interior de las articulaciones como un maniquí tubular seccionado.
   - `renderFaceRigSvg` solo renderiza dos puntos/elipses y dos rayas de ceja (sin nariz, boca expresiva ni vestuario o diferenciación visual entre personajes).
3. **Cuadros casi negros en transiciones y exceso de motores/estilos redundantes:**
   - En `packages/shared/src/hyperframesCompiler.ts`, al entrar una escena el contenedor `[data-hf-hero]` inicia en `opacity: 0` mientras `.hf-scene` ya pinta su fondo oscuro encima de la escena previa, generando fotogramas apagados en el arranque de escena.
   - Coexisten `Remotion`, 4 `TemplateId`, 10 `VisualPresetId` y 6 `HyperframesThemeId` en UI, API, worker y empaquetado Desktop cuando producción solo requiere el estilo **Stickman**.

---

## 2. Objetivos, No-Objetivos y Anti-Objetivos

### Objetivos
- **Estilo único de producción automática ("Stickman Studio"):** Eliminar selectores de motor y estilos múltiples en Preferencias y Studio. Conservar aparte únicamente la pestaña manual de clips propios (`Video personalizado`).
- **Eliminación completa de Remotion:** Retirar `packages/remotion`, `@remotion/*` (`@remotion/bundler`, `@remotion/renderer`, `@remotion/player`) y `stage/remotion-bundle` en web, worker y escritorio, migrando el compositor de clips subidos (`customMediaPipeline.ts`) al pipeline directo de HyperFrames/FFmpeg.
- **Stickman v2 original con contorno exterior continuo:** Renderizar personajes en dos pasadas SVG sincronizadas (capa base de contorno grueso + capa superior de relleno continuo sin trazos internos en articulaciones), con rostro expresivo completo (ojos con pupila y parpadeo, cejas, nariz sutil y boca animada) y accesorios/vestuario por rol.
- **Escenarios SVG adaptativos + reparto coherente:** Extraer del guion un elenco fijo de personajes (1 a 4+ roles distintos con apariencia consistente) y generar por escena un escenario/objetos SVG únicos acordes al texto exacto y una paleta climática adaptativa.
- **Limpieza tipográfica y cero fotogramas oscuros:** Eliminar prefijos `ESCENA X` y cajas con palabras sueltas; mostrar rótulos breves solo ante comparaciones explícitas o métricas reales, mantener subtítulos sincronizados en zona inferior limpia y garantizar opacidad plena en transiciones.

### No-Objetivos
- Mantener generación de temas antiguos (`editorial_glass`, `paper_halftone`, `blueprint_tech`, `documentary_board`, `cosmos_vector`, `gameplay_pixelated`, `narrative_scenes`).
- Reescribir proveedores TTS (`edge_tts`, `openai`, `elevenlabs`), alineación `whisper.cpp`, ni flujo OAuth de YouTube.
- Modificar columnas SQL existentes en Supabase con migraciones destructivas; la compatibilidad con filas viejas se resuelve mediante normalización en esquemas Zod/código.

### Anti-Objetivos (criterios de rechazo)
- Mostrar bambú, acantilados de gimnasio o cajas de palabras arbitrarias cuando el guion narra una historia distinta.
- Dibujar bordes negros atravesando hombros, codos, cadera o rodillas dentro de la silueta del personaje.
- Emitir fotogramas con escena oscura o atenuada (`opacity < 0.85`) al iniciar un bloque.

---

## 3. Enfoques Evaluados

| Enfoque | Descripción | Contras / Tradeoffs | Decisión |
| :--- | :--- | :--- | :--- |
| **A: Cast Modular Stickman v2 + Escenografía SVG Adaptativa por IA (HyperFrames + FFmpeg)** | Personajes Stickman articulados modulares con cinemática inversa (contorno exterior continuo, rostro completo y accesorios por rol) actuando encima de escenarios/objetos SVG generados por IA específicamente para cada frase. | Requiere una etapa estructurada de diseño de elenco + SVGs de escenario por bloques (con respaldo narrativo seguro sin clichés si no hay Gemini). | **Elegido** |
| **B: Escena y personajes generados juntos en un único SVG libre por IA** | Pedir a Gemini dibujar personajes y fondo juntos en cada escena sin rig modular ni IK compartido. | Los personajes cambian de anatomía y grosor entre escenas; las articulaciones se deforman y la sincronía con la voz pierde fluidez. | Descartado |

---

## 4. Diseño Detallado por Componente

### 4.1 Consolidación de Motor, Esquemas y UI (`@video-gen/shared`, `@video-gen/web`, `@video-gen/desktop`)

1. **Normalización de esquemas (`packages/shared/src/schemas.ts`):**
   - Las columnas Supabase `projects.template_id` y `user_preferences.default_template` son `text` sin constraint `ENUM`.
   - En código, todo proyecto automático converge a `templateId = "hyperframes_motion"` y tema único `"stickman_mentality"` (nombre público en UI: **Stickman Studio**).
   - `TemplateIdSchema` y `HyperframesThemeIdSchema` usarán `z.preprocess(...)` (o funciones `normalizeTemplateId` / `normalizeHyperframesTheme`) para aceptar filas heredadas (`"animated_story"`, `"narrative_scenes"`, `"gameplay_pixelated"`, `"editorial_glass"`, etc.) sin fallar al leer base de datos antigua y mapearlas transparentemente al motor unificado (`hyperframes_motion` + Stickman).
   - En `StudioPreferencesSchema` y `ProjectConfigSchema`, se deprecian/ignoran en UI `visualPreset`, `pixelIntensity`, `crtEffect` y selectores de temas múltiples, manteniendo valores seguros por defecto en backend por compatibilidad de lectura JSONB.

2. **Eliminación de Remotion (`packages/remotion` y dependencias `@remotion/*`):**
   - Eliminar el paquete `packages/remotion` del workspace (`package.json` raíz, `apps/web/package.json`, `apps/worker/package.json`, `apps/desktop/scripts/prepare-stage.mjs`).
   - En `apps/worker/src/media/renderer.ts`: conservar exclusivamente `detectNvencSupport`, `postProcessRenderedVideo` (mezcla de audio/música/SFX, burn de subtítulos, thumbnail y `lut3d`) y helpers FFmpeg; eliminar `getRemotionBundle`, `renderAndPostProcessVideo` y todo import `@remotion/*` o `@video-gen/remotion`.
   - En `apps/worker/src/orchestrator.ts` y `apps/worker/src/customMediaPipeline.ts`:
     - **Generación automática (Stickman Studio):** todo render pasa por `renderHyperframesVideo` (`apps/worker/src/media/hyperframesRenderer.ts`) + `postProcessRenderedVideo`.
     - **Pestaña manual `"Video personalizado"` (`productionMode === "custom_media"`):** usa un **compositor FFmpeg directo (`renderCustomMediaWithFfmpeg`)** en lugar de Remotion o Chromium (`hyperframes render`), optimizado para videos de hasta 30 minutos (`1,800 s`). Conserva: recorte preciso de clips (`trimStartSec`/`trimEndSec`), transiciones/cortes (`jumpCutZoom` / `videoCameraEffect` mediante filtros `scale`/`crop`/`zoompan`), marca de agua (`brandLogo`), títulos de capítulo (`chapterTitle`), superposiciones de clips/imágenes de apoyo (`pipCard` de tipo `image`/`video` vía `overlay` de FFmpeg y tarjetas informativas simples con `drawtext`/cuadro limpio, sin depender de HTML/Chromium), mezcla de audio/música y subtítulos `.ass` + thumbnail.
   - En `apps/web/src/app/(app)/projects/[id]/page.tsx`: eliminar cualquier import dinámico o fallback a `@remotion/player`. Los proyectos automáticos Stickman previsualizan en `<HyperframesPreview />` y en `<video>` cuando `final_video_url` existe; los proyectos `custom_media` muestran resumen de escenas/clips y previsualizan en `<video>` una vez generado el MP4 final.
   - En `apps/desktop/scripts/prepare-stage.mjs` y `apps/desktop/main.cjs`:
     - Quitar paso `pre-empaquetando composición Remotion` (`remotion-bundle`) y copia de `packages/remotion`.
     - Mantener descarga/empaquetado de `chrome-headless-shell.exe` en `stage/chromium-browser/chrome-headless-shell` usando una utilidad dedicada de descarga Chromium (p. ej. `@puppeteer/browsers` o descarga directa de `chrome-for-testing` / HyperFrames cache sin `@remotion/renderer`), exponiendo `HYPERFRAMES_BROWSER_PATH` desde `main.cjs`.

3. **Limpieza de interfaz (`VideoPreferencesPanel.tsx` y `studio/page.tsx`):**
   - En [VideoPreferencesPanel.tsx](file:///c:/GitHub/video_generate/apps/web/src/components/VideoPreferencesPanel.tsx): eliminar la sección de elección entre "SVG Multi-Capa (Remotion)" vs "HyperFrames Motion (GSAP)", la grilla de 6 temas HyperFrames y controles pixel/CRT. Reemplazar por una tarjeta informativa limpia del estilo activo (**Stickman Studio — Animación Adaptativa por Guion**) junto a las configuraciones útiles: **Formato y resolución**, **Nicho/tono narrativo e instrucciones**, **Voz TTS, música y SFX**, **Ritmo de edición**, **Subtítulos** y **Publicación**.
   - En [studio/page.tsx](file:///c:/GitHub/video_generate/apps/web/src/app/(app)/studio/page.tsx): eliminar selector de tema/motor en creación rápida y mantener intactas las 2 pestañas de entrada: **Crear con IA (Stickman Studio)** y **Video personalizado (clips propios)**.

---

### 4.2 Rig Stickman v2 Original con Contorno Exterior Continuo (`packages/shared/src/stickmanRig.ts`)

1. **Trazado de doble pasada (Cero líneas internas en articulaciones):**
   - El sistema actual dibujaba cada extremidad con su propio `stroke="#0b0b0f"`, produciendo cortes ovalados negros en hombros, codos, cadera y rodillas.
   - El nuevo `renderStickmanActorV2Svg` separa el esqueleto articulado en **dos subgrupos gemelos sincronizados por el mismo ciclo GSAP de cinemática inversa (`data-joint` compartido mediante `querySelectorAll`)**:
     1. **`data-layer="outline"` (debajo):** Dibuja cabeza, torso y todos los segmentos (`leg_l`, `shin_l`, `leg_r`, `shin_r`, `arm_l`, `forearm_l`, `arm_r`, `forearm_r`, pies y manos) con relleno oscuro `#0b0b0f` y radio/grosor incrementado en `+5px` (`widthCore + 5`), con extremos redondeados (`rx`). Al unirse los círculos de los extremos, generan una **envoltura exterior continua sin costuras**.
     2. **`data-layer="fill"` (encima):** Dibuja exactamente las mismas coordenadas con `stroke="none"` y relleno degradado limpio (`#f8fafc → #cbd5e1` o tinte sutil del rol), más el sombreado interior cilíndrico. El resultado es un cuerpo limpio por dentro y perfectamente perfilado por fuera.

2. **Rostro expresivo completo (`renderFaceRigV2Svg`):**
   - Todo personaje incluye grupo `<g data-joint="face">` con:
     - **Ojos expresivos:** esclerótica blanca sutil o cuenca limpia + pupila oscura móvil (`eye_l`, `eye_r`, con vector `lookDir` opcional hacia otro personaje u objeto y parpadeo natural).
     - **Cejas articuladas (`brow_l`, `brow_r`):** inclinación y altura dinámicas según emoción (`neutral`, `focused`, `anxious`, `strain`, `triumph`, `sorrow`, `awe`, `angry`).
     - **Nariz estilizada mínima (`nose`):** trazo limpio direccional (`L`/curva pequeña coherente con `flipX`) que da lectura inmediata hacia dónde mira el personaje.
     - **Boca vectorizada animada (`mouth`):** cambia de forma por estado emocional y pulsa sutilmente cuando el personaje tiene rol parlante/protagonista.

3. **Vestuario, siluetas y accesorios modulares por rol (`StickmanOutfitAccessory`):**
   - Nuevo enum extensible en `schemas.ts`:
     `none | crown | fallen_crown | halo_aura | royal_robe | shadow_cloak | dark_horns_aura | suit_tie | hoodie | cap | headband | chains_shackles | sword_shield | scroll_book | staff | briefcase | glasses | apron`.
   - Cada accesorio tiene capa trasera/delantera adherida al `head`, `torso` o `hand` del rig para no romper el giro ni la rotación de las articulaciones.

4. **Librería ampliada de poses narrativas:**
   - Conserva y mejora `walking`, `sprinting`, `climbing`, `thinking`, `celebrating`, `exhausted`, `sitting_anxious`, `standing_focus`, `watching`, `balancing`, `typing`, `lifting`, `digging`.
   - Agrega poses dramáticas para historias y relatos: `enthroned` (sentado majestuoso), `kneeling` (rodilla en tierra / súplica), `reaching_up` (brazos alzados al cielo), `pointing` (señalando escena/adversario), `chained_hunched` (encorvado con peso/cadenas), `shielding` (protegiendo a otro actor), `conversing` (gesto de diálogo), `falling` (caída dramática).

---

### 4.3 Elenco Persistente + Escenografía SVG Adaptativa por Guion

Para evitar que dos guiones distintos compartan el mismo dibujo reciclado, el pipeline conecta **Guion → Elenco Fijo → Arte SVG de Escena → Director Coreográfico Stickman**:

1. **Biblia de Elenco Stickman (`StickmanCastMember[]` en `ScenesStageOutput.visualBible`):**
   - Al planear escenas (`scenePlannerAgent`), Gemini define hasta **5 personajes recurrentes** del guion:
     - `castId` (ej. `"adam"`, `"shadow"`, `"creator"`, `"humanity"`),
     - `name`,
     - `bodyColor` / `accentColor` (ej. blanco cálido para protagonista, gris ahumado oscuro `#3f3f46` para sombra/antagonista, dorado luminoso para creador),
     - `accessories` (ej. `["crown", "royal_robe"]` o `["shadow_cloak"]`),
     - `scale` (ej. `1.12` para figura de autoridad, `0.95` para multitud).
   - Esto garantiza que todos los personajes hablados en el guion aparezcan en pantalla de forma reconocible y mantengan su apariencia desde el segundo 0 hasta el final.

2. **Generación de Escenografía SVG Adaptativa por Escena y Formato (`specializedAgents.ts` + `director.ts`):**
   - Se reactiva la generación de SVG escenográfico en `assetDirectorAgent` **específicamente adaptada al sistema Stickman** (en lugar de omitirla cuando el tema es Stickman):
     - Helper compartido `resolveStickmanStageDimensions(aspectRatio)` define lienzos adaptativos por formato:
       - `9:16` (vertical): `viewBox="0 0 900 1100"` (suelo base `groundY ≈ 840`)
       - `1:1` (cuadrado): `viewBox="0 0 1000 1000"` (suelo base `groundY ≈ 770`)
       - `16:9` (panorámico): `viewBox="0 0 1600 900"` (suelo base `groundY ≈ 710`, aprovechando todo el ancho para diálogos, multitudes y escenografía horizontal)
     - Cada escena recibe su **escenario SVG** dividido en:
       - **`backdropSvg` (arquitectura/atmósfera de fondo):** cielo o cámara, horizonte/suelo alineado al `groundY` del formato, iluminación ambiental (sin cubrir todo el cuadro con rectángulos opacos gracias a `stripOpaqueFullCanvasBackdrops`),
       - **`stagePropSvg` (objetos protagonistas reales mencionados en `spokenText`):** por ejemplo, trono de oro sobre esfera terrestre, corona caída, cadenas ancladas, balanza judicial limpia, portal de luz descendente, oficina, laboratorio, tribunal, ciudad, etc.
     - Se prohíbe explícitamente en el prompt de generación que el SVG dibuje muñecos Stickman dentro del fondo (para no duplicar ni deformar personajes): la IA entrega solo el **escenario y objetos clave**, indicando además la composición de actuación en primer plano.

3. **Paletas Atmosféricas Adaptativas (`StickmanPaletteMood`):**
   - En vez de fondo negro idéntico en todo video, cada escena selecciona según su tono emocional:
     - `dark_conflict`: negro carbón `#07080d` → pizarra oscuro `#141824`, foco dramático acentuado (rojo/ámbar/cian).
     - `gold_glory`: azul noche profundo `#0b1224` → halo dorado cálido `#f59e0b / #fef3c7` desde arriba.
     - `cold_mystery`: azul abismal `#040b18` → teal/cian `#0e3a4c`, neblina sutil.
     - `warm_dawn`: pizarra cálido `#1a1625` → horizonte terracota/dorado suave `#b45309`.
     - `urban_neutral`: grafito `#111318` → acero limpio `#272c38`.

4. **Reparto Multi-Personaje en Escena (`AdaptiveStickmanActorPlacement[]`):**
   - En `HyperframesSceneSpec`, además de compatibilidad retro con `leftPose`/`rightPose`, cada escena define `actors: Array<...>` (de **1 a 4 actores**, más un contador opcional `crowdCount` + `crowdTint` para escenas de multitud) con:
     - `castId` (hereda color, accesorios y escala de la Biblia de Elenco),
     - coordenadas `(x, y)` acotadas dentro del `viewBox` del `aspectRatio` activo (alineadas al `groundY` o al objeto escenográfico, p. ej. sentado en el trono o frente a la multitud; en `16:9` distribuidas horizontalmente en `1600×900`),
     - `startPose`, `endPose`, `pivotPhrase` (sincronizado a palabra exacta), `startMood`, `endMood`, `flipX`, `actionIntensity`.

5. **Respaldo determinístico limpio (sin API Key o ante fallo parcial):**
   - Si falta `GEMINI_API_KEY` o falla un lote de IA, el fallback determinístico en `director.ts`:
     - Usa **escenarios narrativos neutrales y versátiles** (pedestal/horizonte con foco, duelo de siluetas, multitud vs individuo, ascenso, balanza limpia, puente/camino) sin términos hardcodeados de productividad (`SOBREPENSADOR`, `EJECUTOR`, `Mentality.`, bambú de `iceberg_roots`) ni rótulos `ESCENA X`.
     - **Nunca** parte palabras aleatorias de `spokenText` en 4 cajas rojas ni inserta textos decorativos sin sentido.

---

### 4.4 Jerarquía de Textos, Subtítulos y Corrección de Fotogramas Oscuros (`hyperframesCompiler.ts`)

1. **Rótulos conceptuales mínimos (Anti-ruido visual):**
   - Se eliminan todos los prefijos `ESCENA 1 / 2 / ...` y el listado automático de `bullets` recortados al azar.
   - El escenario Stickman muestra rótulos cortos únicamente cuando:
     - `spec.conceptTag` o comparación bilateral (`leftLabel` vs `rightLabel`) surge de un contraste semántico real en el guion (ej. `"REINO vs CAÍDA"`), o existe una cifra real en `metrics`. En escenas puramente narrativas no se pinta texto encima del dibujo.
2. **Zona reservada para subtítulos:**
   - El escenario SVG Stickman ajusta su `aspect-ratio` y padding protector por formato (`padding-bottom: ~18%` en `9:16`, `~14%` en `1:1` y `~12%` en `16:9`), mientras `#hf-captions` se ubica abajo (`bottom: 6.5%`, respetando la preferencia del usuario si pide `top`) con pill de contraste legible y palabra activa resaltada sin invadir el área de cabeza de los personajes.
3. **Corrección del bug de cuadros negros (`frame_010`):**
   - En `hyperframesCompiler.ts`, las escenas entrantes ya no aplican `master.fromTo(hero, { opacity: 0 }, { opacity: 1 })` sobre todo el `<svg>` después de tapar la escena previa.
   - La transición entre escenas usa **corte limpio directo o crossfade rápido (`0.16s`) únicamente de entrada suave con escala/traslación manteniendo `opacity: 1` en escena y escenario**, asegurando luminancia normal en todos los fotogramas de principio a fin.

---

### Decisiones de diseño asumidas por el autor (para verificación al leer)
- **Compatibilidad retroactiva en Supabase sin migración destructiva:** Como `projects.template_id` y `user_preferences.default_template` son `text` sin constraint, las filas antiguas se normalizan en runtime con Zod hacia el motor unificado en lugar de alterar históricos en base de datos.
- **Descarga de Chromium para HyperFrames sin `@remotion/renderer`:** `prepare-stage.mjs` usará `@puppeteer/browsers` (o resolución equivalente de Chrome Headless Shell) hacia `stage/chromium-browser/chrome-headless-shell` para no depender de `@remotion/renderer`.
- **Tarjetas informativas en `custom_media`:** `pipCard` de imágenes/videos propios en `"Video personalizado"` se superpone vía filtro `overlay` de FFmpeg; tarjetas de texto/estadística simples se dibujan con filtro nativo de FFmpeg para no invocar Chromium en videos de hasta 30 min.

---

## 5. Alcance del Trabajo y Criterios de Verificación

### Tamaño estimado
Proyecto completo multi-paquete (`@video-gen/shared`, `@video-gen/worker`, `@video-gen/web`, `@video-gen/desktop`).

### Plan de verificación tras implementar
1. **Pruebas unitarias y tipado por paquete:**
   - `npm run test --workspace=@video-gen/shared` (incluyendo pruebas del nuevo Stickman v2 sin trazos internos por segmento, compilación HTML sin opacidad inicial en cero, normalización de esquemas legados y `detectHyperframesBoxCollisions`).
   - `npm run test --workspace=@video-gen/worker` (director de elenco + generación adaptativa + pipeline sin Remotion).
   - `npm run typecheck --workspace=@video-gen/web` y build completo del monorepo sin `packages/remotion`.
   - `npm run test --workspace=@video-gen/desktop` y validación de `prepare-stage.mjs` sin `remotion-bundle`.
2. **Verificación visual de video real renderizado:**
   - Ejecutar `node apps/worker/scripts/verify-hyperframes.mjs` con un guion narrativo multi-personaje equivalente al video fallido (ej. historia con rey/trono/sombra/multitud), extraer fotogramas con `ffmpeg` cada 2 s e inspeccionar visualmente con `read_file`:
     - Cero líneas negras internas en articulaciones de Stickman.
     - Rostro completo legible (ojos, cejas, nariz, boca) y accesorios diferenciados por personaje.
     - Escenario coherente con el guion (sin bambú, sin `ESCENA X`, sin cajas de palabras cortadas).
     - Cero fotogramas negros/oscuros en transiciones.

