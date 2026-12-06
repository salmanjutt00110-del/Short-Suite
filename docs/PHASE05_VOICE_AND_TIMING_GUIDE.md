# ShortSuite Phase 05 — AI Voice Generation & Audio Timing Engine

## 1. Architecture & Provider Topology

ShortSuite's Phase 05 audio pipeline converts approved Studio scripts into broadcast-ready voiceovers paired with verified, monotonically ordered word-level timestamps without blocking future Phase 06 FFmpeg composition.

### Primary & Secondary Speech Engines

| Engine | Scope | Audio Output | Primary Alignment Method | Backup Alignment Method |
| :--- | :--- | :--- | :--- | :--- |
| **Kokoro-82M Neural (`onnx-community/Kokoro-82M-ONNX`, q8)** | Primary English (`am_michael`, `af_bella`, `bf_emma`) | 24,000 Hz Mono PCM-16 WAV | Groq `whisper-large-v3` (`timestamp_granularities[]=word`) | Local `openai-whisper` (`tiny.en`, `word_timestamps=True`) |
| **Microsoft Edge Neural TTS (`edge-tts` 7.4.2)** | Hindi (`hi-IN-SwaraNeural`, `hi-IN-MadhurNeural`), Urdu (`ur-PK-AsadNeural`, `ur-PK-UzmaNeural`), Spanish (`es-ES-AlvaroNeural`, `es-ES-ElviraNeural`), Arabic (`ar-SA-HamedNeural`, `ar-SA-ZariyahNeural`), French (`fr-FR-YvetteNeural`, `fr-FR-YvesNeural`), German (`de-DE-TanjaNeural`, `de-DE-ChristophNeural`) | 24,000 Hz Mono MP3 | Native Edge TTS `WordBoundary` stream events | Groq `whisper-large-v3` -> local `openai-whisper` (`base`) |
| **Google Cloud Text-to-Speech** | Optional enterprise backup | MP3 (24 kHz) | Groq `whisper-large-v3` | Local `openai-whisper` |

> **Important Status Note on Google Cloud TTS:** `lib/voice/google-tts.ts` is prepared server-side and gated by `GOOGLE_TTS_API_KEY`. It remains explicitly `inactive` until a valid Google Cloud TTS key is provisioned in `.env.local` (or Vercel/server environment secrets).

---

## 2. Host Hardware & Measured Benchmarks

Measured on this Windows x64 CPU-only host (~16 GB system RAM, Node.js `v24.22.3`, Python `3.11.9`, FFmpeg `9.0.2`):

- **Kokoro-82M (`onnx-community/Kokoro-82M-ONNX`, `dtype: "q8"`, `device: "cpu"`):**
  - Cold download + ONNX session initialization (first run only): `131,256 ms` (~2.2 min), RSS `69 MB -> 247 MB`.
  - Warm cached singleton per ~21-word / ~9–10 s English segment:
    - `am_michael` (`1.00x`): `15,719 ms` inference -> `10.150 s` WAV @ 24 kHz
    - `af_bella` (`1.15x`): `12,688 ms` inference -> `8.750 s` WAV @ 24 kHz
    - `bf_emma` (`0.90x`): `13,336 ms` inference -> `9.425 s` WAV @ 24 kHz
  - Steady-state Node worker peak RSS across consecutive clips: `581 MB`.
- **Groq Whisper Alignment (`whisper-large-v3`, `verbose_json`, `timestamp_granularities[]=word`):**
  - HTTP `200 OK` latency on a `10.15 s` Kokoro WAV clip: `906 ms` (~0.9 s), `21 / 21` spoken words matched.

---

## 3. Production Deployment Strategy (Vercel + External Python/ONNX Worker)

Running `kokoro-js` (`~92 MB` quantized ONNX + `onnxruntime-node` native binaries) works cleanly on persistent Node servers, containers, and local hosts via the cached `globalThis` singleton in `lib/voice/kokoro.ts`. However, serverless function bundles (such as standard Vercel Serverless Functions with 50 MB / 250 MB deployment caps and short cold-start budgets) should delegate Kokoro synthesis to a persistent CPU/GPU worker:

1. Deploy a lightweight FastAPI or Node microservice hosting Kokoro-82M + `ffmpeg` (Cloud Run, Fly.io, Railway, or dedicated VPS).
2. Configure `VOICE_WORKER_URL=https://voice-worker.example.com` and `VOICE_WORKER_TOKEN=<shared-secret>` in server environment variables.
3. `lib/voice/kokoro.ts` automatically detects `VOICE_WORKER_URL` and routes `/synthesize` requests there with bearer authorization and explicit timeouts while keeping Groq Whisper / Supabase Storage orchestration in Next.js.

---

## 4. Microsoft Edge TTS Caveats & Resilience

- Microsoft's ReadAloud WebSocket requires up-to-date `Sec-MS-GEC` handshake headers (`edge-tts >= 7.4.2` verified against live endpoint). Earlier builds (`7.2.8`) failed with WebSocket `403`.
- Transient `ConnectionClosedBeforeAudio` errors can occasionally occur per voice/connection; `lib/voice/edge-tts.ts` performs controlled retries and switches from `WordBoundary` to `SentenceBoundary` fallback (automatically handing word alignment off to Groq/local Whisper when `WordBoundary` density is low).

---

## 5. Script Normalization, Chunking & Word Alignment Guarantees

1. `lib/voice/normalizer.ts` preserves `original_script` untouched while producing `normalized_script` (NFC normalization, whitespace normalization, preserving Devanagari matras `\p{M}`, Urdu `۔`/`؟`, and Arabic script).
2. Sentence boundaries split long scripts into safe synthesis chunks and `verifyChunkIntegrity()` ensures zero words are dropped or duplicated across chunks.
3. Multi-chunk Kokoro WAV buffers are stitched cleanly into PCM-16 WAV (`mergeWavBuffers`); Edge TTS MP3 chunks track cumulative chunk duration and merge cleanly via FFmpeg (`mergeAudioChunksWithFfmpeg`).
4. **Zero fake duration division:** `lib/voice/aligner.ts` obtains genuine acoustic/synthesizer word timings (Edge `WordBoundary`, Groq `whisper-large-v3`, or local `openai-whisper`), reconciles them onto exact normalized script tokens via monotonic Needleman-Wunsch DP, and enforces `validateWordTimings()` (`start >= 0`, `start < end`, ordered non-decreasing progression, `end <= duration_seconds + 0.05`, and full token coverage). Invalid alignments fail explicitly rather than falling back to `duration / wordCount`.

---

## 6. Private Storage & RLS Security

- Migration `202612060004_phase05_voice_and_alignment.sql` creates the private `voice-assets` bucket (`public = false`, `25 MB` max file size, restricted MIME types) with owner-only RLS policies on `storage.objects` enforcing `(storage.foldername(name))[1] = (select auth.uid())::text`.
- `public.voice_generations` enforces `FORCE ROW LEVEL SECURITY` scoped by `(select auth.uid()) = user_id`.
- Audio playback in `/studio` strictly uses short-lived signed URLs (900 s TTL) minted server-side after ownership verification via `GET /api/voice/assets/[id]`.

---

## 7. API Endpoints Added in Phase 05

- `GET /api/voice/catalog` — Returns verified available voices organized by language & provider plus live provider readiness flags.
- `POST /api/voice/preview` — Synthesizes or serves cached real TTS preview clips (`audio/wav` or `audio/mpeg`) for authenticated users.
- `POST /api/voice/generate` — Runs full script normalization -> chunking -> TTS synthesis -> word-level alignment -> validation -> private Supabase Storage upload -> metadata persistence.
- `POST /api/voice/regenerate` — Regenerates voiceover and alignment cleanly on updated script/voice/speed parameters.
- `GET /api/voice/jobs/[id]` — Polls voice job progress (`processing`, `aligning`, `completed`, `failed`), execution logs, and signed URLs.
- `GET /api/voice/assets/[id]` & `PATCH /api/voice/assets/[id]` — Refreshes signed playback URLs + aligned timings, and persists owner voiceover approval (`is_approved`, `approved_at`, `videos.selected_voice_generation_id`, `videos.voice_approved_at`).
