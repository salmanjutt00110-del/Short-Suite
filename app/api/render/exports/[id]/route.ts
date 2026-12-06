import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { deleteExportArtifactAndVerify } from "@/lib/render/r2-storage";
import { computeDaysRemaining, isExportExpired } from "@/lib/render/retention";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import type { VideoRenderRow } from "@/types/database";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid export id." }, { status: 400 });
  }

  const { data } = await auth.supabase
    .from("video_renders")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (!data) {
    return NextResponse.json({ error: "Export not found." }, { status: 404 });
  }

  const row = data as VideoRenderRow;
  const expired = isExportExpired(row);
  const canDownload =
    row.status === "completed" &&
    row.verification_status === "passed" &&
    !expired &&
    Boolean(row.r2_object_key);

  return NextResponse.json(
    {
      export: row,
      expired,
      daysRemaining: computeDaysRemaining(row.expires_at),
      downloadUrl: canDownload ? `/api/render/exports/${row.id}/download` : null,
    },
    { status: 200 }
  );
}

/**
 * Deletes only the final MP4/thumbnail export artifact & marks expired; preserves user project!
 */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid export id." }, { status: 400 });
  }

  const { data } = await auth.supabase
    .from("video_renders")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (!data) {
    return NextResponse.json({ error: "Export not found." }, { status: 404 });
  }

  const row = data as VideoRenderRow;
  const delRes = await deleteExportArtifactAndVerify({
    storageBackend: row.storage_backend,
    objectKey: row.r2_object_key,
    thumbnailObjectKey: row.thumbnail_object_key,
  });

  if (!delRes.deleted) {
    return NextResponse.json(
      { error: delRes.reason || "Could not verify remote export deletion." },
      { status: 502 }
    );
  }

  const admin = tryCreateAdminSupabaseClient();
  if (admin) {
    const nowIso = new Date().toISOString();
    await Promise.all([
      admin
        .from("video_renders")
        .update({
          status: "expired",
          expired_cleaned_at: nowIso,
        })
        .eq("id", row.id)
        .eq("user_id", auth.user.id),
      admin
        .from("videos")
        .update({
          output_url: null,
          thumbnail_url: null,
        })
        .eq("latest_render_id", row.id)
        .eq("user_id", auth.user.id),
    ]);
  } else {
    await auth.supabase.rpc("render_job_expire_secure", { p_render_id: row.id });
  }

  return NextResponse.json({ deleted: true, exportId: row.id }, { status: 200 });
}
