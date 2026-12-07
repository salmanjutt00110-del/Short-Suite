import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { RenderPipelineError } from "@/lib/render/media-resolver";
import { createAndDispatchRenderJob } from "@/lib/render/orchestrator";
import { RenderCreateSchema } from "@/lib/render/schemas";
import { checkRateLimit } from "@/lib/security/rate-limit";

export const maxDuration = 300;

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`render-create:${auth.user.id}`, 8, 10 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Render limit reached. Try again in ${rate.resetAfterSeconds}s.` },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = RenderCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid render create request." },
      { status: 400 }
    );
  }

  try {
    const result = await createAndDispatchRenderJob({
      supabase: auth.supabase,
      userId: auth.user.id,
      videoId: parsed.data.videoId,
      packageId: parsed.data.packageId,
      idempotencyKey: parsed.data.idempotencyKey,
    });

    return NextResponse.json(
      {
        created: result.created,
        queueMode: result.queueMode,
        render: result.render,
      },
      { status: result.created ? 202 : 200 }
    );
  } catch (err) {
    if (err instanceof RenderPipelineError) {
      return NextResponse.json(
        { error: err.message, errorCode: err.code },
        { status: err.httpStatus }
      );
    }
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Unable to start render job.",
        errorCode: "FFMPEG_FAILED",
      },
      { status: 500 }
    );
  }
}
