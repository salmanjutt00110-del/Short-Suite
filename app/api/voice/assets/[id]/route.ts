import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import { createVoiceSignedUrl } from "@/lib/voice/storage";

const ApproveToggleSchema = z.object({
  approve: z.boolean().default(true),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid voice asset id." }, { status: 400 });
  }

  const { data: asset, error } = await auth.supabase
    .from("voice_generations")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (error) {
    console.error("[api/voice/assets/[id] GET]", sanitizeLogMessage(error.message));
    return NextResponse.json({ error: "Unable to load voice asset." }, { status: 500 });
  }

  if (!asset) {
    return NextResponse.json({ error: "Voice asset not found." }, { status: 404 });
  }

  if (!asset.audio_storage_path) {
    return NextResponse.json(
      { error: "Voice audio artifact is not yet stored for this generation.", voiceGeneration: asset },
      { status: 409 }
    );
  }

  try {
    const signedAudioUrl = await createVoiceSignedUrl({
      supabase: auth.supabase,
      bucket: asset.storage_bucket,
      storagePath: asset.audio_storage_path,
    });

    return NextResponse.json(
      {
        voiceGeneration: asset,
        signedAudioUrl,
        timing: {
          language: asset.language,
          duration_seconds: asset.duration_seconds,
          words: Array.isArray(asset.word_timings) ? asset.word_timings : [],
        },
      },
      { status: 200 }
    );
  } catch (signErr) {
    return NextResponse.json(
      {
        error:
          signErr instanceof Error ? signErr.message : "Failed to sign private voice playback URL.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid voice asset id." }, { status: 400 });
  }

  let body: unknown = { approve: true };
  try {
    body = await request.json();
  } catch {
    body = { approve: true };
  }

  const parsed = ApproveToggleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid approval payload." }, { status: 400 });
  }

  const { data: asset, error: findErr } = await auth.supabase
    .from("voice_generations")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (findErr || !asset) {
    return NextResponse.json({ error: "Voice generation not found." }, { status: 404 });
  }

  if (parsed.data.approve) {
    if (asset.alignment_status === "failed" || !asset.audio_storage_path) {
      return NextResponse.json(
        { error: "Cannot approve a voiceover whose audio or word alignment failed." },
        { status: 400 }
      );
    }

    const approvedAtIso = new Date().toISOString();
    // Clear prior approval flags for other generations in the same video project
    await auth.supabase
      .from("voice_generations")
      .update({ is_approved: false, approved_at: null })
      .eq("video_id", asset.video_id)
      .eq("user_id", auth.user.id)
      .neq("id", asset.id);

    const [{ data: updatedAsset, error: updErr }, { error: videoUpdErr }] =
      await Promise.all([
        auth.supabase
          .from("voice_generations")
          .update({ is_approved: true, approved_at: approvedAtIso })
          .eq("id", asset.id)
          .eq("user_id", auth.user.id)
          .select("*")
          .single(),
        auth.supabase
          .from("videos")
          .update({
            selected_voice_generation_id: asset.id,
            voice_preference: asset.voice_id,
            voice_approved_at: approvedAtIso,
          })
          .eq("id", asset.video_id)
          .eq("user_id", auth.user.id),
      ]);

    if (updErr || videoUpdErr || !updatedAsset) {
      return NextResponse.json(
        { error: "Failed to persist voiceover approval." },
        { status: 500 }
      );
    }

    const signedAudioUrl = await createVoiceSignedUrl({
      supabase: auth.supabase,
      bucket: updatedAsset.storage_bucket,
      storagePath: updatedAsset.audio_storage_path!,
    }).catch(() => null);

    return NextResponse.json(
      { voiceGeneration: updatedAsset, signedAudioUrl },
      { status: 200 }
    );
  }

  const { data: unapproved, error: unErr } = await auth.supabase
    .from("voice_generations")
    .update({ is_approved: false, approved_at: null })
    .eq("id", asset.id)
    .eq("user_id", auth.user.id)
    .select("*")
    .single();

  if (unErr || !unapproved) {
    return NextResponse.json({ error: "Failed to update approval state." }, { status: 500 });
  }

  await auth.supabase
    .from("videos")
    .update({ voice_approved_at: null })
    .eq("id", asset.video_id)
    .eq("user_id", auth.user.id);

  return NextResponse.json({ voiceGeneration: unapproved }, { status: 200 });
}
