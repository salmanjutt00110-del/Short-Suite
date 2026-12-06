# ShortSuite Phase 04 — AI & Stock Media Integration Guide

## 1. Obtaining API Keys (Never Commit Secrets)

1. **Gemini API Key (`GEMINI_API_KEY`)**
   - Create a key in [Google AI Studio](https://aistudio.google.com/apikey) (supports standard `AIza...` and `AQ....` project keys).
   - Used server-side with `gemini-3.5-flash-lite` as ShortSuite's primary structured JSON script engine.
2. **Groq API Key (`GROQ_API_KEY`)**
   - Create a key in the [Groq Console](https://console.groq.com/keys).
   - Used server-side with `openai/gpt-oss-120b` as the automatic fallback if Gemini encounters a timeout, rate limit, auth error, or invalid JSON response.
3. **Unsplash Access Key (`UNSPLASH_ACCESS_KEY`)**
   - Register a developer app at [Unsplash Developers](https://unsplash.com/developers) and copy the **Access Key** (not the Secret Key).
   - Used strictly on the server with `Authorization: Client-ID <key>` and `Accept-Version: v1` against `https://api.unsplash.com/search/photos`.
   - Always preserves hotlinked `urls` and stores photographer `attributionText` + `pageUrl` per Unsplash guidelines.
4. **Pixabay API Key (`PIXABAY_API_KEY`)**
   - Register or sign in at [Pixabay API Docs](https://pixabay.com/api/docs/) to copy your account API key.
   - Powers both stock video clip search (`https://pixabay.com/api/videos/`) and stock image fallback (`https://pixabay.com/api/`).

## 2. Phase 04 API Endpoints

| Route | Method | Auth & Limits | Description |
| :--- | :--- | :--- | :--- |
| `/api/scripts/generate` | `POST` | Authenticated (`10 / 5min`) | Generates Zod-validated 5-beat Short script + scenes via Gemini (`gemini-3.5-flash-lite`) or Groq (`openai/gpt-oss-120b`), logging job status in `generation_jobs` & `generation_logs`. |
| `/api/scenes/generate` | `POST` | Authenticated (`12 / 5min`) | Regenerates structured visual scenes from an edited script and saves to `video_scenes`. |
| `/api/media/unsplash` | `GET` | Authenticated (`40 / min`) | Searches official Unsplash stock photography with orientation & pagination support. |
| `/api/media/pixabay` | `GET` | Authenticated (`40 / min`) | Searches official Pixabay stock videos (`type=video`) or photos (`type=image`). |
| `/api/media/match` | `POST` | Authenticated (`12 / min`) | Runs intelligent scene-to-media matching across Pixabay & Unsplash without duplicate asset reuse. |
| `/api/media/select` | `POST` | Authenticated (`60 / min`) | Persists chosen media asset metadata + attribution into `media_assets` and links `video_scenes.selected_media_asset_id`. |
| `/api/videos/[id]/approve` | `POST` | Authenticated owner | Saves edited script, scenes, and `approved_at` timestamp (`status = 'pending'`). |

## 3. Verifying Integrations

- Check `/api/health` for non-secret configuration flags (`geminiConfigured`, `groqConfigured`, `unsplashConfigured`, `pixabayConfigured`).
- Use `/studio` while signed in to test end-to-end AI script generation, script editing, scene matching, manual stock search pagination, and Supabase project persistence.
