import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { MVP_CATEGORIES } from "@/config/categories";
import { sanitizeLogMessage } from "@/lib/security/redaction";

const VALID_CATEGORIES = new Set(MVP_CATEGORIES.map((c) => c.id));

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid video id." }, { status: 400 });
  }

  const { data: video, error: videoError } = await auth.supabase
    .from("videos")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (videoError) {
    console.error("[api/videos/[id] GET]", sanitizeLogMessage(videoError.message));
    return NextResponse.json({ error: "Failed to load video." }, { status: 500 });
  }

  if (!video) {
    return NextResponse.json({ error: "Video not found." }, { status: 404 });
  }

  const [scenesRes, assetsRes, jobsRes, voicesRes] = await Promise.all([
    auth.supabase
      .from("video_scenes")
      .select("*")
      .eq("video_id", video.id)
      .order("scene_number", { ascending: true }),
    auth.supabase
      .from("media_assets")
      .select("*")
      .eq("video_id", video.id)
      .eq("user_id", auth.user.id)
      .order("scene_number", { ascending: true }),
    auth.supabase
      .from("generation_jobs")
      .select("*")
      .eq("video_id", video.id)
      .eq("user_id", auth.user.id)
      .order("created_at", { ascending: false })
      .limit(1),
    auth.supabase
      .from("voice_generations")
      .select("*")
      .eq("video_id", video.id)
      .eq("user_id", auth.user.id)
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  return NextResponse.json(
    {
      video,
      scenes: scenesRes.data ?? [],
      mediaAssets: assetsRes.data ?? [],
      latestJob: jobsRes.data?.[0] ?? null,
      voiceGenerations: voicesRes.data ?? [],
    },
    { status: 200 }
  );
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid video id." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400 });
  }

  const record = body as Record<string, unknown>;
  const patch: { title?: string; topic?: string; category?: string } = {};

  if (typeof record.title === "string") {
    const title = record.title.trim();
    if (title.length < 1 || title.length > 200) {
      return NextResponse.json({ error: "Title must be 1–200 characters." }, { status: 400 });
    }
    patch.title = title;
  }

  if (typeof record.topic === "string") {
    const topic = record.topic.trim();
    if (topic.length < 6 || topic.length > 500) {
      return NextResponse.json({ error: "Topic must be 6–500 characters." }, { status: 400 });
    }
    patch.topic = topic;
  }

  if (typeof record.category === "string") {
    if (!VALID_CATEGORIES.has(record.category)) {
      return NextResponse.json({ error: "Unsupported category." }, { status: 400 });
    }
    patch.category = record.category;
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "No editable fields provided." }, { status: 400 });
  }

  const { data, error } = await auth.supabase
    .from("videos")
    .update(patch)
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select(
      "id, user_id, title, topic, category, status, duration, output_url, thumbnail_url, created_at, updated_at"
    )
    .maybeSingle();

  if (error) {
    console.error("[api/videos/[id] PATCH]", sanitizeLogMessage(error.message));
    return NextResponse.json({ error: "Unable to update video." }, { status: 400 });
  }

  if (!data) {
    return NextResponse.json({ error: "Video not found." }, { status: 404 });
  }

  return NextResponse.json({ video: data }, { status: 200 });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid video id." }, { status: 400 });
  }

  const { data, error } = await auth.supabase
    .from("videos")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("[api/videos/[id] DELETE]", sanitizeLogMessage(error.message));
    return NextResponse.json({ error: "Unable to delete video." }, { status: 400 });
  }

  if (!data) {
    return NextResponse.json({ error: "Video not found." }, { status: 404 });
  }

  return NextResponse.json({ deletedId: data.id }, { status: 200 });
}
