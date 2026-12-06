import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { computeDaysRemaining, isExportExpired } from "@/lib/render/retention";
import type { VideoRenderRow } from "@/types/database";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid render job id." }, { status: 400 });
  }

  const { data: renderData, error } = await auth.supabase
    .from("video_renders")
    .select("*")
    .eq("user_id", auth.user.id)
    .or(`id.eq.${id},render_job_id.eq.${id}`)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "Failed to query render status." }, { status: 500 });
  }
  if (!renderData) {
    return NextResponse.json({ error: "Render job not found." }, { status: 404 });
  }

  const render = renderData as VideoRenderRow;
  const { data: jobRow } = await auth.supabase
    .from("generation_jobs")
    .select("id, status, progress, current_step, error_message, started_at, completed_at")
    .eq("id", render.render_job_id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  const expired = isExportExpired(render);
  const canDownload =
    render.status === "completed" &&
    render.verification_status === "passed" &&
    !expired &&
    Boolean(render.r2_object_key);

  return NextResponse.json(
    {
      render,
      job: jobRow ?? null,
      expired,
      daysRemaining: computeDaysRemaining(render.expires_at),
      downloadUrl: canDownload ? `/api/render/exports/${render.id}/download` : null,
      previewUrl: canDownload ? `/api/render/exports/${render.id}/download?preview=1` : null,
      thumbnailUrl: canDownload && render.thumbnail_object_key
        ? `/api/render/exports/${render.id}/download?kind=thumbnail`
        : null,
    },
    { status: 200 }
  );
}
