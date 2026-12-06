import { NextResponse, type NextRequest } from "next/server";
import { resolveCaptionStyleSpec } from "@/config/captions";
import { AUDIO_ASSETS_BUCKET } from "@/lib/audio/ingest";
import { CaptionApproveSchema } from "@/lib/audio/schemas";
import { loadOwnedPhase06VideoContext } from "@/lib/audio/video-context";
import { requireApiAuth } from "@/lib/auth/session";
import {
  getSafeMarginsForZone,
  validateCaptionSafeMargins,
} from "@/lib/captions/manifest";
import {
  buildSrtFromSegments,
  segmentWordTimingsToCaptions,
} from "@/lib/captions/segmenter";
import type { Json } from "@/types/database";
import type { Phase06CaptionSettings } from "@/types/shortsuite";

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = CaptionApproveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid caption approval payload." },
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

    const safeMargins = getSafeMarginsForZone(parsed.data.captionSettings.positionZone);
    const marginCheck = validateCaptionSafeMargins(safeMargins);
    if (!marginCheck.valid) {
      return NextResponse.json(
        { error: marginCheck.reason || "Caption settings violate 1080x1920 safe zones." },
        { status: 400 }
      );
    }

    const highlightWords = ctx.scenes.flatMap((s) => s.caption_highlight_words || []);
    const { direction, segments } = segmentWordTimingsToCaptions({
      wordTimings: ctx.wordTimings,
      language: ctx.voiceGeneration.language || ctx.video.language,
      displayMode: parsed.data.captionSettings.displayMode,
      maxWordsPerLine: parsed.data.captionSettings.maxWordsPerLine,
      highlightWords,
      highlightIntensity: parsed.data.captionSettings.highlightIntensity,
    });

    const resolvedStyleId = resolveCaptionStyleSpec(parsed.data.captionSettings.styleId).id;
    const fullSettings: Phase06CaptionSettings = {
      ...parsed.data.captionSettings,
      styleId: resolvedStyleId,
      uppercase: direction === "rtl" ? false : parsed.data.captionSettings.uppercase,
      safeMargins,
    };

    const { data: latestTrack } = await auth.supabase
      .from("video_caption_tracks")
      .select("version")
      .eq("video_id", ctx.video.id)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextVersion = (latestTrack?.version ?? 0) + 1;
    const srtContent = buildSrtFromSegments(segments);
    const srtStoragePath = `${auth.user.id}/${ctx.video.id}/captions-v${nextVersion}.srt`;

    const srtUpload = await auth.supabase.storage
      .from(AUDIO_ASSETS_BUCKET)
      .upload(srtStoragePath, Buffer.from(srtContent, "utf8"), {
        contentType: "text/plain",
        upsert: true,
      });

    if (srtUpload.error) {
      throw new Error(`Unable to upload SRT subtitle file: ${srtUpload.error.message}`);
    }

    await auth.supabase
      .from("video_caption_tracks")
      .update({ approval_status: "superseded" })
      .eq("video_id", ctx.video.id)
      .eq("user_id", auth.user.id)
      .in("approval_status", ["draft", "approved"]);

    const nowIso = new Date().toISOString();
    const { data: approvedTrack, error: insertErr } = await auth.supabase
      .from("video_caption_tracks")
      .insert({
        user_id: auth.user.id,
        video_id: ctx.video.id,
        voice_generation_id: ctx.voiceGeneration.id,
        version: nextVersion,
        style_id: fullSettings.styleId,
        language: ctx.voiceGeneration.language || ctx.video.language,
        direction,
        word_timings: ctx.wordTimings as unknown as Json,
        segments: segments as unknown as Json,
        caption_settings: fullSettings as unknown as Json,
        subtitle_manifest_path: srtStoragePath,
        approval_status: "approved",
        approved_at: nowIso,
      })
      .select("*")
      .single();

    if (insertErr || !approvedTrack) {
      throw new Error(insertErr?.message || "Failed to approve caption track.");
    }

    await auth.supabase
      .from("videos")
      .update({
        selected_caption_track_id: approvedTrack.id,
        caption_preference: fullSettings.styleId,
      })
      .eq("id", ctx.video.id)
      .eq("user_id", auth.user.id);

    if (parsed.data.saveAsDefault) {
      await auth.supabase
        .from("user_settings")
        .update({ default_caption_style: fullSettings.styleId })
        .eq("user_id", auth.user.id);
    }

    return NextResponse.json(
      {
        captionTrack: approvedTrack,
        segments,
        captionSettings: fullSettings,
        srtStoragePath,
      },
      { status: 200 }
    );
  } catch (err) {
    const status = (err as Error & { status?: number }).status ?? 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to approve captions." },
      { status }
    );
  }
}
