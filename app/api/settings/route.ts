import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { validateUserSettingsPatch } from "@/lib/auth/validation";
import { sanitizeLogMessage } from "@/lib/security/redaction";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase
    .from("user_settings")
    .select(
      "id, user_id, preferred_language, default_voice, default_music_mood, default_caption_style, default_duration, created_at, updated_at"
    )
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (error) {
    console.error("[api/settings GET]", sanitizeLogMessage(error.message));
    return NextResponse.json(
      { error: "Failed to load user settings." },
      { status: 500 }
    );
  }

  return NextResponse.json({ settings: data }, { status: 200 });
}

export async function PUT(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = validateUserSettingsPatch(body);
  if (parsed.error || !parsed.data) {
    return NextResponse.json(
      { error: parsed.error ?? "Invalid settings payload." },
      { status: 400 }
    );
  }

  const { data, error } = await auth.supabase
    .from("user_settings")
    .upsert(
      {
        user_id: auth.user.id,
        ...parsed.data,
      },
      { onConflict: "user_id" }
    )
    .select(
      "id, user_id, preferred_language, default_voice, default_music_mood, default_caption_style, default_duration, created_at, updated_at"
    )
    .single();

  if (error) {
    console.error("[api/settings PUT]", sanitizeLogMessage(error.message));
    return NextResponse.json(
      { error: "Unable to save user settings." },
      { status: 400 }
    );
  }

  return NextResponse.json({ settings: data }, { status: 200 });
}
