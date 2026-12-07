import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { enqueueCreateShortProductionJob } from "@/lib/create-short/dispatch";
import { checkRateLimit } from "@/lib/security/rate-limit";

export const maxDuration = 300;

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const rate = checkRateLimit(`create-short-produce:${auth.user.id}`, 10, 5 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Production rate limit reached. Try again in ${rate.resetAfterSeconds}s.` },
      { status: 429 }
    );
  }

  const dispatch = await enqueueCreateShortProductionJob({
    request,
    supabase: auth.supabase,
    userId: auth.user.id,
    videoId: id,
    mode: "start",
  });

  if (!dispatch.ok) {
    return NextResponse.json({ error: dispatch.error }, { status: dispatch.httpStatus });
  }

  return NextResponse.json(
    {
      created: dispatch.created,
      alreadyRunning: dispatch.alreadyRunning,
      job: dispatch.job,
      eta: dispatch.eta,
    },
    { status: dispatch.created ? 202 : 200 }
  );
}
