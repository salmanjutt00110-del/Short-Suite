import crypto from "node:crypto";
import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT || "8080");
const WORKER_SECRET = process.env.CLOUD_RUN_API_SECRET?.trim() || "";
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

function timingSafeBearerMatch(headerValue, secret) {
  if (!secret || !headerValue) return false;
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(headerValue);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function checkBinaries() {
  const [ffmpegRes, ffprobeRes] = await Promise.allSettled([
    execFileAsync(process.env.FFMPEG_PATH || "ffmpeg", ["-version"], { timeout: 5000 }),
    execFileAsync(process.env.FFPROBE_PATH || "ffprobe", ["-version"], { timeout: 5000 }),
  ]);
  return {
    ffmpegAvailable: ffmpegRes.status === "fulfilled",
    ffprobeAvailable: ffprobeRes.status === "fulfilled",
    ffmpegLine:
      ffmpegRes.status === "fulfilled"
        ? ffmpegRes.value.stdout.split(/\r?\n/)[0] || "ffmpeg"
        : null,
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  if (req.method === "GET" && url.pathname === "/health") {
    const bins = await checkBinaries();
    const ok = bins.ffmpegAvailable && bins.ffprobeAvailable && !shuttingDown;
    return jsonReply(res, ok ? 200 : 503, {
      status: ok ? "ok" : "degraded",
      shuttingDown,
      activeJobs: activeJobs.size,
      maxConcurrent: MAX_CONCURRENT,
      ...bins,
    });
  }

  if (req.method === "POST" && url.pathname === "/render") {
    if (!timingSafeBearerMatch(req.headers.authorization, WORKER_SECRET)) {
      return jsonReply(res, 401, { error: "Unauthorized render worker request." });
    }
    if (shuttingDown) {
      return jsonReply(res, 503, { error: "Worker draining for shutdown." });
    }
    if (activeJobs.size >= MAX_CONCURRENT) {
      return jsonReply(res, 429, { error: "Worker at concurrency capacity; retry briefly." });
    }

    let bodyRaw = "";
    for await (const chunk of req) {
      bodyRaw += chunk.toString();
      if (bodyRaw.length > 64_000) {
        return jsonReply(res, 413, { error: "Payload too large." });
      }
    }

    let payload;
    try {
      payload = JSON.parse(bodyRaw);
    } catch {
      return jsonReply(res, 400, { error: "Invalid JSON." });
    }

    const { renderId, renderJobId, userId, videoId, packageId } = payload || {};
    if (!renderId || !renderJobId || !userId || !videoId || !packageId) {
      return jsonReply(res, 400, { error: "Missing required render job identifiers." });
    }

    if (activeJobs.has(renderId)) {
      return jsonReply(res, 202, { accepted: true, duplicate: true, renderId });
    }

    activeJobs.add(renderId);

    // Execute dynamically importing orchestrator so Cloud Run shares exact verified Next.js render code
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
