# ShortSuite Backend Architecture (Phase 03)

## 1. Architecture Overview

ShortSuite uses **Next.js 16 App Router** paired with **Supabase Auth + PostgreSQL + Row-Level Security (RLS)** via `@supabase/ssr` cookie-based session management.

```text
Browser Client (lib/supabase/client.ts)
   │
   ▼
Next.js Proxy Guard (proxy.ts -> lib/supabase/proxy.ts)
   ├── Refreshes auth session cookies via supabase.auth.getClaims()
   ├── Redirects unauthenticated visitors on /dashboard, /studio, /my-videos, /settings -> /login
   └── Routes authenticated users away from /login and /signup -> /dashboard
   │
   ▼
Server Components & API Routes
   ├── lib/supabase/server.ts  (cookie-bound anon client subject to PostgreSQL RLS)
   ├── lib/auth/session.ts     (strict getUser() validation + 401/redirect fail-closed guards)
   ├── lib/supabase/admin.ts   (server-only service_role client, blocked from browser bundles)
   └── lib/security/byok.ts    (AES-256-GCM BYOK encryption using BYOK_ENCRYPTION_KEY)
```

## 2. Database Tables (`supabase/migrations/`)

1. `public.profiles` — Creator display name, avatar URL, and email linked 1:1 (`ON DELETE CASCADE`) to `auth.users`.
2. `public.user_settings` — Language, voice profile, music mood, caption style, and duration preferences synced between Studio and Settings.
3. `public.videos` — Saved 9:16 short projects (`draft`, `queued`, `processing`, `completed`, `failed`), topic, category, duration, and R2 output metadata.
4. `public.generation_jobs` — Async generation progress and step tracking tied to `videos`.
5. `public.video_scenes` — Scene breakdown (`scene_number`, `narration`, `visual_search_terms`, `duration`).
6. `public.media_assets` — Tracks licensed clips, TTS tracks, music/SFX, thumbnails, and exported MP4 storage paths.
7. `public.usage_credits` — Read-only client view of `available_credits` and `used_credits`. Mutated strictly by server/trigger logic.
8. `public.subscriptions` — Read-only client view of `plan`, `status`, `monthly_video_limit`, and billing window.
9. `public.generation_logs` — Structured job execution audit messages.
10. `public.user_api_keys` — Stores AES-256-GCM ciphertext (`encrypted_key`, `iv`, `auth_tag`, `key_version`, `key_hint`) with zero privileges granted to `anon` or `authenticated`.

## 3. Row-Level Security & Privilege Hardening

- RLS is **enabled and forced** on all 10 tables in `202612060002_rls_and_security.sql`.
- All user policies target `TO authenticated`, wrap `(select auth.uid())`, and enforce both `USING` and `WITH CHECK` on `UPDATE`.
- Column-level `GRANT UPDATE (full_name, avatar_url) ON public.profiles` prevents email/id spoofing.
- `usage_credits` and `subscriptions` revoke `INSERT`, `UPDATE`, and `DELETE` from `anon` and `authenticated`, preventing privilege escalation or free credit inflation.
- `trg_videos_client_invariants` blocks non-`service_role` inserts/updates that attempt to forge `status = 'completed'` or `output_url`.
- Trigger functions (`private.handle_new_user`, `private.set_updated_at`, `private.enforce_video_client_invariants`) reside inside the non-exposed `private` schema with `SET search_path = ''`.

## 4. API Endpoints

| Route | Methods | Auth Scope | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/health` | `GET` | Public (non-secret) | Reports boolean readiness flags and missing env variable names |
| `/api/profile` | `GET`, `PATCH` | Authenticated owner | Reads and updates `profiles.full_name` / `avatar_url` |
| `/api/settings` | `GET`, `PUT` | Authenticated owner | Reads and upserts creator Studio defaults in `user_settings` |
| `/api/videos` | `GET`, `POST` | Authenticated owner | Lists creator projects and saves validated `draft` projects |
| `/api/videos/[id]` | `GET`, `PATCH`, `DELETE` | Authenticated owner | Reads video details + scenes/assets/latest job, updates draft fields, or deletes own video |
| `/api/jobs/[id]` | `GET` | Authenticated owner | Reads generation job status and logs |
| `/api/credits` | `GET` | Authenticated owner | Reads credit balance and active subscription tier (read-only) |
| `/api/byok` | `GET`, `POST`, `DELETE` | Authenticated owner | Returns masked BYOK key hints; stores/removes AES-256-GCM encrypted Gemini/Groq keys when configured |
| `/api/voice/catalog` | `GET` | Public catalog (non-secret) | Returns verified voices by language/provider and live provider readiness |
| `/api/voice/preview` | `POST` | Authenticated owner | Synthesizes or serves cached real Kokoro / Edge TTS preview sample |
| `/api/voice/generate` | `POST` | Authenticated owner | Normalizes script, synthesizes voiceover, extracts word alignment, stores in private Storage |
| `/api/voice/regenerate` | `POST` | Authenticated owner | Regenerates voiceover and word alignment with updated script, voice, or speed |
| `/api/voice/jobs/[id]` | `GET` | Authenticated owner | Reads voice generation job state (`processing`, `aligning`, `completed`, `failed`), logs, and asset |
| `/api/voice/assets/[id]` | `GET`, `PATCH` | Authenticated owner | Mints 15-minute signed audio playback URLs, returns aligned word timings, and saves approval |
| `/api/audio/music` | `GET` | Authenticated user | Lists commercially cleared, verified background music tracks and supported moods |
| `/api/audio/music/import` | `POST` | Authenticated owner | Ingests a user-provided MP3/WAV/OGG or HTTPS audio URL with FFmpeg validation & SHA-256 into `audio-assets` |
| `/api/audio/music/[id]` | `GET`, `DELETE` | Authenticated owner | Reads signed playback URL or removes user-imported music track |
| `/api/audio/sfx` | `GET` | Authenticated user | Returns the 10 verified ShortSuite CC0 Studio SFX assets |
| `/api/audio/recommend` | `POST` | Authenticated owner | Recommends music mood, BPM range & ducking configuration for a video |
| `/api/audio/sfx/generate-cues` | `POST` | Authenticated owner | Generates & stores anti-overlap scene/word-synced SFX cues |
| `/api/audio/mix/preview` | `POST` | Authenticated owner | Renders FFmpeg multi-bus mix (`sidechaincompress` + `adelay` + `loudnorm` -14 LUFS) into private `audio-assets` |
| `/api/audio/mix/jobs/[id]` | `GET` | Authenticated owner | Reads audio mix job status, validation report, and signed URL |
| `/api/captions/styles` | `GET` | Authenticated user | Lists all 5 official ShortSuite caption styles, motion presets, and 1080×1920 safe zones |
| `/api/captions/recommend` | `POST` | Authenticated owner | Recommends contrast-safe caption style using category + stock scene descriptions |
| `/api/captions/preview` | `POST` | Authenticated owner | Segments Phase 05 word timings (LTR + RTL Urdu/Arabic + Hindi) into 3–5 word blocks & persists draft |
| `/api/captions/approve` | `POST` | Authenticated owner | Generates `.srt` artifact, approves caption track, and optionally saves default style |
| `/api/phase06/approve` | `POST` | Authenticated owner | Builds & locks immutable versioned Phase 07 JSON manifest + updates `videos` references |
| `/auth/callback` | `GET` | OAuth / PKCE Exchange | Exchanges `?code=` via Supabase Auth SSR cookie store |
| `/auth/confirm` | `GET` | Email OTP / Recovery | Verifies `token_hash` for email signup verification and password reset |
