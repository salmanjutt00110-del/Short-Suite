import crypto from "node:crypto";
import { createRequire } from "node:module";
import http from "node:http";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT || "8080");
const WORKER_SECRET = process.env.CLOUD_RUN_API_SECRET?.trim() || "";
const VOICE_SECRET = process.env.VOICE_WORKER_TOKEN?.trim() || "";
const MAX_CONCURRENT = Math.max(1, Number(process.env.MAX_CONCURRENT_RENDERS || "2"));
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const activeJobs = new Set();
let getLocalRenderIdsFn = () => [];
let shuttingDown = false;

function bindLocalRenderTracker(mod) {
  if (mod && typeof mod.getActiveLocalRenderIds === "function") {
    getLocalRenderIdsFn = mod.getActiveLocalRenderIds;
  }
}

function getTotalActiveCount() {
  const combined = new Set(activeJobs);
  for (const id of getLocalRenderIdsFn()) {
    combined.add(`render:${id}`);
  }
  return combined.size;
}

function jsonReply(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function timingSafeSecretMatch(headerValue, candidateSecrets) {
  if (!headerValue) return false;
  const a = Buffer.from(headerValue);
  for (const secret of candidateSecrets) {
    if (!secret) continue;
    const expected = `Bearer ${secret}`;
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }
  return false;
}

async function readJsonBody(req, res, maxBytes = 128_000) {
  let bodyRaw = "";
  for await (const chunk of req) {
    bodyRaw += chunk.toString();
    if (bodyRaw.length > maxBytes) {
      jsonReply(res, 413, { error: "Payload too large." });
      return null;
    }
  }
  try {
    return JSON.parse(bodyRaw);
  } catch {
    jsonReply(res, 400, { error: "Invalid JSON." });
    return null;
  }
}

async function checkCapabilities() {
  const pythonBin =
    process.env.PYTHON_BINARY?.trim() || (process.platform === "win32" ? "python" : "python3");
  const [ffmpegRes, ffprobeRes, edgeRes] = await Promise.allSettled([
    execFileAsync(process.env.FFMPEG_PATH || "ffmpeg", ["-version"], { timeout: 5000 }),
    execFileAsync(process.env.FFPROBE_PATH || "ffprobe", ["-version"], { timeout: 5000 }),
    execFileAsync(pythonBin, ["-c", "import edge_tts"], { timeout: 5000 }),
  ]);

  let kokoroResolvable = false;
  try {
    const reqRoot = createRequire(path.join(process.cwd(), "package.json"));
    reqRoot.resolve("kokoro-js");
    kokoroResolvable = true;
  } catch {
    kokoroResolvable = false;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const supabaseAnon =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    "";
  const supabaseService = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  const supabaseAdminConfigured = Boolean(
    supabaseUrl &&
      supabaseAnon &&
      supabaseService &&
      !supabaseService.includes("your-supabase-service-role-key")
  );

  return {
    ffmpegAvailable: ffmpegRes.status === "fulfilled",
    ffprobeAvailable: ffprobeRes.status === "fulfilled",
    edgeTtsAvailable: edgeRes.status === "fulfilled",
    kokoroResolvable,
    supabaseAdminConfigured,
    r2Configured: Boolean(
      process.env.R2_ACCOUNT_ID?.trim() &&
        process.env.R2_ACCESS_KEY_ID?.trim() &&
        process.env.R2_SECRET_ACCESS_KEY?.trim() &&
        process.env.R2_BUCKET_NAME?.trim()
    ),
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  if (req.method === "GET" && url.pathname === "/health") {
    const caps = await checkCapabilities();
    const ok = caps.ffmpegAvailable && caps.ffprobeAvailable && !shuttingDown;
    const isAuthed = timingSafeSecretMatch(req.headers.authorization, [WORKER_SECRET, VOICE_SECRET]);

    // Public unauthenticated /health exposes minimal status only (zero environment inventory)
    if (!isAuthed) {
      return jsonReply(res, ok ? 200 : 503, {
        status: ok ? "ok" : "degraded",
      });
    }

    return jsonReply(res, ok ? 200 : 503, {
      status: ok ? "ok" : "degraded",
      shuttingDown,
      activeJobs: getTotalActiveCount(),
      maxConcurrent: MAX_CONCURRENT,
      ...caps,
    });
  }

  if (req.method === "POST" && url.pathname === "/synthesize") {
    if (!timingSafeSecretMatch(req.headers.authorization, [WORKER_SECRET, VOICE_SECRET])) {
      return jsonReply(res, 401, { error: "Unauthorized voice synthesis request." });
    }
    if (shuttingDown) {
      return jsonReply(res, 503, { error: "Worker draining for shutdown." });
    }

    const payload = await readJsonBody(req, res, 256_000);
    if (!payload) return;

    const { provider, voice_id: voiceId, speed, chunks } = payload;
    if (
      typeof voiceId !== "string" ||
      !voiceId.trim() ||
      !Array.isArray(chunks) ||
      chunks.length === 0 ||
      chunks.length > 40
    ) {
      return jsonReply(res, 400, { error: "Invalid voice_id or text chunks." });
    }

    try {
      if (provider === "edge_tts") {
        const edgeMod = await import("../lib/voice/edge-tts.ts");
        const out = await edgeMod.synthesizeWithEdgeTts({
          chunks,
          voiceId,
          speechRate: Number(speed || 1.0),
          timeoutMs: 60_000,
        });
        return jsonReply(res, 200, {
          provider: "edge_tts",
          model: out.model,
          format: out.format,
          mimeType: out.mimeType,
          durationSeconds: out.durationSeconds,
          sampleRate: out.sampleRate,
          wordEvents: out.wordEvents,
          audioBase64: out.audioBuffer.toString("base64"),
        });
      }

      const kokoroMod = await import("../lib/voice/kokoro.ts");
      const out = await kokoroMod.synthesizeWithKokoro({
        chunks,
        voiceId,
        speechRate: Number(speed || 1.0),
        timeoutMs: 120_000,
      });
      return jsonReply(res, 200, {
        provider: "kokoro",
        model: out.model,
        format: out.format,
        mimeType: out.mimeType,
        durationSeconds: out.durationSeconds,
        sampleRate: out.sampleRate,
        audioBase64: out.audioBuffer.toString("base64"),
      });
    } catch (err) {
      return jsonReply(res, 502, {
        error: err instanceof Error ? err.message : "Worker synthesis failed.",
      });
    }
  }

  if (req.method === "POST" && url.pathname === "/produce") {
    if (!timingSafeSecretMatch(req.headers.authorization, [WORKER_SECRET])) {
      return jsonReply(res, 401, { error: "Unauthorized production worker request." });
    }
    if (shuttingDown) {
      return jsonReply(res, 503, { error: "Worker draining for shutdown." });
    }
    if (getTotalActiveCount() >= MAX_CONCURRENT) {
      return jsonReply(res, 429, { error: "Worker at concurrency capacity; retry briefly." });
    }

    const payload = await readJsonBody(req, res, 64_000);
    if (!payload) return;

    const { jobId, userId, videoId } = payload;
    if (
      typeof jobId !== "string" ||
      typeof userId !== "string" ||
      typeof videoId !== "string" ||
      !UUID_REGEX.test(jobId) ||
      !UUID_REGEX.test(userId) ||
      !UUID_REGEX.test(videoId)
    ) {
      return jsonReply(res, 400, { error: "Invalid pipeline job identifiers." });
    }

    const lockKey = `produce:${videoId}`;
    if (activeJobs.has(lockKey)) {
      return jsonReply(res, 202, { accepted: true, duplicate: true, jobId });
    }

    activeJobs.add(lockKey);
    void (async () => {
      try {
        const [{ createAdminSupabaseClient }, { runCreateShortBackgroundPipeline }, orchMod] =
          await Promise.all([
            import("../lib/supabase/admin.ts"),
            import("../lib/create-short/pipeline.ts"),
            import("../lib/render/orchestrator.ts"),
          ]);
        bindLocalRenderTracker(orchMod);
        const supabase = createAdminSupabaseClient();
        const { data: jobCheck } = await supabase
          .from("generation_jobs")
          .select("id, user_id, video_id, status")
          .eq("id", jobId)
          .eq("user_id", userId)
          .eq("video_id", videoId)
          .maybeSingle();

        if (!jobCheck) {
          console.error(JSON.stringify({ level: "warn", event: "produce_ownership_mismatch", jobId }));
          return;
        }
        await runCreateShortBackgroundPipeline({ supabase, userId, videoId, jobId });
      } catch (err) {
        console.error(
          JSON.stringify({
            level: "error",
            event: "worker_produce_crash",
            jobId,
            message: err instanceof Error ? err.message : String(err),
          })
        );
      } finally {
        activeJobs.delete(lockKey);
      }
    })();

    return jsonReply(res, 202, { accepted: true, jobId, activeJobs: getTotalActiveCount() });
  }

  if (req.method === "POST" && url.pathname === "/render") {
    if (!timingSafeSecretMatch(req.headers.authorization, [WORKER_SECRET])) {
      return jsonReply(res, 401, { error: "Unauthorized render worker request." });
    }
    if (shuttingDown) {
      return jsonReply(res, 503, { error: "Worker draining for shutdown." });
    }
    if (getTotalActiveCount() >= MAX_CONCURRENT) {
      return jsonReply(res, 429, { error: "Worker at concurrency capacity; retry briefly." });
    }

    const payload = await readJsonBody(req, res, 64_000);
    if (!payload) return;

    const { renderId, renderJobId, userId, videoId, packageId } = payload;
    if (
      typeof renderId !== "string" ||
      typeof renderJobId !== "string" ||
      typeof userId !== "string" ||
      typeof videoId !== "string" ||
      typeof packageId !== "string" ||
      !UUID_REGEX.test(renderId) ||
      !UUID_REGEX.test(renderJobId) ||
      !UUID_REGEX.test(userId) ||
      !UUID_REGEX.test(videoId) ||
      !UUID_REGEX.test(packageId)
    ) {
      return jsonReply(res, 400, { error: "Invalid render job identifiers." });
    }

    const renderLockKey = `render:${renderId}`;
    if (activeJobs.has(renderLockKey)) {
      return jsonReply(res, 202, { accepted: true, duplicate: true, renderId });
    }

    activeJobs.add(renderLockKey);
    void (async () => {
      try {
        const [{ createAdminSupabaseClient }, mod] = await Promise.all([
          import("../lib/supabase/admin.ts"),
          import("../lib/render/orchestrator.ts"),
        ]);
        bindLocalRenderTracker(mod);
        const supabase = createAdminSupabaseClient();
        const { data: renderCheck } = await supabase
          .from("video_renders")
          .select("id, user_id, video_id, package_id, render_job_id, status")
          .eq("id", renderId)
          .eq("render_job_id", renderJobId)
          .eq("user_id", userId)
          .eq("video_id", videoId)
          .eq("package_id", packageId)
          .maybeSingle();

        if (!renderCheck) {
          console.error(
            JSON.stringify({ level: "warn", event: "render_ownership_mismatch", renderId })
          );
          return;
        }

        await mod.runRenderJobLifecycle({
          supabase,
          renderId,
          renderJobId,
          userId,
          videoId,
          packageId,
        });
      } catch (err) {
        console.error(
          JSON.stringify({
            level: "error",
            event: "worker_render_crash",
            renderId,
            message: err instanceof Error ? err.message : String(err),
          })
        );
      } finally {
        activeJobs.delete(renderLockKey);
      }
    })();

    return jsonReply(res, 202, {
      accepted: true,
      renderId,
      activeJobs: getTotalActiveCount(),
    });
  }

  return jsonReply(res, 404, { error: "Not found" });
});

function handleShutdown(signal) {
  shuttingDown = true;
  console.log(
    JSON.stringify({
      level: "info",
      event: "shutdown_initiated",
      signal,
      activeJobs: getTotalActiveCount(),
    })
  );
  const waitCheck = setInterval(() => {
    if (getTotalActiveCount() === 0) {
      clearInterval(waitCheck);
      server.close(() => process.exit(0));
    }
  }, 1000);
  setTimeout(() => process.exit(1), 55_000).unref();
}

process.on("SIGTERM", () => handleShutdown("SIGTERM"));
process.on("SIGINT", () => handleShutdown("SIGINT"));

if (!WORKER_SECRET) {
  console.warn(
    JSON.stringify({
      level: "warn",
      event: "worker_secret_unset",
      detail: "CLOUD_RUN_API_SECRET missing; protected routes will fail closed with 401.",
    })
  );
}

server.listen(PORT, () => {
  console.log(
    JSON.stringify({ level: "info", event: "worker_listening", port: PORT, maxConcurrent: MAX_CONCURRENT })
  );
});
