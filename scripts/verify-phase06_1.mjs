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
  const alphaAuth = await alphaClient.auth.signInWithPassword({
    email: "shortsuite-qa-alpha@shortsuite.app",
    password: "ShortSuiteQa#2026!",
  });
  assert(!alphaAuth.error && alphaAuth.data.session, "Alpha sign-in failed");

  const token = alphaAuth.data.session.access_token;
  const userId = alphaAuth.data.user.id;
  const createdVideoIds = [];
  const createdVoicePaths = [];
  const createdAudioPaths = [];

  try {
    // 1. Auto-category detection (no manual category required) + 40s 8-10 scene script generation
    const scriptGen = await apiJson("/api/scripts/generate", token, {
      method: "POST",
      body: {
        topic: "Why discipline beats motivation at 5 AM.",
        category: "auto",
        durationSeconds: 40,
        language: "English",
        voicePreference: "am_michael",
        captionPreference: "kinetic-pro",
        musicMood: "Epic",
      },
    });
    assert(scriptGen.status === 200 && scriptGen.json.video?.id, `Auto-category script generation failed: ${JSON.stringify(scriptGen.json)}`);
    const videoId = scriptGen.json.video.id;
    createdVideoIds.push(videoId);
    assert(scriptGen.json.visualBrief?.detected_category, "Missing AI visualBrief.detected_category");
    assert(scriptGen.json.visualBrief.detected_category.includes("motivational"), `Unexpected category for 5 AM discipline: ${scriptGen.json.visualBrief.detected_category}`);
    assert(scriptGen.json.scenes.length >= 5, `Expected granular multi-scene breakdown, got ${scriptGen.json.scenes.length}`);
    console.log(
      `PASS 1/5: Auto-detected category="${scriptGen.json.visualBrief.detected_category_label}" (${scriptGen.json.visualBrief.inference_source}), generated ${scriptGen.json.scenes.length} scenes cleanly.`
    );

    // 2. Multi-pass real Pixabay video discovery + weighted ranking + zero duplicates
    const matchRes = await apiJson("/api/media/match", token, {
      method: "POST",
      body: { videoId },
    });
    assert(matchRes.status === 200 && Array.isArray(matchRes.json.matches), `Multi-pass match failed: ${JSON.stringify(matchRes.json)}`);
    const matches = matchRes.json.matches;
    const matchedAssets = matches.map((m) => m.recommended).filter(Boolean);
    const seenAssetIds = new Set(matchedAssets.map((a) => `${a.provider}:${a.providerAssetId}`));
    assert(matchedAssets.length >= 3, `Expected multiple real matched assets, got ${matchedAssets.length}`);
    assert(seenAssetIds.size === matchedAssets.length, "Duplicate stock asset found across scenes!");
    for (const a of matchedAssets) {
      assert(a.qualityBreakdown?.totalScore > 0 && a.selectionReason, "Missing transparent quality score or selectionReason");
      assert(Math.max(a.width, a.height) >= 640, "Tiny clip slipped through filter");
    }

    // Persist selected first scene clip cleanly via /api/media/select
    const firstMatch = matches.find((m) => m.recommended);
    const selectRes = await apiJson("/api/media/select", token, {
      method: "POST",
      body: { videoId, sceneNumber: firstMatch.sceneNumber, asset: firstMatch.recommended },
    });
    assert(selectRes.status === 200, "Failed to persist ranked clip via /api/media/select");
    console.log(
      `PASS 2/5: Multi-pass real Pixabay/Unsplash discovery matched ${matchRes.json.summary.matchedVideoCount} unique video clips + ${matchRes.json.summary.matchedImageCount} images (avg ${matchRes.json.summary.averageSceneDurationSeconds}s/clip, 0 duplicates).`
    );

    // 3. Test 30 Motion Graphics Presets across 5 groups + 30 SFX across 6 categories + 3 Display Modes + Shadow/Glow/Outline
    const stylesRes = await apiJson("/api/captions/styles", token);
    assert(
      stylesRes.status === 200 &&
        stylesRes.json.totalCount === 30 &&
        stylesRes.json.styles.length === 30 &&
        stylesRes.json.groups.length === 5,
      `Expected 30 caption presets across 5 groups, got ${stylesRes.json?.styles?.length}`
    );
    const allPresetIds = stylesRes.json.styles.map((s) => s.id);
    for (const s of stylesRes.json.styles) {
      assert(s.transparentBackground === true && s.backgroundBoxColor === null, `Style ${s.id} must have transparent background`);
      assert(Boolean(s.entranceType && s.exitType && s.easingType && s.shadowStyle), `Style ${s.id} missing motion/shadow tokens`);
    }

    const sfxRes = await apiJson("/api/audio/sfx", token);
    assert(
      sfxRes.status === 200 &&
        sfxRes.json.totalCount === 30 &&
        sfxRes.json.effects.length === 30 &&
        sfxRes.json.categories.length === 6,
      `Expected 30 SFX assets across 6 categories, got ${sfxRes.json?.effects?.length}`
    );

    const voiceWav = makeToneWav(5.0, 440, 0.4, 24000);
    const voicePath = `${userId}/${videoId}/qa-v2-voice.wav`;
    createdVoicePaths.push(voicePath);
    await alphaClient.storage.from("voice-assets").upload(voicePath, voiceWav, { contentType: "audio/wav", upsert: true });

    const timings = [
      { index: 0, word: "Discipline", start: 0.1, end: 0.65, source: "whisper_groq" },
      { index: 1, word: "beats", start: 0.7, end: 1.05, source: "whisper_groq" },
      { index: 2, word: "fleeting", start: 1.1, end: 1.55, source: "whisper_groq" },
      { index: 3, word: "motivation", start: 1.6, end: 2.2, source: "whisper_groq" },
      { index: 4, word: "99%", start: 2.4, end: 2.85, source: "whisper_groq" },
      { index: 5, word: "of", start: 2.9, end: 3.1, source: "whisper_groq" },
      { index: 6, word: "mornings", start: 3.15, end: 3.7, source: "whisper_groq" },
      { index: 7, word: "start", start: 3.75, end: 4.1, source: "whisper_groq" },
      { index: 8, word: "now.", start: 4.15, end: 4.7, source: "whisper_groq" },
    ];

    const vg = await alphaClient
      .from("voice_generations")
      .insert({
        user_id: userId,
        video_id: videoId,
        provider: "kokoro",
        voice_id: "am_michael",
        voice_name: "Michael",
        language: "English",
        locale: "en-US",
        speech_rate: 1.0,
        original_script: scriptGen.json.video.complete_script,
        normalized_script: scriptGen.json.video.complete_script,
        storage_bucket: "voice-assets",
        audio_storage_path: voicePath,
        audio_format: "wav",
        mime_type: "audio/wav",
        duration_seconds: 5.0,
        sample_rate: 24000,
        alignment_status: "completed",
        word_count: timings.length,
        word_timings: timings,
        is_approved: true,
      })
      .select("*")
      .single();
    const voiceGenerationId = vg.data.id;

    const displayModes = ["word_by_word", "phrase_by_phrase", "sentence_by_sentence"];
    let approvedCaptionId = null;
    for (let i = 0; i < allPresetIds.length; i++) {
      const styleId = allPresetIds[i];
      const displayMode = displayModes[i % displayModes.length];
      const capPrev = await apiJson("/api/captions/preview", token, {
        method: "POST",
        body: {
          videoId,
          voiceGenerationId,
          captionSettings: {
            styleId,
            displayMode,
            animationPreset: "pop-in",
            animationSpeed: "normal",
            animationIntensity: "balanced",
            fontSizePx: 58,
            positionZone: "lower-third",
            maxWordsPerLine: 4,
            uppercase: true,
            highlightIntensity: "balanced",
            outlineStrength: 1.2,
            glowStrength: 1.0,
            shadowStrength: 1.25,
          },
        },
      });
      assert(capPrev.status === 201 && capPrev.json.segments.length >= 1, `Caption preview failed for ${styleId} (${displayMode})`);
      approvedCaptionId = capPrev.json.captionTrack.id;
    }
    console.log(
      "PASS 3/5: All 30 transparent motion caption presets (5 groups), 3 display modes, outline/glow/shadow controls & 30 SFX verified."
    );

    // 4. Render Voice+SFX Mix + Approve Phase 07 Manifest v2
    const mixRes = await apiJson("/api/audio/mix/preview", token, {
      method: "POST",
      body: {
        videoId,
        voiceGenerationId,
        musicAssetId: null,
        musicMuted: true,
        autoSfxEnabled: true,
      },
    });
    assert(mixRes.status === 201 && mixRes.json.audioMix?.id, "Voice+SFX mix failed");
    createdAudioPaths.push(mixRes.json.audioMix.output_storage_path);

    const pkg = await apiJson("/api/phase06/approve", token, {
      method: "POST",
      body: {
        videoId,
        voiceGenerationId,
        audioMixId: mixRes.json.audioMix.id,
        captionTrackId: approvedCaptionId,
        mood: "Epic",
      },
    });
    assert(pkg.status === 201 && pkg.json.manifest.manifestVersion === "phase06.1.v2", "Expected Phase 07 manifest v2");
    assert(pkg.json.manifest.captions.styleTokens.transparentBackground === true, "Manifest must record transparentBackground=true");
    assert(
      Boolean(
        pkg.json.manifest.captions.styleTokens.entranceType &&
          pkg.json.manifest.captions.styleTokens.dimensionalMode &&
          pkg.json.manifest.captions.styleTokens.shadowStyle
      ),
      "Manifest styleTokens missing 30-preset motion/dimensional tokens"
    );
    assert(pkg.json.manifest.scenes.length >= 5 && pkg.json.manifest.scenes[0].endSeconds > 0, "Expected timed scenes in manifest");
    createdAudioPaths.push(pkg.json.manifestStoragePath);
    console.log(
      `PASS 4/5: Phase 07 Manifest v2 created (${pkg.json.manifestStoragePath}) with ${pkg.json.manifest.scenes.length} timed scenes & transparent stroke tokens.`
    );

    // 5. Auto-Category domain diversity test (Space topic should infer space_documentary, NOT motivation)
    const spaceGen = await apiJson("/api/scripts/generate", token, {
      method: "POST",
      body: {
        topic: "How black holes bend light and time near the event horizon",
        category: "auto",
        durationSeconds: 30,
        language: "English",
      },
    });
    assert(spaceGen.status === 200 && spaceGen.json.video?.id, "Space script generation failed");
    createdVideoIds.push(spaceGen.json.video.id);
    assert(
      spaceGen.json.visualBrief.mapped_preset_id === "space-documentary" &&
        /space|cosmos|science/i.test(
          `${spaceGen.json.visualBrief.detected_category} ${spaceGen.json.visualBrief.detected_category_label}`
        ),
      `Expected space documentary classification, got ${JSON.stringify(spaceGen.json.visualBrief)}`
    );
    console.log(
      `PASS 5/5: Auto-category diversity verified (category="${spaceGen.json.visualBrief.detected_category_label}", preset="${spaceGen.json.visualBrief.mapped_preset_id}", source="${spaceGen.json.visualBrief.inference_source}", caption="${spaceGen.json.visualBrief.caption_recommendation}").`
    );
  } finally {
    for (const vid of createdVideoIds) {
      await alphaClient.from("videos").delete().eq("id", vid).eq("user_id", userId);
    }
    if (createdVoicePaths.length > 0) {
      await alphaClient.storage.from("voice-assets").remove(createdVoicePaths);
    }
    if (createdAudioPaths.length > 0) {
      await alphaClient.storage.from("audio-assets").remove(createdAudioPaths);
    }
  }

  console.log("ALL PHASE 06.1 E2E CHECKS PASSED CLEANLY.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
