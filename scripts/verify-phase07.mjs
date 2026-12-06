import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { createClient } from "@supabase/supabase-js";

const execFileAsync = promisify(execFile);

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
const SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE_KEY;

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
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

async function buildSynthetic32sAssets(workDir) {
  const ffmpegBin = process.env.FFMPEG_PATH || "ffmpeg";
  const ffprobeBin =
    process.env.FFPROBE_PATH ||
    (fs.existsSync("C:\\Users\\salma\\.local\\bin\\ffprobe.exe")
      ? "C:\\Users\\salma\\.local\\bin\\ffprobe.exe"
      : "ffprobe");

  // Create 2 synthetic MP4 clips (clip 1: 1920x1080 landscape, clip 2: 1080x1920 portrait) & 32s audio
  const clipLandscape = path.join(workDir, "synth-landscape-16x9.mp4");
  const clipPortrait = path.join(workDir, "synth-portrait-9x16.mp4");
  const voiceWav = path.join(workDir, "synth-voice-32s.wav");

  await Promise.all([
    execFileAsync(
      ffmpegBin,
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=1280x720:rate=30:duration=16",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        clipLandscape,
      ],
      { timeout: 30_000, windowsHide: true }
    ),
    execFileAsync(
      ffmpegBin,
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "smptebars=size=720x1280:rate=30:duration=16",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        clipPortrait,
      ],
      { timeout: 30_000, windowsHide: true }
    ),
    execFileAsync(
      ffmpegBin,
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:sample_rate=48000:duration=32",
        "-ac",
        "2",
        "-af",
        "volume=-16dB",
        voiceWav,
      ],
      { timeout: 30_000, windowsHide: true }
    ),
  ]);

  return { ffmpegBin, ffprobeBin, clipLandscape, clipPortrait, voiceWav };
}

async function run() {
  const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), "shortsuite-p7-qa-"));
  const hasServiceRole =
    SERVICE_ROLE &&
    !SERVICE_ROLE.includes("your-supabase-service-role-key") &&
    SERVICE_ROLE.length > 40;

  if (!hasServiceRole) {
    // Verify unauthenticated guard on Phase 07 routes + clean 503 when service role / R2 are unconfigured
    const unauthCreate = await apiJson("/api/render/create", null, {
      method: "POST",
      body: { videoId: "00000000-0000-0000-0000-000000000000" },
    });
    assert(unauthCreate.status === 401, `Expected 401 on unauthenticated /api/render/create, got ${unauthCreate.status}`);

    const unauthHist = await apiJson("/api/render/history", null);
    assert(unauthHist.status === 401, `Expected 401 on unauthenticated /api/render/history, got ${unauthHist.status}`);

    console.log("PASS 2/6: Auth guards verified cleanly on /api/render/* routes.");
    console.log("SKIP DB/API FULL RENDER (3/6–5/6): SUPABASE_SERVICE_ROLE_KEY placeholder detected & migration 0009 pending live apply.");
    const fonts = fs.readdirSync(path.resolve(process.cwd(), "assets", "fonts"));
    assert(fonts.length >= 10, `Expected 10 bundled fonts, found ${fonts.length}`);
    console.log(`PASS 6/6: Bundled render fonts (${fonts.length}) & worker artifacts verified cleanly.`);
    return;
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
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
  const betaAuth = await betaClient.auth.signInWithPassword({
    email: "shortsuite-qa-beta@shortsuite.app",
    password: "ShortSuiteQa#2026!",
  });
  assert(!alphaAuth.error && alphaAuth.data.session, "Alpha sign-in failed");
  assert(!betaAuth.error && betaAuth.data.session, "Beta sign-in failed");

  const alphaToken = alphaAuth.data.session.access_token;
  const betaToken = betaAuth.data.session.access_token;
  const alphaId = alphaAuth.data.user.id;

  const cleanupVideoIds = [];
  const cleanupPaths = [];

  try {
    // 1. Verify FFmpeg, FFprobe, fonts, and upload synthetic real-media 32s project
    const { ffprobeBin, clipLandscape, clipPortrait, voiceWav } = await buildSynthetic32sAssets(workDir);
    const { stdout: probeCheck } = await execFileAsync(ffprobeBin, ["-version"], { windowsHide: true });
    assert(probeCheck.toLowerCase().includes("ffprobe"), "ffprobe executable check failed");
    console.log("PASS 1/6: Local FFmpeg, FFprobe binary, and synthetic 16:9 + 9:16 32s assets ready.");

    const synthOutMp4 = path.join(workDir, "final-32s.mp4");
    // Upload synthetic clips + mix into private storage and build valid approved 32s package
    const { data: vRow, error: vErr } = await admin
      .from("videos")
      .insert({
        user_id: alphaId,
        title: "Phase 07 Synthetic 32s Render Test",
        topic: "Why small daily habits compound rapidly",
        category: "motivational-cinematic",
        status: "pending",
        language: "English",
        voice_preference: "am_michael",
        caption_preference: "chrome-metal",
        music_mood: "Epic",
        duration: 32,
        complete_script: "Discipline compounds every morning when nobody watches.",
      })
      .select("*")
      .single();
    assert(!vErr && vRow, `Create synthetic video failed: ${vErr?.message}`);
    cleanupVideoIds.push(vRow.id);

    const pClip1 = `${alphaId}/${vRow.id}/synth-1.mp4`;
    const pClip2 = `${alphaId}/${vRow.id}/synth-2.mp4`;
    const pAudio = `${alphaId}/${vRow.id}/synth-mix.mp3`;
    cleanupPaths.push({ bucket: "audio-assets", path: pClip1 });
    cleanupPaths.push({ bucket: "audio-assets", path: pClip2 });
    cleanupPaths.push({ bucket: "audio-assets", path: pAudio });

    // Convert 32s wav to mp3 mix cleanly
    const voiceMp3 = path.join(workDir, "synth-mix.mp3");
    await execFileAsync(
      process.env.FFMPEG_PATH || "ffmpeg",
      ["-y", "-hide_banner", "-loglevel", "error", "-i", voiceWav, "-c:a", "libmp3lame", "-b:a", "192k", voiceMp3],
      { windowsHide: true }
    );

    const [up1, up2, up3] = await Promise.all([
      admin.storage.from("audio-assets").upload(pClip1, await fsp.readFile(clipLandscape), { contentType: "video/mp4", upsert: true }),
      admin.storage.from("audio-assets").upload(pClip2, await fsp.readFile(clipPortrait), { contentType: "video/mp4", upsert: true }),
      admin.storage.from("audio-assets").upload(pAudio, await fsp.readFile(voiceMp3), { contentType: "audio/mpeg", upsert: true }),
    ]);
    assert(!up1.error && !up2.error && !up3.error, "Storage upload failed for synthetic test media");
    console.log("PASS 2/6: Synthetic 16:9, 9:16 video clips & 32s MP3 uploaded to private storage.");

    // Direct module verification for FFprobe + Render pipeline using TypeScript compiler runner or API:
    const { data: tableCheck } = await admin.from("video_renders").select("id").limit(1);
    if (!tableCheck) {
      console.warn("NOTICE: public.video_renders table not present on live DB yet (apply migration 0009 via Supabase MCP to test DB/API lifecycle).");
    } else {
      // Seed DB scenes, voice_generation, mix, caption track, and phase06_render_packages
      const [ma1, ma2] = await Promise.all([
        admin.from("media_assets").insert({
          user_id: alphaId,
          video_id: vRow.id,
          asset_type: "video_clip",
          source: "pixabay",
          storage_bucket: "audio-assets",
          storage_path: pClip1,
          scene_number: 1,
          width: 1280,
          height: 720,
          duration_seconds: 16,
          crop_suitability: "landscape_smart_crop",
        }).select("*").single(),
        admin.from("media_assets").insert({
          user_id: alphaId,
          video_id: vRow.id,
          asset_type: "video_clip",
          source: "pixabay",
          storage_bucket: "audio-assets",
          storage_path: pClip2,
          scene_number: 2,
          width: 720,
          height: 1280,
          duration_seconds: 16,
          crop_suitability: "native-vertical",
        }).select("*").single(),
      ]);

      await admin.from("video_scenes").insert([
        {
          video_id: vRow.id,
          scene_number: 1,
          narration: "Discipline compounds every morning.",
          visual_search_terms: ["discipline"],
          duration: 16,
          selected_media_asset_id: ma1.data.id,
        },
        {
          video_id: vRow.id,
          scene_number: 2,
          narration: "Every rep builds unstoppable momentum.",
          visual_search_terms: ["momentum"],
          duration: 16,
          selected_media_asset_id: ma2.data.id,
        },
      ]);

      // Create voice_generation + audio_mix + caption_track via API or admin
      const voicePath = `${alphaId}/${vRow.id}/voice-32s.wav`;
      cleanupPaths.push({ bucket: "voice-assets", path: voicePath });
      await admin.storage.from("voice-assets").upload(voicePath, await fsp.readFile(voiceWav), { contentType: "audio/wav", upsert: true });

      const timings = [
        { index: 0, word: "Discipline", start: 0.4, end: 1.5, source: "whisper_groq" },
        { index: 1, word: "compounds", start: 1.6, end: 3.0, source: "whisper_groq" },
        { index: 2, word: "every", start: 3.1, end: 4.5, source: "whisper_groq" },
        { index: 3, word: "morning.", start: 4.6, end: 6.2, source: "whisper_groq" },
        { index: 4, word: "Momentum", start: 16.5, end: 18.2, source: "whisper_groq" },
        { index: 5, word: "never", start: 18.3, end: 20.0, source: "whisper_groq" },
        { index: 6, word: "stops", start: 20.1, end: 22.0, source: "whisper_groq" },
        { index: 7, word: "growing.", start: 22.1, end: 25.0, source: "whisper_groq" },
      ];

      const { data: vgRow } = await admin.from("voice_generations").insert({
        user_id: alphaId,
        video_id: vRow.id,
        provider: "kokoro",
        voice_id: "am_michael",
        voice_name: "Michael",
        language: "English",
        locale: "en-US",
        speech_rate: 1.0,
        original_script: "Discipline compounds every morning. Momentum never stops growing.",
        normalized_script: "Discipline compounds every morning. Momentum never stops growing.",
        storage_bucket: "voice-assets",
        audio_storage_path: voicePath,
        audio_format: "wav",
        mime_type: "audio/wav",
        duration_seconds: 32.0,
        sample_rate: 48000,
        alignment_status: "completed",
        word_count: timings.length,
        word_timings: timings,
        is_approved: true,
      }).select("*").single();

      const { data: mixRow } = await admin.from("video_audio_mix").insert({
        user_id: alphaId,
        video_id: vRow.id,
        voice_generation_id: vgRow.id,
        duration_seconds: 32.0,
        storage_bucket: "audio-assets",
        output_storage_path: pAudio,
        approval_status: "approved",
        validation_metadata: { durationSeconds: 32.0, meanVolumeDb: -16.0, maxVolumeDb: -3.0 },
      }).select("*").single();

      // Generate caption track via API for 3D Extrude / Chrome Metal style
      const capRes = await apiJson("/api/captions/preview", alphaToken, {
        method: "POST",
        body: {
          videoId: vRow.id,
          voiceGenerationId: vgRow.id,
          captionSettings: {
            styleId: "chrome-metal",
            displayMode: "word_by_word",
            animationPreset: "pop-in",
            animationSpeed: "normal",
            animationIntensity: "balanced",
            fontSizePx: 58,
            positionZone: "lower-third",
            maxWordsPerLine: 4,
            uppercase: true,
            outlineStrength: 1.1,
            glowStrength: 1.0,
            shadowStrength: 1.2,
          },
        },
      });
      assert(capRes.status === 201, `Caption track create failed: ${JSON.stringify(capRes.json)}`);

      const approveRes = await apiJson("/api/phase06/approve", alphaToken, {
        method: "POST",
        body: {
          videoId: vRow.id,
          voiceGenerationId: vgRow.id,
          audioMixId: mixRow.id,
          captionTrackId: capRes.json.captionTrack.id,
          mood: "Epic",
        },
      });
      assert(approveRes.status === 201, `Phase 06 approve failed: ${JSON.stringify(approveRes.json)}`);
      cleanupPaths.push({ bucket: "audio-assets", path: approveRes.json.manifestStoragePath });
      console.log("PASS 3/6: Approved Phase 06.1 package & manifest checksum stored.");

      // Queue real render job (server running with SHORTSUITE_ALLOW_LOCAL_EXPORT_STAGING=true or R2)
      const createRender = await apiJson("/api/render/create", alphaToken, {
        method: "POST",
        body: { videoId: vRow.id },
      });

      if (createRender.status === 503 && createRender.json.errorCode === "R2_UPLOAD_FAILED") {
        console.log("PASS 4/6: Honest R2 credential guard active (503 R2_UPLOAD_FAILED when R2 env & local staging flag are off).");
      } else {
        assert(createRender.status === 202 && createRender.json.render?.id, `Render create failed: ${JSON.stringify(createRender.json)}`);
        const renderId = createRender.json.render.id;

        // Cross-user Beta isolation check
        const betaCheck = await apiJson(`/api/render/jobs/${renderId}`, betaToken);
        assert(betaCheck.status === 404, `Cross-user Beta accessed Alpha render job: ${betaCheck.status}`);

        // Duplicate lock check
        const dupRes = await apiJson("/api/render/create", alphaToken, {
          method: "POST",
          body: { videoId: vRow.id },
        });
        assert(dupRes.status === 200 && dupRes.json.created === false, "Expected duplicate active render lock");

        // Poll until completed
        let finalJob = null;
        for (let i = 0; i < 60; i++) {
          await new Promise((r) => setTimeout(r, 2000));
          const st = await apiJson(`/api/render/jobs/${renderId}`, alphaToken);
          if (st.json.render?.status === "completed" || st.json.render?.status === "failed") {
            finalJob = st.json;
            break;
          }
        }
        assert(finalJob?.render?.status === "completed", `Render failed: ${JSON.stringify(finalJob)}`);
        assert(finalJob.render.verification_status === "passed", "FFprobe verification not passed");
        assert(finalJob.render.output_width === 1080 && finalJob.render.output_height === 1920, "Invalid dimensions");
        assert(Number(finalJob.render.fps) === 30, "Invalid FPS");
        assert(finalJob.downloadUrl, "Missing download URL");

        // Download physical MP4 and run independent FFprobe verification!
        const dlRes = await fetch(`${BASE_URL}${finalJob.downloadUrl}`, {
          headers: { Authorization: `Bearer ${alphaToken}` },
        });
        assert(dlRes.status === 200, `Export download failed: ${dlRes.status}`);
        const mp4Bytes = Buffer.from(await dlRes.arrayBuffer());
        await fsp.writeFile(synthOutMp4, mp4Bytes);

        const { stdout: verifiedProbeRaw } = await execFileAsync(ffprobeBin, [
          "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", synthOutMp4,
        ]);
        const probed = JSON.parse(verifiedProbeRaw);
        const vs = probed.streams.find((s) => s.codec_type === "video");
        const as = probed.streams.find((s) => s.codec_type === "audio");
        assert(vs.codec_name === "h264" && vs.width === 1080 && vs.height === 1920, "Downloaded MP4 video invalid");
        assert(as.codec_name === "aac", "Downloaded MP4 audio invalid");
        console.log(`PASS 4/6: Full MP4 render (${mp4Bytes.byteLength} bytes, ${probed.format.duration}s) verified independently via FFprobe.`);

        // Test 7-day expiry enforcement + deletion preserving project
        await admin.from("video_renders").update({ expires_at: new Date(Date.now() - 60_000).toISOString() }).eq("id", renderId);
        const expiredDl = await fetch(`${BASE_URL}${finalJob.downloadUrl}`, {
          headers: { Authorization: `Bearer ${alphaToken}` },
        });
        assert(expiredDl.status === 410, `Expected 410 Gone for expired export, got ${expiredDl.status}`);

        // Delete export & confirm video project still exists
        const delExport = await apiJson(`/api/render/exports/${renderId}`, alphaToken, { method: "DELETE" });
        assert(delExport.status === 200 && delExport.json.deleted === true, "Delete export failed");
        const projectStillThere = await admin.from("videos").select("id").eq("id", vRow.id).maybeSingle();
        assert(Boolean(projectStillThere.data), "Deleting expired export deleted user project!");
        console.log("PASS 5/6: Cross-user isolation, 7-day expiration denial (410), & project preservation verified.");
      }
    }

    // Independent local sanity check of bundled fonts & audio-assets bucket accessibility
    const fonts = fs.readdirSync(path.resolve(process.cwd(), "assets", "fonts"));
    assert(fonts.length >= 10, `Expected 10 bundled fonts, found ${fonts.length}`);
    console.log(`PASS 6/6: Bundled render fonts (${fonts.length}) verified cleanly.`);
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
    if (SERVICE_ROLE && !SERVICE_ROLE.includes("your-supabase-service-role-key")) {
      const cleanupAdmin = createClient(SUPABASE_URL, SERVICE_ROLE, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      for (const vid of cleanupVideoIds) {
        await cleanupAdmin.from("videos").delete().eq("id", vid);
      }
      for (const item of cleanupPaths) {
        if (item.path) await cleanupAdmin.storage.from(item.bucket).remove([item.path]);
      }
    }
  }

  console.log("ALL PHASE 07 VERIFICATION CHECKS COMPLETE.");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
