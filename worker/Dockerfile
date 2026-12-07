# ShortSuite Cloud Run FFmpeg Video Rendering Worker
# Deployable container with FFmpeg, FFprobe, HarfBuzz/Fontconfig fonts & Node.js runtime.
# Uses CPU encoding (libx264) reliably; probes runtime hardware acceleration if ever present.

FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PORT=8080 \
    FFMPEG_PATH=ffmpeg \
    FFPROBE_PATH=ffprobe \
    PYTHON_BINARY=/opt/edge-tts-venv/bin/python3 \
    PATH="/opt/edge-tts-venv/bin:$PATH" \
    HF_HOME=/tmp/hf-cache \
    ONNXRUNTIME_NODE_INSTALL_CUDA=skip \
    SHORTSUITE_FORCE_CPU_ENCODER=true \
    MAX_CONCURRENT_RENDERS=2 \
    MAX_LOCAL_RENDER_CONCURRENCY=2

# Install FFmpeg, FFprobe, isolated Python venv for Edge TTS, fontconfig, and tsx
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    python3-venv \
    fontconfig \
    ca-certificates \
    && python3 -m venv /opt/edge-tts-venv \
    && /opt/edge-tts-venv/bin/pip install --no-cache-dir edge-tts \
    && npm install -g tsx \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# CPU-only ONNX runtime installation cleanly cached without CUDA bloat
COPY package.json package-lock.json ./
RUN ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci --omit=dev && npm cache clean --force

# Copy ShortSuite runtime libraries, font assets, curated music/SFX assets, and worker server
COPY tsconfig.json ./
COPY config ./config
COPY types ./types
COPY lib ./lib
COPY assets/fonts ./assets/fonts
COPY public/audio ./public/audio
COPY worker/server.mjs ./worker/server.mjs

# Register bundled TTF fonts and guarantee non-root permissions for worker & HuggingFace cache
RUN mkdir -p /usr/local/share/fonts/shortsuite /tmp/hf-cache && \
    cp /app/assets/fonts/*.ttf /usr/local/share/fonts/shortsuite/ && \
    fc-cache -f && \
    chown -R node:node /app /tmp/hf-cache

USER node

EXPOSE 8080

CMD ["tsx", "worker/server.mjs"]
