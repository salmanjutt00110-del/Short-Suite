import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { deleteExportArtifactAndVerify } from "@/lib/render/r2-storage";
import type { VideoRenderRow } from "@/types/database";

export function computeDaysRemaining(expiresAtIso: string | null | undefined): number {
  if (!expiresAtIso) return 0;
  const diffMs = new Date(expiresAtIso).getTime() - Date.now();
  if (diffMs <= 0) return 0;
  return Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
}

export function isExportExpired(row: Pick<VideoRenderRow, "status" | "expires_at">): boolean {
  if (row.status === "expired") return true;
  if (!row.expires_at) return false;
  return new Date(row.expires_at).getTime() <= Date.now();
}

/**
 * Finds expired (>7-day) completed exports, deletes physical MP4 & thumbnail objects
 * from R2/staging, verifies deletion before marking expired, and NEVER deletes
 * user projects, scripts, voiceovers, or audit logs.
 */
export async function cleanupExpiredRenderExports(options?: {
  userId?: string;
  limit?: number;
}): Promise<{
  checkedCount: number;
  expiredCount: number;
  failedDeletions: number;
}> {
  const admin = tryCreateAdminSupabaseClient();
  if (!admin) {
    return { checkedCount: 0, expiredCount: 0, failedDeletions: 0 };
  }
  const nowIso = new Date().toISOString();

  let query = admin
    .from("video_renders")
    .select("*")
    .eq("status", "completed")
    .is("expired_cleaned_at", null)
    .lte("expires_at", nowIso)
    .limit(options?.limit ?? 25);

  if (options?.userId) {
    query = query.eq("user_id", options.userId);
  }

  const { data: rows } = await query;
  const expiredRows = (rows ?? []) as VideoRenderRow[];

  let expiredCount = 0;
  let failedDeletions = 0;

  for (const row of expiredRows) {
    const delResult = await deleteExportArtifactAndVerify({
      supabase: admin,
      storageBackend: row.storage_backend,
      bucket: row.r2_bucket,
      objectKey: row.r2_object_key,
      thumbnailObjectKey: row.thumbnail_object_key,
    });

    if (!delResult.deleted) {
      failedDeletions++;
      continue;
    }

    const cleanedAt = new Date().toISOString();
    await Promise.all([
      admin
        .from("video_renders")
        .update({
          status: "expired",
          expired_cleaned_at: cleanedAt,
        })
        .eq("id", row.id),
      // Clear only export URLs on videos row; project, scenes, script & voiceover stay intact
      admin
        .from("videos")
        .update({
          output_url: null,
          thumbnail_url: null,
        })
        .eq("latest_render_id", row.id)
        .eq("user_id", row.user_id),
    ]);

    expiredCount++;
  }

  return {
    checkedCount: expiredRows.length,
    expiredCount,
    failedDeletions,
  };
}
