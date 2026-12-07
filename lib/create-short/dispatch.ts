import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveCaptionStyleSpec } from "@/config/captions";
import { runCreateShortBackgroundPipeline } from "@/lib/create-short/pipeline";
import { computeBackendProductionEta, type RealTimeEtaEstimate } from "@/lib/render/eta";
import { dispatchToCloudRunWorker, getCloudRunWorkerConfig } from "@/lib/render/orchestrator";
import { validateR2Configuration } from "@/lib/render/r2-storage";
import { isExportExpired } from "@/lib/render/retention";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { tryCreateBearerSupabaseClient } from "@/lib/supabase/server";
import type { AudioMixValidationReport } from "@/lib/audio/mixer";
import type {
  Database,
  GenerationJobRow,
  Json,
  VideoRenderRow,
  VideoRow,
} from "@/types/database";

export const ACTIVE_PIPELINE_JOB_STATUSES = [
  "queued",
  "preparing",
  "processing",
  "rendering_audio",
  "aligning",
  "encoding",
  "verifying",
  "uploading",
] as const;

export const ACTIVE_RENDER_STATUSES = [
  "queued",
  "preparing",
  "downloading_assets",
  "validating_manifest",
  "composing_video",
  "rendering_audio",
  "encoding",
  "verifying",
  "uploading",
] as const;

function isStaleBackgroundRecord(
  record: { updated_at?: string | null; started_at?: string | null; created_at?: string | null },
  thresholdMs: number
): boolean {
  const refIso = record.updated_at ?? record.started_at ?? record.created_at;
  if (!refIso) return false;
  const ts = new Date(refIso).getTime();
  return Number.isFinite(ts) && Date.now() - ts > thresholdMs;
}

export async function resolveWorkerSupabaseClient(
  request: NextRequest,
  requestSupabase: SupabaseClient<Database>
): Promise<SupabaseClient<Database> | null> {
  const admin = tryCreateAdminSupabaseClient();
  if (admin) return admin;

  const authHeader = request.headers.get("authorization");
  if (authHeader && /^Bearer\s+.+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    const bearer = tryCreateBearerSupabaseClient(token);
    if (bearer) return bearer;
  }

  const {
    data: { session },
  } = await requestSupabase.auth.getSession();
  if (session?.access_token) {
    return tryCreateBearerSupabaseClient(session.access_token);
  }

  return null;
}

export interface DispatchProductionResult {
  ok: true;
  created: boolean;
  alreadyRunning: boolean;
  job: GenerationJobRow;
  eta: RealTimeEtaEstimate;
}

export interface DispatchProductionError {
  ok: false;
  httpStatus: number;
  error: string;
}

export async function enqueueCreateShortProductionJob(options: {
  request: NextRequest;
  supabase: SupabaseClient<Database>;
  userId: string;
  videoId: string;
  mode: "start" | "retry";
}): Promise<DispatchProductionResult | DispatchProductionError> {
  const { request, supabase, userId, videoId, mode } = options;

  const [{ data: videoData }, { data: scenesData }, { data: latestJobs }, { data: latestRenders }] =
    await Promise.all([
      supabase
        .from("videos")
        .select("*")
        .eq("id", videoId)
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("video_scenes")
        .select("id")
        .eq("video_id", videoId),
      supabase
        .from("generation_jobs")
        .select("*")
        .eq("video_id", videoId)
        .eq("user_id", userId)
        .eq("job_type", "create_short_pipeline")
        .order("created_at", { ascending: false })
        .limit(1),
      supabase
        .from("video_renders")
        .select("*")
        .eq("video_id", videoId)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1),
    ]);

  if (!videoData) {
    return { ok: false, httpStatus: 404, error: "Project not found for your account." };
  }

  const video = videoData as VideoRow;
  const sceneCount = scenesData?.length ?? 0;
  if (sceneCount === 0) {
    return {
      ok: false,
      httpStatus: 400,
      error: "Generate your AI script and visual scenes before starting production.",
    };
  }

  const latestJob = (latestJobs?.[0] as GenerationJobRow | undefined) ?? null;
  const latestRender = (latestRenders?.[0] as VideoRenderRow | undefined) ?? null;

  const workerClient = await resolveWorkerSupabaseClient(request, supabase);
  if (!workerClient) {
    return {
      ok: false,
      httpStatus: 500,
      error: "Unable to initialize authenticated background worker session.",
    };
  }

  const jobStaleWindowMs = mode === "retry" ? 3 * 60_000 : 12 * 60_000;

  // Idempotency guard: avoid spawning duplicate jobs on double-click or page reload,
  // while cleanly recovering orphaned jobs that timed out without reaching a terminal state.
  if (
    latestJob &&
    ACTIVE_PIPELINE_JOB_STATUSES.includes(
      latestJob.status as (typeof ACTIVE_PIPELINE_JOB_STATUSES)[number]
    )
  ) {
    if (!isStaleBackgroundRecord(latestJob, jobStaleWindowMs)) {
      const eta = await computeBackendProductionEta({
        supabase,
        userId,
        targetDurationSeconds: Number(video.duration || 40),
        clipCount: sceneCount,
        captionStyleId: resolveCaptionStyleSpec(video.caption_preference || "kinetic-pro").id,
        currentStage: video.production_stage || "preparing",
        progress: latestJob.progress,
        startedAtIso: latestJob.started_at,
      });
      return {
        ok: true,
        created: false,
        alreadyRunning: true,
        job: latestJob,
        eta,
      };
    }

    await workerClient
      .from("generation_jobs")
      .update({
        status: "failed",
        error_message: "Previous background run timed out before finishing — resuming from saved assets.",
        current_step: "Recovered timed-out background job",
        completed_at: new Date().toISOString(),
      })
      .eq("id", latestJob.id)
      .eq("user_id", userId);
  }

  if (
    latestRender &&
    ACTIVE_RENDER_STATUSES.includes(latestRender.status as (typeof ACTIVE_RENDER_STATUSES)[number])
  ) {
    const renderStale =
      isStaleBackgroundRecord(
        {
          updated_at: latestRender.locked_at ?? latestRender.updated_at,
          started_at: latestRender.started_at,
          created_at: latestRender.created_at,
        },
        12 * 60_000
      );

    if (!renderStale) {
      const eta = await computeBackendProductionEta({
        supabase,
        userId,
        targetDurationSeconds: Number(video.duration || 40),
        clipCount: sceneCount,
        captionStyleId: resolveCaptionStyleSpec(video.caption_preference || "kinetic-pro").id,
        currentStage: latestRender.status,
        progress: latestRender.progress,
        startedAtIso: latestRender.started_at ?? latestRender.created_at,
        activeRenderTelemetry: (latestRender.telemetry as Record<string, unknown> | null) ?? null,
      });

      if (latestJob) {
        return {
          ok: true,
          created: false,
          alreadyRunning: true,
          job: latestJob,
          eta,
        };
      }
    } else {
      await workerClient
        .from("video_renders")
        .update({
          status: "failed",
          verification_status: "failed",
          error_code: "FFMPEG_FAILED",
          safe_error_message: "Previous render timed out before completion — retrying safely.",
          completed_at: new Date().toISOString(),
        })
        .eq("id", latestRender.id)
        .eq("user_id", userId);
    }
  }

  const nowIso = new Date().toISOString();
  const captionId = resolveCaptionStyleSpec(video.caption_preference || "kinetic-pro").id;
  const eta = await computeBackendProductionEta({
    supabase,
    userId,
    targetDurationSeconds: Number(video.duration || 40),
    clipCount: sceneCount,
    captionStyleId: captionId,
    currentStage: "preparing",
    progress: 8,
    startedAtIso: nowIso,
  });

  const prevTel =
    latestJob?.stage_telemetry &&
    typeof latestJob.stage_telemetry === "object" &&
    !Array.isArray(latestJob.stage_telemetry)
      ? (latestJob.stage_telemetry as Record<string, unknown>)
      : {};
  const nextRetryCount = mode === "retry" ? Number(prevTel.retryCount ?? 0) + 1 : 0;

  const { data: quotaRes, error: quotaErr } = await supabase.rpc("reserve_daily_video_quota");
  if (quotaErr) {
    return {
      ok: false,
      httpStatus: 500,
      error: "Unable to verify daily video creation limit.",
    };
  }
  const quotaObj =
    quotaRes && typeof quotaRes === "object" && !Array.isArray(quotaRes)
      ? (quotaRes as {
          allowed?: boolean;
          dailyLimit?: number;
          dailyUsed?: number;
          remainingToday?: number;
          resetDate?: string;
        })
      : null;

  if (!quotaObj?.allowed) {
    const limit = Number(quotaObj?.dailyLimit ?? 3);
    return {
      ok: false,
      httpStatus: 429,
      error: `Daily limit reached (${limit}/${limit} videos used today). Your free daily quota resets at midnight UTC, or ask the admin to increase your daily limit.`,
    };
  }

  const { data: createdJob, error: jobErr } = await workerClient
    .from("generation_jobs")
    .insert({
      user_id: userId,
      video_id: videoId,
      job_type: "create_short_pipeline",
      status: "preparing",
      progress: 8,
      current_step:
        mode === "retry"
          ? "Resuming automated production from saved assets"
          : "Preparing automated ShortSuite pipeline",
      started_at: nowIso,
      estimated_completion_at: eta.estimatedCompletionAt,
      stage_telemetry: {
        mode,
        retryCount: nextRetryCount,
        sceneCount,
        captionStyleId: captionId,
      } as unknown as Json,
    })
    .select("*")
    .single();

  if (jobErr || !createdJob) {
    try {
      await supabase.rpc("refund_daily_video_quota");
    } catch {
      // Best-effort quota refund
    }
    return {
      ok: false,
      httpStatus: 500,
      error: jobErr?.message || "Failed initializing production job.",
    };
  }

  await supabase
    .from("videos")
    .update({
      workflow_step: 6,
      production_stage: "preparing",
      production_started_at: video.production_started_at ?? nowIso,
      estimated_completion_at: eta.estimatedCompletionAt,
      approved_at: video.approved_at ?? nowIso,
      status: "processing",
    })
    .eq("id", videoId)
    .eq("user_id", userId);

  const cloudRunCfg = getCloudRunWorkerConfig();
  if (cloudRunCfg) {
    try {
      await dispatchToCloudRunWorker({
        worker: cloudRunCfg,
        pathname: "/produce",
        payload: {
          jobId: createdJob.id,
          userId,
          videoId,
        },
      });
    } catch (workerErr) {
      try {
        await supabase.rpc("refund_daily_video_quota");
      } catch {
        // Best-effort quota refund
      }
      const safeErr =
        workerErr instanceof Error ? workerErr.message : "Cloud Run worker unreachable.";
      await Promise.all([
        workerClient
          .from("generation_jobs")
          .update({
            status: "failed",
            error_message: safeErr,
            current_step: "Cloud worker unavailable — prepared assets preserved",
            completed_at: new Date().toISOString(),
          })
          .eq("id", createdJob.id)
          .eq("user_id", userId),
        workerClient
          .from("videos")
          .update({ production_stage: "failed" })
          .eq("id", videoId)
          .eq("user_id", userId),
      ]);
      return {
        ok: false,
        httpStatus: 502,
        error: safeErr,
      };
    }
  } else {
    setImmediate(() => {
      void runCreateShortBackgroundPipeline({
        supabase: workerClient,
        userId,
        videoId,
        jobId: createdJob.id,
      });
    });
  }

  return {
    ok: true,
    created: true,
    alreadyRunning: false,
    job: createdJob as GenerationJobRow,
    eta,
  };
}

export async function buildCreateShortStatusPayload(options: {
  supabase: SupabaseClient<Database>;
  userId: string;
  videoId: string;
}) {
  const { supabase, userId, videoId } = options;

  const [
    { data: videoData },
    { data: scenesData },
    { data: jobsData },
    { data: rendersData },
    { data: pkgData },
    { data: mixData },
  ] = await Promise.all([
    supabase.from("videos").select("*").eq("id", videoId).eq("user_id", userId).maybeSingle(),
    supabase
      .from("video_scenes")
      .select("id, scene_number, duration, narration, selected_media_asset_id, shot_type")
      .eq("video_id", videoId)
      .order("scene_number", { ascending: true }),
    supabase
      .from("generation_jobs")
      .select("*")
      .eq("video_id", videoId)
      .eq("user_id", userId)
      .eq("job_type", "create_short_pipeline")
      .order("created_at", { ascending: false })
      .limit(1),
    supabase
      .from("video_renders")
      .select("*")
      .eq("video_id", videoId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1),
    supabase
      .from("phase06_render_packages")
      .select("id, version, manifest, status, approved_at")
      .eq("video_id", videoId)
      .eq("user_id", userId)
      .order("version", { ascending: false })
      .limit(1),
    supabase
      .from("video_audio_mix")
      .select("id, music_asset_id, validation_metadata")
      .eq("video_id", videoId)
      .eq("user_id", userId)
      .order("version", { ascending: false })
      .limit(1),
  ]);

  if (!videoData) return null;

  const video = videoData as VideoRow;
  const scenes = scenesData ?? [];
  const matchedScenesCount = scenes.filter((s) => Boolean(s.selected_media_asset_id)).length;
  const pipelineJob = (jobsData?.[0] as GenerationJobRow | undefined) ?? null;
  const renderJob = (rendersData?.[0] as VideoRenderRow | undefined) ?? null;
  const latestPkg = pkgData?.[0] ?? null;

  let overallStage = video.production_stage || "draft";
  let overallProgress = 0;

  if (renderJob) {
    if (renderJob.status === "completed" && renderJob.verification_status === "passed") {
      overallStage = isExportExpired(renderJob) ? "expired" : "completed";
      overallProgress = 100;
    } else if (renderJob.status === "failed") {
      overallStage = "failed";
      overallProgress = Math.max(72, Math.min(99, Math.round(72 + renderJob.progress * 0.28)));
    } else if (renderJob.status === "cancelled") {
      overallStage = "cancelled";
      overallProgress = 0;
    } else {
      overallStage = renderJob.status;
      overallProgress = Math.min(99, Math.round(72 + renderJob.progress * 0.28));
    }
  } else if (pipelineJob) {
    overallStage =
      pipelineJob.status === "failed"
        ? "failed"
        : pipelineJob.status === "cancelled"
          ? "cancelled"
          : video.production_stage || pipelineJob.status;
    overallProgress = Math.min(72, pipelineJob.progress);
  }

  const eta = await computeBackendProductionEta({
    supabase,
    userId,
    targetDurationSeconds: Number(video.duration || 40),
    clipCount: Math.max(scenes.length, 6),
    captionStyleId: resolveCaptionStyleSpec(video.caption_preference || "kinetic-pro").id,
    currentStage: overallStage,
    progress: overallProgress,
    startedAtIso:
      pipelineJob?.started_at ??
      video.production_started_at ??
      renderJob?.started_at ??
      renderJob?.created_at ??
      null,
    activeRenderTelemetry: (renderJob?.telemetry as Record<string, unknown> | null) ?? null,
  });

  const r2Validation = validateR2Configuration();
  const blockers = {
    missingServiceRoleKey: process.env.VERCEL === "1" && !tryCreateAdminSupabaseClient(),
    missingR2OrStaging:
      !r2Validation.configured && process.env.SHORTSUITE_ALLOW_LOCAL_EXPORT_STAGING !== "true",
    missingR2Variables: r2Validation.missingVariables,
    missingCloudRunWorker: !getCloudRunWorkerConfig(),
  };

  const mixRow = mixData?.[0] as
    | { id: string; music_asset_id: string | null; validation_metadata: unknown }
    | undefined;
  const mixVal = (mixRow?.validation_metadata as AudioMixValidationReport | null) ?? null;
  const audioMixDetails = mixRow
    ? {
        musicIncluded: Boolean(mixVal?.musicIncluded),
        sfxCountApplied: Number(mixVal?.sfxCountApplied ?? 0),
        duckingApplied: Boolean(mixVal?.duckingApplied),
        meanVolumeDb: mixVal?.meanVolumeDb ?? null,
        maxVolumeDb: mixVal?.maxVolumeDb ?? null,
      }
    : null;

  let quota: unknown = null;
  try {
    const { data: quotaData } = await supabase.rpc("get_my_daily_quota");
    quota = quotaData ?? null;
  } catch {
    quota = null;
  }

  const verifiedReady =
    Boolean(renderJob) &&
    renderJob?.status === "completed" &&
    renderJob.verification_status === "passed" &&
    !isExportExpired(renderJob);

  const result = verifiedReady && renderJob
    ? {
        renderId: renderJob.id,
        previewUrl: `/api/render/exports/${renderJob.id}/download?preview=1`,
        downloadUrl: `/api/render/exports/${renderJob.id}/download`,
        thumbnailUrl: renderJob.thumbnail_object_key
          ? `/api/render/exports/${renderJob.id}/download?kind=thumbnail&preview=1`
          : null,
        width: renderJob.output_width,
        height: renderJob.output_height,
        fps: renderJob.fps,
        durationSeconds: renderJob.duration_seconds,
        fileSizeBytes: renderJob.file_size_bytes,
        expiresAt: renderJob.expires_at,
        storageBackend: renderJob.storage_backend,
        title: video.title,
        description: video.suggested_description,
        hashtags: video.suggested_hashtags,
        suggestedTitles: video.suggested_titles,
        captionStyleId: video.caption_preference,
        highlightColor: video.highlight_color,
      }
    : null;

  return {
    video,
    scenes,
    scenesCount: scenes.length,
    matchedScenesCount,
    voiceReady: Boolean(video.selected_voice_generation_id),
    audioMixReady: Boolean(video.selected_audio_mix_id),
    audioMixDetails,
    captionsReady: Boolean(video.selected_caption_track_id && video.selected_phase06_package_id),
    packageReady: latestPkg?.status === "approved",
    pipelineJob,
    renderJob,
    eta,
    overallStage,
    overallProgress,
    blockers,
    quota,
    result,
  };
}
