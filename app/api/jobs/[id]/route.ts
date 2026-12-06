import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { sanitizeLogMessage } from "@/lib/security/redaction";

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

  const { data: job, error: jobError } = await auth.supabase
    .from("generation_jobs")
    .select(
      "id, user_id, video_id, status, progress, current_step, error_message, started_at, completed_at, created_at"
    )
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (jobError) {
    console.error("[api/jobs/[id] GET]", sanitizeLogMessage(jobError.message));
    return NextResponse.json({ error: "Failed to load generation job." }, { status: 500 });
  }

  if (!job) {
    return NextResponse.json({ error: "Generation job not found." }, { status: 404 });
  }

  const { data: logs, error: logsError } = await auth.supabase
    .from("generation_logs")
    .select("id, user_id, job_id, log_level, message, created_at")
    .eq("job_id", job.id)
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: true })
    .limit(100);

  if (logsError) {
    console.error("[api/jobs/[id] logs]", sanitizeLogMessage(logsError.message));
  }

  return NextResponse.json({ job, logs: logs ?? [] }, { status: 200 });
}
