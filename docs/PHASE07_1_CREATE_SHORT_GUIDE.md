# Phase 07.1 — Complete AI Short Creation Experience Guide

## Overview

Phase 07.1 unifies ShortSuite's AI Script Engine (Gemini Flash-Lite + Groq fallback), Visual Intelligence & Pixabay/Unsplash Media Matcher, Kokoro/Edge TTS Voiceover + Whisper Word Alignment, FFmpeg Audio Mixing + 30 CC0 SFX, 30-Preset Kinetic Caption Studio, and Phase 07 MP4 Render Engine into a single guided creator workflow at `/create`.

## User Flow (3 Minimal Inputs -> Automated Short)

1. **Step 1 — Topic (`/create`)**: Type any topic (`"Why discipline beats motivation at 5 AM."`), use quick viral chips or `"Surprise me"`, plus optional custom instructions. Zero manual category selection required.
2. **Step 2 — Duration**: Pick `30s`, `40s`, `50s`, or `60s`.
3. **Step 3 — Animated Caption Studio**: Preview running `"DISCIPLINE BEATS MOTIVATION"` animations across 12 curated defaults (`Show all 30 styles` expands to all 30 presets), compare 2 styles side-by-side, Pause/Play loop, customize Highlight Colour Swatches (`#FACC15`, `#22C55E`, `#06B6D4`, `#A855F7`, `#EC4899`, `#EF4444`, `#FFFFFF`, or custom `#RRGGBB`), and optionally open `More Options` for AI Reframe, Spoken Language, Caption Fine-Tuning, and Auto Editing toggles.
4. **Step 4 — Automated AI Script & Hook Validation**: ShortSuite auto-detects the content niche (editable badge), writes the script & hook, validates hook pattern, ~3s opener fit, and pacing score, provides an optional `Edit Script` drawer + `Auto-approve scripts in future` toggle (default ON), and dispatches production.
5. **Step 5 & 6 — Background Production & Real ETA**: Runs Stage A (multi-pass stock matching) -> Stage B (Kokoro/Edge TTS + Whisper timings) -> Stage C (Music + SFX + FFmpeg LUFS mix) -> Stage D (Animated Captions + Phase 07 Manifest) -> Stage E (MP4 render handoff). Persists all timestamps (`production_started_at`, `estimated_completion_at`), supports page reloads, Dashboard/My Videos browsing, Cancel, and Retry from saved assets.
6. **Step 7 — Final Ready Screen**: Displays verified 1080×1920 MP4 playback, FFprobe specs, 7-day export expiry, one-click Download MP4, and copyable Title / Description / Hashtags.

## API Endpoints (`/api/create-short/*`)

- `POST /api/create-short/start`
- `PATCH /api/create-short/[id]/settings`
- `POST /api/create-short/[id]/generate-script`
- `POST /api/create-short/[id]/approve`
- `POST /api/create-short/[id]/start-production` (idempotent duplicate-click protected)
- `GET /api/create-short/[id]/status` (real backend-calculated ETA + asset progress + blockers)
- `POST /api/create-short/[id]/retry` (reuses saved scenes, voice, mix & captions)
- `POST /api/create-short/[id]/cancel`
- `GET /api/create-short/[id]/result` (strictly returns verified MP4 results only)
