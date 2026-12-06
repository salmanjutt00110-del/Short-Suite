import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import {
  cleanupExpiredRenderExports,
  computeDaysRemaining,
  isExportExpired,
} from "@/lib/render/retention";
import type { VideoRenderRow } from "@/types/database";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  // Enforce verified expiry cleanup gracefully before returning user history
  await cleanupExpiredRenderExports({ userId: auth.user.id, limit: 10 }).catch(() => {});

  const { data, error } = await auth.supabase
    .from("video_renders")
    .select("*")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(40);

  if (error) {
    return NextResponse.json({ error: "Failed to load render history." }, { status: 500 });
  }

  const renders = ((data ?? []) as VideoRenderRow[]).map((row) => {
    const expired = isExportExpired(row);
    const canDownload =
      row.status === "completed" &&
      row.verification_status === "passed" &&
      !expired &&
      Boolean(row.r2_object_key);

    return {
      ...row,
      expired,
      daysRemaining: computeDaysRemaining(row.expires_at),
      downloadUrl: canDownload ? `/api/render/exports/${row.id}/download` : null,
      previewUrl: canDownload ? `/api/render/exports/${row.id}/download?preview=1` : null,
      thumbnailUrl:
        canDownload && row.thumbnail_object_key
          ? `/api/render/exports/${row.id}/download?kind=thumbnail`
          : null,
    };
  });

  return NextResponse.json({ renders }, { status: 200 });
}
