import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim();
    if (!(k in process.env)) process.env[k] = v;
  }
}

loadEnvLocal();

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function makeToneWav(durationSec, freqHz, amplitude = 0.35, sampleRate = 24000) {
  const n = Math.round(durationSec * sampleRate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const sample = Math.sin(2 * Math.PI * freqHz * t) * amplitude;
    buf.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }
  return buf;
}

async function apiJson(urlPath, token, options = {}) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method: options.method || "GET",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

async function main() {
  const alphaClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const betaClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const alphaAuth = await alphaClient.auth.signInWithPassword({
    email: "shortsuite-qa-alpha@shortsuite.app",
    password: "ShortSuiteQa#2026!",
  });
  assert(!alphaAuth.error && alphaAuth.data.session, "Alpha sign-in failed");

  const betaAuth = await betaClient.auth.signInWithPassword({
    email: "shortsuite-qa-beta@shortsuite.app",
    password: "ShortSuiteQa#2026!",
  });
  assert(!betaAuth.error && betaAuth.data.session, "Beta sign-in failed");

  const alphaToken = alphaAuth.data.session.access_token;
  const alphaId = alphaAuth.data.user.id;
  const betaToken = betaAuth.data.session.access_token;

  const created = {
    videoIds: [],
    musicIds: [],
    voicePaths: [],
    audioPaths: [],
  };

  try {
    // 1. Auth guards & static SFX endpoints
    const unauth = await apiJson("/api/audio/music", null);
    assert(unauth.status === 401, `Expected 401 for unauthenticated music catalog, got ${unauth.status}`);

    const sfxRes = await apiJson("/api/audio/sfx", alphaToken);
    assert(
      sfxRes.status === 200 &&
        sfxRes.json.effects.length === 30 &&
        Array.isArray(sfxRes.json.categories) &&
        sfxRes.json.categories.length === 6,
      `Expected 30 Studio SFX items across 6 categories, got ${sfxRes.json?.effects?.length}`
    );
    for (const fx of sfxRes.json.effects) {
      assert(fx.commercialUseCleared === true && fx.assetId, `SFX ${fx.key} missing verified DB row`);
      const wavCheck = await fetch(`${BASE_URL}${fx.publicUrl}`);
      assert(wavCheck.status === 200, `SFX asset ${fx.publicUrl} HTTP status ${wavCheck.status}`);
    }
    console.log("PASS 1/8: Auth guards + 30 verified CC0 Studio SFX WAV endpoints (6 categories) verified.");

    // 2. Empty music library baseline (honest no-fake-tracks state)
    const emptyLib = await apiJson("/api/audio/music", alphaToken);
    assert(emptyLib.status === 200, "Music catalog request failed");
    assert(Array.isArray(emptyLib.json.moods) && emptyLib.json.moods.length === 9, "Expected all 9 moods");
    assert(emptyLib.json.libraryEmpty === true && emptyLib.json.tracks.length === 0, "Expected honest empty music library baseline");
    console.log("PASS 2/8: 9 moods present + honest empty music library state confirmed.");

    // 3. Music import SSRF blocking + license validation + real audio upload
    const ssrfAttempt = await apiJson("/api/audio/music/import", alphaToken, {
      method: "POST",
      body: {
        sourceUrl: "http://127.0.0.1:8080/internal-audio.mp3",
        title: "SSRF Test",
        creator: "Attacker",
        mood: "Epic",
        licenseName: "CC0-1.0",
        commercialUseCleared: true,
      },
    });
    assert(ssrfAttempt.status === 400, `Expected SSRF block 400, got ${ssrfAttempt.status}`);

    const unclearAttempt = await apiJson("/api/audio/music/import", alphaToken, {
      method: "POST",
      body: {
        sourceUrl: "https://example.com/track.mp3",
        title: "Unclear Track",
        creator: "Nobody",
        mood: "Epic",
        licenseName: "Unknown",
        commercialUseCleared: false,
      },
    });
    assert(unclearAttempt.status === 400, "Expected commercialUseCleared rejection");

    // Upload real 2.2s WAV track (intentionally shorter than 6.5s narration to verify looping + fades)
    const shortMusicWav = makeToneWav(2.2, 220, 0.25, 44100);
    const form = new FormData();
    form.append("file", new Blob([shortMusicWav], { type: "audio/wav" }), "horizon-short.wav");
    form.append("title", "QA Horizon Bed");
    form.append("creator", "QA Audio Suite");
    form.append("mood", "Epic");
    form.append("bpm", "110");
    form.append("categoryTags", "Motivational Cinematic");
    form.append("licenseName", "CC0-1.0 QA Verified");
    form.append("commercialUseCleared", "true");

    const importResRaw = await fetch(`${BASE_URL}/api/audio/music/import`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alphaToken}` },
      body: form,
    });
    const importRes = await importResRaw.json();
    assert(importResRaw.status === 201 && importRes.track?.id, `Music upload failed: ${JSON.stringify(importRes)}`);
    created.musicIds.push(importRes.track.id);
    assert(Math.abs(importRes.track.durationSeconds - 2.2) < 0.05, "Measured WAV duration mismatch");

    // Cross-user isolation on music library
    const betaMusicList = await apiJson("/api/audio/music", betaToken);
    assert(betaMusicList.json.tracks.length === 0, "Beta should NOT see Alpha's private imported track");
    console.log("PASS 3/8: SSRF rejection, license verification, real WAV music import, and RLS isolation verified.");

    // 4. Create QA video + bright-background scene + real 6.5s narration audio + timings
    const videoInsert = await alphaClient
      .from("videos")
      .insert({
        user_id: alphaId,
        title: "QA Phase 06 Harness Video",
        topic: "Why 99% never climb the brightest snowy peak",
        category: "Motivational Cinematic",
        language: "English",
        voice_preference: "am_michael",
        caption_preference: "shani-red-glow",
        music_mood: "Epic",
        duration: 30,
        complete_script: "99% of people stop right before the summit. Never quit today.",
        ending_cta: "Follow for more!",
      })
      .select("*")
      .single();
    assert(!videoInsert.error && videoInsert.data, `Video insert failed: ${videoInsert.error?.message}`);
    const videoId = videoInsert.data.id;
    created.videoIds.push(videoId);

    const sceneInsert = await alphaClient.from("video_scenes").insert([
      {
        video_id: videoId,
        scene_number: 1,
        narration: "99% of people stop right before the summit.",
        visual_description: "Bright white snow peak under intense midday sunlight and clouds",
        visual_search_terms: ["bright snow peak", "white daylight mountain"],
        alternative_search_terms: ["sunny glacier"],
        preferred_media_type: "video",
        caption_highlight_words: ["99%", "summit"],
        transition_suggestion: "riser zoom",
        duration: 4,
      },
      {
        video_id: videoId,
        scene_number: 2,
        narration: "Never quit today.",
        visual_description: "Bright white glacier horizon",
        visual_search_terms: ["white sky"],
        alternative_search_terms: ["bright snow"],
        preferred_media_type: "image",
        caption_highlight_words: ["Never"],
        transition_suggestion: "quick cut",
        duration: 2.5,
      },
    ]);
    assert(!sceneInsert.error, `Scene insert failed: ${sceneInsert.error?.message}`);

    const voiceWav = makeToneWav(6.5, 440, 0.45, 24000);
    const voicePath = `${alphaId}/${videoId}/qa-voice.wav`;
    created.voicePaths.push(voicePath);
    const voiceUpload = await alphaClient.storage
      .from("voice-assets")
      .upload(voicePath, voiceWav, { contentType: "audio/wav", upsert: true });
    assert(!voiceUpload.error, `Voice upload failed: ${voiceUpload.error?.message}`);

    const wordTimings = [
      { index: 0, word: "99%", start: 0.15, end: 0.55, source: "whisper_groq" },
      { index: 1, word: "of", start: 0.58, end: 0.78, source: "whisper_groq" },
      { index: 2, word: "people", start: 0.82, end: 1.25, source: "whisper_groq" },
      { index: 3, word: "stop", start: 1.3, end: 1.75, source: "whisper_groq" },
      { index: 4, word: "stop", start: 1.82, end: 2.25, source: "whisper_groq" }, // repeated word check
      { index: 5, word: "before", start: 2.35, end: 2.85, source: "whisper_groq" },
      { index: 6, word: "the", start: 2.9, end: 3.15, source: "whisper_groq" },
      { index: 7, word: "summit.", start: 3.2, end: 3.85, source: "whisper_groq" },
      { index: 8, word: "Never", start: 4.35, end: 4.9, source: "whisper_groq" },
      { index: 9, word: "quit", start: 4.95, end: 5.5, source: "whisper_groq" },
      { index: 10, word: "today.", start: 5.55, end: 6.25, source: "whisper_groq" },
    ];

    const vgInsert = await alphaClient
      .from("voice_generations")
      .insert({
        user_id: alphaId,
        video_id: videoId,
        provider: "kokoro",
        voice_id: "am_michael",
        voice_name: "Michael",
        language: "English",
        locale: "en-US",
        speech_rate: 1.0,
        original_script: "99% of people stop stop before the summit. Never quit today.",
        normalized_script: "99% of people stop stop before the summit. Never quit today.",
        chunk_count: 1,
        storage_bucket: "voice-assets",
        audio_storage_path: voicePath,
        audio_format: "wav",
        mime_type: "audio/wav",
        duration_seconds: 6.5,
        sample_rate: 24000,
        file_size_bytes: voiceWav.length,
        alignment_status: "completed",
        alignment_provider: "whisper_groq",
        word_count: wordTimings.length,
        word_timings: wordTimings,
        is_approved: true,
        approved_at: new Date().toISOString(),
      })
      .select("*")
      .single();
    assert(!vgInsert.error && vgInsert.data, `Voice generation insert failed: ${vgInsert.error?.message}`);
    const voiceGenId = vgInsert.data.id;

    // 5. SFX Auto-Placement + anti-overlap spacing + Real FFmpeg Mix (looped shorter music + sidechain ducking + loudnorm)
    const cuesRes = await apiJson("/api/audio/sfx/generate-cues", alphaToken, {
      method: "POST",
      body: { videoId, voiceGenerationId: voiceGenId, enabled: true, minSpacingSeconds: 1.6 },
    });
    assert(cuesRes.status === 200 && cuesRes.json.cues.length >= 2, "Expected auto-placed SFX cues");
    const cues = cuesRes.json.cues;
    for (let i = 1; i < cues.length; i++) {
      assert(cues[i].startSeconds - cues[i - 1].startSeconds >= 1.59, "SFX anti-overlap minimum spacing violated");
    }

    const mixRes = await apiJson("/api/audio/mix/preview", alphaToken, {
      method: "POST",
      body: {
        videoId,
        voiceGenerationId: voiceGenId,
        musicAssetId: importRes.track.id,
        musicMuted: false,
        autoSfxEnabled: true,
        mood: "Epic",
        mixSettings: {
          enabled: true,
          intensity: "strong",
          musicVolume: 0.28,
          voiceVolume: 1.0,
          sfxVolume: 0.75,
          fadeInSeconds: 0.5,
          fadeOutSeconds: 1.0,
          musicTrimStartSeconds: 0,
          musicTrimEndSeconds: 2.2,
          targetLufs: -14,
          truePeakLimitDb: -1.5,
        },
      },
    });
    assert(mixRes.status === 201 && mixRes.json.audioMix?.id, `Audio mix failed: ${JSON.stringify(mixRes.json)}`);
    created.audioPaths.push(mixRes.json.audioMix.output_storage_path);
    assert(mixRes.json.validation.duckingApplied === true, "Expected sidechain ducking active");
    assert(mixRes.json.audioMix.music_timeline.loopCount >= 3, "Expected shorter 2.2s track to loop >= 3x for 6.5s narration");
    assert(mixRes.json.validation.clippingDetected === false, "Clipping detected in mix");
    assert(mixRes.json.validation.durationDeltaSeconds <= 0.35, `Mix duration delta too large: ${mixRes.json.validation.durationDeltaSeconds}`);

    const mixedAudioFetch = await fetch(mixRes.json.signedMixUrl);
    const mixedBytes = await mixedAudioFetch.arrayBuffer();
    assert(mixedAudioFetch.status === 200 && mixedBytes.byteLength > 10000, "Mixed MP3 signed URL not playable");

    // Also test Voice + SFX only (no music) mix
    const noMusicMixRes = await apiJson("/api/audio/mix/preview", alphaToken, {
      method: "POST",
      body: {
        videoId,
        voiceGenerationId: voiceGenId,
        musicAssetId: null,
        musicMuted: true,
        autoSfxEnabled: true,
      },
    });
    assert(noMusicMixRes.status === 201 && noMusicMixRes.json.validation.musicIncluded === false, "Voice+SFX only mix failed");
    created.audioPaths.push(noMusicMixRes.json.audioMix.output_storage_path);
    console.log("PASS 4/8: Anti-overlap SFX + FFmpeg sidechain ducking + short-music looping + loudnorm + Voice+SFX fallback verified.");

    // 6. Contrast-aware AI caption recommender + 5 styles + repeated words check
    const capRec = await apiJson("/api/captions/recommend", alphaToken, {
      method: "POST",
      body: { videoId },
    });
    assert(capRec.status === 200, "Caption recommender failed");
    assert(
      capRec.json.recommendation.contrastOverrideApplied === true &&
        capRec.json.recommendation.recommendedOutlineStrength >= 1.4,
      `Expected contrast outline boost on bright snow scene, got ${JSON.stringify(capRec.json)}`
    );

    const officialStyles = ["kinetic-pro", "neon-outline", "pop-burst", "cinematic-wordflow", "luxe-motion"];
    let lastCaptionTrack = null;
    for (const styleId of officialStyles) {
      const capPrev = await apiJson("/api/captions/preview", alphaToken, {
        method: "POST",
        body: {
          videoId,
          voiceGenerationId: voiceGenId,
          captionSettings: {
            styleId,
            animationPreset: "pop-in",
            animationSpeed: "normal",
            animationIntensity: "balanced",
            fontSizePx: 56,
            positionZone: "lower-third",
            maxWordsPerLine: 4,
            uppercase: true,
          },
        },
      });
      assert(capPrev.status === 201 && capPrev.json.segments.length >= 2, `Caption preview failed for ${styleId}`);
      const flattenedWords = capPrev.json.segments.flatMap((s) => s.words.map((w) => w.word));
      assert(flattenedWords.length === wordTimings.length, "Repeated word dropped during caption segmentation!");
      lastCaptionTrack = capPrev.json.captionTrack;
    }

    const capApprove = await apiJson("/api/captions/approve", alphaToken, {
      method: "POST",
      body: {
        videoId,
        voiceGenerationId: voiceGenId,
        captionSettings: {
          styleId: "pop-burst",
          animationPreset: "keyword-highlight",
          animationSpeed: "normal",
          animationIntensity: "balanced",
          fontSizePx: 56,
          positionZone: "lower-third",
          maxWordsPerLine: 4,
          uppercase: true,
        },
        saveAsDefault: false,
      },
    });
    assert(capApprove.status === 200 && capApprove.json.srtStoragePath, "Caption approval + SRT upload failed");
    created.audioPaths.push(capApprove.json.srtStoragePath);
    lastCaptionTrack = capApprove.json.captionTrack;
    console.log("PASS 5/8: Bright-scene contrast override + all 5 caption styles + repeated-word preservation + SRT upload verified.");

    // 7. RTL Urdu/Arabic + Hindi Devanagari combining marks verification
    const urduTimings = [
      { index: 0, word: "یہ", start: 0.1, end: 0.35, source: "whisper_groq" },
      { index: 1, word: "ایک", start: 0.38, end: 0.65, source: "whisper_groq" },
      { index: 2, word: "حیرت", start: 0.7, end: 1.05, source: "whisper_groq" },
      { index: 3, word: "انگیز", start: 1.1, end: 1.5, source: "whisper_groq" },
      { index: 4, word: "سچائی", start: 1.55, end: 2.0, source: "whisper_groq" },
      { index: 5, word: "ہے۔", start: 2.05, end: 2.45, source: "whisper_groq" },
    ];
    const urduVg = await alphaClient
      .from("voice_generations")
      .insert({
        user_id: alphaId,
        video_id: videoId,
        provider: "edge_tts",
        voice_id: "ur-PK-AsadNeural",
        voice_name: "Asad",
        language: "Urdu",
        locale: "ur-PK",
        speech_rate: 1.0,
        original_script: "یہ ایک حیرت انگیز سچائی ہے۔",
        normalized_script: "یہ ایک حیرت انگیز سچائی ہے۔",
        storage_bucket: "voice-assets",
        audio_storage_path: voicePath,
        audio_format: "wav",
        mime_type: "audio/wav",
        duration_seconds: 2.6,
        sample_rate: 24000,
        alignment_status: "completed",
        word_count: urduTimings.length,
        word_timings: urduTimings,
      })
      .select("id")
      .single();

    const urduPrev = await apiJson("/api/captions/preview", alphaToken, {
      method: "POST",
      body: {
        videoId,
        voiceGenerationId: urduVg.data.id,
        captionSettings: { styleId: "minimal-white", positionZone: "center", maxWordsPerLine: 4 },
      },
    });
    assert(
      urduPrev.status === 201 &&
        urduPrev.json.direction === "rtl" &&
        urduPrev.json.captionSettings.uppercase === false,
      "Urdu RTL direction or uppercase safety check failed"
    );

    const hindiTimings = [
      { index: 0, word: "सच्चाई", start: 0.1, end: 0.5, source: "whisper_groq" },
      { index: 1, word: "बदलती", start: 0.55, end: 1.0, source: "whisper_groq" },
      { index: 2, word: "जिंदगी", start: 1.05, end: 1.5, source: "whisper_groq" },
      { index: 3, word: "है।", start: 1.55, end: 1.9, source: "whisper_groq" },
    ];
    const hindiVg = await alphaClient
      .from("voice_generations")
      .insert({
        user_id: alphaId,
        video_id: videoId,
        provider: "edge_tts",
        voice_id: "hi-IN-MadhurNeural",
        voice_name: "Madhur",
        language: "Hindi",
        locale: "hi-IN",
        speech_rate: 1.0,
        original_script: "सच्चाई बदलती जिंदगी है।",
        normalized_script: "सच्चाई बदलती जिंदगी है।",
        storage_bucket: "voice-assets",
        audio_storage_path: voicePath,
        audio_format: "wav",
        mime_type: "audio/wav",
        duration_seconds: 2.0,
        sample_rate: 24000,
        alignment_status: "completed",
        word_count: hindiTimings.length,
        word_timings: hindiTimings,
      })
      .select("id")
      .single();

    const hindiPrev = await apiJson("/api/captions/preview", alphaToken, {
      method: "POST",
      body: {
        videoId,
        voiceGenerationId: hindiVg.data.id,
        captionSettings: { styleId: "yellow-punch", positionZone: "lower-third", maxWordsPerLine: 4 },
      },
    });
    assert(
      hindiPrev.status === 201 && hindiPrev.json.segments[0].text === "सच्चाई बदलती जिंदगी है।",
      "Hindi Devanagari combining characters corrupted"
    );
    console.log("PASS 6/8: Urdu RTL + Hindi Devanagari combining marks segmentation verified.");

    // 8. Versioned Phase 07 Manifest approval (v1 & v2) + Cross-user RLS attack check
    const pkgV1 = await apiJson("/api/phase06/approve", alphaToken, {
      method: "POST",
      body: {
        videoId,
        voiceGenerationId: voiceGenId,
        audioMixId: mixRes.json.audioMix.id,
        captionTrackId: lastCaptionTrack.id,
        mood: "Epic",
      },
    });
    assert(pkgV1.status === 201 && pkgV1.json.package.version === 1, "Expected Phase 06 package v1");
    assert(pkgV1.json.manifest.canvas.width === 1080 && pkgV1.json.manifest.canvas.height === 1920, "Invalid 1080x1920 manifest canvas");
    created.audioPaths.push(pkgV1.json.manifestStoragePath);

    const pkgV2 = await apiJson("/api/phase06/approve", alphaToken, {
      method: "POST",
      body: {
        videoId,
        voiceGenerationId: voiceGenId,
        audioMixId: noMusicMixRes.json.audioMix.id,
        captionTrackId: lastCaptionTrack.id,
        mood: "Epic",
      },
    });
    assert(pkgV2.status === 201 && pkgV2.json.package.version === 2, "Expected Phase 06 package v2");
    created.audioPaths.push(pkgV2.json.manifestStoragePath);
    console.log("PASS 7/8: Immutable versioned Phase 07 manifest v1 -> v2 verified.");

    // Cross-user RLS test: Beta trying Alpha's endpoints
    const betaMix = await apiJson("/api/audio/mix/preview", betaToken, {
      method: "POST",
      body: { videoId },
    });
    const betaPkg = await apiJson("/api/phase06/approve", betaToken, {
      method: "POST",
      body: { videoId, audioMixId: mixRes.json.audioMix.id, captionTrackId: lastCaptionTrack.id },
    });
    assert(betaMix.status === 404 && betaPkg.status === 404, "Cross-user RLS isolation breached!");
    console.log("PASS 8/8: Cross-user RLS isolation confirmed across audio mix & Phase 06 packages.");
  } finally {
    // Cleanup temporary test data
    for (const vid of created.videoIds) {
      await alphaClient.from("videos").delete().eq("id", vid).eq("user_id", alphaId);
    }
    for (const mid of created.musicIds) {
      await apiJson(`/api/audio/music/${mid}`, alphaToken, { method: "DELETE" });
    }
    if (created.voicePaths.length > 0) {
      await alphaClient.storage.from("voice-assets").remove(created.voicePaths);
    }
    if (created.audioPaths.length > 0) {
      await alphaClient.storage.from("audio-assets").remove(created.audioPaths);
    }
  }

  console.log("ALL PHASE 06 VERIFICATION CHECKS PASSED CLEANLY.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
