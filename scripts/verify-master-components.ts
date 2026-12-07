import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { getFallbackVoiceChain, getVoiceById } from "@/config/voices";
import { parseMp3Buffer, parseWavBuffer } from "@/lib/voice/audio-inspect";
import { synthesizeWithEdgeTts } from "@/lib/voice/edge-tts";
import { synthesizeWithKokoro } from "@/lib/voice/kokoro";
import { generateWordLevelAlignment } from "@/lib/voice/aligner";
import { testR2BucketConnectivity, validateR2Configuration } from "@/lib/render/r2-storage";
import type { Database } from "@/types/database";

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

async function main() {
  console.log("=== 1. VOICE FALLBACK CHAIN CHECK ===");
  const michael = getVoiceById("am_michael");
  assert.ok(michael, "Michael voice missing from catalog");
  const chain = getFallbackVoiceChain(michael, { includeGoogleTts: true });
  console.log("Fallback chain for am_michael:", chain.map((v) => `${v.provider}:${v.voiceId}`));
  assert.ok(chain.length >= 3, "Expected Kokoro -> Edge TTS -> Google TTS chain");
  assert.equal(chain[0]!.provider, "kokoro");
  assert.equal(chain[1]!.provider, "edge_tts");

  const sampleText = "Science reveals why ancient honey stays fresh for three thousand years.";

  console.log("\n=== 2. REAL KOKORO-82M SYNTHESIS CHECK ===");
  const kokoroRes = await synthesizeWithKokoro({
    chunks: [sampleText],
    voiceId: "am_michael",
    speechRate: 1.0,
    timeoutMs: 120000,
  });
  const wavMeta = parseWavBuffer(kokoroRes.audioBuffer);
  assert.ok(kokoroRes.audioBuffer.length > 10000, "Kokoro WAV too small");
  assert.ok(wavMeta.durationSeconds >= 2.0, `Unexpected short Kokoro audio: ${wavMeta.durationSeconds}s`);
  console.log(
    `PASS Kokoro: ${kokoroRes.audioBuffer.length} bytes, ${wavMeta.durationSeconds}s, ${wavMeta.sampleRate} Hz, model=${kokoroRes.model}`
  );

  console.log("\n=== 3. REAL MICROSOFT EDGE TTS FALLBACK + WORD ALIGNMENT ===");
  const edgeRes = await synthesizeWithEdgeTts({
    chunks: [sampleText],
    voiceId: "en-US-AndrewNeural",
    speechRate: 1.0,
    timeoutMs: 45000,
  });
  const mp3Meta = parseMp3Buffer(edgeRes.audioBuffer);
  assert.ok(edgeRes.audioBuffer.length > 4000, "Edge MP3 too small");
  assert.ok(mp3Meta.durationSeconds >= 2.0, `Pure-JS MP3 parser bad duration: ${mp3Meta.durationSeconds}s`);
  assert.ok(edgeRes.wordEvents.length >= 6, `Expected Edge WordBoundary events, got ${edgeRes.wordEvents.length}`);
  console.log(
    `PASS Edge TTS: ${edgeRes.audioBuffer.length} bytes, duration=${edgeRes.durationSeconds}s (pureJs=${mp3Meta.durationSeconds}s), wordEvents=${edgeRes.wordEvents.length}`
  );

  const aligned = await generateWordLevelAlignment({
    normalizedScript: sampleText,
    language: "English",
    audioBuffer: kokoroRes.audioBuffer,
    format: "wav",
    durationSeconds: kokoroRes.durationSeconds,
    highlightWords: ["honey", "thousand"],
  });
  assert.notEqual(aligned.alignmentStatus, "failed", `Alignment failed: ${aligned.validationErrors.join("; ")}`);
  assert.equal(aligned.words.length, 11, `Expected 11 words, got ${aligned.words.length}`);
  for (let i = 0; i < aligned.words.length; i++) {
    const w = aligned.words[i]!;
    assert.ok(w.start >= 0 && w.end > w.start && w.end <= kokoroRes.durationSeconds + 0.05);
    assert.ok(typeof w.sentenceId === "number" && w.sentenceId >= 1);
    assert.ok(typeof w.captionGroupId === "number" && w.captionGroupId >= 1);
    assert.ok(typeof w.highlight === "boolean");
    if (i > 0) {
      assert.ok(w.start >= aligned.words[i - 1]!.start, "Word timings moved backwards");
    }
  }
  console.log(
    `PASS Alignment (${aligned.alignmentProvider}): status=${aligned.alignmentStatus}, words=${aligned.words.length}, sample[1]=${JSON.stringify(aligned.words[1])}`
  );

  console.log("\n=== 4. CLOUDFLARE R2 VALIDATOR & PROBE CHECK ===");
  const r2Val = validateR2Configuration();
  const r2Probe = await testR2BucketConnectivity();
  console.log("R2 Validation:", r2Val);
  console.log("R2 Probe:", r2Probe);
  if (!r2Val.configured) {
    assert.equal(r2Probe.configured, false);
    assert.equal(r2Val.missingVariables.length, 4);
  }

  console.log("\n=== 5. CURATED MUSIC & SFX CATALOG CHECK ===");
  const musicDir = path.resolve(process.cwd(), "public", "audio", "music");
  const sfxDir = path.resolve(process.cwd(), "public", "audio", "sfx");
  const musicFiles = fs.readdirSync(musicDir).filter((f) => f.endsWith(".mp3"));
  const sfxFiles = fs.readdirSync(sfxDir).filter((f) => f.endsWith(".wav"));
  assert.equal(musicFiles.length, 5, `Expected 5 curated MP3 music beds, found ${musicFiles.length}`);
  assert.equal(sfxFiles.length, 30, `Expected 30 curated SFX WAV files, found ${sfxFiles.length}`);

  const supa = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  const signIn = await supa.auth.signInWithPassword({
    email: "shortsuite-qa-alpha@shortsuite.app",
    password: "ShortSuiteQa#2026!",
  });
  assert.ok(!signIn.error, "QA auth failed");
  const { data: audioRows, error: audioErr } = await supa
    .from("audio_assets")
    .select("asset_type, asset_key, status")
    .eq("status", "verified");
  assert.ok(!audioErr, audioErr?.message);
  const dbMusic = (audioRows ?? []).filter((r) => r.asset_type === "music").length;
  const dbSfx = (audioRows ?? []).filter((r) => r.asset_type === "sfx").length;
  assert.equal(dbMusic, 5, `Expected 5 DB music rows, got ${dbMusic}`);
  assert.equal(dbSfx, 30, `Expected 30 DB sfx rows, got ${dbSfx}`);
  console.log(`PASS Audio Assets: disk=(5 music, 30 sfx), db=(${dbMusic} music, ${dbSfx} sfx)`);

  console.log("\n=== 6. WORKER SERVER /health & /synthesize SMOKE TEST ===");
  const workerPort = "18089";
  const workerSecret = "test-worker-secret-123456";
  const workerProc = spawn(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["--yes", "tsx", "worker/server.mjs"],
    {
      env: { ...process.env, PORT: workerPort, CLOUD_RUN_API_SECRET: workerSecret },
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
    }
  );

  try {
    let healthJson: Record<string, unknown> | null = null;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 500));
      try {
        const res = await fetch(`http://127.0.0.1:${workerPort}/health`, {
          headers: { Authorization: `Bearer ${workerSecret}` },
        });
        if (res.ok) {
          healthJson = (await res.json()) as Record<string, unknown>;
          break;
        }
      } catch {
        // Wait for worker boot
      }
    }
    assert.ok(healthJson, "Worker /health did not respond cleanly");
    assert.equal(healthJson.ffmpegAvailable, true);
    assert.equal(healthJson.ffprobeAvailable, true);
    assert.equal(healthJson.edgeTtsAvailable, true);
    assert.equal(healthJson.kokoroResolvable, true);
    console.log("PASS Worker /health:", JSON.stringify(healthJson));

    const unauthSynth = await fetch(`http://127.0.0.1:${workerPort}/synthesize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "edge_tts", voice_id: "en-US-AndrewNeural", chunks: ["hi"] }),
    });
    assert.equal(unauthSynth.status, 401);

    const authSynth = await fetch(`http://127.0.0.1:${workerPort}/synthesize`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${workerSecret}`,
      },
      body: JSON.stringify({
        provider: "edge_tts",
        voice_id: "en-US-AriaNeural",
        speed: 1.0,
        chunks: ["Testing cloud worker voice synthesis."],
      }),
    });
    assert.equal(authSynth.status, 200);
    const synthPayload = (await authSynth.json()) as { audioBase64?: string; durationSeconds?: number };
    assert.ok(synthPayload.audioBase64 && synthPayload.audioBase64.length > 1000);
    console.log("PASS Worker /synthesize (Edge TTS):", synthPayload.durationSeconds, "s");
  } finally {
    if (process.platform === "win32" && workerProc.pid) {
      spawn("taskkill", ["/PID", String(workerProc.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      workerProc.kill("SIGTERM");
    }
  }

  console.log("\nALL COMPONENT & WORKER CHECKS PASSED.");
  process.exit(0);
}

main().catch((err) => {
  console.error("COMPONENT VERIFY FAILED:", err);
  process.exit(1);
});
