import { NextResponse, type NextRequest } from "next/server";
import { AUDIO_ASSETS_BUCKET } from "@/lib/audio/ingest";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { createVoiceSignedUrl } from "@/lib/voice/storage";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid audio job id." }, { status: 400 });
  }

  const { data: job, error } = await auth.supabase
    .from("generation_jobs")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (error || !job) {
    return NextResponse.json({ error: "Audio mix job not found." }, { status: 404 });
  }

  const { data: mix } = await auth.supabase
    .from("video_audio_mix")
    .select("*")
    .eq("video_id", job.video_id)
    .eq("user_id", auth.user.id)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();

  let signedMixUrl: string | null = null;
  if (mix?.output_storage_path) {
    signedMixUrl = await createVoiceSignedUrl({
      supabase: auth.supabase,
      bucket: mix.storage_bucket || AUDIO_ASSETS_BUCKET,
      storagePath: mix.output_storage_path,
    }).catch(() => null);
  }

  return NextResponse.json(
    {
      job,
      audioMix: mix ?? null,
      signedMixUrl,
    },
    { status: 200 }
  );
}
