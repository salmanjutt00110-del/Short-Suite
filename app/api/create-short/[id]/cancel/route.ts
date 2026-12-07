import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { ACTIVE_PIPELINE_JOB_STATUSES, ACTIVE_RENDER_STATUSES } from "@/lib/create-short/dispatch";
import { cancelRenderJob } from "@/lib/render/orchestrator";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const [{ data: videoData }, { data: jobsData }, { data: rendersData }] = await Promise.all([
    auth.supabase
      .from("videos")
      .select("id")
      .eq("id", id)
      .eq("user_id", auth.user.id)
      .maybeSingle(),
    auth.supabase
      .from("generation_jobs")
      .select("id, status")
      .eq("video_id", id)
      .eq("user_id", auth.user.id)
      .eq("job_type", "create_short_pipeline")
      .in("status", [...ACTIVE_PIPELINE_JOB_STATUSES]),
    auth.supabase
      .from("video_renders")
      .select("id, status")
      .eq("video_id", id)
      .eq("user_id", auth.user.id)
      .in("status", [...ACTIVE_RENDER_STATUSES]),
  ]);

  if (!videoData) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const nowIso = new Date().toISOString();
  const mutateClient = tryCreateAdminSupabaseClient() ?? auth.supabase;

  if (jobsData && jobsData.length > 0) {
    await Promise.all([
      mutateClient
        .from("generation_jobs")
        .update({
          status: "cancelled",
          current_step: "Cancelled by user — prepared assets preserved",
          error_message: "Cancelled by user.",
          completed_at: nowIso,
        })
        .in(
          "id",
          jobsData.map((j) => j.id)
        )
        .eq("user_id", auth.user.id),
      auth.supabase.rpc("refund_daily_video_quota"),
    ]);
  }

  if (rendersData && rendersData.length > 0) {
    for (const r of rendersData) {
      try {
        await cancelRenderJob({ supabase: mutateClient, userId: auth.user.id, renderId: r.id });
      } catch {
        // Ignore if already terminal
      }
    }
  }

  await mutateClient
    .from("videos")
    .update({
      production_stage: "cancelled",
      status: "draft",
    })
    .eq("id", id)
    .eq("user_id", auth.user.id);

  return NextResponse.json({ cancelled: true, videoId: id });
}
