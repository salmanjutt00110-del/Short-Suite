import { NextResponse, type NextRequest } from "next/server";
import { resolveSfxItem, type SfxKey } from "@/config/sfx";
import { renderAndUploadAudioMix } from "@/lib/audio/mixer";
import { AudioMixPreviewSchema } from "@/lib/audio/schemas";
import { generateAutoSfxCues, type GeneratedSfxCue } from "@/lib/audio/sfx-automation";
import { loadOwnedPhase06VideoContext } from "@/lib/audio/video-context";
import { requireApiAuth } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import type { AudioAssetRow, Json, VideoSfxCueRow } from "@/types/database";

export const maxDuration = 120;

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`audio-mix-preview:${auth.user.id}`, 12, 10 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Audio mix rate limit reached. Try again in ${rate.resetAfterSeconds}s.` },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = AudioMixPreviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid audio mix payload." },
      { status: 400 }
    );
  }

  let jobId: string | null = null;

  try {
    const ctx = await loadOwnedPhase06VideoContext({
      supabase: auth.supabase,
      userId: auth.user.id,
      videoId: parsed.data.videoId,
      voiceGenerationId: parsed.data.voiceGenerationId,
    });

    const jobInsert = await auth.supabase
      .from("generation_jobs")
      .insert({
        user_id: auth.user.id,
        video_id: ctx.video.id,
        status: "analyzing",
        progress: 15,
        current_step: "Analyzing voice timings & speech intervals",
        provider: "ffmpeg_audio",
        model: "ffmpeg-loudnorm-sidechain",
        job_type: "audio_mix",
        started_at: new Date().toISOString(),
      })
      .select("id")
      .single();

    jobId = jobInsert.data?.id ?? null;

    let musicAsset: AudioAssetRow | null = null;
    if (parsed.data.musicAssetId && !parsed.data.musicMuted) {
      const { data: assetRow, error: assetErr } = await auth.supabase
        .from("audio_assets")
        .select("*")
        .eq("id", parsed.data.musicAssetId)
        .eq("asset_type", "music")
        .eq("status", "verified")
        .eq("commercial_use_cleared", true)
        .maybeSingle();

      if (assetErr || !assetRow) {
        throw new Error(
          "Selected background music track could not be verified for commercial use."
        );
      }
      musicAsset = assetRow as AudioAssetRow;
    }

    if (jobId) {
      await auth.supabase
        .from("generation_jobs")
        .update({
          status: "preparing_sfx",
          progress: 38,
          current_step: "Synchronizing SFX cues to narration timings",
        })
        .eq("id", jobId);
    }

    // Resolve SFX cues cleanly: either use explicit user-edited cues, existing DB cues, or generate automatically
    let activeSfxCues: GeneratedSfxCue[] = [];

    if (parsed.data.sfxCues !== undefined) {
      activeSfxCues = parsed.data.sfxCues.map((c, idx) => {
        const spec = resolveSfxItem(c.sfxKey);
        const dur = spec?.durationSeconds ?? 0.5;
        return {
          sceneId: null,
          sceneNumber: c.sceneNumber ?? null,
          sfxKey: c.sfxKey as SfxKey,
          startSeconds: Number(c.startSeconds.toFixed(3)),
          endSeconds: Number((c.startSeconds + dur).toFixed(3)),
          volume: Number(c.volume.toFixed(2)),
          fadeInMs: c.fadeInMs,
          fadeOutMs: c.fadeOutMs,
          cueType: c.cueType,
          targetEvent: c.targetEvent,
          priority: 10 - Math.min(8, idx),
          reason: c.reason || "Customized in Studio",
          approvalStatus: c.approvalStatus,
        };
      });

      await auth.supabase
        .from("video_sfx_cues")
        .delete()
        .eq("video_id", ctx.video.id)
        .eq("user_id", auth.user.id);

      if (activeSfxCues.length > 0) {
        const { data: sfxRows } = await auth.supabase
          .from("audio_assets")
          .select("id, asset_key")
          .eq("asset_type", "sfx")
          .eq("status", "verified");
        const sfxIdMap = new Map(
          (sfxRows ?? []).filter((r) => r.asset_key).map((r) => [r.asset_key!, r.id])
        );

        await auth.supabase.from("video_sfx_cues").insert(
          activeSfxCues.map((c) => ({
            user_id: auth.user.id,
            video_id: ctx.video.id,
            scene_number: c.sceneNumber,
            asset_id: sfxIdMap.get(c.sfxKey) ?? null,
            sfx_key: c.sfxKey,
            start_seconds: c.startSeconds,
            end_seconds: c.endSeconds,
            volume: c.volume,
            fade_in_ms: c.fadeInMs,
            fade_out_ms: c.fadeOutMs,
            cue_type: String(c.cueType),
            target_event: c.targetEvent,
            priority: c.priority,
            reason: c.reason,
            approval_status: c.approvalStatus,
          }))
        );
      }
    } else {
      const { data: existingCues } = await auth.supabase
        .from("video_sfx_cues")
        .select("*")
        .eq("video_id", ctx.video.id)
        .eq("user_id", auth.user.id)
        .order("start_seconds", { ascending: true });

      const rows = (existingCues ?? []) as VideoSfxCueRow[];
      if (rows.length > 0) {
        activeSfxCues = rows.map((r) => ({
          sceneId: r.scene_id,
          sceneNumber: r.scene_number,
          sfxKey: r.sfx_key as SfxKey,
          startSeconds: Number(r.start_seconds),
          endSeconds: Number(r.end_seconds),
          volume: Number(r.volume),
          fadeInMs: r.fade_in_ms,
          fadeOutMs: r.fade_out_ms,
          cueType: r.cue_type,
          targetEvent: r.target_event,
          priority: r.priority,
          reason: r.reason,
          approvalStatus: r.approval_status,
        }));
      } else if (parsed.data.autoSfxEnabled) {
        activeSfxCues = generateAutoSfxCues({
          category: ctx.video.category,
          endingCta: ctx.video.ending_cta,
          scenes: ctx.scenes,
          wordTimings: ctx.wordTimings,
          totalDurationSeconds: Number(ctx.voiceGeneration.duration_seconds || 15),
        });
      }
    }

    // Compute next version number cleanly
    const { data: latestMix } = await auth.supabase
      .from("video_audio_mix")
      .select("version")
      .eq("video_id", ctx.video.id)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextVersion = (latestMix?.version ?? 0) + 1;

    if (jobId) {
      await auth.supabase
        .from("generation_jobs")
        .update({
          status: "mixing_audio",
          progress: 65,
          current_step: "Rendering voice, music ducking & SFX with FFmpeg",
        })
        .eq("id", jobId);
    }

    const mixResult = await renderAndUploadAudioMix({
      supabase: auth.supabase,
      userId: auth.user.id,
      videoId: ctx.video.id,
      version: nextVersion,
      voiceStorageBucket: ctx.voiceGeneration.storage_bucket,
      voiceStoragePath: ctx.voiceGeneration.audio_storage_path!,
      voiceDurationSeconds: Number(ctx.voiceGeneration.duration_seconds || 15),
      wordTimings: ctx.wordTimings,
      musicAsset,
      musicMuted: parsed.data.musicMuted,
      mixSettings: parsed.data.mixSettings,
      sfxCues: activeSfxCues,
      autoSfxEnabled: parsed.data.autoSfxEnabled,
    });

    if (jobId) {
      await auth.supabase
        .from("generation_jobs")
        .update({
          status: "validating",
          progress: 90,
          current_step: "Validating EBU R128 loudness & peak bounds",
        })
        .eq("id", jobId);
    }

    await auth.supabase
      .from("video_audio_mix")
      .update({ approval_status: "superseded" })
      .eq("video_id", ctx.video.id)
      .eq("user_id", auth.user.id)
      .eq("approval_status", "draft");

    const { data: savedMix, error: mixSaveErr } = await auth.supabase
      .from("video_audio_mix")
      .insert({
        user_id: auth.user.id,
        video_id: ctx.video.id,
        voice_generation_id: ctx.voiceGeneration.id,
        music_asset_id: musicAsset?.id ?? null,
        version: nextVersion,
        mix_settings: parsed.data.mixSettings as unknown as Json,
        music_timeline: mixResult.musicTimeline as unknown as Json,
        speech_intervals: mixResult.speechIntervals as unknown as Json,
        duration_seconds: mixResult.durationSeconds,
        storage_bucket: mixResult.storageBucket,
        output_storage_path: mixResult.storagePath,
        validation_metadata: mixResult.validation as unknown as Json,
        approval_status: "draft",
      })
      .select("*")
      .single();

    if (mixSaveErr || !savedMix) {
      throw new Error(mixSaveErr?.message || "Failed to save rendered audio mix.");
    }

    await auth.supabase
      .from("videos")
      .update({
        selected_audio_mix_id: savedMix.id,
        ...(parsed.data.mood ? { music_mood: parsed.data.mood } : {}),
      })
      .eq("id", ctx.video.id)
      .eq("user_id", auth.user.id);

    if (jobId) {
      await auth.supabase
        .from("generation_jobs")
        .update({
          status: "completed",
          progress: 100,
          current_step: "Audio mix rendered and loudness validated",
          completed_at: new Date().toISOString(),
        })
        .eq("id", jobId);
    }

    return NextResponse.json(
      {
        jobId,
        audioMix: savedMix,
        signedMixUrl: mixResult.signedMixUrl,
        sfxCues: activeSfxCues,
        validation: mixResult.validation,
      },
      { status: 201 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Audio mix preview failed.";
    console.error("[api/audio/mix/preview POST]", sanitizeLogMessage(msg));
    if (jobId) {
      await auth.supabase
        .from("generation_jobs")
        .update({
          status: "failed",
          error_message: sanitizeLogMessage(msg),
          completed_at: new Date().toISOString(),
        })
        .eq("id", jobId);
    }
    const status = (err as Error & { status?: number }).status ?? 500;
    return NextResponse.json({ error: msg, jobId }, { status });
  }
}
