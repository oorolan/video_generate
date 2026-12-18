# Desplegar el worker (render de videos)

La web en **Vercel** solo encola jobs en Supabase (`jobs.status = 'queued'`). Quien los procesa
(Gemini → TTS → Remotion/Chromium → FFmpeg → Storage) es `apps/worker`, un proceso Node **de larga
duración** que **no puede correr en Vercel** (serverless con límite de tiempo, sin Chromium/FFmpeg).
Si no hay ningún worker encendido, los videos se quedan en "en cola / 0%" para siempre.

## Opción A — Railway (recomendado)

1. Railway → **New Project → Deploy from GitHub repo** → elige este repo.
2. En el servicio → **Settings**:
   - **Root Directory**: vacío (raíz del repo; el Dockerfile necesita `packages/`).
   - **Networking**: no necesita dominio público (es un worker en segundo plano).
   - Recursos: mínimo **2 vCPU / 2–4 GB RAM** (Chromium + FFmpeg).
   - **Replicas: 1** para empezar.
3. En **Variables**:

   | Variable | Valor |
   |---|---|
   | `RAILWAY_DOCKERFILE_PATH` | `apps/worker/Dockerfile` |
   | `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto Supabase |
   | `SUPABASE_SECRET_KEY` | secret key (`sb_secret_...`) |
   | `TOKEN_ENCRYPTION_KEY` | **exactamente la misma que en Vercel** (para descifrar las API keys guardadas en `/settings`) |
   | `GEMINI_API_KEY` | opcional: fallback global si el usuario no configuró la suya |
   | `WORKER_ID` | `railway-1` |

4. Deploy. En los logs debe aparecer:
   `[worker] Iniciado (railway-1) esperando jobs en Supabase...`
   y luego `[worker] Ejecutando job ...` para cada video en cola.

## Opción B — Docker en cualquier VPS

```bash
docker build -f apps/worker/Dockerfile -t videoforge-worker .
docker run -d --restart=always --env-file .env.worker --name videoforge-worker videoforge-worker
```

## Opción C — Tu PC (temporal)

Rellena `.env.local` en la raíz (mismas variables de la tabla) y ejecuta:

```powershell
npm.cmd install
npm.cmd run build --workspace=@video-gen/shared
npm.cmd run build --workspace=@video-gen/remotion
npm.cmd run dev:worker
```

Los jobs solo avanzan mientras la PC y esa terminal estén encendidas.

## Notas

- En Linux el render usa `gl: "swangle"` (sin GPU). Se puede forzar con `REMOTION_GL`.
- El worker procesa **un video a la vez**; los demás esperan en cola. Para paralelizar, sube réplicas
  (el claim usa `FOR UPDATE SKIP LOCKED`) con un `WORKER_ID` distinto por réplica.

## Verificar la cola

```sql
select id, job_type, status, progress, attempts, locked_by, created_at, progress_message
from public.jobs order by created_at desc limit 10;
```
`locked_by` vacío + `status = 'queued'` durante minutos ⇒ no hay worker encendido.

