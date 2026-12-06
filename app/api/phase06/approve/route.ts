import { NextResponse, type NextRequest } from "next/server";
import { STUDIO_SFX_BY_KEY, type SfxKey } from "@/config/sfx";
import { AUDIO_ASSETS_BUCKET } from "@/lib/audio/ingest";
import type { AudioMixValidationReport } from "@/lib/audio/mixer";
import type { MusicTimelinePlan } from "@/lib/audio/music-engine";
import { Phase06ApproveSchema } from "@/lib/audio/schemas";
import type { GeneratedSfxCue } from "@/lib/audio/sfx-automation";
import { loadOwnedPhase06VideoContext } from "@/lib/audio/video-context";
import { requireApiAuth } from "@/lib/auth/session";
import { buildPhase07RenderManifest } from "@/lib/captions/manifest";
import { computeManifestChecksum } from "@/lib/render/manifest-validator";
import type {
  Json,
  VideoAudioMixRow,
  VideoCaptionTrackRow,
  VideoSfxCueRow,
} from "@/types/database";
import type {
  CaptionSegment,
  Phase06CaptionSettings,
  Phase06DuckingSettings,
  Phase06SpeechInterval,
  VisualBrief,
} from "@/types/shortsuite";

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = Phase06ApproveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid Phase 06 approval payload." },
      { status: 400 }
    );
  }

  try {
    const ctx = await loadOwnedPhase06VideoContext({
      supabase: auth.supabase,
      userId: auth.user.id,
      videoId: parsed.data.videoId,
      voiceGenerationId: parsed.data.voiceGenerationId,
    });

    const [{ data: mixData, error: mixErr }, { data: capData, error: capErr }, { data: cueRows }] =
      await Promise.all([
        auth.supabase
          .from("video_audio_mix")
          .select("*")
          .eq("id", parsed.data.audioMixId)
          .eq("video_id", ctx.video.id)
          .eq("user_id", auth.user.id)
          .maybeSingle(),
        auth.supabase
          .from("video_caption_tracks")
          .select("*")
          .eq("id", parsed.data.captionTrackId)
          .eq("video_id", ctx.video.id)
          .eq("user_id", auth.user.id)
          .maybeSingle(),
        auth.supabase
          .from("video_sfx_cues")
          .select("*")
          .eq("video_id", ctx.video.id)
          .eq("user_id", auth.user.id)
          .order("start_seconds", { ascending: true }),
      ]);

    if (mixErr || !mixData) {
      return NextResponse.json(
        { error: "Render and verify an audio mix before approving Phase 06." },
        { status: 409 }
      );
    }
    if (capErr || !capData) {
      return NextResponse.json(
        { error: "Generate synchronized captions before approving Phase 06." },
        { status: 409 }
      );
    }

    const mix = mixData as VideoAudioMixRow;
    const cap = capData as VideoCaptionTrackRow;
    const cues = ((cueRows ?? []) as VideoSfxCueRow[]).map<GeneratedSfxCue>((r) => ({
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
      approvalStatus: r.approval_status === "removed" ? "removed" : "approved",
    }));

    const { data: latestPkg } = await auth.supabase
      .from("phase06_render_packages")
      .select("version")
      .eq("video_id", ctx.video.id)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextVersion = (latestPkg?.version ?? 0) + 1;
    const approvedAt = new Date().toISOString();

    const manifest = buildPhase07RenderManifest({
      videoId: ctx.video.id,
      packageVersion: nextVersion,
      approvedAt,
      category: ctx.video.category,
      detectedCategory: ctx.video.detected_category,
      visualBrief:
        ctx.video.visual_brief && typeof ctx.video.visual_brief === "object" && !Array.isArray(ctx.video.visual_brief)
          ? (ctx.video.visual_brief as unknown as VisualBrief)
          : null,
      language: cap.language,
      direction: cap.direction,
      narration: {
        voiceGenerationId: ctx.voiceGeneration.id,
        provider: ctx.voiceGeneration.provider,
        voiceId: ctx.voiceGeneration.voice_id,
        voiceName: ctx.voiceGeneration.voice_name,
        speechRate: Number(ctx.voiceGeneration.speech_rate),
        durationSeconds: Number(ctx.voiceGeneration.duration_seconds || 0),
        wordCount: ctx.voiceGeneration.word_count,
        storageBucket: ctx.voiceGeneration.storage_bucket,
        audioStoragePath: ctx.voiceGeneration.audio_storage_path!,
      },
      audioMix: {
        audioMixId: mix.id,
        version: mix.version,
        durationSeconds: Number(mix.duration_seconds || ctx.voiceGeneration.duration_seconds || 0),
        storageBucket: mix.storage_bucket,
        outputStoragePath: mix.output_storage_path!,
        musicAssetId: mix.music_asset_id,
        musicTimeline: (mix.music_timeline as unknown as MusicTimelinePlan | null) ?? null,
        duckingSettings: mix.mix_settings as unknown as Phase06DuckingSettings,
        speechIntervals: (mix.speech_intervals as unknown as Phase06SpeechInterval[]) ?? [],
        validation: mix.validation_metadata as unknown as AudioMixValidationReport,
      },
      sfxCues: cues,
      sfxPathResolver: (sfxKey) =>
        STUDIO_SFX_BY_KEY[sfxKey as SfxKey]?.localAssetPath || `public/audio/sfx/${sfxKey}.wav`,
      captions: {
        captionTrackId: cap.id,
        version: cap.version,
        settings: cap.caption_settings as unknown as Phase06CaptionSettings,
        segmentCount: Array.isArray(cap.segments) ? cap.segments.length : 0,
        segments: (Array.isArray(cap.segments) ? cap.segments : []) as unknown as CaptionSegment[],
        srtStoragePath: cap.subtitle_manifest_path,
      },
      scenes: ctx.scenes.map((s) => ({
        sceneNumber: s.scene_number,
        durationSeconds: Number(s.duration),
        shotType: s.shot_type,
        narration: s.narration,
        visualDescription: s.visual_description,
        selectedMediaAssetId: s.selected_media_asset_id,
        selectionReason: s.selection_reason,
        transitionSuggestion: s.transition_suggestion,
      })),
    });

    const manifestStoragePath = `${auth.user.id}/${ctx.video.id}/phase07-manifest-v${nextVersion}.json`;
    const manifestUpload = await auth.supabase.storage
      .from(AUDIO_ASSETS_BUCKET)
      .upload(manifestStoragePath, Buffer.from(JSON.stringify(manifest, null, 2), "utf8"), {
        contentType: "application/json",
        upsert: false,
      });

    if (manifestUpload.error) {
      throw new Error(`Unable to upload Phase 07 manifest: ${manifestUpload.error.message}`);
    }

    // Mark prior packages/mixes/captions superseded cleanly, mark selected ones approved
    await Promise.all([
      auth.supabase
        .from("phase06_render_packages")
        .update({ status: "superseded" })
        .eq("video_id", ctx.video.id)
        .eq("user_id", auth.user.id)
        .eq("status", "approved"),
      auth.supabase
        .from("video_audio_mix")
        .update({ approval_status: "approved", approved_at: approvedAt })
        .eq("id", mix.id)
        .eq("user_id", auth.user.id),
      auth.supabase
        .from("video_caption_tracks")
        .update({ approval_status: "approved", approved_at: approvedAt })
        .eq("id", cap.id)
        .eq("user_id", auth.user.id),
      auth.supabase
        .from("video_sfx_cues")
        .update({ approval_status: "approved" })
        .eq("video_id", ctx.video.id)
        .eq("user_id", auth.user.id)
        .neq("approval_status", "removed"),
    ]);

    const basePackagePayload = {
      user_id: auth.user.id,
      video_id: ctx.video.id,
      version: nextVersion,
      voice_generation_id: ctx.voiceGeneration.id,
      audio_mix_id: mix.id,
      caption_track_id: cap.id,
      manifest: manifest as unknown as Json,
      manifest_storage_path: manifestStoragePath,
      status: "approved" as const,
      approved_at: approvedAt,
    };

    let { data: pkg, error: pkgErr } = await auth.supabase
      .from("phase06_render_packages")
      .insert({
        ...basePackagePayload,
        manifest_checksum: computeManifestChecksum(manifest),
      })
      .select("*")
      .single();

    if (pkgErr && pkgErr.message.includes("manifest_checksum")) {
      const retryRes = await auth.supabase
        .from("phase06_render_packages")
        .insert(basePackagePayload)
        .select("*")
        .single();
      pkg = retryRes.data;
      pkgErr = retryRes.error;
    }

    if (pkgErr || !pkg) {
      throw new Error(pkgErr?.message || "Failed to persist versioned Phase 07 render package.");
    }

    await auth.supabase
      .from("videos")
      .update({
        selected_audio_mix_id: mix.id,
        selected_caption_track_id: cap.id,
        selected_phase06_package_id: pkg.id,
        phase06_approved_at: approvedAt,
        caption_preference: cap.style_id,
        ...(parsed.data.mood ? { music_mood: parsed.data.mood } : {}),
      })
      .eq("id", ctx.video.id)
      .eq("user_id", auth.user.id);

    if (parsed.data.saveDefaults) {
      await auth.supabase
        .from("user_settings")
        .update({
          default_caption_style: cap.style_id,
          ...(parsed.data.mood ? { default_music_mood: parsed.data.mood } : {}),
        })
        .eq("user_id", auth.user.id);
    }

    await auth.supabase.from("generation_jobs").insert({
      user_id: auth.user.id,
      video_id: ctx.video.id,
      status: "completed",
      progress: 100,
      current_step: `Phase 06 package v${nextVersion} approved for Phase 07 rendering`,
      provider: "ffmpeg_audio",
      model: "phase06-package-builder",
      job_type: "phase06_package",
      started_at: approvedAt,
      completed_at: approvedAt,
    });

    return NextResponse.json(
      {
        package: pkg,
        manifest,
        manifestStoragePath,
      },
      { status: 201 }
    );
  } catch (err) {
    const status = (err as Error & { status?: number }).status ?? 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to approve Phase 06 package." },
      { status }
    );
  }
}
