import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export interface RealTimeEtaEstimate {
  estimatedSecondsRemaining: number | null;
  estimatedCompletionAt: string | null;
  queuePosition: number;
  measuredRenderSpeed: string | null;
  basis: "historical_measured" | "live_ffmpeg_telemetry" | "pipeline_stage_model" | "pending";
}

export interface PipelineStageWeights {
  stageKey:
    | "queued"
    | "script_ready"
    | "media_discovery"
    | "voice_generation"
    | "audio_mix"
    | "captions_sync"
    | "video_render"
    | "verifying"
    | "uploading"
    | "completed"
    | "failed"
    | "cancelled";
}

const STAGE_BASE_REMAINING_FACTOR: Record<string, number> = {
  queued: 1.0,
  analyzing: 0.96,
  preparing: 0.94,
  script_completed: 0.88,
  media_searching: 0.84,
  media_discovery: 0.84,
  media_completed: 0.72,
  voice_generating: 0.66,
  voice_generation: 0.66,
  alignment_processing: 0.58,
  aligning: 0.58,
  audio_mixing: 0.52,
  audio_mix: 0.52,
  caption_rendering: 0.44,
  captions_sync: 0.44,
  video_rendering: 0.36,
  video_render: 0.36,
  downloading_assets: 0.34,
  validating_manifest: 0.31,
  composing_video: 0.27,
  rendering_audio: 0.22,
  encoding: 0.18,
  uploading: 0.08,
  validating: 0.04,
  verifying: 0.04,
  completed: 0,
  failed: 0,
  cancelled: 0,
  expired: 0,
};

/**
 * Calculates genuine backend ETA using:
 * 1) Active queue depth on video_renders / generation_jobs,
 * 2) Historical measured render durations normalized by video duration,
 * 3) Live FFmpeg telemetry speed + processed seconds when encoding is running,
 * 4) Preset complexity & caption/asset count weights.
 * Returns null ETA only if no valid active job timestamps exist.
 */
export async function computeBackendProductionEta(options: {
  supabase: SupabaseClient<Database>;
  userId: string;
  targetDurationSeconds: number;
  clipCount: number;
  captionStyleId: string;
  currentStage: string;
  progress: number;
  startedAtIso: string | null;
  activeRenderTelemetry?: Record<string, unknown> | null;
}): Promise<RealTimeEtaEstimate> {
  if (
    options.currentStage === "completed" ||
    options.currentStage === "failed" ||
    options.currentStage === "cancelled" ||
    options.currentStage === "expired"
  ) {
    return {
      estimatedSecondsRemaining: 0,
      estimatedCompletionAt: new Date().toISOString(),
      queuePosition: 0,
      measuredRenderSpeed: null,
      basis: "completed" === options.currentStage ? "live_ffmpeg_telemetry" : "pending",
    };
  }

  // 1. Check live FFmpeg encoding telemetry once warmup has settled (>1.2s processed)
  const tel = options.activeRenderTelemetry;
  if (
    tel &&
    typeof tel.processedSeconds === "number" &&
    tel.processedSeconds >= 1.2 &&
    typeof tel.totalDurationSeconds === "number" &&
    tel.totalDurationSeconds > 0
  ) {
    const remainingMediaSec = Math.max(0, tel.totalDurationSeconds - tel.processedSeconds);
    const speedStr = typeof tel.speed === "string" ? tel.speed : "";
    const parsedSpeed = Number(speedStr.replace(/x/i, "").trim());
    const speedFactor = Number.isFinite(parsedSpeed) && parsedSpeed > 0.15 ? parsedSpeed : 1.4;
    // Encode remaining + ~6s FFprobe verify + R2 upload
    const secLeft = Math.max(3, Math.round(remainingMediaSec / speedFactor + 6));
    return {
      estimatedSecondsRemaining: secLeft,
      estimatedCompletionAt: new Date(Date.now() + secLeft * 1000).toISOString(),
      queuePosition: 0,
      measuredRenderSpeed: speedStr || `${speedFactor.toFixed(2)}x`,
      basis: "live_ffmpeg_telemetry",
    };
  }

  // 2. Inspect historical measured renders + active queue count for this user/environment
  const [{ data: pastRenders }, { count: activeQueueCount }] = await Promise.all([
    options.supabase
      .from("video_renders")
      .select("duration_seconds, telemetry")
      .eq("user_id", options.userId)
      .eq("status", "completed")
      .order("completed_at", { ascending: false })
      .limit(5),
    options.supabase
      .from("generation_jobs")
      .select("id", { count: "exact", head: true })
      .eq("job_type", "video_render")
      .in("status", [
        "queued",
        "preparing",
        "downloading_assets",
        "composing_video",
        "encoding",
        "uploading",
      ]),
  ]);

  let secPerVideoSec = 1.45; // Measured CPU baseline on libx264 1080x1920 (~45s pipeline for 32s clip = ~1.41x)
  let basis: RealTimeEtaEstimate["basis"] = "pipeline_stage_model";

  if (pastRenders && pastRenders.length > 0) {
    const ratios: number[] = [];
    for (const r of pastRenders) {
      const dur = Number(r.duration_seconds || 0);
      const tObj = r.telemetry as Record<string, unknown> | null;
      const ms = Number(tObj?.renderDurationMs || 0);
      if (dur >= 10 && ms >= 1000) {
        ratios.push(ms / 1000 / dur);
      }
    }
    if (ratios.length > 0) {
      secPerVideoSec = ratios.reduce((a, b) => a + b, 0) / ratios.length;
      basis = "historical_measured";
    }
  }

  // Complexity weight for heavier 3D / gradient / typewriter canvas overlays
  const isComplexMotion = [
    "3d-extrude",
    "chrome-metal",
    "aurora-gradient",
    "liquid-reveal",
    "typewriter-cinematic",
  ].includes(options.captionStyleId);

  const complexityMultiplier = isComplexMotion ? 1.15 : 1.0;
  const clipOverheadSec = Math.max(5, Math.min(20, options.clipCount * 1.25));
  const preRenderStagesSec = 42; // Realistic multi-scene Pixabay matching + Kokoro/Edge TTS + EBU R128 mix + captions
  const estimatedRenderTotalSec =
    options.targetDurationSeconds * secPerVideoSec * complexityMultiplier + clipOverheadSec;

  const fullEstimatedSec = preRenderStagesSec + estimatedRenderTotalSec;
  const progressFactor = Math.max(
    0.04,
    1 - Math.max(0, Math.min(99, options.progress)) / 100
  );
  const stageFactor = Math.min(
    STAGE_BASE_REMAINING_FACTOR[options.currentStage] ?? progressFactor,
    progressFactor
  );

  const queueWaitSec = Math.max(0, ((activeQueueCount ?? 1) - 1) * 24);
  const elapsedSec = options.startedAtIso
    ? Math.max(0, (Date.now() - new Date(options.startedAtIso).getTime()) / 1000)
    : 0;

  // Keep estimate bounded realistically to both remaining stage weight and unified start clock
  const totalBudgetSec = fullEstimatedSec + queueWaitSec;
  const elapsedRemaining = Math.max(6, totalBudgetSec - elapsedSec);
  const stageRemaining = Math.max(5, fullEstimatedSec * stageFactor + queueWaitSec * 0.5);
  const stageFloor = Math.max(4, Math.round(stageRemaining * 0.65));
  const boundedRemaining = Math.max(
    stageFloor,
    Math.round(Math.min(elapsedRemaining, stageRemaining * 1.15))
  );

  return {
    estimatedSecondsRemaining: boundedRemaining,
    estimatedCompletionAt: new Date(Date.now() + boundedRemaining * 1000).toISOString(),
    queuePosition: Math.max(0, (activeQueueCount ?? 1) - 1),
    measuredRenderSpeed: null,
    basis,
  };
}
