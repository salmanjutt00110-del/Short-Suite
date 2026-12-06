import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import { createVoiceSignedUrl } from "@/lib/voice/storage";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid job id." }, { status: 400 });
  }

  const { data: job, error: jobErr } = await auth.supabase
    .from("generation_jobs")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (jobErr) {
    console.error("[api/voice/jobs/[id]]", sanitizeLogMessage(jobErr.message));
    return NextResponse.json({ error: "Failed to load voice job." }, { status: 500 });
  }

  if (!job) {
    return NextResponse.json({ error: "Voice job not found." }, { status: 404 });
  }

  const [{ data: logs }, { data: voiceGeneration }] = await Promise.all([
    auth.supabase
      .from("generation_logs")
      .select("id, log_level, message, created_at")
      .eq("job_id", job.id)
      .eq("user_id", auth.user.id)
      .order("created_at", { ascending: true })
      .limit(50),
    auth.supabase
      .from("voice_generations")
      .select("*")
      .eq("job_id", job.id)
      .eq("user_id", auth.user.id)
      .maybeSingle(),
  ]);

  let signedAudioUrl: string | null = null;
  if (voiceGeneration?.audio_storage_path) {
    signedAudioUrl = await createVoiceSignedUrl({
      supabase: auth.supabase,
      bucket: voiceGeneration.storage_bucket,
      storagePath: voiceGeneration.audio_storage_path,
    }).catch(() => null);
  }

  return NextResponse.json(
    {
      job,
      logs: logs ?? [],
      voiceGeneration: voiceGeneration ?? null,
      signedAudioUrl,
    },
    { status: 200 }
  );
}
