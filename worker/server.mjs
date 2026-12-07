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

const activeJobs = new Set();
let shuttingDown = false;

function jsonReply(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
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
  const pythonBin = process.env.PYTHON_BINARY?.trim() || (process.platform === "win32" ? "python" : "python3");
  const [ffmpegRes, ffprobeRes, edgeRes] = await Promise.allSettled([
    execFileAsync(process.env.FFMPEG_PATH || "ffmpeg", ["-version"], { timeout: 5000 }),
    execFileAsync(process.env.FFPROBE_PATH || "ffprobe", ["-version"], { timeout: 5000 }),
    execFileAsync(pythonBin, ["-c", "import edge_tts; print('ok')"], { timeout: 5000 }),
  ]);

  let kokoroResolvable = false;
  try {
    const reqRoot = createRequire(path.join(process.cwd(), "package.json"));
    reqRoot.resolve("kokoro-js");
    kokoroResolvable = true;
  } catch {
    kokoroResolvable = false;
  }

  return {
    ffmpegAvailable: ffmpegRes.status === "fulfilled",
    ffprobeAvailable: ffprobeRes.status === "fulfilled",
    edgeTtsAvailable: edgeRes.status === "fulfilled",
    kokoroResolvable,
    r2Configured: Boolean(
      process.env.R2_ACCOUNT_ID?.trim() &&
        process.env.R2_ACCESS_KEY_ID?.trim() &&
        process.env.R2_SECRET_ACCESS_KEY?.trim() &&
        process.env.R2_BUCKET_NAME?.trim()
    ),
    ffmpegLine:
      ffmpegRes.status === "fulfilled"
        ? ffmpegRes.value.stdout.split(/\r?\n/)[0] || "ffmpeg"
        : null,
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  if (req.method === "GET" && url.pathname === "/health") {
    const caps = await checkCapabilities();
    const ok = caps.ffmpegAvailable && caps.ffprobeAvailable && !shuttingDown;
    return jsonReply(res, ok ? 200 : 503, {
      status: ok ? "ok" : "degraded",
      shuttingDown,
      activeJobs: activeJobs.size,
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
    if (!voiceId || !Array.isArray(chunks) || chunks.length === 0) {
      return jsonReply(res, 400, { error: "Missing voice_id or text chunks." });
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
    if (activeJobs.size >= MAX_CONCURRENT) {
      return jsonReply(res, 429, { error: "Worker at concurrency capacity; retry briefly." });
    }

    const payload = await readJsonBody(req, res, 64_000);
    if (!payload) return;

    const { jobId, userId, videoId } = payload;
    if (!jobId || !userId || !videoId) {
      return jsonReply(res, 400, { error: "Missing required pipeline job identifiers." });
    }

    const lockKey = `produce:${jobId}`;
    if (activeJobs.has(lockKey)) {
      return jsonReply(res, 202, { accepted: true, duplicate: true, jobId });
    }

    activeJobs.add(lockKey);
    void (async () => {
      try {
        const [{ createAdminSupabaseClient }, { runCreateShortBackgroundPipeline }] = await Promise.all([
          import("../lib/supabase/admin.ts"),
          import("../lib/create-short/pipeline.ts"),
        ]);
        const supabase = createAdminSupabaseClient();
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

    return jsonReply(res, 202, { accepted: true, jobId, activeJobs: activeJobs.size });
  }

  if (req.method === "POST" && url.pathname === "/render") {
    if (!timingSafeSecretMatch(req.headers.authorization, [WORKER_SECRET])) {
      return jsonReply(res, 401, { error: "Unauthorized render worker request." });
    }
    if (shuttingDown) {
      return jsonReply(res, 503, { error: "Worker draining for shutdown." });
    }
    if (activeJobs.size >= MAX_CONCURRENT) {
      return jsonReply(res, 429, { error: "Worker at concurrency capacity; retry briefly." });
    }

    const payload = await readJsonBody(req, res, 64_000);
    if (!payload) return;

    const { renderId, renderJobId, userId, videoId, packageId } = payload;
    if (!renderId || !renderJobId || !userId || !videoId || !packageId) {
      return jsonReply(res, 400, { error: "Missing required render job identifiers." });
    }

    if (activeJobs.has(renderId)) {
      return jsonReply(res, 202, { accepted: true, duplicate: true, renderId });
    }

    activeJobs.add(renderId);
    void (async () => {
      try {
        const mod = await import("../lib/render/orchestrator.ts");
        await mod.runRenderJobLifecycle({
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
        activeJobs.delete(renderId);
      }
    })();

    return jsonReply(res, 202, {
      accepted: true,
      renderId,
      activeJobs: activeJobs.size,
    });
  }

  return jsonReply(res, 404, { error: "Not found" });
});

function handleShutdown(signal) {
  shuttingDown = true;
  console.log(JSON.stringify({ level: "info", event: "shutdown_initiated", signal, activeJobs: activeJobs.size }));
  const waitCheck = setInterval(() => {
    if (activeJobs.size === 0) {
      clearInterval(waitCheck);
      server.close(() => process.exit(0));
    }
  }, 1000);
  setTimeout(() => process.exit(1), 55_000).unref();
}

process.on("SIGTERM", () => handleShutdown("SIGTERM"));
process.on("SIGINT", () => handleShutdown("SIGINT"));

server.listen(PORT, () => {
  console.log(JSON.stringify({ level: "info", event: "worker_listening", port: PORT, maxConcurrent: MAX_CONCURRENT }));
});
