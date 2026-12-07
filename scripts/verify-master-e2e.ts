import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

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

const BASE_URL = "http://127.0.0.1:3000";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const FFMPEG = process.env.FFMPEG_PATH?.trim() || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH?.trim() || "ffprobe";

async function waitForServerReady() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // Wait for Next.js start
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Local Next.js server did not become healthy on port 3000.");
}

async function main() {
  await waitForServerReady();
  console.log("Server ready on", BASE_URL);

  // 1. Authenticate real QA creator account
  const authRes = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "shortsuite-qa-alpha@shortsuite.app",
      password: "ShortSuiteQa#2026!",
    }),
  });
  const authJson = (await authRes.json()) as { access_token?: string };
  assert.ok(authRes.ok && authJson.access_token, "QA sign-in failed");
  const token = authJson.access_token;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  // 2. Verify Admin Diagnostics authorization boundaries
  const [diagUnauth, diagNonAdminGet, diagNonAdminPost] = await Promise.all([
    fetch(`${BASE_URL}/api/admin/diagnostics`),
    fetch(`${BASE_URL}/api/admin/diagnostics`, { headers: { Authorization: `Bearer ${token}` } }),
    fetch(`${BASE_URL}/api/admin/diagnostics`, {
      method: "POST",
      headers,
      body: JSON.stringify({ target: "gemini" }),
    }),
  ]);
  assert.equal(diagUnauth.status, 401);
  assert.equal(diagNonAdminGet.status, 403);
  assert.equal(diagNonAdminPost.status, 403);
  console.log("PASS Admin diagnostics RBAC (401 unauth, 403 non-admin)");

  // 3. Verify Voice Preview (Kokoro + Edge TTS)
  const [kokoroPrev, edgePrev] = await Promise.all([
    fetch(`${BASE_URL}/api/voice/preview`, {
      method: "POST",
      headers,
      body: JSON.stringify({ voiceId: "am_michael", speechRate: 1.0 }),
    }),
    fetch(`${BASE_URL}/api/voice/preview`, {
      method: "POST",
      headers,
      body: JSON.stringify({ voiceId: "en-US-AndrewNeural", speechRate: 1.0 }),
    }),
  ]);
  assert.equal(kokoroPrev.status, 200, `Kokoro preview failed: ${kokoroPrev.status}`);
  assert.equal(edgePrev.status, 200, `Edge preview failed: ${edgePrev.status}`);
  const kokoroBytes = await kokoroPrev.arrayBuffer();
  const edgeBytes = await edgePrev.arrayBuffer();
  assert.ok(kokoroBytes.byteLength > 5000);
  assert.ok(edgeBytes.byteLength > 4000);
  console.log(
    `PASS Voice previews: kokoro=${kokoroBytes.byteLength}B (provider=${kokoroPrev.headers.get("x-voice-provider")}), edge=${edgeBytes.byteLength}B (provider=${edgePrev.headers.get("x-voice-provider")})`
  );

  // 4. Full End-to-End Short Generation
  let videoId: string | null = null;
  try {
    const startRes = await fetch(`${BASE_URL}/api/create-short/start`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        topic: "Why ancient Egyptian honey remains edible after three thousand years",
        durationSeconds: 30,
        captionStyleId: "shani-red-glow",
      }),
    });
    const startJson = (await startRes.json()) as { video?: { id?: string } };
    assert.equal(startRes.status, 201);
    videoId = startJson.video?.id ?? null;
    assert.ok(videoId, "Missing video id from /start");
    console.log("1. Created draft:", videoId);

    const scriptRes = await fetch(`${BASE_URL}/api/create-short/${videoId}/generate-script`, {
      method: "POST",
      headers,
      body: JSON.stringify({}),
    });
    const scriptJson = (await scriptRes.json()) as {
      video?: { detected_category?: string; hook?: string };
      scenes?: unknown[];
    };
    assert.equal(scriptRes.status, 200);
    assert.ok((scriptJson.scenes?.length ?? 0) >= 4, "Too few generated scenes");
    console.log(
      `2. Script ready: category=${scriptJson.video?.detected_category}, scenes=${scriptJson.scenes?.length}`
    );

    const approveRes = await fetch(`${BASE_URL}/api/create-short/${videoId}/approve`, {
      method: "POST",
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(approveRes.status, 200);

    const prodRes = await fetch(`${BASE_URL}/api/create-short/${videoId}/start-production`, {
      method: "POST",
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(prodRes.status, 202, `start-production HTTP ${prodRes.status}`);
    console.log("3. Production started (202), polling real stages...");

    type StatusPollPayload = {
      overallStage?: string;
      overallProgress?: number;
      matchedScenesCount?: number;
      scenesCount?: number;
      voiceReady?: boolean;
      audioMixReady?: boolean;
      audioMixDetails?: {
        musicIncluded?: boolean;
        sfxCountApplied?: number;
        meanVolumeDb?: number | null;
      } | null;
      captionsReady?: boolean;
      pipelineJob?: { error_message?: string | null; current_step?: string | null } | null;
      renderJob?: { safe_error_message?: string | null; error_code?: string | null } | null;
      result?: {
        renderId: string;
        downloadUrl: string;
        width: number;
        height: number;
        fps: number;
        durationSeconds: number;
        fileSizeBytes: number;
      } | null;
    };
    let finalPayload: StatusPollPayload | null = null;

    let lastLogLine = "";
    const deadline = Date.now() + 300_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2500));
      let stRes: Response;
      try {
        stRes = await fetch(`${BASE_URL}/api/create-short/${videoId}/status`, {
          headers: { Authorization: `Bearer ${token}`, Connection: "close" },
        });
      } catch (pollErr) {
        console.log("  Transient poll hiccup (retrying):", pollErr instanceof Error ? pollErr.message : String(pollErr));
        continue;
      }
      if (!stRes.ok) {
        console.log(`  Non-OK poll HTTP ${stRes.status} (retrying)`);
        continue;
      }
      const st = (await stRes.json()) as StatusPollPayload;
      const line = `  [${new Date().toISOString().slice(11, 19)}] stage=${st.overallStage} progress=${st.overallProgress}% step=${st.pipelineJob?.current_step ?? ""}`;
      if (line !== lastLogLine) {
        console.log(line);
        lastLogLine = line;
      }
      if (st.overallStage === "completed" && st.result) {
        finalPayload = st;
        break;
      }
      if (st.overallStage === "failed" || st.overallStage === "cancelled") {
        throw new Error(
          `Pipeline failed at ${st.overallStage}: ${st.pipelineJob?.error_message || st.renderJob?.safe_error_message || "unknown"}`
        );
      }
    }

    assert.ok(finalPayload?.result, "Timed out waiting for E2E MP4 completion.");
    assert.equal(finalPayload.voiceReady, true);
    assert.equal(finalPayload.audioMixReady, true);
    assert.equal(finalPayload.audioMixDetails?.musicIncluded, true, "Curated music was NOT mixed!");
    assert.ok((finalPayload.audioMixDetails?.sfxCountApplied ?? 0) > 0, "SFX cues were NOT mixed!");
    assert.equal(finalPayload.captionsReady, true);
    console.log("4. Mix verified:", JSON.stringify(finalPayload.audioMixDetails));

    const resMeta = await fetch(`${BASE_URL}/api/create-short/${videoId}/result`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(resMeta.status, 200);

    // 5. Download actual MP4 & inspect via FFprobe + FFmpeg volumedetect
    const dlRes = await fetch(`${BASE_URL}${finalPayload.result.downloadUrl}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(dlRes.status, 200);
    const mp4Buf = Buffer.from(await dlRes.arrayBuffer());
    const outPath = path.resolve(
      "C:\\Users\\salma\\.gemini\\antigravity\\brain\\ad590950-ae50-47df-a602-433bfdfed10b\\scratch\\e2e-verified-final.mp4"
    );
    fs.writeFileSync(outPath, mp4Buf);
    console.log(`5. Downloaded MP4 (${mp4Buf.length} bytes) -> ${outPath}`);

    const probeStdout = execFileSync(
      FFPROBE,
      ["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", outPath],
      { encoding: "utf8", windowsHide: true }
    );
    const probe = JSON.parse(probeStdout) as {
      format?: { duration?: string; size?: string };
      streams?: Array<{
        codec_type?: string;
        codec_name?: string;
        width?: number;
        height?: number;
        r_frame_rate?: string;
        sample_rate?: string;
        channels?: number;
      }>;
    };
    const vStream = probe.streams?.find((s) => s.codec_type === "video");
    const aStream = probe.streams?.find((s) => s.codec_type === "audio");
    assert.equal(vStream?.codec_name, "h264");
    assert.equal(vStream?.width, 1080);
    assert.equal(vStream?.height, 1920);
    assert.equal(vStream?.r_frame_rate, "30/1");
    assert.equal(aStream?.codec_name, "aac");
    assert.equal(aStream?.sample_rate, "48000");
    assert.equal(aStream?.channels, 2);

    const volProc = spawnSync(
      FFMPEG,
      ["-hide_banner", "-i", outPath, "-af", "volumedetect", "-f", "null", "-"],
      { encoding: "utf8", windowsHide: true }
    );
    const volStderr = `${volProc.stdout || ""}\n${volProc.stderr || ""}`;
    const meanVol = Number(volStderr.match(/mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/)?.[1] ?? -99);
    assert.ok(meanVol > -32 && meanVol < 0, `Unexpected audio volume: ${meanVol} dB`);
    console.log(
      `6. FFprobe PASSED: 1080x1920 h264 30fps + aac 48kHz stereo, dur=${probe.format?.duration}s, mean_volume=${meanVol}dB`
    );
  } finally {
    if (videoId) {
      const delRes = await fetch(`${BASE_URL}/api/videos/${videoId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      console.log(`Cleanup DELETE /api/videos/${videoId} -> ${delRes.status}`);
    }
  }

  console.log("\nFULL END-TO-END PRODUCTION VERIFICATION PASSED!");
}

main().catch((err) => {
  console.error("E2E VERIFY FAILED:", err);
  process.exit(1);
});
