import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { buildCreateShortStatusPayload } from "@/lib/create-short/dispatch";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const payload = await buildCreateShortStatusPayload({
    supabase: auth.supabase,
    userId: auth.user.id,
    videoId: id,
  });

  if (!payload) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  return NextResponse.json(payload);
}
