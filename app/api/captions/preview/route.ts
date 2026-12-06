import { NextResponse, type NextRequest } from "next/server";
import { resolveCaptionStyleSpec } from "@/config/captions";
import { CaptionPreviewSchema } from "@/lib/audio/schemas";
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

  const parsed = CaptionPreviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid caption preview payload." },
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
        { error: marginCheck.reason || "Invalid caption safe margins." },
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

    await auth.supabase
      .from("video_caption_tracks")
      .update({ approval_status: "superseded" })
      .eq("video_id", ctx.video.id)
      .eq("user_id", auth.user.id)
      .eq("approval_status", "draft");

    const { data: savedTrack, error: saveErr } = await auth.supabase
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
        approval_status: "draft",
      })
      .select("*")
      .single();

    if (saveErr || !savedTrack) {
      throw new Error(saveErr?.message || "Unable to store synchronized caption track.");
    }

    await auth.supabase
      .from("videos")
      .update({
        selected_caption_track_id: savedTrack.id,
        caption_preference: fullSettings.styleId,
      })
      .eq("id", ctx.video.id)
      .eq("user_id", auth.user.id);

    const srtPreview = buildSrtFromSegments(segments);

    return NextResponse.json(
      {
        captionTrack: savedTrack,
        direction,
        segments,
        captionSettings: fullSettings,
        srtPreview,
      },
      { status: 201 }
    );
  } catch (err) {
    const status = (err as Error & { status?: number }).status ?? 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate synchronized captions." },
      { status }
    );
  }
}
