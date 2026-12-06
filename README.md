# ShortSuite — AI Faceless Shorts Generator

> **Type a topic. Get a viral Reel.**
> Vertical `1080 × 1920` (9:16) AI Shorts SaaS built with Next.js 16, TypeScript, Tailwind CSS, Supabase Auth/PostgreSQL/RLS, Gemini Flash-Lite + Groq fallback, Unsplash, and Pixabay.

---

## Implemented Architecture (Phases 01–05)

- **Marketing & Brand Experience (`/` & `/pricing`)**: Responsive light SaaS UI preserving ShortSuite's official [logo.png](file:///G:/Short%20Suite/logo.png) and 28-page [shortsuite-a-to-z-guide.pdf](file:///G:/Short%20Suite/shortsuite-a-to-z-guide.pdf).
- **Supabase Auth, PostgreSQL & RLS (`/login`, `/signup`, `/forgot-password`, `/reset-password`)**:
  - Cookie-backed `@supabase/ssr` authentication with Next.js 16 `proxy.ts` fail-closed route protection on `/studio`, `/dashboard`, `/my-videos`, and `/settings`.
  - Three SQL migrations in `supabase/migrations/` enforcing strict RLS (`FORCE ROW LEVEL SECURITY`) across `profiles`, `user_settings`, `videos`, `generation_jobs`, `video_scenes`, `media_assets`, `usage_credits`, `subscriptions`, `generation_logs`, and deny-all server-encrypted `user_api_keys`.
- **Phase 04 — AI Script Engine & Stock Media Studio (`/studio`)**:
  - **9-Step Studio Workflow**: Topic/Prompt -> 5 MVP Categories -> Duration (`30/40/50/60s`) & Language -> Generate AI Script -> Review/Edit/Approve -> Scene Breakdown -> Unsplash & Pixabay Stock Search/Auto-Match -> Asset Selection & Attribution -> Supabase Persistence.
  - **AI Providers**: Gemini (`gemini-3.5-flash-lite`) primary with Zod schema validation, JSON repair retry, and automatic fallback to Groq (`openai/gpt-oss-120b`). Supports encrypted user BYOK keys or server env keys cleanly without leaking secrets to the browser.
  - **Stock Media Providers**: Official **Unsplash** image search and **Pixabay** image + video search (legacy Pexels integration removed) with vertical/aspect ranking, cross-scene deduplication, photographer/creator attribution, and 9:16 crop/motion metadata.

- **Phase 05 — AI Voice Generation & Audio Timing Engine (`/studio`)**:
  - **Step 10 Voice & Timing Pipeline**: Language-filtered verified catalog (`config/voices.ts`), real TTS voice preview playback (`POST /api/voice/preview`), speaking speed slider (`0.70x–1.40x`), full voiceover synthesis & regeneration, private Supabase Storage (`voice-assets`) upload, short-lived signed audio URLs, interactive click-to-seek synchronized word-timing preview, and voiceover approval locking.
  - **Voice Providers & Real Alignment**: Self-hosted **Kokoro-82M Neural** (CPU ONNX `q8` singleton for English) + **Microsoft Edge Neural TTS** (Hindi, Urdu, Spanish, Arabic, French, German) + prepared optional **Google Cloud TTS** adapter (`GOOGLE_TTS_API_KEY`). Real word-level timestamps come from Edge `WordBoundary` events or **Groq `whisper-large-v3`** / local `openai-whisper`, reconciled via monotonic Needleman-Wunsch DP and validated strictly.

## Deferred to Phase 06+
- Background music & SFX libraries + audio ducking
- Synchronized audio mixing (`FFmpeg` sidechain ducking, CC0 Studio SFX, EBU R128 loudness normalization) & animated 9:16 caption packages (Phase 06)

### Deferred to Phase 07+
- FFmpeg H.264 1080×1920 MP4 video composition (Google Cloud Run)
- 7-day Cloudflare R2 export delivery
- Billing / Stripe checkout & social auto-posting

## Setup & Local Verification

1. Copy `.env.example` to `.env.local` and configure Supabase, `BYOK_ENCRYPTION_KEY`, Gemini, Groq, Unsplash, and Pixabay keys.
2. Apply migrations in `supabase/migrations/` in chronological order.
3. Run quality checks:

```bash
npm install
npm run typecheck
npm run lint
npm run build
npm run start
```

See also:
- [docs/PHASE06_AUDIO_AND_CAPTION_GUIDE.md](docs/PHASE06_AUDIO_AND_CAPTION_GUIDE.md)
- [docs/PHASE05_VOICE_AND_TIMING_GUIDE.md](docs/PHASE05_VOICE_AND_TIMING_GUIDE.md)
- [docs/PHASE04_INTEGRATION_GUIDE.md](docs/PHASE04_INTEGRATION_GUIDE.md)
- [docs/BACKEND_ARCHITECTURE.md](docs/BACKEND_ARCHITECTURE.md)
- [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md)
