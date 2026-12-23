# Investigación: Skills de Generación de Video en GitHub vs. VideoForge AI

**Fecha:** 2026-12-23  
**Objetivo:** Evaluar 4 repositorios de generación de video por código (`lemo-opuscar`, `claude-animated-shorts`, `explainer-video`, `cinematic-skill`) frente a nuestra arquitectura (`HyperFrames GSAP` + `Remotion SVG` + `Whisper.cpp` + `FFmpeg`) y decidir si conviene integrarlos como herramientas externas o convertir sus mejores patrones en un selector de estilos dentro de nuestra interfaz Web/Desktop.

---

## 1. Resumen comparativo (fuentes primarias)

| Proyecto | Motor principal | Runtime requerido | Licencias | Puntos fuertes reales | Fricción en VideoForge Desktop (`.exe`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **[lemomo-ai/lemo-opuscar](https://github.com/lemomo-ai/lemo-opuscar)** | HTML/Canvas/Three.js (`window.render(t)`) + catálogo de 99 `STYLE.md` | Node + Playwright/Chrome + Python `.venv` (`kokoro`, `faster-whisper`, `numba`) + FFmpeg | **`core/` en MIT**, pero **todos los `*.md` y `prompts/` bajo `CC BY-NC 4.0`** *(NO comercial)* ([`LICENSE`](https://github.com/lemomo-ai/lemo-opuscar/blob/main/LICENSE)) | `readcheck` por velocidad de lectura (`CJK/4.5 + chars/15 + 1.5s`), masterización `mux.sh` a `-14 LUFS / -1 dBTP`, PostFX Three.js (`core/three/post.js`) | Prompts de los 99 estilos restringidos a uso no comercial; pipeline pensado para sesiones largas de agente con Python `.venv` |
| **[mromidev/claude-animated-shorts](https://github.com/mromidev/claude-animated-shorts)** | `Three.js` + `Remotion` + personajes 2D en Canvas (`Pen`) dentro de mundos 3D | Node + Remotion + Python (`audio/*.py`) | **MIT** ([`LICENSE`](https://github.com/mromidev/claude-animated-shorts/blob/main/LICENSE)) *(material de `references/` solo estudio privado)* | Biblia de ritmo viral en 9:16 ([`STYLE_BIBLE.md`](https://github.com/mromidev/claude-animated-shorts/blob/main/references/STYLE_BIBLE.md)): `~3.7 palabras/s`, hook en frase 1, cámara fija 80% + ráfagas `ease-out`, contornos de tinta en 3D | Muy acoplado a escenas 3D artesanales escritas a mano por Claude Code (`src/videos/<name>/`) |
| **[doorlessai/explainer-video](https://github.com/doorlessai/explainer-video)** | HTML5 + HiDPI Canvas + SVG + Three.js (`window.seekTo(t)` / `ExplainerStage`) | Node + Playwright + FFmpeg + Python (`tts_align.py`, `synth_audio.py`, `mix_master.py`) | **MIT** ([`LICENSE`](https://github.com/doorlessai/explainer-video/blob/main/LICENSE)) | **QA visual automático [`core/render/readcheck.mjs`](https://github.com/doorlessai/explainer-video/blob/main/core/render/readcheck.mjs)** (detecta texto cortado fuera del frame y colisión entre cajas en `16:9` y `9:16`) y contrato determinista HTML+Canvas+Three.js | Sus 132 estilos viven como demos/templates para agentes CLI; requiere adaptar los tokens visuales si se quieren en UI React |
| **[Moh4696/cinematic-skill](https://github.com/Moh4696/cinematic-skill)** | Lienzo 2D continuo en **Skia (`skia-python`)** + FFmpeg | Python 3.9+, `skia-python`, `numpy`, `pillow`, FFmpeg | **MIT** ([`LICENSE`](https://github.com/Moh4696/cinematic-skill/blob/main/LICENSE)) | Narrativa de **1 plano secuencia continuo**: `Spotlight` (oscurece lo que no es foco), `StringLine`/`Route`, `Print`/`PaperDoc`/`Stamp`/`Counter` y sincronía exacta por palabra `doc.W(line, "word")` ([`film.md`](https://github.com/Moh4696/cinematic-skill/blob/main/skills/cinematic-film/references/film.md)) | Depende de stack nativo Python/Skia aparte, innecesario cuando ya tenemos Chromium + HyperFrames + GSAP/Canvas |

---

## 2. Hallazgos clave por repositorio (citas de fuente)

### A. `lemomo-ai/lemo-opuscar`
- Según su archivo [`LICENSE`](https://github.com/lemomo-ai/lemo-opuscar/blob/main/LICENSE) (reglas 2 y 4), el código de herramientas en `core/` es **MIT**, mientras que cada `STYLE.md`, `DIRECTOR.md`, `TECHNIQUE.md` y archivos bajo `prompts/` tienen licencia **CC BY-NC 4.0** (prohíbe explotación comercial sin licencia separada).
- De `core/` ([`core/README.md`](https://github.com/lemomo-ai/lemo-opuscar/blob/main/core/README.md)), la idea más valiosa y transferible es validar con `readcheck` que cada bloque de texto permanezca legible según su longitud (`CJK / 4.5 + chars / 15 + 1.5s`) y normalizar el audio con doble pasada (`-14 LUFS`, límite `-1 dBTP`).

### B. `mromidev/claude-animated-shorts`
- Documentado en [`SKILL.md`](https://github.com/mromidev/claude-animated-shorts/blob/main/SKILL.md) y [`STYLE_BIBLE.md`](https://github.com/mromidev/claude-animated-shorts/blob/main/references/STYLE_BIBLE.md): su alta retención proviene de reglas de dirección editorial antes que de complejidad visual:
  - Gancho directo en la primera frase sin logos ni introducciones lentas.
  - Ritmo verbal constante (`~3.7 palabras/s`) con silencios recortados.
  - Movimientos de cámara concentrados en transiciones cortas (`ease-out` en 8–10 cuadros) y reposo estable el resto del plano; eventos SFX disparados `0–3` cuadros antes de la palabra clave.

### C. `doorlessai/explainer-video`
- Según [`docs/ARCHITECTURE.md`](https://github.com/doorlessai/explainer-video/blob/main/docs/ARCHITECTURE.md), su modelo de ejecución (`window.seekTo(t)` en Chromium headless) coincide directamente con **HyperFrames (`window.__timelines["main"]` / `window.__hf.seek(t)`)**.
- Su componente más diferenciador y directamente aprovechable bajo licencia **MIT** es [`core/render/readcheck.mjs`](https://github.com/doorlessai/explainer-video/blob/main/core/render/readcheck.mjs): evalúa fotogramas de muestra tanto en `16:9` como `9:16` para detectar automáticamente:
  1. Textos fuera del área segura (`edgePad`) o cortados por bordes.
  2. Solapamiento accidental (`overlapMetrics` / IoU) entre dos bloques de texto visibles (exactamente el tipo de solape subtítulo-tarjeta que ya corregimos manualmente en nuestro primer render).
  3. Cuadros negros o congelados.

### D. `Moh4696/cinematic-skill`
- Según [`skills/cinematic-film/SKILL.md`](https://github.com/Moh4696/cinematic-skill/blob/main/skills/cinematic-film/SKILL.md) y [`references/film.md`](https://github.com/Moh4696/cinematic-skill/blob/main/skills/cinematic-film/references/film.md): su atractivo visual ("documental en 1 solo plano continuo") se basa en **un tablero/lienzo con cámara móvil**, un **`Spotlight` radial** que oscurece todo excepto el elemento activo, tarjetas/recortes (`Card`, `Print`, `PaperDoc`), contadores animados (`Counter`) y conectores (`StringLine`, `Route`).
- Todo ese vocabulario visual puede expresarse nativamente en **HTML/SVG/GSAP dentro de HyperFrames** sin instalar `skia-python` ni `numpy`.

---

## 3. Recomendación para VideoForge AI: ¿Skills externas o selector de estilos en la UI?

**Recomendación clara: NO instalar estas 4 skills como motores externos en el `.exe`; sí convertir sus mejores patrones (MIT) en un selector de estilos visuales dentro de la interfaz de Studio/Preferencias sobre nuestro motor HyperFrames + Remotion.**

### Por qué hacerlo en nuestra interfaz es superior:
1. **Un solo pipeline estable y empaquetable:** Ya tenemos `Node 22.24` + `HyperFrames GSAP` + `Remotion` + `FFmpeg` + `Whisper.cpp` (`ggml-small`). Meter 3 runtimes extra (`skia-python`, `.venv` de `lemo-opuscar`, scripts Python de `explainer-video`) multiplicaría el tamaño del instalador `.exe` y las fallas en PCs de usuarios finales.
2. **Seguridad legal/comercial:** Evitamos los prompts `CC BY-NC 4.0` de `lemo-opuscar` y construimos **presets visuales propios** parametrizados por CSS/GSAP/SVG.
3. **UX de 1 clic para el usuario:** En lugar de escribir prompts complejos de CLI, el usuario elige directamente un **Estilo Visual** en Studio / Preferencias (igual que ya selecciona el motor `HyperFrames GSAP` vs `SVG Remotion`).

### Plan sugerido de mejoras concretas a incorporar después de Fase 1/2:
1. **Selector de Tema/Estilo HyperFrames en UI** (4–6 presets propios de alta calidad):
   - *Editorial Glass* (actual, oscuro + tarjetas macOS + gradiente).
   - *Paper & Halftone* (estilo Vox/editorial claro: textura papel, tramas halftone, resaltador amarillo animado).
   - *Blueprint Técnico* (fondo azul ingeniería con grilla, diagramas y cotas animadas).
   - *Board Documental (1-Take / Spotlight)* (inspirado en `cinematic-skill`: cámara continua, foco spotlight, tarjetas tipo recorte/evidencia, `Counter` numérico y conectores SVG animados).
   - *Cosmos Vectorial* (estilo Kurzgesagt con `<defs>/<use>` y capas SVG articuladas).
2. **Gate `readcheck` pre-render para HyperFrames (inspirado en `explainer-video`, MIT):** Verificación rápida en Chromium antes de codificar todo el video para detectar textos cortados o solapados con subtítulos.
3. **Reglas editoriales de retención (inspiradas en `claude-animated-shorts`, MIT):** Hook directo en el segundo `0–2` sin pantallas vacías y SFX disparados `1–3` cuadros antes de la palabra enfatizada por Whisper.

