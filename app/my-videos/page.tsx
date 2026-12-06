import { createPageMetadata } from "@/lib/metadata";
import { requireAuthenticatedPage } from "@/lib/auth/session";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { MyVideosClient } from "@/components/MyVideosClient";
import { MVP_CATEGORIES } from "@/config/categories";
import { computeDaysRemaining, isExportExpired } from "@/lib/render/retention";
import type { GenerationJobRow, VideoRenderRow } from "@/types/database";
import type { VideoLibraryItem } from "@/types/shortsuite";

export const dynamic = "force-dynamic";

export const metadata = createPageMetadata(
  "My Videos",
  "ShortSuite video library with playable 9:16 MP4 exports, FFprobe specs, 7-day retention tracking, and project reuse.",
  "/my-videos"
);

export default async function MyVideosPage() {
  const { user, supabase } = await requireAuthenticatedPage("/my-videos");

  const [{ data, error }, { data: rendersData }, { data: pipelineJobsData }] = await Promise.all([
    supabase
      .from("videos")
      .select(
        "id, title, category, detected_category, status, duration, output_url, thumbnail_url, suggested_description, latest_render_id, selected_phase06_package_id, workflow_step, production_stage, estimated_completion_at, created_at"
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("video_renders")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("generation_jobs")
      .select("*")
      .eq("user_id", user.id)
      .eq("job_type", "create_short_pipeline")
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const categoryNameById = new Map(MVP_CATEGORIES.map((c) => [c.id, c.name]));
  const latestRenderByVideo = new Map<string, VideoRenderRow>();
  for (const r of (rendersData ?? []) as VideoRenderRow[]) {
    if (!latestRenderByVideo.has(r.video_id)) {
      latestRenderByVideo.set(r.video_id, r);
    }
  }
  const latestJobByVideo = new Map<string, GenerationJobRow>();
  for (const j of (pipelineJobsData ?? []) as GenerationJobRow[]) {
    if (j.video_id && !latestJobByVideo.has(j.video_id)) {
      latestJobByVideo.set(j.video_id, j);
    }
  }

  const initialVideos: VideoLibraryItem[] = (data ?? []).map((row) => {
    const render = latestRenderByVideo.get(row.id) ?? null;
    const job = latestJobByVideo.get(row.id) ?? null;
    const expired = render ? isExportExpired(render) : false;
    const validCompletedExport =
      render &&
      render.status === "completed" &&
      render.verification_status === "passed" &&
      !expired &&
      Boolean(render.r2_object_key);

    return {
      id: row.id,
      title: row.title,
      categoryName: categoryNameById.get(row.category) ?? row.detected_category ?? row.category,
      createdAt: new Date(row.created_at).toLocaleDateString(),
      status: expired
        ? "draft"
        : job?.status === "failed" && !validCompletedExport
          ? "failed"
          : row.status,
      durationSeconds: Number(render?.duration_seconds || row.duration || 0) || undefined,
      thumbnailUrl: validCompletedExport && render.thumbnail_object_key
        ? `/api/render/exports/${render.id}/download?kind=thumbnail`
        : undefined,
      exportUrl: validCompletedExport ? `/api/render/exports/${render.id}/download` : undefined,
      daysLeft: validCompletedExport ? computeDaysRemaining(render.expires_at) : expired ? 0 : undefined,
      renderId: render?.id,
      renderStatus: expired ? "expired" : render?.status,
      fileSizeBytes: render?.file_size_bytes ?? undefined,
      resolution: render ? `${render.output_width}×${render.output_height}` : undefined,
      fps: render?.fps ?? undefined,
      expiresAt: render?.expires_at ?? undefined,
      storageBackend: render?.storage_backend,
      suggestedDescription: row.suggested_description ?? undefined,
      canRegenerate: Boolean(row.selected_phase06_package_id),
      productionStage: row.production_stage ?? undefined,
      workflowStep: row.workflow_step ?? undefined,
      pipelineJobStatus: job?.status,
      pipelineProgress: job?.progress,
      pipelineStepLabel: job?.current_step ?? undefined,
      pipelineError: job?.error_message ?? null,
      estimatedCompletionAt: row.estimated_completion_at ?? job?.estimated_completion_at ?? null,
    };
  });

  return (
    <WorkspaceShell
      badge="Video Library & Exports"
      title="My Videos"
      subtitle="Play, download, inspect export specs, copy descriptions, or re-render your 9:16 Shorts. Exports are retained for 7 days."
      sessionEmail={user.email ?? null}
    >
      <MyVideosClient
        initialVideos={initialVideos}
        loadError={error ? "Unable to load your saved videos." : null}
      />
    </WorkspaceShell>
  );
}
