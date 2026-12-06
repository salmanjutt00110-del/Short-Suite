import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { validateCreateVideoDraft } from "@/lib/auth/validation";
import { sanitizeLogMessage } from "@/lib/security/redaction";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { searchParams } = request.nextUrl;
  const status = searchParams.get("status");
  const category = searchParams.get("category");
  const queryText = searchParams.get("q")?.trim();

  let query = auth.supabase
    .from("videos")
    .select(
      "id, user_id, title, topic, category, language, status, duration, estimated_word_count, approved_at, output_url, thumbnail_url, created_at, updated_at"
    )
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  if (status && status !== "all") {
    query = query.eq(
      "status",
      status as "draft" | "pending" | "queued" | "processing" | "completed" | "failed"
    );
  }
  if (category && category !== "all") {
    query = query.eq("category", category);
  }
  if (queryText) {
    query = query.ilike("title", `%${queryText}%`);
  }

  const { data, error } = await query;

  if (error) {
    console.error("[api/videos GET]", sanitizeLogMessage(error.message));
    return NextResponse.json({ error: "Failed to fetch videos." }, { status: 500 });
  }

  return NextResponse.json({ videos: data ?? [] }, { status: 200 });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = validateCreateVideoDraft(body);
  if (parsed.error || !parsed.data) {
    return NextResponse.json(
      { error: parsed.error ?? "Invalid draft payload." },
      { status: 400 }
    );
  }

  const { data, error } = await auth.supabase
    .from("videos")
    .insert({
      user_id: auth.user.id,
      title: parsed.data.title,
      topic: parsed.data.topic,
      category: parsed.data.category,
      status: "draft",
    })
    .select(
      "id, user_id, title, topic, category, status, duration, output_url, thumbnail_url, created_at, updated_at"
    )
    .single();

  if (error) {
    console.error("[api/videos POST]", sanitizeLogMessage(error.message));
    return NextResponse.json(
      { error: "Unable to save video draft." },
      { status: 400 }
    );
  }

  return NextResponse.json(
    {
      video: data,
      pipelineStatus: "draft_saved_pipeline_pending",
    },
    { status: 201 }
  );
}
