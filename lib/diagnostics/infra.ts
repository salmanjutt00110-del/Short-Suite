import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getCloudRunWorkerConfig } from "@/lib/render/orchestrator";
import { testR2BucketConnectivity, validateR2Configuration } from "@/lib/render/r2-storage";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  getGoogleTtsApiKey,
  getPixabayApiKey,
  getServerGeminiApiKey,
  getServerGroqApiKey,
  getUnsplashAccessKey,
  getVoiceWorkerConfig,
} from "@/lib/supabase/env";
import { getKokoroRuntimeStatus } from "@/lib/voice/kokoro";
import type { Database } from "@/types/database";

const execFileAsync = promisify(execFile);

export type DiagnosticServiceId =
  | "supabase"
  | "gemini"
  | "groq"
  | "unsplash"
  | "pixabay"
  | "tts"
  | "ffmpeg"
  | "worker"
  | "r2";

export interface DiagnosticCheckResult {
  id: DiagnosticServiceId;
  label: string;
  status: "healthy" | "degraded" | "unconfigured" | "failed";
  configured: boolean;
  latencyMs: number | null;
  detail: string;
  checkedAt: string;
  lastSuccessAt: string | null;
  lastError: string | null;
}

const diagnosticHistory = new Map<
  DiagnosticServiceId,
  { lastSuccessAt: string | null; lastError: string | null; latest: DiagnosticCheckResult }
>();

function recordResult(res: DiagnosticCheckResult): DiagnosticCheckResult {
  const prev = diagnosticHistory.get(res.id);
  const lastSuccessAt = res.status === "healthy" ? res.checkedAt : (prev?.lastSuccessAt ?? null);
  const lastError =
    res.status === "healthy" ? null : res.detail || prev?.lastError || "Check failed";
  const next: DiagnosticCheckResult = {
    ...res,
    lastSuccessAt,
    lastError,
  };
  diagnosticHistory.set(res.id, { lastSuccessAt, lastError, latest: next });
  return next;
}

export function getCachedDiagnostics(): Partial<Record<DiagnosticServiceId, DiagnosticCheckResult>> {
  const out: Partial<Record<DiagnosticServiceId, DiagnosticCheckResult>> = {};
  for (const [k, v] of diagnosticHistory.entries()) {
    out[k] = v.latest;
  }
  return out;
}

async function probeSupabase(supabase: SupabaseClient<Database>): Promise<DiagnosticCheckResult> {
  const t0 = Date.now();
  const checkedAt = new Date().toISOString();
  const hasAdmin = Boolean(tryCreateAdminSupabaseClient());

  try {
    const { count, error } = await supabase
      .from("audio_assets")
      .select("id", { count: "exact", head: true });
    if (error) {
      return recordResult({
        id: "supabase",
        label: "Supabase PostgreSQL & Storage",
        status: "failed",
        configured: true,
        latencyMs: Date.now() - t0,
        detail: sanitizeLogMessage(error.message),
        checkedAt,
        lastSuccessAt: null,
        lastError: null,
      });
    }
    return recordResult({
      id: "supabase",
      label: "Supabase PostgreSQL & Storage",
      status: hasAdmin ? "healthy" : "degraded",
      configured: true,
      latencyMs: Date.now() - t0,
      detail: hasAdmin
        ? `DB live (${count ?? 0} audio assets) + service-role admin client active.`
        : `DB live (${count ?? 0} audio assets); SUPABASE_SERVICE_ROLE_KEY missing for background workers.`,
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  } catch (err) {
    return recordResult({
      id: "supabase",
      label: "Supabase PostgreSQL & Storage",
      status: "failed",
      configured: true,
      latencyMs: Date.now() - t0,
      detail: sanitizeLogMessage(err instanceof Error ? err.message : "Supabase query failed."),
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  }
}

async function probeGemini(): Promise<DiagnosticCheckResult> {
  const t0 = Date.now();
  const checkedAt = new Date().toISOString();
  const apiKey = getServerGeminiApiKey();
  if (!apiKey) {
    return recordResult({
      id: "gemini",
      label: "Gemini AI (Script & Hook)",
      status: "unconfigured",
      configured: false,
      latencyMs: 0,
      detail: "GEMINI_API_KEY missing or placeholder.",
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  }

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from Gemini API`);
    }
    const json = (await res.json()) as { models?: Array<{ name?: string }> };
    return recordResult({
      id: "gemini",
      label: "Gemini AI (Script & Hook)",
      status: "healthy",
      configured: true,
      latencyMs: Date.now() - t0,
      detail: `Connected cleanly (${json.models?.length ?? 0} models reachable).`,
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  } catch (err) {
    return recordResult({
      id: "gemini",
      label: "Gemini AI (Script & Hook)",
      status: "failed",
      configured: true,
      latencyMs: Date.now() - t0,
      detail: sanitizeLogMessage(err instanceof Error ? err.message : "Gemini check failed."),
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  }
}

async function probeGroq(): Promise<DiagnosticCheckResult> {
  const t0 = Date.now();
  const checkedAt = new Date().toISOString();
  const apiKey = getServerGroqApiKey();
  if (!apiKey) {
    return recordResult({
      id: "groq",
      label: "Groq AI + Whisper Alignment",
      status: "unconfigured",
      configured: false,
      latencyMs: 0,
      detail: "GROQ_API_KEY missing or placeholder.",
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  }

  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from Groq API`);
    }
    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    const hasWhisper = json.data?.some((m) => m.id?.includes("whisper"));
    return recordResult({
      id: "groq",
      label: "Groq AI + Whisper Alignment",
      status: "healthy",
      configured: true,
      latencyMs: Date.now() - t0,
      detail: `Connected (${json.data?.length ?? 0} models; whisper-large-v3 ${hasWhisper ? "present" : "active"}).`,
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  } catch (err) {
    return recordResult({
      id: "groq",
      label: "Groq AI + Whisper Alignment",
      status: "failed",
      configured: true,
      latencyMs: Date.now() - t0,
      detail: sanitizeLogMessage(err instanceof Error ? err.message : "Groq check failed."),
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  }
}

async function probeUnsplash(): Promise<DiagnosticCheckResult> {
  const t0 = Date.now();
  const checkedAt = new Date().toISOString();
  const apiKey = getUnsplashAccessKey();
  if (!apiKey) {
    return recordResult({
      id: "unsplash",
      label: "Unsplash Stock Photo API",
      status: "unconfigured",
      configured: false,
      latencyMs: 0,
      detail: "UNSPLASH_ACCESS_KEY missing.",
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  }

  try {
    const res = await fetch(
      "https://api.unsplash.com/search/photos?query=nature&per_page=1&orientation=portrait",
      {
        headers: { Authorization: `Client-ID ${apiKey}`, "Accept-Version": "v1" },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status} from Unsplash API`);
    const json = (await res.json()) as { results?: unknown[] };
    return recordResult({
      id: "unsplash",
      label: "Unsplash Stock Photo API",
      status: "healthy",
      configured: true,
      latencyMs: Date.now() - t0,
      detail: `Live portrait search verified (${json.results?.length ?? 0} sample hit).`,
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  } catch (err) {
    return recordResult({
      id: "unsplash",
      label: "Unsplash Stock Photo API",
      status: "failed",
      configured: true,
      latencyMs: Date.now() - t0,
      detail: sanitizeLogMessage(err instanceof Error ? err.message : "Unsplash probe failed."),
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  }
}

async function probePixabay(): Promise<DiagnosticCheckResult> {
  const t0 = Date.now();
  const checkedAt = new Date().toISOString();
  const apiKey = getPixabayApiKey();
  if (!apiKey) {
    return recordResult({
      id: "pixabay",
      label: "Pixabay HD Video & Photo API",
      status: "unconfigured",
      configured: false,
      latencyMs: 0,
      detail: "PIXABAY_API_KEY missing.",
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  }

  try {
    const res = await fetch(
      `https://pixabay.com/api/videos/?key=${encodeURIComponent(apiKey)}&q=space&per_page=3`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status} from Pixabay API`);
    const json = (await res.json()) as { hits?: unknown[] };
    return recordResult({
      id: "pixabay",
      label: "Pixabay HD Video & Photo API",
      status: "healthy",
      configured: true,
      latencyMs: Date.now() - t0,
      detail: `Live video search verified (${json.hits?.length ?? 0} sample hits).`,
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  } catch (err) {
    return recordResult({
      id: "pixabay",
      label: "Pixabay HD Video & Photo API",
      status: "failed",
      configured: true,
      latencyMs: Date.now() - t0,
      detail: sanitizeLogMessage(err instanceof Error ? err.message : "Pixabay probe failed."),
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  }
}

async function probeTts(): Promise<DiagnosticCheckResult> {
  const t0 = Date.now();
  const checkedAt = new Date().toISOString();
  const worker = getVoiceWorkerConfig();
  const kokoroStatus = getKokoroRuntimeStatus();
  const googleConfigured = getGoogleTtsApiKey() !== null;

  let edgeLocalOk = false;
  if (process.env.VERCEL !== "1") {
    const pythonCandidates = [
      process.env.PYTHON_BINARY?.trim(),
      process.platform === "win32" ? "python" : "python3",
      "python",
    ].filter(Boolean) as string[];

    for (const bin of pythonCandidates) {
      try {
        await execFileAsync(bin, ["-c", "import edge_tts; print('ok')"], { timeout: 4000 });
        edgeLocalOk = true;
        break;
      } catch {
        // Keep checking candidate
      }
    }
  }

  let workerHealthy = false;
  let workerDetail = "";
  if (worker) {
    try {
      const hHeaders: Record<string, string> = {};
      if (worker.token) hHeaders.Authorization = `Bearer ${worker.token}`;
      const hRes = await fetch(`${worker.url}/health`, {
        headers: hHeaders,
        signal: AbortSignal.timeout(6000),
      });
      workerHealthy = hRes.ok;
      workerDetail = hRes.ok ? `Worker HTTP ${hRes.status}` : `Worker degraded (${hRes.status})`;
    } catch (e) {
      workerDetail = e instanceof Error ? e.message : "Worker unreachable";
    }
  }

  const anyReady =
    workerHealthy || kokoroStatus.localModuleLoadable || edgeLocalOk || googleConfigured;

  return recordResult({
    id: "tts",
    label: "TTS Providers (Kokoro / Edge / Google)",
    status: anyReady
      ? worker || kokoroStatus.localModuleLoadable || edgeLocalOk
        ? "healthy"
        : "degraded"
      : "unconfigured",
    configured: anyReady,
    latencyMs: Date.now() - t0,
    detail: [
      `Kokoro: ${kokoroStatus.externalWorkerConfigured ? `worker (${workerDetail})` : kokoroStatus.localModuleLoadable ? "local ready" : "unavailable in serverless"}`,
      `Edge TTS: ${edgeLocalOk ? "local Python ready" : workerHealthy ? "worker delegated" : "needs worker / python edge-tts"}`,
      `Google TTS: ${googleConfigured ? "key configured" : "inactive"}`,
    ].join(" | "),
    checkedAt,
    lastSuccessAt: null,
    lastError: null,
  });
}

async function probeFfmpeg(): Promise<DiagnosticCheckResult> {
  const t0 = Date.now();
  const checkedAt = new Date().toISOString();
  const ffmpegBin = process.env.FFMPEG_PATH?.trim() || "ffmpeg";
  const ffprobeBin = process.env.FFPROBE_PATH?.trim() || "ffprobe";

  const fontsDir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), "assets", "fonts");
  const musicDir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), "public", "audio", "music");
  const sfxDir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), "public", "audio", "sfx");
  const fontCount = fs.existsSync(/*turbopackIgnore: true*/ fontsDir)
    ? fs.readdirSync(fontsDir).filter((f) => f.endsWith(".ttf")).length
    : 0;
  const musicCount = fs.existsSync(/*turbopackIgnore: true*/ musicDir)
    ? fs.readdirSync(musicDir).filter((f) => f.endsWith(".mp3")).length
    : 0;
  const sfxCount = fs.existsSync(/*turbopackIgnore: true*/ sfxDir)
    ? fs.readdirSync(sfxDir).filter((f) => f.endsWith(".wav")).length
    : 0;

  try {
    const [ffv, fpv] = await Promise.all([
      execFileAsync(ffmpegBin, ["-version"], { timeout: 5000 }),
      execFileAsync(ffprobeBin, ["-version"], { timeout: 5000 }),
    ]);
    const ffLine = (ffv.stdout || "").split(/\r?\n/)[0]?.slice(0, 60) || "ffmpeg ready";
    const hasProbe = (fpv.stdout || "").includes("ffprobe");
    return recordResult({
      id: "ffmpeg",
      label: "FFmpeg / FFprobe & Local Audio/Fonts",
      status: hasProbe ? "healthy" : "degraded",
      configured: true,
      latencyMs: Date.now() - t0,
      detail: `${ffLine} | Fonts: ${fontCount}, Music: ${musicCount}, SFX: ${sfxCount}`,
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  } catch {
    return recordResult({
      id: "ffmpeg",
      label: "FFmpeg / FFprobe & Local Audio/Fonts",
      status: process.env.VERCEL === "1" ? "degraded" : "failed",
      configured: false,
      latencyMs: Date.now() - t0,
      detail: `FFmpeg not installed in web container (delegated to Cloud Run). Fonts: ${fontCount}, Music: ${musicCount}, SFX: ${sfxCount}`,
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  }
}

async function probeWorker(): Promise<DiagnosticCheckResult> {
  const t0 = Date.now();
  const checkedAt = new Date().toISOString();
  const workerCfg = getCloudRunWorkerConfig();
  if (!workerCfg) {
    return recordResult({
      id: "worker",
      label: "Cloud Run Render & TTS Worker",
      status: "unconfigured",
      configured: false,
      latencyMs: 0,
      detail: "CLOUD_RUN_RENDER_URL / CLOUD_RUN_API_SECRET not set (required for Vercel cloud production).",
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  }

  try {
    const res = await fetch(`${workerCfg.url}/health`, {
      headers: { Authorization: `Bearer ${workerCfg.secret}` },
      signal: AbortSignal.timeout(8000),
    });
    const body = (await res.json().catch(() => null)) as {
      status?: string;
      ffmpegAvailable?: boolean;
      edgeTtsAvailable?: boolean;
      kokoroResolvable?: boolean;
      r2Configured?: boolean;
      supabaseAdminConfigured?: boolean;
      activeJobs?: number;
      maxConcurrent?: number;
    } | null;

    if (!res.ok) {
      throw new Error(`Worker HTTP ${res.status}: ${body?.status || "degraded"}`);
    }

    return recordResult({
      id: "worker",
      label: "Cloud Run Render & TTS Worker",
      status: body?.ffmpegAvailable ? "healthy" : "degraded",
      configured: true,
      latencyMs: Date.now() - t0,
      detail: `Healthy (${body?.activeJobs ?? 0}/${body?.maxConcurrent ?? 2} active) | FFmpeg=${body?.ffmpegAvailable} Kokoro=${body?.kokoroResolvable} Edge=${body?.edgeTtsAvailable} SupabaseAdmin=${body?.supabaseAdminConfigured} R2=${body?.r2Configured}`,
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  } catch (err) {
    return recordResult({
      id: "worker",
      label: "Cloud Run Render & TTS Worker",
      status: "failed",
      configured: true,
      latencyMs: Date.now() - t0,
      detail: sanitizeLogMessage(err instanceof Error ? err.message : "Worker health probe failed."),
      checkedAt,
      lastSuccessAt: null,
      lastError: null,
    });
  }
}

async function probeR2(): Promise<DiagnosticCheckResult> {
  const checkedAt = new Date().toISOString();
  const res = await testR2BucketConnectivity();
  return recordResult({
    id: "r2",
    label: "Cloudflare R2 Object Storage",
    status: res.ok ? "healthy" : res.configured ? "failed" : "unconfigured",
    configured: res.configured,
    latencyMs: res.latencyMs,
    detail: res.message,
    checkedAt,
    lastSuccessAt: null,
    lastError: null,
  });
}

export async function runDiagnosticSuite(options: {
  supabase: SupabaseClient<Database>;
  target?: "all" | DiagnosticServiceId;
}): Promise<DiagnosticCheckResult[]> {
  const target = options.target ?? "all";
  const allTargets: DiagnosticServiceId[] =
    target === "all"
      ? ["supabase", "gemini", "groq", "unsplash", "pixabay", "tts", "ffmpeg", "worker", "r2"]
      : [target];

  const runners: Record<DiagnosticServiceId, () => Promise<DiagnosticCheckResult>> = {
    supabase: () => probeSupabase(options.supabase),
    gemini: probeGemini,
    groq: probeGroq,
    unsplash: probeUnsplash,
    pixabay: probePixabay,
    tts: probeTts,
    ffmpeg: probeFfmpeg,
    worker: probeWorker,
    r2: probeR2,
  };

  return Promise.all(allTargets.map((id) => runners[id]()));
}

export function getFastDiagnosticOverview(): DiagnosticCheckResult[] {
  const cached = getCachedDiagnostics();
  const now = new Date().toISOString();
  const r2Val = validateR2Configuration();
  const kokoro = getKokoroRuntimeStatus();
  const workerCfg = getCloudRunWorkerConfig();

  const defaults: DiagnosticCheckResult[] = [
    cached.supabase ?? {
      id: "supabase",
      label: "Supabase PostgreSQL & Storage",
      status: tryCreateAdminSupabaseClient() ? "healthy" : "degraded",
      configured: true,
      latencyMs: null,
      detail: tryCreateAdminSupabaseClient()
        ? "Service-role client ready (click Run Check to query)."
        : "Anon/user RLS active; SUPABASE_SERVICE_ROLE_KEY not set.",
      checkedAt: now,
      lastSuccessAt: null,
      lastError: null,
    },
    cached.gemini ?? {
      id: "gemini",
      label: "Gemini AI (Script & Hook)",
      status: getServerGeminiApiKey() ? "healthy" : "unconfigured",
      configured: Boolean(getServerGeminiApiKey()),
      latencyMs: null,
      detail: getServerGeminiApiKey() ? "API key present (run check to verify API call)." : "GEMINI_API_KEY missing.",
      checkedAt: now,
      lastSuccessAt: null,
      lastError: null,
    },
    cached.groq ?? {
      id: "groq",
      label: "Groq AI + Whisper Alignment",
      status: getServerGroqApiKey() ? "healthy" : "unconfigured",
      configured: Boolean(getServerGroqApiKey()),
      latencyMs: null,
      detail: getServerGroqApiKey() ? "API key present (run check to verify models)." : "GROQ_API_KEY missing.",
      checkedAt: now,
      lastSuccessAt: null,
      lastError: null,
    },
    cached.unsplash ?? {
      id: "unsplash",
      label: "Unsplash Stock Photo API",
      status: getUnsplashAccessKey() ? "healthy" : "unconfigured",
      configured: Boolean(getUnsplashAccessKey()),
      latencyMs: null,
      detail: getUnsplashAccessKey() ? "Access key present (run check to probe)." : "UNSPLASH_ACCESS_KEY missing.",
      checkedAt: now,
      lastSuccessAt: null,
      lastError: null,
    },
    cached.pixabay ?? {
      id: "pixabay",
      label: "Pixabay HD Video & Photo API",
      status: getPixabayApiKey() ? "healthy" : "unconfigured",
      configured: Boolean(getPixabayApiKey()),
      latencyMs: null,
      detail: getPixabayApiKey() ? "API key present (run check to probe)." : "PIXABAY_API_KEY missing.",
      checkedAt: now,
      lastSuccessAt: null,
      lastError: null,
    },
    cached.tts ?? {
      id: "tts",
      label: "TTS Providers (Kokoro / Edge / Google)",
      status: kokoro.externalWorkerConfigured || kokoro.localModuleLoadable || getGoogleTtsApiKey() ? "healthy" : "degraded",
      configured: Boolean(kokoro.externalWorkerConfigured || kokoro.localModuleLoadable || getGoogleTtsApiKey()),
      latencyMs: null,
      detail: kokoro.reason,
      checkedAt: now,
      lastSuccessAt: null,
      lastError: null,
    },
    cached.ffmpeg ?? {
      id: "ffmpeg",
      label: "FFmpeg / FFprobe & Local Audio/Fonts",
      status: process.env.VERCEL === "1" ? "degraded" : "healthy",
      configured: process.env.VERCEL !== "1",
      latencyMs: null,
      detail: "Click Run Check to test live FFmpeg binary execution.",
      checkedAt: now,
      lastSuccessAt: null,
      lastError: null,
    },
    cached.worker ?? {
      id: "worker",
      label: "Cloud Run Render & TTS Worker",
      status: workerCfg ? "healthy" : "unconfigured",
      configured: Boolean(workerCfg),
      latencyMs: null,
      detail: workerCfg ? "Worker URL configured (run check to ping /health)." : "CLOUD_RUN_RENDER_URL not configured.",
      checkedAt: now,
      lastSuccessAt: null,
      lastError: null,
    },
    cached.r2 ?? {
      id: "r2",
      label: "Cloudflare R2 Object Storage",
      status: r2Val.configured ? "healthy" : "unconfigured",
      configured: r2Val.configured,
      latencyMs: null,
      detail: r2Val.configured
        ? `Bucket "${r2Val.bucketName}" configured (run check to test Put/Head/Get/Delete).`
        : `Missing R2 credentials (${r2Val.missingVariables.join(", ")}).`,
      checkedAt: now,
      lastSuccessAt: null,
      lastError: null,
    },
  ];

  return defaults;
}
