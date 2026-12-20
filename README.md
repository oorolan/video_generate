# VideoForge AI — Estudio Multi-Agente de Video y Publicación Automática

Plataforma web full-stack para generar videos verticales (`9:16`, `1080×1920`) con arquitectura **Multi-Agente sobre Gemini API**, renderizado programático en **Remotion + FFmpeg**, almacenamiento y cola en **Supabase**, y publicación automatizada en **YouTube Shorts**.

## Estructura del Monorepo

- `apps/web` — Interfaz **Next.js (App Router)** desplegable en Vercel (Studio IA, creación individual o en lotes de 3–5 temas, preview en vivo con `@remotion/player`, editor/regeneración por etapa, biblioteca de assets, preferencias y consola de publicación).
- `apps/worker` — **Worker independiente Node.js + TypeScript** (orquestador multi-agente Gemini, TTS `Edge-TTS`/OpenAI/ElevenLabs, Whisper timestamps, `@remotion/renderer`, post-procesado FFmpeg y publicadores sociales + modo Dry-Run).
- `packages/remotion` — Composiciones modulares (`GameplayPixelated`, `NarrativeScenes`) y subtítulos animados palabra por palabra.
- `packages/shared` — Esquemas Zod, tipos de dominio, helpers de etapas y cifrado AES-256-GCM para tokens OAuth.
- `supabase/migrations/0001_init.sql` — Esquema completo Postgres, RLS multi-usuario, Realtime, buckets de Storage y RPC `claim_next_job`.

## Configuración Rápida en Local (Windows)

1. **Crea un proyecto gratuito en Supabase Cloud** y ejecuta el contenido de `supabase/migrations/0001_init.sql` en el **SQL Editor**.
2. Copia `.env.example` a `.env.local` en la raíz (y también a `apps/web/.env.local` si ejecutas Next.js directo) y rellena:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `GEMINI_API_KEY`
   - `TOKEN_ENCRYPTION_KEY` (64 hex chars)
3. Instala dependencias (en PowerShell usa `npm.cmd` si `npm.ps1` está bloqueado por ExecutionPolicy):
   ```powershell
   npm.cmd install
   ```
4. Inicia la web y el worker en dos terminales:
   ```powershell
   npm.cmd run dev:web
   npm.cmd run dev:worker
   ```
5. Abre `http://localhost:3000`, regístrate con Supabase Auth, configura tus preferencias y crea tu primer video o lote.

## Despliegue

- **Web (`apps/web`):** Conecta el repositorio en **Vercel** con Root Directory `apps/web` y las variables públicas/OAuth de Supabase y Google (YouTube).
- **Worker (`apps/worker`):** Despliega en Railway, Fly.io, Render o un VPS con Node 20+ y las variables de Supabase (`SUPABASE_SERVICE_ROLE_KEY`), `GEMINI_API_KEY` y `TOKEN_ENCRYPTION_KEY`. **Sin worker encendido los videos se quedan en cola al 0%** (Vercel no puede ejecutarlo). Guía paso a paso y Dockerfile: [`docs/deploy-worker.md`](docs/deploy-worker.md).
- **Escritorio Windows (`apps/desktop`):** Instalador `.exe` con auto-actualización vía GitHub Releases + `electron-updater`. Guía de configuración: [`docs/desktop-release.md`](docs/desktop-release.md).
