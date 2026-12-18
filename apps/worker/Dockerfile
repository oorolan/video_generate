# Worker de VideoForge (render Remotion + FFmpeg). Build context = raíz del repo:
#   docker build -f apps/worker/Dockerfile -t videoforge-worker .
FROM node:22-bookworm-slim

# Dependencias de Chrome Headless Shell (https://www.remotion.dev/docs/docker) + fuentes.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates ffmpeg \
    libnss3 libdbus-1-3 libatk1.0-0 libgbm-dev libasound2 libxrandr2 \
    libxkbcommon-dev libxfixes3 libxcomposite1 libxdamage1 libatk-bridge2.0-0 \
    libpango-1.0-0 libcairo2 libcups2 \
    fonts-liberation fonts-noto-color-emoji \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Manifiestos primero para cachear npm ci.
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/remotion/package.json packages/remotion/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund

COPY packages ./packages
COPY apps/worker ./apps/worker
RUN npm run build --workspace=@video-gen/shared \
  && npm run build --workspace=@video-gen/remotion \
  && npm run build --workspace=@video-gen/worker

WORKDIR /app/apps/worker
# Descarga el Chrome Headless Shell que corresponde a la versión de @remotion/renderer.
RUN node --input-type=module -e "import { ensureBrowser } from '@remotion/renderer'; await ensureBrowser();"

ENV NODE_ENV=production
CMD ["node", "dist/index.js"]

