import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { cleanupExpiredRenderExports } from "@/lib/render/retention";

function isAuthorizedCleanupCaller(request: NextRequest): boolean {
  const secret =
    process.env.CLOUD_RUN_API_SECRET?.trim() || process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  if (!secret || !authHeader) return false;
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(authHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  if (!isAuthorizedCleanupCaller(request)) {
    return NextResponse.json({ error: "Unauthorized retention cleanup request." }, { status: 401 });
  }

  const summary = await cleanupExpiredRenderExports({ limit: 100 });
  return NextResponse.json(summary, { status: 200 });
}
