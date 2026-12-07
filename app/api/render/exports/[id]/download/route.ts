import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import {
  createSignedExportDownloadUrl,
  getLocalQaStagingRoot,
} from "@/lib/render/r2-storage";
import { isExportExpired } from "@/lib/render/retention";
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

  const kind = request.nextUrl.searchParams.get("kind") === "thumbnail" ? "thumbnail" : "mp4";
  const isPreview = request.nextUrl.searchParams.get("preview") === "1";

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
  if (row.status !== "completed" || row.verification_status !== "passed") {
    return NextResponse.json(
      { error: "Export has not passed FFprobe verification yet." },
      { status: 409 }
    );
  }

  if (isExportExpired(row)) {
    return NextResponse.json(
      {
        error: "Your 7-day download window has expired. Regenerate from Studio to create a fresh export.",
      },
      { status: 410 }
    );
  }

  const objectKey = kind === "thumbnail" ? row.thumbnail_object_key : row.r2_object_key;
  if (!objectKey) {
    return NextResponse.json({ error: "Requested export artifact key missing." }, { status: 404 });
  }

  const ext = kind === "thumbnail" ? "jpg" : "mp4";
  const filename = `shortsuite-${row.video_id.slice(0, 8)}.${ext}`;

  if (row.storage_backend === "local_qa_staging") {
    const root = getLocalQaStagingRoot();
    const resolved = path.resolve(root, objectKey);
    if (!resolved.startsWith(root + path.sep) || !fs.existsSync(/*turbopackIgnore: true*/ resolved)) {
      return NextResponse.json({ error: "Local staged artifact missing on disk." }, { status: 404 });
    }
    const bytes = await fsp.readFile(/*turbopackIgnore: true*/ resolved);
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": kind === "thumbnail" ? "image/jpeg" : "video/mp4",
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": `${
          isPreview || kind === "thumbnail" ? "inline" : "attachment"
        }; filename="${filename}"`,
        "Cache-Control": "private, max-age=120",
      },
    });
  }

  const signed = await createSignedExportDownloadUrl({
    supabase: auth.supabase,
    storageBackend: row.storage_backend,
    bucket: row.r2_bucket,
    objectKey,
    filename,
    disposition: isPreview || kind === "thumbnail" ? "inline" : "attachment",
    expiresInSeconds: 900,
  });

  if (!signed) {
    return NextResponse.json(
      { error: "Export object is missing or expired." },
      { status: 404 }
    );
  }

  return NextResponse.redirect(signed, 307);
}
