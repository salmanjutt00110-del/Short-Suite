import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { RenderPipelineError } from "@/lib/render/media-resolver";
import { cancelRenderJob } from "@/lib/render/orchestrator";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid render job id." }, { status: 400 });
  }

  try {
    const updated = await cancelRenderJob({
      supabase: auth.supabase,
      userId: auth.user.id,
      renderId: id,
    });
    return NextResponse.json({ render: updated }, { status: 200 });
  } catch (err) {
    if (err instanceof RenderPipelineError) {
      return NextResponse.json({ error: err.message }, { status: err.httpStatus });
    }
    return NextResponse.json({ error: "Failed to cancel render job." }, { status: 500 });
  }
}
