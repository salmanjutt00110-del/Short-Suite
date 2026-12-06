import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { validateProfilePatch } from "@/lib/auth/validation";
import { sanitizeLogMessage } from "@/lib/security/redaction";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase
    .from("profiles")
    .select("id, full_name, avatar_url, email, created_at, updated_at")
    .eq("id", auth.user.id)
    .maybeSingle();

  if (error) {
    console.error("[api/profile GET]", sanitizeLogMessage(error.message));
    return NextResponse.json(
      { error: "Failed to load user profile." },
      { status: 500 }
    );
  }

  if (!data) {
    return NextResponse.json({ error: "Profile not found." }, { status: 404 });
  }

  return NextResponse.json({ profile: data }, { status: 200 });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = validateProfilePatch(body);
  if (parsed.error) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const updateValues: { full_name?: string; avatar_url?: string | null } = {};
  if (parsed.fullName !== undefined) {
    updateValues.full_name = parsed.fullName;
  }
  if (parsed.avatarUrl !== undefined) {
    updateValues.avatar_url = parsed.avatarUrl;
  }

  const { data, error } = await auth.supabase
    .from("profiles")
    .update(updateValues)
    .eq("id", auth.user.id)
    .select("id, full_name, avatar_url, email, created_at, updated_at")
    .single();

  if (error) {
    console.error("[api/profile PATCH]", sanitizeLogMessage(error.message));
    return NextResponse.json(
      { error: "Unable to update profile." },
      { status: 400 }
    );
  }

  return NextResponse.json({ profile: data }, { status: 200 });
}
