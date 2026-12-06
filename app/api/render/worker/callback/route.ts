import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { safelyRefundCreditIfNeeded } from "@/lib/render/orchestrator";
import { WorkerCallbackSchema } from "@/lib/render/schemas";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import type { Json } from "@/types/database";

function isAuthorizedWorkerCallback(request: NextRequest): boolean {
  const secret = process.env.CLOUD_RUN_API_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  if (!secret || !authHeader) return false;
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(authHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  if (!isAuthorizedWorkerCallback(request)) {
    return NextResponse.json({ error: "Unauthorized worker callback." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = WorkerCallbackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid callback payload." }, { status: 400 });
  }

  const d = parsed.data;
  const admin = createAdminSupabaseClient();
  const nowIso = new Date().toISOString();

  await Promise.all([
    admin
      .from("video_renders")
      .update({
        status: d.status,
        stage_step: d.stageStep,
        progress: d.progress,
        ...(d.telemetry ? { telemetry: d.telemetry as unknown as Json } : {}),
        ...(d.errorCode ? { error_code: d.errorCode } : {}),
        ...(d.safeErrorMessage
          ? { safe_error_message: sanitizeLogMessage(d.safeErrorMessage) }
          : {}),
        ...(d.status === "failed" || d.status === "cancelled" ? { completed_at: nowIso } : {}),
      })
      .eq("id", d.renderId),
    admin
      .from("generation_jobs")
      .update({
        status: d.status,
        progress: d.progress,
        current_step: d.message,
        ...(d.safeErrorMessage ? { error_message: sanitizeLogMessage(d.safeErrorMessage) } : {}),
        ...(d.status === "failed" || d.status === "cancelled" ? { completed_at: nowIso } : {}),
      })
      .eq("id", d.renderJobId),
  ]);

  if (d.status === "failed" || d.status === "cancelled") {
    await safelyRefundCreditIfNeeded({ client: admin, isAdmin: true, renderId: d.renderId });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
