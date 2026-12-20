# App de Escritorio con Auto-Actualización (GitHub Releases)

Cada `git push` a `main` que modifique `apps/` o `packages/` ejecuta automáticamente el workflow
[`.github/workflows/desktop-release.yml`](../.github/workflows/desktop-release.yml), genera el instalador
`VideoForge-AI-Setup-1.0.<run_number>.exe` + `latest.yml` y lo publica en **GitHub Releases**.
La app instalada usa `electron-updater` ([`apps/desktop/main.cjs`](../apps/desktop/main.cjs)) para
descargar e instalar cada nueva versión en segundo plano.

## Configuración única en GitHub (1 minuto)

En tu repositorio **GitHub → Settings → Secrets and variables → Actions** agrega estas dos variables
públicas (en *Variables* o *Secrets*):

- `NEXT_PUBLIC_SUPABASE_URL` = tu URL de Supabase (`https://...supabase.co`)
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` = tu Publishable/Anon key de Supabase

> Por seguridad, las claves privadas (`SUPABASE_SECRET_KEY`, `TOKEN_ENCRYPTION_KEY`, `GEMINI_API_KEY`)
> **NO** se incrustan en el instalador que se sube a GitHub Releases.

## Instalación inicial en tu PC

1. Tras hacer `git push`, ve en GitHub a **Actions → Desktop Windows Release** y espera a que termine el
   workflow (o ábrelo en **Releases**).
2. Descarga e instala **`VideoForge-AI-Setup-1.0.x.exe`** desde la última Release.
3. Al abrir **VideoForge AI** por primera vez, te pedirá completar tus claves privadas en:
   `%APPDATA%\VideoForge AI\runtime.env`
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://...supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=...
   SUPABASE_SECRET_KEY=...
   TOKEN_ENCRYPTION_KEY=...
   GEMINI_API_KEY=...
   ```
   *(Esas claves se conservan intactas entre todas las actualizaciones automáticas).*

## Si tu repositorio en GitHub es privado

`electron-updater` necesita permiso de lectura para bajar actualizaciones de un repositorio privado.
Tienes dos opciones:
- **Opción A:** Agregar en `%APPDATA%\VideoForge AI\runtime.env` una línea `GH_TOKEN=github_pat_...`
  (un Fine-grained PAT con permiso solo de **Contents: Read-only** para este repo).
- **Opción B:** Hacer el repositorio público (o publicar las releases en un repo público aparte
  configurando `DESKTOP_UPDATE_OWNER` / `DESKTOP_UPDATE_REPO`).

