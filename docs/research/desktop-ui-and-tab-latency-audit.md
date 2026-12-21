# VideoForge AI Desktop — Auditoría de Latencia entre Pestañas y Diseño UI/UX de Escritorio

> **Alcance y evidencia:** Auditoría de solo lectura desde la doble perspectiva de **QA Tester de Latencia / Rendimiento** y **Diseñador Senior de Producto Desktop**. Cada hallazgo cita archivos y líneas exactas inspeccionadas en el repositorio; los comportamientos de caché y autenticación se contrastan con la documentación oficial de Next.js App Router y Supabase SSR.
>
> **Restricción de cero cambios de lógica:** Todas las mejoras propuestas mantienen intactos el pipeline multi-agente, los prompts, Remotion/FFmpeg, el esquema/RLS de Supabase y el aislamiento multiusuario OAuth.

---

## 1. Resumen Ejecutivo

VideoForge AI Desktop ejecuta una ventana Electron (`1280×840`, `apps/desktop/main.cjs`) que envuelve un servidor local Next.js 15 standalone conectado a Supabase remoto. Cambiar entre **Studio**, **YouTube**, **Configuración** y **Detalle de Proyecto** se siente lento y visualmente brusco por 5 causas acumuladas:

1. **Doble/cuádruple viaje remoto de autenticación:** `apps/web/src/middleware.ts:29-31,46-48` intercepta casi todas las navegaciones y **también** todas las llamadas `/api/*` para ejecutar `supabase.auth.getUser()` (petición HTTPS saliente a Supabase Auth), y luego cada endpoint (`/api/projects`, `/api/social-accounts`, `/api/settings/api-keys`, `/api/preferences`) vuelve a ejecutar `getUser()` una segunda vez.
2. **Destrucción completa de estado al cambiar de pestaña:** Todas las páginas son `"use client"` aisladas con `useState` local (`loading = true`), sin caché compartida en memoria (`SWR` / React Query / Context) ni límites `loading.tsx`. Al cambiar de pestaña se destruyen datos, scroll y canales Realtime, reiniciando skeleton y fetches al volver.
3. **Transferencia pesada innecesaria (`select("*")`):** `GET /api/projects` (`apps/web/src/app/api/projects/route.ts:17,20`) descarga hasta 50 proyectos con `select("*")` —incluyendo `remotion_props` completos con timestamps palabra por palabra y capas SVG— aunque la tarjeta de `/studio` no los usa, y lo repite cada 5s + en eventos Realtime sin filtrar.
4. **Carga síncrona de `@remotion/player`:** Entrar a `/projects/[id]` importa síncronamente `StoryboardPanel` → `RemotionPreview` → `@remotion/player` + `@video-gen/remotion` (`apps/web/src/components/RemotionPreview.tsx:3-4`) aunque el player empieza cerrado.
5. **Layout web móvil-centrado dentro de ventana desktop:** Contenedores estrechos que saltan de ancho entre `1152px` (`max-w-6xl`) y `896px` (`max-w-4xl`), barra superior web que se desmonta en cada página y parpadeo de `DesktopUpdateControl` / estados vacíos en `/social`.

---

## 2. Diagnóstico de Latencia y Fluidez entre Pestañas (QA Tester)

### 2.1 Trazado exacto del cuello de botella por pestaña

#### Caso A: Cambiar de `/studio` → `/settings`
1. **Middleware en navegación (`apps/web/src/middleware.ts:29-31,46-48`):** el matcher `"/((?!_next/static|_next/image|favicon.ico|api/oauth).*)"` dispara `await supabase.auth.getUser()` contra Supabase GoTrue antes de servir la ruta.
2. **Montaje en blanco y `Promise.all` bloqueante (`apps/web/src/app/settings/page.tsx:84,111-154`):** arranca en `loading = true` (un rectángulo gris) y espera a que **ambos** endpoints (`/api/settings/api-keys` + `/api/preferences`) terminen antes de pintar incluso la pestaña activa `"keys"`.
3. **Doble validación en `/api/*`:** como `/api/*` no está excluido en `middleware.ts:47`, ambas peticiones vuelven a pasar por `middleware.ts:31` (`getUser()`) **y** luego `api/settings/api-keys/route.ts:91` y `api/preferences/route.ts:58` vuelven a llamar `getUser()` antes de consultar Postgres (`4–6` rondas HTTPS a Supabase Auth en un solo clic).

#### Caso B: Volver de `/settings` → `/studio`
1. **Pérdida total de estado:** al salir de `/studio`, React desmonta `StudioDashboardPage` (`apps/web/src/app/studio/page.tsx:126`), cerrando el WebSocket Realtime (`studio/page.tsx:202-204`) y borrando `projects`, filtros, búsqueda y scroll.
2. **Over-fetching masivo (`apps/web/src/app/api/projects/route.ts:17,20`):** consulta `select("*")` para hasta 50 proyectos (arrastrando `remotion_props`, `user_instruction` y `config`), aunque `ProjectRow` (`studio/page.tsx:51-67`) nunca los renderiza.
3. **Tormenta de refetches (`studio/page.tsx:189-215`):** cuando hay videos en progreso, combina un `setInterval` cada 5s con suscripciones Realtime sin filtro `user_id` que disparan `loadData()` completo en cada evento.

#### Caso C: Abrir un proyecto (`/studio` → `/projects/[id]`)
1. **Bundle pesado síncrono:** `projects/[id]/page.tsx:32` → `StoryboardPanel.tsx:23` → `RemotionPreview.tsx:3-4` carga `@remotion/player` y `@video-gen/remotion` de forma síncrona al abrir la página aunque `previewSceneId` inicie en `null`.
2. **Historial innecesario de etapas (`apps/web/src/app/api/projects/[id]/route.ts:18`):** trae `select("*")` de todas las versiones históricas de `project_stages`, aunque el cliente (`projects/[id]/page.tsx:160-164`) solo usa una fila por etapa.

#### Caso D: Ir a `/social` (YouTube)
1. **Doble `getUser()` + `select("*")` (`apps/web/src/app/api/social-accounts/route.ts:8,21`):** vuelve a repetir `getUser()` tras el middleware y trae `request_payload` / `response_payload` de `publish_jobs` que no se muestran en la UI (`social/page.tsx:27-37`).

---

## 3. Auditoría Visual y UX para Escritorio (`1280×840`)

1. **Saltos de ancho entre pestañas y espacio desperdiciado:** `Navbar.tsx:28` y `studio/page.tsx:415` usan `max-w-6xl` (`1152px`), mientras `social/page.tsx:95` y `settings/page.tsx:281` usan `max-w-4xl` (`896px`). En una ventana desktop de `1280×840`, quedan ~384px vacíos y los márgenes laterales saltan `128px` cada vez que cambias de pestaña.
2. **Header web en lugar de Shell de Escritorio:** `Navbar.tsx:27-83` se desmonta y remonta en cada página (causando que `DesktopUpdateControl` vuelva a `null` y haga saltar horizontalmente el botón *"Salir"*), e incluye utilidades móviles (`pt-[env(safe-area-inset-top)]` y overrides de iOS en `globals.css`).
3. **Parpadeo de estado vacío falso en `/social`:** `social/page.tsx:208-211` muestra *"Todavía no hay publicaciones registradas."* mientras `loading === true`, antes de que aparezca la tabla real.
4. **Salto vertical en `/studio`:** el aviso de falta de Gemini Key (`studio/page.tsx:543`) se inserta arriba del compositor cuando termina `loading`, empujando el contenido hacia abajo.
5. **Ergonomía mejorable en pantalla dividida y Configuración:**
   - En `/projects/[id]`, pulsar *"Previsualizar"* en `StoryboardPanel.tsx:336-352` abre un *segundo* reproductor vertical dentro de la columna derecha en lugar de mostrarlo en el monitor fijo izquierdo (`projects/[id]/page.tsx:394`).
   - `VideoPreferencesPanel.tsx` apila 5 tarjetas altas con un único botón **Guardar** al final (~2000px abajo).
   - En `/settings`, las guías paso a paso ocupan espacio fijo encima de los campos en lugar de colapsarse automáticamente cuando ya están configuradas las claves.
6. **Cohesión visual y contraste:** `apps/desktop/splash.html:35,70` usa ícono azul (`#2563eb`) con triángulo Play mientras la app usa `bg-zinc-900` + `Clapperboard`; varios textos secundarios (`text-gray-400` sobre blanco en `settings/page.tsx`, `social/page.tsx`, `projects/[id]/page.tsx`) quedan por debajo de contraste WCAG AA (4.5:1).

---

## 4. Plan de Mejoras (Cero Cambios de Lógica — Solo Diseño y Rapidez)

### Parte A — Velocidad entre pestañas
1. **P0 — Quitar `/api/*` del `middleware.ts` (y evitar doble `getUser()`):** dejar la validación autoritativa `getUser()` en cada endpoint API y excluir `/api/` del `matcher` de `middleware.ts` (y usar verificación JWT/sesión ligera en navegación de páginas). Reduce de 4–6 viajes remotos a 1–2 por transición.
2. **P0 — Caché persistente en cliente entre pestañas (SWR / store en memoria):** guardar los datos de `/studio`, `/social`, `/settings` y `/projects/[id]` en memoria al navegar, pintando en **0 ms** al volver a cualquier pestaña y revalidando silenciosamente en segundo plano sin volver a mostrar skeletons.
3. **P0 — Quitar `select("*")` pesados en `/api/projects`, `/api/projects/[id]` y `/api/social-accounts`:** pedir solo las columnas que muestra cada tabla/tarjeta (sin `remotion_props` en la lista de `/studio`), reduciendo el payload JSON entre **70% y 95%**.
4. **P1 — Layout compartido persistente `(app)/layout.tsx` + `loading.tsx`:** mantener la barra de navegación, `DesktopUpdateControl` y la suscripción Realtime montados de forma continua entre pestañas, evitando desmontar WebSockets y evitando el parpadeo de IPC en cada clic.
5. **P1 — Carga diferida (`next/dynamic`) de `RemotionPreview`:** cargar `@remotion/player` únicamente cuando el usuario pulse *"Previsualizar"*.
6. **P1 — Desacoplar carga en `/settings` y filtrar/debouncear Realtime en `/studio`:** no bloquear la pestaña `"keys"` esperando `/api/preferences`, y filtrar canales Realtime por `user_id` con debounce de ~400ms.
7. **P2 — Fuentes locales con `@fontsource/*` (en vez de `<link>` externo o `next/font/google`):** garantiza carga instantánea offline en Desktop sin depender de Google Fonts ni del bug de `next/font/google` en Next.js 15.5.31.

### Parte B — Diseño netamente de Escritorio
1. **P0 — Shell de Escritorio con Rail Lateral fijo (`200–220px`) + Área de Trabajo fluida:** reemplazar el topbar web centrado y los saltos `max-w-4xl`/`max-w-6xl` por una barra lateral fija (`Studio`, `YouTube`, `Configuración`, estado del worker/actualizaciones abajo y `Salir`) con ancho uniforme en todas las vistas para aprovechar los `1280×840`.
2. **P0 — Eliminar parpadeos y saltos de layout:** corregir el falso mensaje vacío en `social/page.tsx:208` (`!loading`), reservar altura fija en `DesktopUpdateControl` y usar skeletons anatómicos de tarjetas `9:16`.
3. **P1 — Monitor único en `/projects/[id]`:** dirigir la vista previa en vivo del `StoryboardPanel` directamente al monitor fijo izquierdo (`MP4 Final` / `Preview en vivo`) en vez de abrir un segundo reproductor en la columna derecha.
4. **P1 — Barra inferior fija ("Sticky Save") en Preferencias y guías plegables en `/settings`:** guardar cambios desde cualquier punto del scroll y colapsar los tutoriales cuando las claves ya estén guardadas.
5. **P2 — Unificar marca y contraste:** alinear [`apps/desktop/splash.html`](file:///c:/video-generate/apps/desktop/splash.html) con el logo oscuro `Clapperboard` de VideoForge, subir etiquetas `text-gray-400` a `text-gray-500`/`text-gray-600`, y estandarizar las píldoras de estado en todas las pantallas.
