import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { createVoiceSignedUrl } from "@/lib/voice/storage";
import { AUDIO_ASSETS_BUCKET } from "@/lib/audio/ingest";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid audio asset id." }, { status: 400 });
  }

  const { data: asset, error } = await auth.supabase
    .from("audio_assets")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error || !asset) {
    return NextResponse.json({ error: "Verified audio track not found." }, { status: 404 });
  }

  let signedUrl: string | null = null;
  if (asset.storage_path) {
    signedUrl = await createVoiceSignedUrl({
      supabase: auth.supabase,
      bucket: asset.storage_bucket || AUDIO_ASSETS_BUCKET,
      storagePath: asset.storage_path,
    }).catch(() => null);
  } else if (asset.local_asset_path?.startsWith("public/")) {
    signedUrl = `/${asset.local_asset_path.slice("public/".length)}`;
  }

  return NextResponse.json({ track: asset, signedUrl }, { status: 200 });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid audio asset id." }, { status: 400 });
  }

  const { data: existing, error: fetchError } = await auth.supabase
    .from("audio_assets")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Track not found or cannot delete system asset." },
      { status: 404 }
    );
  }

  if (existing.storage_path) {
    await auth.supabase.storage
      .from(existing.storage_bucket || AUDIO_ASSETS_BUCKET)
      .remove([existing.storage_path])
      .catch(() => {});
  }

  const { error: delError } = await auth.supabase
    .from("audio_assets")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.user.id);

  if (delError) {
    return NextResponse.json({ error: delError.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true, id }, { status: 200 });
}
