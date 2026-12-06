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

async function apiJson(urlPath, token, options = {}) {
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${BASE_URL}${urlPath}`, {
        method: options.method || "GET",
        headers: {
          Connection: "close",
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
    } catch (err) {
      lastErr = err;
      await sleep(1000);
    }
  }
  throw lastErr;
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const alphaClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const betaClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [alphaAuth, betaAuth] = await Promise.all([
    alphaClient.auth.signInWithPassword({
      email: "shortsuite-qa-alpha@shortsuite.app",
      password: "ShortSuiteQa#2026!",
    }),
    betaClient.auth.signInWithPassword({
      email: "shortsuite-qa-beta@shortsuite.app",
      password: "ShortSuiteQa#2026!",
    }),
  ]);

  assert(!alphaAuth.error && alphaAuth.data.session, "Alpha sign-in failed");
  assert(!betaAuth.error && betaAuth.data.session, "Beta sign-in failed");

  const token = alphaAuth.data.session.access_token;
  const betaToken = betaAuth.data.session.access_token;
  const createdVideoIds = [];

  try {
    console.log("1. Testing unauthenticated guard on /api/create-short/start...");
    const unauthStart = await apiJson("/api/create-short/start", null, {
      method: "POST",
      body: { topic: "Why discipline beats motivation at 5 AM." },
    });
    assert(unauthStart.status === 401, `Expected 401 unauthenticated, got ${unauthStart.status}`);

    console.log("2. Running Benchmark A (40s Motivation/Discipline + Aurora Gradient + Highlight Swatch)...");
    const startA = await apiJson("/api/create-short/start", token, {
      method: "POST",
      body: {
        topic: "Why discipline beats motivation at 5 AM.",
        durationSeconds: 40,
        captionStyleId: "aurora-gradient",
        highlightColor: "#FACC15",
        wizardOptions: {
          reframeMode: "smart_tracking",
          spokenLanguage: "Auto-detect",
          autoApproveScript: true,
        },
      },
    });
    assert(startA.status === 201 && startA.json?.video?.id, `Start A failed: ${JSON.stringify(startA)}`);
    const videoAId = startA.json.video.id;
    createdVideoIds.push(videoAId);
    assert(startA.json.video.highlight_color === "#FACC15", "Highlight color not saved on start");

    const patchA = await apiJson(`/api/create-short/${videoAId}/settings`, token, {
      method: "PATCH",
      body: {
        highlightColor: "#22C55E",
        workflowStep: 3,
      },
    });
    assert(patchA.status === 200 && patchA.json?.video?.highlight_color === "#22C55E", "Settings PATCH failed");

    console.log("   Generating AI script, detecting category, & validating hook...");
    const scriptA = await apiJson(`/api/create-short/${videoAId}/generate-script`, token, {
      method: "POST",
      body: {},
    });
    assert(scriptA.status === 200, `Script A failed: ${JSON.stringify(scriptA)}`);
    assert(
      Boolean(scriptA.json?.video?.detected_category),
      "Auto-detected category missing on Test A"
    );
    assert(
      scriptA.json?.hookValidation?.score >= 60,
      `Hook validation too low: ${JSON.stringify(scriptA.json?.hookValidation)}`
    );
    assert(
      Array.isArray(scriptA.json?.scenes) && scriptA.json.scenes.length >= 4,
      "Expected >= 4 generated visual scenes"
    );
    console.log(
      `   [OK] Category="${scriptA.json.video.detected_category}" | HookScore=${scriptA.json.hookValidation.score} (${scriptA.json.hookValidation.patternLabel}) | Scenes=${scriptA.json.scenes.length}`
    );

    const approveA = await apiJson(`/api/create-short/${videoAId}/approve`, token, {
      method: "POST",
      body: { detectedCategory: scriptA.json.video.detected_category },
    });
    assert(approveA.status === 200 && approveA.json?.video?.approved_at, "Approve A failed");

    console.log("   Checking Beta cross-user isolation...");
    const betaProbe = await apiJson(`/api/create-short/${videoAId}/status`, betaToken);
    assert(betaProbe.status === 404, `Cross-user leak! Got HTTP ${betaProbe.status}`);

    console.log("   Triggering automated background production + idempotency double-click check...");
    const prod1 = await apiJson(`/api/create-short/${videoAId}/start-production`, token, {
      method: "POST",
    });
    assert(
      (prod1.status === 202 || prod1.status === 200) && prod1.json?.job?.id,
      `Start production failed: ${JSON.stringify(prod1)}`
    );
    assert(
      Boolean(prod1.json?.eta?.estimatedCompletionAt),
      "Server failed returning real initial ETA timestamp"
    );

    const prod2 = await apiJson(`/api/create-short/${videoAId}/start-production`, token, {
      method: "POST",
    });
    assert(
      prod2.status === 200 && prod2.json?.alreadyRunning === true,
      `Expected idempotent alreadyRunning response, got ${JSON.stringify(prod2)}`
    );

    // Poll until pipeline reaches Stage E (completed handoff OR honest service_role/R2 blocker)
    let latestStatus = null;
    for (let i = 0; i < 60; i++) {
      await sleep(2500);
      const st = await apiJson(`/api/create-short/${videoAId}/status`, token);
      assert(st.status === 200, `Status poll failed: ${st.status}`);
      latestStatus = st.json;
      const jobStatus = latestStatus?.pipelineJob?.status;
      if (i % 4 === 0 || jobStatus === "failed" || jobStatus === "completed") {
        console.log(
          `   Poll #${i + 1}: stage=${latestStatus?.overallStage} progress=${latestStatus?.overallProgress}% jobStatus=${jobStatus} matched=${latestStatus?.matchedScenesCount}/${latestStatus?.scenesCount}`
        );
      }
      if (jobStatus === "failed" || jobStatus === "completed" || jobStatus === "cancelled") {
        break;
      }
    }

    assert(latestStatus, "Status payload missing");
    assert(
      latestStatus.matchedScenesCount >= latestStatus.scenesCount,
      `Expected all scenes matched with real stock footage, got ${latestStatus.matchedScenesCount}/${latestStatus.scenesCount}`
    );
    assert(latestStatus.voiceReady === true, "Stage B Voiceover asset not persisted");
    assert(latestStatus.audioMixReady === true, "Stage C FFmpeg Audio Mix asset not persisted");
    assert(latestStatus.captionsReady === true, "Stage D Captions & Phase 07 Manifest not persisted");
    assert(latestStatus.packageReady === true, "Phase 07 render package not approved");
    console.log(
      `   [OK] Stages A-D complete! Scenes=${latestStatus.matchedScenesCount}/${latestStatus.scenesCount}, Voice=ready, Mix=ready, Captions+Manifest=ready. OverallStage=${latestStatus.overallStage}`
    );

    if (
      latestStatus.blockers?.missingServiceRoleKey ||
      latestStatus.blockers?.missingR2OrStaging
    ) {
      assert(
        latestStatus.pipelineJob?.status === "failed" &&
          typeof latestStatus.pipelineJob?.error_message === "string" &&
          latestStatus.pipelineJob.error_message.includes("All assets prepared"),
        `Expected honest Stage E infra blocker message, got: ${JSON.stringify(latestStatus.pipelineJob)}`
      );
      const resCheck = await apiJson(`/api/create-short/${videoAId}/result`, token);
      assert(
        resCheck.status === 404 || resCheck.status === 409,
        `Expected 404/409 when no MP4 exists yet, got ${resCheck.status}`
      );
      console.log(
        `   [OK] Honest infra reporting verified (Result returned ${resCheck.status}, no fake MP4 returned).`
      );
    }

    console.log("3. Testing Benchmark B (Black Hole 30s) & Benchmark C (Luxury Cars 40s) + Cancel/Retry...");
    for (const bench of [
      {
        label: "Benchmark B (Space)",
        topic: "Could a black hole destroy our solar system?",
        durationSeconds: 30,
        captionStyleId: "3d-extrude",
      },
      {
        label: "Benchmark C (Luxury Cars)",
        topic: "Why the world's fastest luxury cars are so expensive.",
        durationSeconds: 40,
        captionStyleId: "chrome-metal",
      },
    ]) {
      const s = await apiJson("/api/create-short/start", token, {
        method: "POST",
        body: {
          topic: bench.topic,
          durationSeconds: bench.durationSeconds,
          captionStyleId: bench.captionStyleId,
        },
      });
      assert(s.status === 201 && s.json?.video?.id, `${bench.label} start failed`);
      createdVideoIds.push(s.json.video.id);

      const g = await apiJson(`/api/create-short/${s.json.video.id}/generate-script`, token, {
        method: "POST",
        body: {},
      });
      assert(g.status === 200, `${bench.label} script gen failed: ${JSON.stringify(g)}`);
      assert(
        Boolean(g.json?.video?.detected_category),
        `${bench.label} missing detected_category`
      );
      console.log(
        `   [OK] ${bench.label}: Category="${g.json.video.detected_category}" | Hook=${g.json.hookValidation?.score}/100 | Scenes=${g.json.scenes?.length}`
      );
    }

    // Cancel & Retry check on videoAId
    const retryA = await apiJson(`/api/create-short/${videoAId}/retry`, token, {
      method: "POST",
    });
    assert(retryA.status === 202 || retryA.status === 200, `Retry failed: ${JSON.stringify(retryA)}`);
    const cancelA = await apiJson(`/api/create-short/${videoAId}/cancel`, token, {
      method: "POST",
    });
    assert(cancelA.status === 200 && cancelA.json?.cancelled === true, "Cancel failed");
    console.log("   [OK] Retry & Cancel verified cleanly.");

    console.log("\nALL PHASE 07.1 LIVE VERIFICATION CHECKS PASSED!");
  } finally {
    // Cleanup temporary QA drafts & generation jobs/storage via /api/videos/[id]
    for (const vid of createdVideoIds) {
      await apiJson(`/api/videos/${vid}`, token, { method: "DELETE" });
    }
    console.log(`Cleaned up ${createdVideoIds.length} QA test projects cleanly.`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
