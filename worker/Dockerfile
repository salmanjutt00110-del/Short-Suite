# ShortSuite Cloud Run FFmpeg Video Rendering Worker
# Deployable container with FFmpeg, FFprobe, HarfBuzz/Fontconfig fonts & Node.js runtime.
# Uses CPU encoding (libx264) reliably; probes runtime hardware acceleration if ever present.

FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PORT=8080 \
    FFMPEG_PATH=ffmpeg \
    FFPROBE_PATH=ffprobe \
    SHORTSUITE_FORCE_CPU_ENCODER=true \
    MAX_CONCURRENT_RENDERS=2

# Install real FFmpeg + FFprobe + system font & glyph dependencies for Latin, Devanagari, Arabic/Urdu
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    fontconfig \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy dependency manifest first for Docker layer caching
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Copy ShortSuite runtime libraries, font assets, SFX assets, and worker server
COPY next.config.ts tsconfig.json ./
COPY config ./config
COPY types ./types
COPY lib ./lib
COPY assets/fonts ./assets/fonts
COPY public/audio/sfx ./public/audio/sfx
COPY worker/server.mjs ./worker/server.mjs

# Register bundled TTF fonts with system fontconfig too
RUN mkdir -p /usr/local/share/fonts/shortsuite && \
    cp /app/assets/fonts/*.ttf /usr/local/share/fonts/shortsuite/ && \
    fc-cache -f

USER node

EXPOSE 8080

CMD ["node", "--experimental-strip-types", "worker/server.mjs"]
