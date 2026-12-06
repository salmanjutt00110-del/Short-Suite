# ShortSuite Phase 06 — Pro Audio Mixing, Music, SFX & Animated Caption Guide

## 1. Architecture Overview

Phase 06 transforms an approved Phase 05 AI voiceover (`voice_generations`) and its verified word-level timestamps (`word_timings`) into a broadcast-ready mixed master audio track and a synchronized 9:16 animated caption package ready for Phase 07 video rendering.

- **Database Schema (`202612060006_phase06_audio_mix_and_captions.sql`)**:
  - Private storage bucket `audio-assets` with owner-only RLS (`storage.foldername(name)[1] = auth.uid()`).
  - `public.audio_assets`: Verified commercial-use licensed music tracks (empty until imported or verified) and 30 pre-seeded CC0 ShortSuite Studio DSP SFX assets (`user_id IS NULL`) across 6 categories (`cinematic`, `transitions`, `caption_animation`, `technology`, `emotional`, `luxury`).
  - `public.video_audio_mix`: Mixed MP3 versions, speech intervals, timeline plans, ducking parameters, and FFmpeg `volumedetect` validation telemetry.
  - `public.video_sfx_cues`: Automated or Studio-customized sound effect cues synced to narration timestamps.
  - `public.video_caption_tracks`: Synchronized 3–5 word caption segments, RTL/LTR direction, safe-zone metadata, and SRT subtitle paths.
  - `public.phase06_render_packages`: Versioned, immutable Phase 07 handoff JSON manifests.

## 2. Verified Asset Licensing & Honest Empty Music Library

ShortSuite enforces strict copyright hygiene:
- **System SFX Library**: 30 original 48kHz stereo WAV sound effects across 6 categories (5 per category: Cinematic, Transitions, Caption Animation, Technology, Emotional, Luxury) synthesized deterministically via `scripts/generate-studio-sfx.mjs` under `CC0-1.0 (ShortSuite Original Studio DSP)` and SHA-256 checksummed.
- **Music Catalog**: Pixabay's official API provides images and videos only; therefore ShortSuite never fabricates placeholder tracks or scrapes unverified URLs. When zero verified tracks exist, the Studio displays an explicit empty-library state with an **Import Licensed Track** workflow (`POST /api/audio/music/import`) supporting multipart `.mp3`/`.wav`/`.ogg` files or SSRF-safe HTTPS URLs with creator & commercial-use clearance metadata, and permits clean **Voice + SFX Only** mixes.

## 3. FFmpeg Multi-Bus Audio Mixing & Dynamic Ducking

`lib/audio/mixer.ts` combines up to three synchronized buses at `48000 Hz` stereo:
1. **Track 1 (Voiceover Priority)**: Downloaded from private `voice-assets`, split into `[vo_dry]` and `[vo_sc]`.
2. **Track 2 (Optional Verified Music)**: Trimmed to `[trimStart, trimEnd]`, smoothly looped (`aloop`) when shorter than narration, shaped with fade-in/fade-out (`afade`), scaled by `musicVolume`, and dynamically compressed underneath speech via FFmpeg `[music_pre][vo_sc]sidechaincompress`.
3. **Track 3 (SFX Bus)**: Individual cues timed in milliseconds (`adelay`), trimmed against end-of-narration bounds, faded in/out, and scaled.

All buses mix via `amix=duration=first:normalize=0`, pass through EBU R128 `loudnorm=I=-14:TP=-1.5:LRA=9` and `alimiter=limit=0.95`, and are validated with FFmpeg `volumedetect` to ensure zero clipping (`maxVolumeDb < -0.05 dBFS`) before upload to private `audio-assets`.

## 4. Animated Captions V2 (30 Presets), Waveform Timeline & 1080×1920 Safe Zones (Phase 06.1)

- **30 Transparent Motion Graphics Presets (5 Groups)**: Organized across `A. Cinematic & Motivational`, `B. Neon & Glow`, `C. Viral & Punchy`, `D. Documentary & Editorial`, and `E. Advanced Motion Graphics` (3D perspective, 3D extruded depth, chrome metallic gradients, typewriter stagger, mask wipe, split converge) powered by self-hosted Google Fonts (`Montserrat`, `Inter`, `Anton`, `Bebas Neue`, `Oswald`, `Playfair Display`, `Manrope`, `Plus Jakarta Sans`). Zero opaque subtitle boxes by default.
- **3 Caption Display Modes & Side-by-Side Compare**: Supports `word_by_word` (3–5 words default), `phrase_by_phrase`, and `sentence_by_sentence`, plus a **Compare 2 Styles Side-by-Side** live 9:16 preview mode over actual scene video footage.
- **Interactive PCM Audio Waveform Timeline**: `components/StudioAudioTimeline.tsx` decodes real PCM amplitude via `AudioContext.decodeAudioData()`, displays Voiceover waveform, Scene boundary tracks, Caption blocks, Music ducking envelope, and Interactive SFX cue pins with Zoom (`1x`/`2x`/`4x`), Mute Music/SFX, Cue `-0.1s`/`+0.1s` nudge, swap, and Restore AI Cues.
- **Auto-Category & Visual Intelligence**: `lib/ai/visual-intelligence.ts` infers content category and structured `visual_brief` metadata directly from topic/script without mandatory preset card selection.
- **Multi-Pass Official Pixabay Discovery & Ranking**: `lib/media/matcher.ts` scores unique clips across 6 weighted dimensions (`30%` scene relevance, `20%` subject/action, `15%` technical quality, `15%` composition/crop suitability, `10%` cinematic fit, `10%` shot variety), enforcing strict duplicate rejection and duration-aware 8–10 clip planning (~37–40s).
- **Contrast-Aware Recommender & Highlight AI**: Analyzes scene visuals & context to adjust outline strength, outer glow, and shadow depth while picking constrained content highlights without coloring every word.
- **Real Timing Segmentation**: `lib/captions/segmenter.ts` slices Phase 05 `word_timings` strictly per selected display mode, preserving repeated tokens, punctuation breaks, Hindi Devanagari combining characters, and RTL rendering (`dir="rtl"`) for Urdu and Arabic.
- **Safe-Zone Validation**: `lib/captions/manifest.ts` enforces minimum margins (`top >= 150px`, `bottom >= 260px`, `left >= 70px`, `right >= 70px` on `1080×1920`) before any `phase06_render_packages` manifest can be approved.

## 5. Phase 07 Handoff Contract (`phase06.1.v2`)

`POST /api/phase06/approve` validates the rendered `video_audio_mix`, synchronized `video_caption_tracks`, active `video_sfx_cues`, Phase 05 narration asset, visual brief, and Phase 04 `video_scenes` selections (with computed clip timestamps and V2 stroke/glow tokens), then uploads an immutable `phase07-manifest-v{N}.json` manifest into private `audio-assets` and links it onto `public.videos`. Phase 07 video rendering and R2 exports remain cleanly separated outside Phase 06.
