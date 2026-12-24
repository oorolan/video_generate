# Investigación de Viabilidad Técnica, Legal y de Producto: Agente "Viral Scout & Blueprint Cloner" (YouTube + TikTok)

**Fecha:** 2026-12-24  
**Contexto:** Evaluación de ingeniería y análisis de producto sobre implementar en **VideoForge AI** un agente capaz de rastrear cientos de videos en TikTok o YouTube, detectar un ganador viral, extraer su "boceto" (estructura, ritmo y estética) y generar un video nuevo siguiendo ese patrón.

---

## 1. Veredicto Ejecutivo

**¿Se puede construir?** **Sí, pero NO mediante fuerza bruta ("hacer que la IA vea cientos de videos") ni prometiendo scraping gratuito de TikTok.**

Un diseño viable en producción requiere separar el flujo en **tres etapas tipo embudo (*Funnel Architecture*)**:

1. **Rastreo por metadatos (barato, sin IA multimodal):** Filtrar 50–200 candidatos usando métricas cuantitativas (*Outlier Score*: vistas vs. suscriptores y velocidad de crecimiento por hora), no viendo videos con un LLM.
2. **Inspección multimodal profunda del ganador (1 a 3 videos máximo):** Pasar únicamente el video elegido a Gemini (nativamente vía URL pública de YouTube o MP4 subido) para extraer un **Blueprint Estructurado** (`hook`, cadencia de cortes, planos, paleta, tipografía, uso de SFX y bloques visuales).
3. **Transferencia de "boceto" sobre un tema nuevo (no clonación literal):** Inyectar ese `ViralBlueprint` en nuestros generadores existentes (`scriptwriterAgent`, `scenePlannerAgent`, `enrichPropsForHyperframes` / `webBrollDirectorAgent`) para producir un video **original** con la misma arquitectura de retención.

| Eje | YouTube Shorts | TikTok |
| :--- | :--- | :--- |
| **Descubrimiento masivo (100+ videos)** | **Viable vía API oficial** (`search.list` + `videos.list` + `channels.list`), con cuotas diarias estrictas. | **Muy restringido / frágil.** No existe API oficial abierta para buscar tendencias comerciales. |
| **Lectura multimodal con Gemini** | **Nativa** mediante `fileData.fileUri` con URLs públicas de YouTube en `@google/genai` (con límites de cuota/TPM). | **Solo con descarga previa / archivo local** (Files API o keyframes + Whisper), nunca por URL directa en Gemini. |
| **Riesgo de bloqueo / ToS** | Bajo si se usa YouTube Data API v3 y se respeta el caché de 30 días (sin scraping HTML). | Alto si se automatiza scraping directo de `tiktok.com`; requiere proveedor externo (Apify/SearchAPI) o enlace manual. |

---

## 2. Estado Actual en Nuestro Código (`c:\video-generate`)

VideoForge AI **ya cuenta con cimientos parciales reutilizables**, aunque desconectados entre sí y limitados a YouTube:

### Lo que ya existe
- **Búsqueda de tendencias YouTube sin UI conectada:** [`enhance-prompt/route.ts`](../../apps/web/src/app/api/ai/enhance-prompt/route.ts) implementa `fetchYoutubeTrendingVideos` usando `youtube/v3/search` (`order=viewCount`, `maxResults=5`) + `youtube/v3/videos` (`part=statistics`) con OAuth del usuario en `social_accounts`. Sin embargo, **ningún componente de la interfaz lo invoca hoy**.
- **Ingesta de URL de referencia:** [`url.ts`](../../packages/shared/src/url.ts) (`parseYoutubeVideoId`, `extractUrlsFromText`, `isDisallowedIp`) y [`urlContext.ts`](../../apps/web/src/lib/urlContext.ts) (`extractReferenceContextFromPrompt`) extraen título, estadísticas y transcripción XML pública (truncada a 1,800 caracteres) para inyectarlos en `config.referenceContext` al crear proyectos.
- **Análisis visual por keyframes y STT:** [`localMediaProcessor.ts`](../../apps/worker/src/media/localMediaProcessor.ts) (`extractVisualKeyframesBase64`, `transcribeChunkWithGemini`) y [`webBrollDirectorAgent.ts`](../../apps/worker/src/agents/webBrollDirectorAgent.ts) ya envían hasta 16 keyframes JPEG a [`geminiClient.ts`](../../apps/worker/src/agents/geminiClient.ts) (`generateStructuredJson` con `inlineParts`).
- **Motores de renderizado por blueprint:** [`schemas.ts`](../../packages/shared/src/schemas.ts) ya modela `VisualBibleSchema`, `ScenesStageOutputSchema` y `HyperframesSceneSpecSchema` (14 bloques tipados incluyendo `versus_split`, `iceberg_roots`, `cliff_climb`, `spotlight_desk`, `broll_split`, `animated_counter`).

### Brechas críticas actuales
1. **Cero soporte TikTok:** `PlatformSchema` (`schemas.ts`) es `z.enum(["youtube"])`; no existen parsers de URLs de TikTok (`vm.tiktok.com`, `@user/video/...`) ni adaptadores de datos.
2. **YouTube search acoplado a OAuth y sin filtro de viralidad real:** `fetchYoutubeTrendingVideos` falla si el usuario no conectó su canal OAuth (no usa API Key pública), no filtra por duración (`videoDuration=short` o `contentDetails.duration <= 60s`), ni calcula *Outlier Score* (`vistas / suscriptores del canal`).
3. **`urlContext.ts` frágil:** no refresca tokens OAuth expirados, hace scraping HTML para subtítulos (`captionTracks` en `youtube.com/watch`) y solo concatena texto plano; **no analiza ritmo, cortes, planos ni estilo visual**.
4. **Sin análisis nativo de video en Gemini:** no se usa `ai.files.upload` ni `fileData.fileUri` para videos de referencia; el flujo normal (`orchestrator.ts`) nunca "ve" un video de ejemplo antes de escribir el guion o planificar escenas.

---

## 3. Análisis Técnico y Legal por Plataforma (Fuentes Primarias)

### A. YouTube (YouTube Data API v3 + Developer Policies)
- **Autenticación sin OAuth para lectura pública:** La documentación oficial de YouTube Data API v3 confirma que consultas públicas como `search.list`, `videos.list` y `channels.list` funcionan con una **API Key estándar** (`?key=...`), sin exigir pantalla de consentimiento OAuth al usuario.
- **Estructura real de cuotas:**
  - `search.list` tiene una asignación limitada (**100 llamadas/día** en su bucket dedicado o alto consumo por llamada sobre el pool de 10,000 unidades según el esquema activo del proyecto). Cada página con `pageToken` consume otra llamada.
  - `videos.list` (`part=snippet,contentDetails,statistics`) y `channels.list` (`part=statistics`) consumen **1 unidad** por llamada (de hasta 50 IDs por lote) contra el pool estándar de **10,000 unidades/día**.
  - **Limitación de Shorts:** `videos.list?chart=mostPopular` permite filtrar por país (`regionCode`) y categoría (`videoCategoryId`), pero **no tiene filtro `isShort` ni `videoDuration`** (que solo existe en `search.list`). Para aislar Shorts en charts populares hay que leer `contentDetails.duration` (ISO 8601) y filtrar `<= 60s`–`180s` en código.
- **Políticas obligatorias (YouTube API Services Developer Policies):**
  - **Prohibición expresa de scraping:** Está prohibido raspar páginas o interfaces de YouTube; todo acceso automatizado debe ir por la API oficial. (Nota: nuestro fallback actual en `urlContext.ts` raspando `captionTracks` en HTML debería reemplazarse por captions oficiales / Gemini video URL / Whisper si queremos cumplimiento estricto).
  - **Regla de los 30 días:** No se pueden almacenar estadísticas ni metadatos no autorizados por más de **30 días** sin refrescarlos o purgarlos.
  - **Auditoría para escalar:** Si el proyecto excede la cuota por defecto, Google exige una auditoría de cumplimiento manual que suele rechazar herramientas enfocadas únicamente en analítica competitiva agregada si no aportan creación/gestión de valor al creador.

### B. TikTok (APIs Oficiales vs. Creative Center vs. Scraping)
- **TikTok Research API:** Reservada exclusivamente para investigadores de **instituciones académicas sin fines de lucro** en regiones elegibles. Las empresas comerciales, startups, agencias y apps para creadores están **explícitamente excluidas**. Requiere propuesta formal (3–4 semanas de aprobación) y prohíbe todo uso comercial.
- **TikTok Display API:** Disponible para apps comerciales vía OAuth, pero **solo permite leer datos y videos del propio usuario autenticado** (`user.info.basic`, `video.list`). **No permite** buscar tendencias ni leer perfiles o videos públicos de terceros.
- **TikTok Creative Center (`ads.tiktok.com/business/creativecenter`):** Muestra Top Ads, hashtags y videos en tendencia con curvas y CTR, pero **no ofrece una API REST pública oficial**. Quienes lo automatizan usan scrapers de terceros (Apify, SearchAPI, wrappers de `creative_radar_api`) que dependen de firmas de sesión (`user-sign`) y proxies residenciales.
- **Riesgo legal y operativo:** Los Términos de Servicio de TikTok prohíben el acceso automatizado, bots y recolección masiva. Aunque el scraping de datos públicos no sea delito CFAA (*hiQ Labs v. LinkedIn*), expone a **bloqueos agresivos (CAPTCHA, TLS fingerprinting, cambio de endpoints)** y riesgo contractual. Construir la promesa central de un producto SaaS/Desktop sobre scraping directo sin respaldo oficial rompe con frecuencia el servicio.

---

## 4. Ingeniería de Costos, Cuotas y Latencia: La Trampa de "Ver Cientos de Videos"

Según la documentación oficial de Gemini API para comprensión de video:
- A resolución y muestreo estándar (`1 FPS` + audio), Gemini consume aproximadamente **~300 tokens por segundo** de video (`~258` tokens por frame + `~32` tokens/seg de audio; configuraciones de mayor resolución escalan mucho más).
- Un solo Short de **45 segundos** equivale a **~13,500 tokens de entrada**.
- Si un agente intentara "ver" **200 videos** de 45 segundos:
  - $200 \times 13{,}500 = 2{,}700{,}000\text{ tokens}$ por ejecución.
  - En nivel pago Flash (`~$0.30 / 1M input tokens` aproximado), cada exploración costaría **~$0.81 USD solo en entrada** antes de generar un solo cuadro de tu video, además de decenas de segundos o minutos de latencia.
  - En **Free Tier** o **Tier 1** con límites estrictos de **TPM (Tokens Per Minute)** y **RPD**, procesarlos en lote dispararía inmediatamente errores `429 RESOURCE_EXHAUSTED`.
- Adicionalmente, el soporte directo de URLs de YouTube en Gemini (`fileData.fileUri`) está limitado a **1 video por solicitud**, **solo videos públicos**, y sujeto a límites diarios de horas procesadas en Free Tier.

### Solución de Ingeniería: Arquitectura de Embudo (*Funnel Scouting*)

```text
[100-200 videos candidatos]  --> YouTube Data API v3 (search + videos + channels)
       |                         Costo: ~3-6 unidades API | 0 tokens Gemini | < 2s
       v                         Métrica: Outlier Score = Vistas / Suscriptores + Velocidad/hora
[Top 5-8 finalistas]         --> Gemini Texto + Miniaturas (título, stats, duración, hook textual)
       |                         Costo: ~3,000 tokens | < 3s
       v                         Selección automática o aprobación del usuario ("Usar como boceto")
[1 Video Ganador Elegido]    --> Gemini Video Understanding (YouTube URL fileData o Files API MP4)
       |                         Costo: ~13,500 tokens (45s @ 1fps) | ~6-12s
       v
[ViralBlueprint JSON]        --> Hook, cortes por segundo, shotTypes, paleta, SFX, estilo, estructura
       |
       v
[VideoForge Pipeline]        --> Nuevo guion original + Voz + Escenas SVG/HyperFrames/B-Roll + Render
```

---

## 5. Qué Puede Clonar como "Boceto" (y Qué NO)

### Lo que SÍ funciona con altísima calidad (Transferencia Estructural y de Dirección)
A partir de 1 video ganador analizado por Gemini (con `videoMetadata`), podemos poblar un nuevo esquema **`ViralBlueprintSchema`** reutilizable en proyectos futuros:
1. **Arquitectura narrativa (Retention Beat Sheet):** duración exacta recomendada del hook (`0–2.5s`), patrón de apertura (*contraintuitivo*, *pregunta abierta*, *dato chocante*, *versus*), cadencia de revelaciones y tipo de cierre.
2. **Ritmo de edición (*Pacing & Shot Graph*):** intervalo medio entre cortes (ej. `1.8s` en hook, `2.6s` en desarrollo), secuencia de `cameraMove` (`punch_in`, `shake_impact`, `pan_left`) y eventos de `sfxCue` (`vineBoom`, `whoosh`, `ding`).
3. **Gramática visual compatible con nuestro motor:**
   - Elección automática de `templateId` (`hyperframes_motion`, `animated_story`, `narrative_scenes`) y estilo (`stickman_mentality`, `editorial_glass`, `isometric`, `whiteboard`, `broll_split`, etc.).
   - Paleta hex extraída (`palette[0..5]`), posición y densidad de subtítulos (`wordsPerLine`, mayúsculas, color de acento) y tipos de bloques (`versus_split`, `animated_counter`, `iceberg_roots`, etc.).

### Lo que NO conviene prometer (Límites técnicos y legales)
1. **Clonación visual 1:1 de metraje humano o 3D complejo:** Nuestro motor renderiza **SVG vectorial multicapa, composiciones HTML/GSAP (HyperFrames) y B-Roll/media**. No replica literalmente la animación cuadro por cuadro de un reel cinematográfico hecho en After Effects o grabado con cámara real sin recurrir a generación de video IA (Veo/Kling/Runway, que multiplican el costo por video y pierden determinismo).
2. **Clonación literal de guion o clips protegidos:** Copiar texto palabra por palabra, voz o fragmentos visuales protegidos expone a reclamos de copyright y desmonetización por "contenido reutilizado" en YouTube. El agente debe clonar el **esqueleto rítmico y visual** aplicado a un **tema o ángulo nuevo**.

---

## 6. Recomendación Práctica de Implementación para VideoForge AI

Si decides construir esta capacidad, el camino más sólido, rentable y resistente a bloqueos es:

1. **Fase 1 — Analizador de Referente ("Clonar Boceto desde URL o Archivo") [Valor inmediato, bajo riesgo]:**
   - Un botón / flujo claro donde el usuario pega **1 enlace de YouTube** (o sube un **MP4 corto** descargado por él de TikTok/Reels/Shorts).
   - El worker usa Gemini Video Understanding (`fileData.fileUri` para YouTube público o `ai.files.upload` para MP4) y genera un `ViralBlueprint` guardable en Supabase (reutilizable como plantilla personal en `/studio` y `/settings`).
   - Esto resuelve TikTok sin violar sus Términos de Servicio ni depender de scrapers frágiles.
2. **Fase 2 — "Viral Scout" nativo para YouTube Shorts [100% API oficial]:**
   - Exponer un buscador por nicho/idioma/país usando **YouTube API Key pública** (sin exigir OAuth al usuario para investigar) combinando `search.list` (`type=video`, `videoDuration=short`, `publishedAfter` últimos 7–30 días) + `videos.list` + `channels.list`.
   - Rankear candidatos por **Outlier Ratio (`views / subscribers`)** y **Vistas por hora**, mostrando al usuario los 5–10 mejores videos reales para que elija con 1 clic cuál convertir en `ViralBlueprint`.
3. **Fase 3 — Conector opcional de TikTok vía proveedor externo (BYOK):**
   - Solo si los usuarios lo piden para escala comercial: permitir que el usuario conecte su propia API Key de un tercero especializado (ej. **Apify** o **SearchAPI** sobre TikTok Creative Center) en `/settings`, evitando que nuestra app cargue con la responsabilidad o costos de proxies/scraping.

---

## 7. Fuentes Primarias Consultadas
- **Código base del proyecto:**
  - `apps/web/src/app/api/ai/enhance-prompt/route.ts` (`fetchYoutubeTrendingVideos`)
  - `apps/web/src/lib/urlContext.ts` (`extractReferenceContextFromPrompt`, `fetchYoutubeVideoDetails`, `fetchYoutubePublicTranscript`)
  - `apps/worker/src/agents/geminiClient.ts` (`generateStructuredJson`, `buildGeminiCandidateModels`)
  - `apps/worker/src/media/localMediaProcessor.ts` (`extractVisualKeyframesBase64`)
  - `packages/shared/src/schemas.ts`, `packages/shared/src/url.ts`, `docs/research/2026-12-23-stickman-mentality-style.md`
- **Google / YouTube & Gemini Docs:**
  - YouTube Data API v3 (`videos.list`, `search.list`, cuotas diarias y autenticación por API Key pública) — `developers.google.com/youtube/v3`
  - YouTube API Services Terms of Service & Developer Policies (prohibición de scraping y regla de caché de 30 días) — `developers.google.com/youtube/terms`
  - Gemini API Video Understanding, YouTube URL `fileData`, Files API (`2 GB` / `48h`), `videoMetadata`, cálculo de tokens y Rate Limits (RPM/TPM/RPD) — `ai.google.dev/gemini-api/docs/video-understanding` & `ai.google.dev/gemini-api/docs/rate-limits`
- **TikTok Docs:**
  - TikTok Research API eligibility (restricción estricta no comercial / académica), TikTok Display API (alcance limitado a usuario OAuth) y TikTok Creative Center (`developers.tiktok.com` / `ads.tiktok.com`).
