# Investigación: Estilo Viral "Stickman Mentality" (`warmupacc.com/#vault`) y Arquitectura Nativa en VideoForge AI

**Fecha:** 2026-12-23  
**Objetivo:** Investigar la referencia `https://warmupacc.com/#vault` y el formato viral mostrado en la captura de TikTok (9 videos con 30.9M vistas en el nicho *Mindset / Stickman*), determinar si existe código reutilizable que copiar y diseñar una implementación **100% original y determinista** como estilo seleccionable dentro de **VideoForge AI** (`HyperFrames GSAP` + SVG articulado + `FFmpeg`).

---

## 1. Qué es realmente `https://warmupacc.com/#vault` (Fuentes primarias)

Al inspeccionar directamente el HTML público servido por `https://warmupacc.com/` y los resultados indexados del sitio:

- **Naturaleza del sitio:** WarmupAcc es una plataforma comercial de compraventa de cuentas de TikTok (`<title>Buy TikTok Accounts: Monetized, Aged &amp; Warm-up | WarmupAcc</title>`, descripción pública: *"Buy and sell TikTok accounts safely: monetized accounts, aged accounts, 1K+ follower accounts and warm-up accounts in bulk"*).
- **Planes y área `#vault`:** En el objeto de arranque público `window.__CAV_BOOT` se definen planes de suscripción (`Starter $0`, `Creator $9`, `Elite $19`), el flag `"vault":true`, el área de miembros `window.__CAV_AREA="member"` y el script `vault.js?v=cf2981c757`.
- **Conclusión técnica y legal:**
  1. **No hay un motor open source de animación ni un renderizador de video que copiar:** el `#vault` es una biblioteca cerrada para suscriptores con *prompt packs* / plantillas orientadas a creadores que compran o calientan cuentas.
  2. **No debemos ni necesitamos extraer ni copiar material de pago cerrado:** todo el look visual visible en las miniaturas de TikTok puede generarse **de forma nativa, determinista y superior** en nuestro propio motor **HyperFrames + SVG articulado + GSAP**, sin dependencias externas ni riesgos de licencia o acceso.

---

## 2. Deconstrucción visual y narrativa de los 9 videos virales (Captura de referencia)

Analizando las 9 miniaturas del nicho **Stickman "Mentality"** adjuntas (entre `914.9K` y `8M` de vistas cada una):

| Video / Miniatura | Vistas | Composición visual clave | Concepto psicológico |
| :--- | :--- | :--- | :--- |
| **`ANXIOUS`** | `4.2M` | Sala oscura con lámpara cálida lateral y lámpara de techo; dos estados del personaje (de pie preocupado vs. encogido arriba) | Ansiedad visible vs. mente acelerada |
| **`STARTER` vs `FINISHER`** (`HOLE 1`) | `8M` | Pantalla dividida implícita sobre el mismo suelo de tierra; dos stickmen cavando con pala en distintas direcciones/profundidades | Abandonar al principio vs. terminar |
| **Pirámide con pala** | `3.5M` | Stickman arriba de una pirámide escalonada con etiquetas (`LOSER`, `CRINGE`, ...) alzando una pala | Superar niveles de juicio social |
| **`PERFECTIONIST` vs `ACTION TAKER`** | `6.7M` | Dos stickmen inclinados frente a monitores bajo dos focos cónicos de techo; uno bloqueado y otro produciendo | Parálisis por análisis vs. ejecución |
| **`NOTHING IS HAPPENING. UNTIL EVERYTHING DOES.`** | `1.8M` | Corte transversal de suelo: bambú arriba + stickmen regando + **red de raíces brillantes en cian (`#22d3ee`)** bajo tierra | Esfuerzo invisible acumulado antes del despegue |
| **`MOTIVATED DAY 001` vs `DISCIPLINED DAY 001`** | `3M` | Gimnasio oscuro con racks, calendario central `JAN 1` y cinta roja en un stickman vs. levantamiento constante en el otro | Motivación pasajera vs. disciplina diaria |
| **Pista nocturna (`I HAVE TO WIN` / `I NEED TO WIN`)** | `1.5M` | Dos corredores stickman en pista oscura iluminada por reflectores de estadio | Obligación externa vs. necesidad interna |
| **Escalador de acantilado (`WORK -> ... -> SUCCESS`)** | `1.3M` | Multitud mirando desde abajo a la izquierda; un stickman escalando pared vertical con escalones etiquetados hacia una **bandera roja** en la cima | La mayoría observa mientras pocos escalan |
| **Lámpara de escritorio** | `914.9K` | Stickman sentado en silla frente a escritorio oscuro con cono de luz cálida concentrado en el área de trabajo | Trabajo solitario nocturno |

### Los 4 pilares exactos que hacen funcionar este estilo

1. **Atmósfera oscura + iluminación volumétrica ("Noir motivacional"):**
   - Fondo negro/carbón mate (`#050608` a `#111216`) con muy poco ruido visual; el ojo va inmediatamente al blanco luminoso de los personajes.
   - Conos de luz cálida (`#fde68a` -> transparente) provenientes de lámparas de techo, lámparas de escritorio o reflectores de estadio, además de un plano de suelo o corte subterráneo oscuro (`#1c1917` / `#3f2e21`).
   - Uso mínimo pero altamente semántico de **1 color acento por escena**: cian eléctrico (`#22d3ee`) para raíces/progreso oculto, rojo (`#ef4444`) para bandera de meta o banda de motivación.

2. **Personaje "Glowing Chalk Stickman" articulado:**
   - Trazos gruesos redondeados en blanco puro (`stroke="#ffffff"`, `stroke-linecap="round"`, `stroke-linejoin="round"`) con **halo blanco suave** (`drop-shadow(0 0 12px rgba(255,255,255,0.45))`).
   - **Separación de silueta cuando cruzan extremidades:** contorno oscuro exterior (`paint-order: stroke; stroke: rgba(0,0,0,0.65)`) para que brazo, torso y pierna sigan siendo legibles al superponerse.
   - **Esqueleto jerárquico por articulaciones** (no un dibujo estático): cabeza, torso, brazo/antebrazo izquierdo, brazo/antebrazo derecho, pierna/pantorrilla izquierda, pierna/pantorrilla derecha y objeto (`pala`, `mancuerna`, `teclado`, `cuerda`).

3. **Tipografía mínima y metáforas de comparación directa:**
   - Encabezado superior centrado en mayúsculas muy espaciadas (`letter-spacing: 0.14em`), limpio y sin cajas pesadas de UI (por ejemplo: `MOTIVATED / DAY 001` vs. `DISCIPLINED / DAY 001`).
   - Palabra ancla discreta o subtítulos karaoke limpios en zona segura inferior/superior sin tapar nunca la acción del personaje.
   - El 80% del impacto viene de **la metáfora espacial**: lado izquierdo vs. lado derecho, superficie vs. subsuelo, base del acantilado vs. cima.

4. **Ritmo editorial, voz y diseño sonoro:**
   - Voz reflexiva/directa sin pausas muertas, acompañada de drone atmosférico grave y SFX mecánicos puntuales (golpe de pala, teclas, barra metálica, cambio de hoja en calendario) y acabado sutil de grano cinematográfico.

---

## 3. Cómo implementarlo nativamente en VideoForge AI (Plano de arquitectura)

Ya contamos con la base técnica necesaria en la rama actual `feat/hyperframes-ffmpeg-whisper`:
- Motor HTML/CSS/SVG/GSAP determinista (`window.__timelines["main"]`) en `packages/shared/src/hyperframesCompiler.ts`.
- Reglas de SVG modular de 4 capas con `data-role="part"` y `<defs>/<use>` en `packages/shared/src/svg.ts` y `apps/worker/src/agents/specializedAgents.ts`.
- Alineación por palabra con `whisper.cpp` y acabado de audio/video (`voicePolish`, `cinemaFinish`, `-14 LUFS`) en `FFmpeg`.

Para ofrecer **"Stickman Mentality"** como un estilo nativo equivalente (o superior) al de TikTok:

### A. Nuevo tema y bloques dedicados en `packages/shared`
1. **`packages/shared/src/schemas.ts`:**
   - Agregar `"stickman_mentality"` a `HyperframesThemeIdSchema` junto a `editorial_glass`, `paper_halftone`, `blueprint_tech`, `documentary_board` y `cosmos_vector`.
   - Agregar bloques especializados a `HyperframesBlockTypeSchema` (reutilizando o ampliando el contrato de bloques de escena):
     - `versus_split`: comparación A vs. B lado a lado con etiquetas superiores (`STARTER` / `FINISHER`, `MOTIVATED` / `DISCIPLINED`).
     - `iceberg_roots`: corte horizontal de terreno (superficie minimalista arriba + red de raíces/progreso brillante abajo).
     - `cliff_climb`: escalada progresiva con peldaños etiquetados, multitud en la base y meta/bandera en la cima.
     - `spotlight_desk`: plano íntimo bajo cono de luz focal en escritorio/sala oscura.

2. **`packages/shared/src/hyperframesCompiler.ts`:**
   - Definir los tokens CSS para `#hf-root[data-hf-theme="stickman_mentality"]`: fondo `#050608 -> #111216`, fuente condensada/tracked en mayúsculas (`letter-spacing: 0.14em`), desactivar tarjetas vidriadas pesadas y activar conos de luz volumétrica (`radial-gradient` / polígonos SVG suaves).
   - Incorporar un **rig SVG articulado parametrizable de Stickman** con grupos `<g data-role="part">` (`torso`, `head`, `arm_l`, `forearm_l`, `arm_r`, `forearm_r`, `leg_l`, `shin_l`, `leg_r`, `shin_r`, `prop`) y ciclos GSAP deterministas reutilizables (`digging`, `typing_frenzied`, `lifting`, `climbing`, `sprinting`, `sitting_anxious`) sincronizados con `window.__timelines["main"]`.
   - Mantener `detectHyperframesBoxCollisions` y `window.__HF_READCHECK__` verificando que ni títulos superiores ni subtítulos invadan la silueta del stickman o los bordes en `9:16` / `16:9`.

### B. Dirección automática de guiones dicotómicos en `apps/worker`
- En `apps/worker/src/hyperframes/director.ts` (`enrichPropsForHyperframes` / `pickDeterministicBlock`) y `apps/worker/src/agents/specializedAgents.ts` (`scenePlannerAgent`):
  - Cuando `hyperframesTheme === "stickman_mentality"`, instruir al planificador de escenas para descomponer el guion en **contrastes visuales y metáforas físicas** (iniciador vs. terminador, ruido vs. foco, esfuerzo invisible vs. resultado) asignando automáticamente `versus_split`, `iceberg_roots`, `cliff_climb` o `spotlight_desk`, más poses de articulación específicas por escena.

### C. Selector en la interfaz Web / Desktop (`apps/web`)
- Exponer `"Stickman Mentality"` como la **6.ª opción de tema visual** en `apps/web/src/components/VideoPreferencesPanel.tsx` y `apps/web/src/app/(app)/studio/page.tsx` (propagado por `apps/web/src/app/api/ai/create-from-prompt/route.ts` y `apps/web/src/app/api/preferences/route.ts`), con previsualización en tiempo real dentro de `apps/web/src/components/HyperframesPreview.tsx`.

---

## 4. Veredicto

- **¿Copiar código de `warmupacc.com/#vault`?** No aplica: es un marketplace de cuentas con área de miembros (`vault.js`), no un motor abierto de animación.
- **¿Podemos igualar y superar ese estilo viral en VideoForge AI?** Sí, al 100%, implementando `"stickman_mentality"` como tema nativo en **HyperFrames + GSAP + rig SVG articulado**, reutilizando nuestro pipeline ya verificado con `whisper.cpp`, `readcheck` y `FFmpeg`.

