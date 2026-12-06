import { NextResponse, type NextRequest } from "next/server";
import { STUDIO_SFX_BY_KEY, type SfxKey } from "@/config/sfx";
import { SfxGenerateCuesSchema } from "@/lib/audio/schemas";
import { generateAutoSfxCues } from "@/lib/audio/sfx-automation";
import { loadOwnedPhase06VideoContext } from "@/lib/audio/video-context";
import { requireApiAuth } from "@/lib/auth/session";

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = SfxGenerateCuesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid SFX cue request." },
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

    const cues = parsed.data.enabled
      ? generateAutoSfxCues({
          category: ctx.video.category,
          endingCta: ctx.video.ending_cta,
          scenes: ctx.scenes,
          wordTimings: ctx.wordTimings,
          totalDurationSeconds: Number(ctx.voiceGeneration.duration_seconds || 15),
          maxCues: parsed.data.maxCues,
          minSpacingSeconds: parsed.data.minSpacingSeconds,
          defaultVolume: parsed.data.defaultVolume,
        })
      : [];

    const { data: sfxRows } = await auth.supabase
      .from("audio_assets")
      .select("id, asset_key")
      .eq("asset_type", "sfx")
      .eq("status", "verified");

    const sfxIdMap = new Map(
      (sfxRows ?? []).filter((r) => r.asset_key).map((r) => [r.asset_key!, r.id])
    );

    // Replace existing suggested/approved cues for this video cleanly
    await auth.supabase
      .from("video_sfx_cues")
      .delete()
      .eq("video_id", ctx.video.id)
      .eq("user_id", auth.user.id);

    let savedCues = cues.map((c) => ({
      ...c,
      id: undefined as string | undefined,
      assetId: sfxIdMap.get(c.sfxKey) ?? null,
      publicUrl: STUDIO_SFX_BY_KEY[c.sfxKey as SfxKey]?.publicUrl || null,
    }));

    if (cues.length > 0) {
      const insertPayload = cues.map((c) => ({
        user_id: auth.user.id,
        video_id: ctx.video.id,
        scene_id: c.sceneId,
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
        approval_status: "suggested" as const,
      }));

      const { data: inserted, error: insertError } = await auth.supabase
        .from("video_sfx_cues")
        .insert(insertPayload)
        .select("*");

      if (insertError) {
        throw new Error(`Unable to store SFX cues: ${insertError.message}`);
      }

      savedCues = (inserted ?? []).map((row) => ({
        id: row.id,
        sceneId: row.scene_id,
        sceneNumber: row.scene_number,
        assetId: row.asset_id,
        sfxKey: row.sfx_key as SfxKey,
        startSeconds: Number(row.start_seconds),
        endSeconds: Number(row.end_seconds),
        volume: Number(row.volume),
        fadeInMs: row.fade_in_ms,
        fadeOutMs: row.fade_out_ms,
        cueType: row.cue_type,
        targetEvent: row.target_event,
        priority: row.priority,
        reason: row.reason,
        approvalStatus: row.approval_status,
        publicUrl: STUDIO_SFX_BY_KEY[row.sfx_key as SfxKey]?.publicUrl || null,
      }));
    }

    return NextResponse.json(
      {
        videoId: ctx.video.id,
        cues: savedCues,
        minSpacingSeconds: parsed.data.minSpacingSeconds,
      },
      { status: 200 }
    );
  } catch (err) {
    const status = (err as Error & { status?: number }).status ?? 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate SFX cues." },
      { status }
    );
  }
}
