import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { buildCreateShortStatusPayload } from "@/lib/create-short/dispatch";
import { isExportExpired } from "@/lib/render/retention";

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

  const statusPayload = await buildCreateShortStatusPayload({
    supabase: auth.supabase,
    userId: auth.user.id,
    videoId: id,
  });

  if (!statusPayload) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  if (!statusPayload.renderJob) {
    return NextResponse.json(
      {
        error: "No verified MP4 render exists for this Short yet.",
        overallStage: statusPayload.overallStage,
        blockers: statusPayload.blockers,
      },
      { status: 404 }
    );
  }

  if (
    statusPayload.renderJob.status !== "completed" ||
    statusPayload.renderJob.verification_status !== "passed"
  ) {
    return NextResponse.json(
      {
        error: "Final MP4 render has not completed FFprobe verification yet.",
        renderStatus: statusPayload.renderJob.status,
      },
      { status: 409 }
    );
  }

  if (isExportExpired(statusPayload.renderJob)) {
    return NextResponse.json(
      {
        error: "Your 7-day download window has expired. Regenerate from Create Short or My Videos.",
      },
      { status: 410 }
    );
  }

  return NextResponse.json({
    video: statusPayload.video,
    result: statusPayload.result,
  });
}
