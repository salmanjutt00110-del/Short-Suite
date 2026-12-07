import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { computeDaysRemaining, isExportExpired } from "@/lib/render/retention";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import type { VideoRenderRow } from "@/types/database";

const STALE_RENDER_WINDOW_MS = 340_000;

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

  let render = renderData as VideoRenderRow;

  // Recover orphaned serverless renders that hit platform timeout without terminal state
  const isRenderActive = !["completed", "failed", "cancelled", "expired"].includes(render.status);
  const lastActivityMs = new Date(render.updated_at ?? render.started_at ?? render.created_at).getTime();
  if (isRenderActive && Number.isFinite(lastActivityMs) && Date.now() - lastActivityMs > STALE_RENDER_WINDOW_MS) {
    const recoveryMsg = "Render exceeded execution window before completion — click Render to retry cleanly.";
    const admin = tryCreateAdminSupabaseClient();
    if (admin) {
      await Promise.all([
        admin
          .from("video_renders")
          .update({
            status: "failed",
            verification_status: "failed",
            error_code: "FFMPEG_TIMEOUT",
            safe_error_message: recoveryMsg,
            completed_at: new Date().toISOString(),
          })
          .eq("id", render.id)
          .eq("user_id", auth.user.id),
        admin
          .from("generation_jobs")
          .update({
            status: "failed",
            current_step: "Failed (FFMPEG_TIMEOUT)",
            error_message: recoveryMsg,
            completed_at: new Date().toISOString(),
          })
          .eq("id", render.render_job_id)
          .eq("user_id", auth.user.id),
      ]);
    } else {
      await auth.supabase.rpc("render_job_fail_secure", {
        p_render_id: render.id,
        p_job_id: render.render_job_id,
        p_video_id: render.video_id,
        p_status: "failed",
        p_error_code: "FFMPEG_TIMEOUT",
        p_safe_error_message: recoveryMsg,
      });
    }
    render = {
      ...render,
      status: "failed",
      verification_status: "failed",
      error_code: "FFMPEG_TIMEOUT",
      safe_error_message: recoveryMsg,
    };
  }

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
