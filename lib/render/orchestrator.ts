import crypto from "node:crypto";
import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import type { RenderProgressEvent } from "@/lib/render/compositor";
import { validateAndResolveRenderManifest } from "@/lib/render/manifest-validator";
import { RenderPipelineError } from "@/lib/render/media-resolver";
import { DEFAULT_RENDER_PROFILE } from "@/lib/render/profiles";
import { isR2Configured, validateR2Configuration } from "@/lib/render/r2-storage";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import type { Database, Json, VideoRenderRow } from "@/types/database";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function resolveRenderClient(passed?: SupabaseClient<Database>): {
  client: SupabaseClient<Database>;
  isAdmin: boolean;
} {
  const admin = tryCreateAdminSupabaseClient();
  if (admin) {
    return { client: admin, isAdmin: true };
  }
  if (passed) {
    return { client: passed, isAdmin: false };
  }
  throw new RenderPipelineError(
    "RENDER_RESOURCE_LIMIT",
    "Authenticated database session unavailable for render execution.",
    { httpStatus: 503 }
  );
}

const activeLocalRenderIds = new Set<string>();
const pendingLocalQueue: Array<{ renderId: string; jobFn: () => Promise<void> }> = [];
let localWorkersRunning = 0;
const MAX_LOCAL_WORKERS = Math.max(
  1,
  Number(process.env.MAX_LOCAL_RENDER_CONCURRENCY || process.env.MAX_CONCURRENT_RENDERS || "1")
);

export function getActiveLocalRenderIds(): string[] {
  return Array.from(
    new Set([
      ...activeLocalRenderIds,
      ...pendingLocalQueue.map((item) => item.renderId),
    ])
  );
}

function enqueueLocalWorker(renderId: string, jobFn: () => Promise<void>) {
  pendingLocalQueue.push({ renderId, jobFn });
  const pump = () => {
    while (localWorkersRunning < MAX_LOCAL_WORKERS && pendingLocalQueue.length > 0) {
      const next = pendingLocalQueue.shift()!;
      localWorkersRunning++;
      const runTask = () =>
        next.jobFn().finally(() => {
          localWorkersRunning--;
          pump();
        });
      try {
        after(() => runTask());
      } catch {
        setImmediate(() => void runTask());
      }
    }
  };
  try {
    after(() => {
      pump();
    });
  } catch {
    setImmediate(pump);
  }
}

export function getCloudRunWorkerConfig(): { url: string; secret: string } | null {
  const url = process.env.CLOUD_RUN_RENDER_URL?.trim();
  const secret = process.env.CLOUD_RUN_API_SECRET?.trim();
  if (
    !url ||
    !secret ||
    url.includes("your-render-worker") ||
    secret.includes("your-render-worker")
  ) {
    return null;
  }
  return { url: url.replace(/\/+$/, ""), secret };
}

/**
 * Dispatches an authenticated request to the Cloud Run worker with safe cold-start headroom
 * and 1 idempotent retry only on 429/503/network errors (never retrying 400/401/403).
 */
export async function dispatchToCloudRunWorker(options: {
  worker: { url: string; secret: string };
  pathname: "/render" | "/produce";
  payload: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 18_000;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(`${options.worker.url}${options.pathname}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${options.worker.secret}`,
        },
        body: JSON.stringify(options.payload),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (res.ok) return;

      const errText = await res.text().catch(() => "");
      const err = new Error(
        `Cloud Run worker rejected ${options.pathname} (HTTP ${res.status})${errText ? `: ${errText.slice(0, 140)}` : ""}`
      );
      if (res.status !== 429 && res.status !== 503) {
        throw err;
      }
      lastError = err;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error("Cloud Run worker unreachable.");
      if (lastError.message.includes("HTTP 40")) {
        throw lastError;
      }
    }

    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 1200));
    }
  }

  throw lastError ?? new Error("Cloud Run worker dispatch failed.");
}

async function appendRenderLog(options: {
  client: SupabaseClient<Database>;
  userId: string;
  jobId: string;
  level: "debug" | "info" | "warn" | "error";
  message: string;
}) {
  await options.client.from("generation_logs").insert({
    user_id: options.userId,
    job_id: options.jobId,
    log_level: options.level,
    message: sanitizeLogMessage(options.message),
  });
}

async function safelyRefundCreditIfNeeded(options: {
  client: SupabaseClient<Database>;
  isAdmin: boolean;
  renderId: string;
}) {
  const { client, isAdmin, renderId } = options;
  if (!isAdmin) {
    try {
      await client.rpc("refund_daily_video_quota");
    } catch {
      // Ignore refund error if already refunded
    }
    return;
  }
  const { data: row } = await client
    .from("video_renders")
    .select("id, user_id, quota_reserved, quota_refunded")
    .eq("id", renderId)
    .maybeSingle();

  if (!row || !row.quota_reserved || row.quota_refunded) return;
  const { data: refunded } = await client.rpc("refund_render_credit", {
    p_user_id: row.user_id,
  });
  if (refunded) {
    await client
      .from("video_renders")
      .update({ quota_refunded: true })
      .eq("id", renderId)
      .eq("quota_refunded", false);
  }
}

export async function runRenderJobLifecycle(options: {
  supabase?: SupabaseClient<Database>;
  renderId: string;
  userId: string;
  videoId: string;
  packageId: string;
  renderJobId: string;
  allowLocalStagingFallback?: boolean;
}): Promise<void> {
  if (activeLocalRenderIds.has(options.renderId)) return;
  activeLocalRenderIds.add(options.renderId);

  const { client, isAdmin } = resolveRenderClient(options.supabase);

  try {
    // Distributed worker lock & ownership check: prevent two Cloud Run / local workers running the same render simultaneously
    const { data: lockRow } = await client
      .from("video_renders")
      .select("status, locked_at, max_retries")
      .eq("id", options.renderId)
      .eq("user_id", options.userId)
      .eq("video_id", options.videoId)
      .eq("package_id", options.packageId)
      .eq("render_job_id", options.renderJobId)
      .maybeSingle();

    if (!lockRow) {
      return;
    }

    if (["completed", "cancelled", "expired"].includes(lockRow.status)) {
      return;
    }
    if (lockRow.locked_at && lockRow.status !== "queued" && lockRow.status !== "pending") {
      const lockAgeMs = Date.now() - new Date(lockRow.locked_at).getTime();
      if (Number.isFinite(lockAgeMs) && lockAgeMs < 8 * 60_000) {
        return;
      }
    }

    const startedAt = new Date().toISOString();
    if (isAdmin) {
      const staleCutoff = new Date(Date.now() - 8 * 60_000).toISOString();
      const { data: claimed } = await client
        .from("video_renders")
        .update({ status: "preparing", stage_step: 1, progress: 5, started_at: startedAt, locked_at: startedAt })
        .eq("id", options.renderId)
        .eq("user_id", options.userId)
        .eq("video_id", options.videoId)
        .eq("package_id", options.packageId)
        .eq("render_job_id", options.renderJobId)
        .not("status", "in", "(completed,cancelled,expired)")
        .or(`locked_at.is.null,status.in.(queued,pending),locked_at.lt.${staleCutoff}`)
        .select("id");

      if (!claimed || claimed.length === 0) {
        return;
      }

      await Promise.all([
        client
          .from("generation_jobs")
          .update({
            status: "preparing",
            progress: 5,
            current_step: "1. Validating Project",
            started_at: startedAt,
          })
          .eq("id", options.renderJobId),
        client
          .from("videos")
          .update({ status: "processing", production_stage: "video_rendering" })
          .eq("id", options.videoId)
          .eq("user_id", options.userId),
      ]);
    } else {
      await client.rpc("render_job_progress_secure", {
        p_render_id: options.renderId,
        p_job_id: options.renderJobId,
        p_status: "preparing",
        p_stage_step: 1,
        p_progress: 5,
        p_message: "1. Validating Project",
      });
    }

    const maxRetries = lockRow?.max_retries ?? 2;
    let attempt = 0;

    while (attempt <= maxRetries) {
      attempt++;
      try {
        const { executeVideoRenderPipeline } = await import("@/lib/render/compositor");
        const result = await executeVideoRenderPipeline({
          supabase: client,
          userId: options.userId,
          videoId: options.videoId,
          packageId: options.packageId,
          renderJobId: options.renderJobId,
          allowLocalStagingFallback: options.allowLocalStagingFallback,
          isCancelled: async () => {
            const { data } = await client
              .from("video_renders")
              .select("status")
              .eq("id", options.renderId)
              .maybeSingle();
            return data?.status === "cancelled";
          },
          onProgress: async (ev: RenderProgressEvent) => {
            if (isAdmin) {
              await Promise.all([
                client
                  .from("video_renders")
                  .update({
                    status: ev.status,
                    stage_step: ev.stageStep,
                    progress: ev.progress,
                    ...(ev.telemetry?.encoderUsed ? { encoder_used: ev.telemetry.encoderUsed } : {}),
                    ...(typeof ev.telemetry?.hardwareAccelerated === "boolean"
                      ? { hardware_accelerated: ev.telemetry.hardwareAccelerated }
                      : {}),
                    ...(ev.telemetry ? { telemetry: ev.telemetry as unknown as Json } : {}),
                  })
                  .eq("id", options.renderId)
                  .neq("status", "cancelled"),
                client
                  .from("generation_jobs")
                  .update({
                    status: ev.status,
                    progress: ev.progress,
                    current_step: ev.message,
                  })
                  .eq("id", options.renderJobId)
                  .neq("status", "cancelled"),
              ]);
            } else {
              await client.rpc("render_job_progress_secure", {
                p_render_id: options.renderId,
                p_job_id: options.renderJobId,
                p_status: ev.status,
                p_stage_step: ev.stageStep,
                p_progress: ev.progress,
                p_message: ev.message,
                p_encoder_used: ev.telemetry?.encoderUsed ?? null,
                p_hardware_accelerated:
                  typeof ev.telemetry?.hardwareAccelerated === "boolean"
                    ? ev.telemetry.hardwareAccelerated
                    : null,
                p_telemetry: (ev.telemetry as unknown as Json) ?? null,
              });
            }
          },
        });

        const completedAtDate = new Date();
        const completedAt = completedAtDate.toISOString();
        const expiresAt = new Date(completedAtDate.getTime() + SEVEN_DAYS_MS).toISOString();
        const exportDownloadPath = `/api/render/exports/${options.renderId}/download`;
        const thumbDownloadPath = `/api/render/exports/${options.renderId}/download?kind=thumbnail`;
        const telemetryObj = {
          renderDurationMs: result.renderDurationMs,
          uploadDurationMs: result.uploadDurationMs,
          peakRssMb: result.peakRssMb,
          clipCount: result.clipCount,
          audioMeanVolumeDb: result.verification.audioMeanVolumeDb,
          audioMaxVolumeDb: result.verification.audioMaxVolumeDb,
        } as unknown as Json;

        if (isAdmin) {
          await Promise.all([
            client
              .from("video_renders")
              .update({
                status: "completed",
                stage_step: 9,
                progress: 100,
                encoder_used: result.encoderUsed,
                hardware_accelerated: result.hardwareAccelerated,
                duration_seconds: result.verification.durationSeconds,
                file_size_bytes: result.verification.fileSizeBytes,
                storage_backend: result.storageBackend,
                r2_bucket: result.bucket,
                r2_object_key: result.mp4ObjectKey,
                checksum: result.verification.sha256,
                thumbnail_object_key: result.thumbnailObjectKey,
                ffprobe_report: result.verification as unknown as Json,
                telemetry: telemetryObj,
                verification_status: "passed",
                completed_at: completedAt,
                expires_at: expiresAt,
              })
              .eq("id", options.renderId),
            client
              .from("generation_jobs")
              .update({
                status: "completed",
                progress: 100,
                current_step: "9. Completed — Verified 1080×1920 MP4 Ready",
                completed_at: completedAt,
              })
              .eq("id", options.renderJobId),
            client
              .from("videos")
              .update({
                status: "completed",
                workflow_step: 7,
                production_stage: "completed",
                duration: Math.round(result.verification.durationSeconds),
                latest_render_id: options.renderId,
                export_expires_at: expiresAt,
                r2_object_key: result.mp4ObjectKey,
                r2_thumbnail_key: result.thumbnailObjectKey,
                output_url: exportDownloadPath,
                thumbnail_url: thumbDownloadPath,
              })
              .eq("id", options.videoId)
              .eq("user_id", options.userId),
            client.from("media_assets").insert({
              user_id: options.userId,
              video_id: options.videoId,
              asset_type: "final_export",
              source:
                result.storageBackend === "r2"
                  ? "r2_storage"
                  : result.storageBackend === "supabase_storage"
                    ? "supabase_storage"
                    : "ffmpeg_render",
              storage_bucket: result.bucket,
              storage_path: result.mp4ObjectKey,
              width: result.verification.width,
              height: result.verification.height,
              duration_seconds: result.verification.durationSeconds,
              file_size_bytes: result.verification.fileSizeBytes,
              sample_rate: result.verification.audioSampleRate,
              license_metadata: {
                sha256: result.verification.sha256,
                renderId: options.renderId,
                expiresAt,
              } as unknown as Json,
            }),
            appendRenderLog({
              client,
              userId: options.userId,
              jobId: options.renderJobId,
              level: "info",
              message: `Completed 1080x1920 render (${result.verification.durationSeconds}s, ${result.verification.fileSizeBytes} bytes, ${result.encoderUsed}, backend=${result.storageBackend})`,
            }),
          ]);
        } else {
          await client.rpc("render_job_complete_secure", {
            p_render_id: options.renderId,
            p_job_id: options.renderJobId,
            p_video_id: options.videoId,
            p_encoder_used: result.encoderUsed,
            p_hardware_accelerated: result.hardwareAccelerated,
            p_duration_seconds: result.verification.durationSeconds,
            p_file_size_bytes: result.verification.fileSizeBytes,
            p_storage_backend: result.storageBackend,
            p_r2_bucket: result.bucket,
            p_r2_object_key: result.mp4ObjectKey,
            p_checksum: result.verification.sha256,
            p_thumbnail_object_key: result.thumbnailObjectKey,
            p_ffprobe_report: result.verification as unknown as Json,
            p_telemetry: telemetryObj,
            p_expires_at: expiresAt,
          });
          await appendRenderLog({
            client,
            userId: options.userId,
            jobId: options.renderJobId,
            level: "info",
            message: `Completed 1080x1920 render (${result.verification.durationSeconds}s, ${result.verification.fileSizeBytes} bytes, ${result.encoderUsed}, backend=${result.storageBackend})`,
          });
        }

        return;
      } catch (err) {
        const pipeErr =
          err instanceof RenderPipelineError
            ? err
            : new RenderPipelineError(
                "FFMPEG_FAILED",
                err instanceof Error ? err.message : "Unknown render error",
                { retryable: false }
              );

        if (pipeErr.code === "JOB_CANCELLED") {
          if (isAdmin) {
            const cancelledAt = new Date().toISOString();
            await Promise.all([
              client
                .from("video_renders")
                .update({
                  status: "cancelled",
                  verification_status: "failed",
                  error_code: "JOB_CANCELLED",
                  safe_error_message: "Render cancelled by user.",
                  completed_at: cancelledAt,
                })
                .eq("id", options.renderId),
              client
                .from("generation_jobs")
                .update({
                  status: "cancelled",
                  current_step: "Cancelled",
                  error_message: "Render cancelled by user.",
                  completed_at: cancelledAt,
                })
                .eq("id", options.renderJobId),
              safelyRefundCreditIfNeeded({ client, isAdmin, renderId: options.renderId }),
            ]);
          } else {
            await client.rpc("render_job_fail_secure", {
              p_render_id: options.renderId,
              p_job_id: options.renderJobId,
              p_video_id: options.videoId,
              p_status: "cancelled",
              p_error_code: "JOB_CANCELLED",
              p_safe_error_message: "Render cancelled by user.",
            });
          }
          return;
        }

        const shouldRetry = pipeErr.retryable && attempt <= maxRetries;
        if (isAdmin) {
          await client
            .from("video_renders")
            .update({ retry_count: attempt })
            .eq("id", options.renderId);
        }

        if (shouldRetry) {
          await appendRenderLog({
            client,
            userId: options.userId,
            jobId: options.renderJobId,
            level: "warn",
            message: `Transient render error (${pipeErr.code}); retry attempt ${attempt}/${maxRetries}: ${pipeErr.message}`,
          });
          await new Promise((r) => setTimeout(r, 1000 * attempt));
          continue;
        }

        const safeMsg = sanitizeLogMessage(pipeErr.message);
        if (isAdmin) {
          const failedAt = new Date().toISOString();
          await Promise.all([
            client
              .from("video_renders")
              .update({
                status: "failed",
                verification_status: "failed",
                error_code: pipeErr.code,
                safe_error_message: safeMsg,
                completed_at: failedAt,
              })
              .eq("id", options.renderId),
            client
              .from("generation_jobs")
              .update({
                status: "failed",
                current_step: `Failed (${pipeErr.code})`,
                error_message: safeMsg,
                completed_at: failedAt,
              })
              .eq("id", options.renderJobId),
            client
              .from("videos")
              .update({ status: "failed", production_stage: "failed" })
              .eq("id", options.videoId)
              .eq("user_id", options.userId),
            safelyRefundCreditIfNeeded({ client, isAdmin, renderId: options.renderId }),
          ]);
        } else {
          await client.rpc("render_job_fail_secure", {
            p_render_id: options.renderId,
            p_job_id: options.renderJobId,
            p_video_id: options.videoId,
            p_status: "failed",
            p_error_code: pipeErr.code,
            p_safe_error_message: safeMsg,
          });
        }
        await appendRenderLog({
          client,
          userId: options.userId,
          jobId: options.renderJobId,
          level: "error",
          message: `Render permanently failed [${pipeErr.code}]: ${safeMsg}`,
        });
        return;
      }
    }
  } finally {
    activeLocalRenderIds.delete(options.renderId);
  }
}

export async function createAndDispatchRenderJob(options: {
  supabase?: SupabaseClient<Database>;
  userId: string;
  videoId: string;
  packageId?: string;
  idempotencyKey?: string;
  allowLocalStagingFallback?: boolean;
  skipQuotaReservation?: boolean;
}): Promise<{
  created: boolean;
  render: VideoRenderRow;
  queueMode: "cloud_run" | "local_ffmpeg";
}> {
  const { client, isAdmin } = resolveRenderClient(options.supabase);

  const bundle = await validateAndResolveRenderManifest({
    supabase: client,
    userId: options.userId,
    videoId: options.videoId,
    packageId: options.packageId,
  });

  const allowLocal =
    options.allowLocalStagingFallback ||
    process.env.SHORTSUITE_ALLOW_LOCAL_EXPORT_STAGING === "true";
  const r2Check = validateR2Configuration();
  const hasSupabaseExportVault = Boolean(client);
  if (!r2Check.configured && !hasSupabaseExportVault && !allowLocal) {
    throw new RenderPipelineError(
      "R2_UPLOAD_FAILED",
      `Cloudflare R2 credentials (${r2Check.missingVariables.join(", ")}) are not configured yet.`,
      { httpStatus: 503 }
    );
  }

  const { data: existingActive } = await client
    .from("video_renders")
    .select("*")
    .eq("video_id", bundle.video.id)
    .eq("package_id", bundle.pkg.id)
    .in("status", [
      "pending",
      "queued",
      "preparing",
      "downloading_assets",
      "validating_manifest",
      "composing_video",
      "rendering_audio",
      "encoding",
      "verifying",
      "uploading",
    ])
    .maybeSingle();

  if (existingActive) {
    const row = existingActive as VideoRenderRow;
    const refIso = row.locked_at ?? row.updated_at ?? row.started_at ?? row.created_at;
    const refMs = refIso ? new Date(refIso).getTime() : 0;
    const stale = refMs > 0 && Date.now() - refMs > 340_000;

    if (!stale) {
      return {
        created: false,
        render: row,
        queueMode: getCloudRunWorkerConfig() ? "cloud_run" : "local_ffmpeg",
      };
    }

    const recoveryMsg = "Previous render timed out before completion — starting fresh render.";
    if (isAdmin) {
      await Promise.all([
        client
          .from("video_renders")
          .update({
            status: "failed",
            verification_status: "failed",
            error_code: "FFMPEG_TIMEOUT",
            safe_error_message: recoveryMsg,
            completed_at: new Date().toISOString(),
          })
          .eq("id", row.id)
          .eq("user_id", options.userId),
        client
          .from("generation_jobs")
          .update({
            status: "failed",
            current_step: "Recovered timed-out render",
            error_message: recoveryMsg,
            completed_at: new Date().toISOString(),
          })
          .eq("id", row.render_job_id)
          .eq("user_id", options.userId),
      ]);
    } else {
      await client.rpc("render_job_fail_secure", {
        p_render_id: row.id,
        p_job_id: row.render_job_id,
        p_video_id: bundle.video.id,
        p_status: "failed",
        p_error_code: "FFMPEG_TIMEOUT",
        p_safe_error_message: recoveryMsg,
      });
    }
  }

  const normalizedKey =
    options.idempotencyKey?.trim().slice(0, 140) ||
    `pkg-${bundle.pkg.id}-v${bundle.pkg.version}-${crypto.randomUUID()}`;

  if (options.idempotencyKey) {
    const { data: byKey } = await client
      .from("video_renders")
      .select("*")
      .eq("user_id", options.userId)
      .eq("video_id", bundle.video.id)
      .eq("idempotency_key", normalizedKey)
      .maybeSingle();

    if (byKey) {
      return {
        created: false,
        render: byKey as VideoRenderRow,
        queueMode: getCloudRunWorkerConfig() ? "cloud_run" : "local_ffmpeg",
      };
    }
  }

  if (!options.skipQuotaReservation) {
    if (isAdmin) {
      const { data: reserved } = await client.rpc("reserve_render_credit", {
        p_user_id: options.userId,
      });
      if (!reserved) {
        throw new RenderPipelineError(
          "RENDER_RESOURCE_LIMIT",
          "Daily video limit reached. Limits reset daily at midnight UTC.",
          { httpStatus: 429 }
        );
      }
    } else {
      const { data: dailyRes } = await client.rpc("reserve_daily_video_quota");
      const allowed = (dailyRes as { allowed?: boolean; dailyLimit?: number; dailyUsed?: number } | null)?.allowed;
      if (!allowed) {
        const lim = (dailyRes as { dailyLimit?: number } | null)?.dailyLimit ?? 3;
        throw new RenderPipelineError(
          "RENDER_RESOURCE_LIMIT",
          `Daily video limit reached (${lim}/${lim} videos used today). Limits reset at midnight UTC.`,
          { httpStatus: 429 }
        );
      }
    }
  }

  const cloudRunCfg = getCloudRunWorkerConfig();
  const queueMode: "cloud_run" | "local_ffmpeg" = cloudRunCfg ? "cloud_run" : "local_ffmpeg";

  const { data: jobRow, error: jobErr } = await client
    .from("generation_jobs")
    .insert({
      user_id: options.userId,
      video_id: bundle.video.id,
      status: "queued",
      progress: 0,
      current_step: "Queued for 1080×1920 MP4 Render",
      provider: cloudRunCfg ? "cloud_run" : "ffmpeg_render",
      model: DEFAULT_RENDER_PROFILE.id,
      job_type: "video_render",
    })
    .select("*")
    .single();

  if (jobErr || !jobRow) {
    if (!options.skipQuotaReservation) {
      if (isAdmin) await client.rpc("refund_render_credit", { p_user_id: options.userId });
      else await client.rpc("refund_daily_video_quota");
    }
    throw new RenderPipelineError("FFMPEG_FAILED", "Unable to create render tracking job.", {
      httpStatus: 500,
    });
  }

  let renderRow: VideoRenderRow | null = null;
  let renderErrMsg: string | null = null;

  if (isAdmin) {
    const res = await client
      .from("video_renders")
      .insert({
        user_id: options.userId,
        video_id: bundle.video.id,
        package_id: bundle.pkg.id,
        render_job_id: jobRow.id,
        manifest_version: bundle.pkg.version,
        manifest_checksum: bundle.manifestChecksum,
        idempotency_key: normalizedKey,
        status: "queued",
        stage_step: 1,
        progress: 2,
        render_profile: DEFAULT_RENDER_PROFILE.id,
        output_width: DEFAULT_RENDER_PROFILE.width,
        output_height: DEFAULT_RENDER_PROFILE.height,
        fps: DEFAULT_RENDER_PROFILE.fps,
        video_codec: DEFAULT_RENDER_PROFILE.videoCodec,
        audio_codec: DEFAULT_RENDER_PROFILE.audioCodec,
        storage_backend: isR2Configured() ? "r2" : "supabase_storage",
        quota_reserved: true,
        quota_refunded: false,
        verification_status: "pending",
      })
      .select("*")
      .single();
    renderRow = res.data as VideoRenderRow | null;
    renderErrMsg = res.error?.message ?? null;
  } else {
    const res = await client.rpc("render_job_create_secure", {
      p_video_id: bundle.video.id,
      p_package_id: bundle.pkg.id,
      p_render_job_id: jobRow.id,
      p_manifest_version: bundle.pkg.version,
      p_manifest_checksum: bundle.manifestChecksum,
      p_idempotency_key: normalizedKey,
      p_render_profile: DEFAULT_RENDER_PROFILE.id,
      p_width: DEFAULT_RENDER_PROFILE.width,
      p_height: DEFAULT_RENDER_PROFILE.height,
      p_fps: DEFAULT_RENDER_PROFILE.fps,
      p_quota_reserved: true,
    });
    renderRow = res.data as VideoRenderRow | null;
    renderErrMsg = res.error?.message ?? null;
  }

  if (!renderRow) {
    await Promise.all([
      client.from("generation_jobs").delete().eq("id", jobRow.id),
      !options.skipQuotaReservation
        ? isAdmin
          ? client.rpc("refund_render_credit", { p_user_id: options.userId })
          : client.rpc("refund_daily_video_quota")
        : Promise.resolve(),
    ]);
    throw new RenderPipelineError("FFMPEG_FAILED", renderErrMsg || "Unable to queue render.", {
      httpStatus: 500,
    });
  }

  if (cloudRunCfg) {
    try {
      await dispatchToCloudRunWorker({
        worker: cloudRunCfg,
        pathname: "/render",
        payload: {
          renderId: renderRow.id,
          renderJobId: jobRow.id,
          userId: options.userId,
          videoId: bundle.video.id,
          packageId: bundle.pkg.id,
        },
      });
    } catch (dispatchErr) {
      await safelyRefundCreditIfNeeded({ client, isAdmin, renderId: renderRow.id });
      const errMsg = sanitizeLogMessage(
        dispatchErr instanceof Error ? dispatchErr.message : "Cloud Run worker unreachable."
      );
      if (isAdmin) {
        await Promise.all([
          client
            .from("video_renders")
            .update({
              status: "failed",
              verification_status: "failed",
              error_code: "FFMPEG_FAILED",
              safe_error_message: errMsg,
            })
            .eq("id", renderRow.id),
          client
            .from("generation_jobs")
            .update({ status: "failed", error_message: errMsg })
            .eq("id", jobRow.id),
        ]);
      } else {
        await client.rpc("render_job_fail_secure", {
          p_render_id: renderRow.id,
          p_job_id: jobRow.id,
          p_video_id: bundle.video.id,
          p_status: "failed",
          p_error_code: "FFMPEG_FAILED",
          p_safe_error_message: errMsg,
        });
      }
      throw new RenderPipelineError("FFMPEG_FAILED", errMsg, { httpStatus: 502 });
    }
  } else {
    enqueueLocalWorker(renderRow.id, () =>
      runRenderJobLifecycle({
        supabase: client,
        renderId: renderRow!.id,
        userId: options.userId,
        videoId: bundle.video.id,
        packageId: bundle.pkg.id,
        renderJobId: jobRow.id,
        allowLocalStagingFallback: allowLocal,
      })
    );
  }

  return {
    created: true,
    render: renderRow,
    queueMode,
  };
}

export async function cancelRenderJob(options: {
  supabase?: SupabaseClient<Database>;
  userId: string;
  renderId: string;
}): Promise<VideoRenderRow> {
  const { client, isAdmin } = resolveRenderClient(options.supabase);
  const { data: row } = await client
    .from("video_renders")
    .select("*")
    .eq("id", options.renderId)
    .eq("user_id", options.userId)
    .maybeSingle();

  if (!row) {
    throw new RenderPipelineError("INVALID_RENDER_MANIFEST", "Render job not found.", {
      httpStatus: 404,
    });
  }

  if (["completed", "failed", "cancelled", "expired"].includes(row.status)) {
    return row as VideoRenderRow;
  }

  if (isAdmin) {
    const now = new Date().toISOString();
    const { data: updated } = await client
      .from("video_renders")
      .update({
        status: "cancelled",
        verification_status: "failed",
        error_code: "JOB_CANCELLED",
        safe_error_message: "Cancelled by user.",
        completed_at: now,
      })
      .eq("id", row.id)
      .eq("user_id", options.userId)
      .select("*")
      .single();

    await Promise.all([
      client
        .from("generation_jobs")
        .update({
          status: "cancelled",
          current_step: "Cancelled",
          error_message: "Cancelled by user.",
          completed_at: now,
        })
        .eq("id", row.render_job_id),
      safelyRefundCreditIfNeeded({ client, isAdmin, renderId: row.id }),
    ]);

    return (updated ?? row) as VideoRenderRow;
  }

  await client.rpc("render_job_fail_secure", {
    p_render_id: row.id,
    p_job_id: row.render_job_id,
    p_video_id: row.video_id,
    p_status: "cancelled",
    p_error_code: "JOB_CANCELLED",
    p_safe_error_message: "Cancelled by user.",
  });

  const { data: updated } = await client
    .from("video_renders")
    .select("*")
    .eq("id", row.id)
    .maybeSingle();

  return (updated ?? row) as VideoRenderRow;
}

export { safelyRefundCreditIfNeeded };
