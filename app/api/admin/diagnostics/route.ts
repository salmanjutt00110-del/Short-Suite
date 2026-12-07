import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isAdminUser } from "@/lib/auth/admin";
import { requireApiAuth } from "@/lib/auth/session";
import {
  getFastDiagnosticOverview,
  runDiagnosticSuite,
  type DiagnosticServiceId,
} from "@/lib/diagnostics/infra";

const DiagnosticRunSchema = z.object({
  target: z
    .enum([
      "all",
      "supabase",
      "gemini",
      "groq",
      "unsplash",
      "pixabay",
      "tts",
      "ffmpeg",
      "worker",
      "r2",
    ])
    .default("all"),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!(await isAdminUser(auth.supabase, auth.user))) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  return NextResponse.json({
    diagnostics: getFastDiagnosticOverview(),
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!(await isAdminUser(auth.supabase, auth.user))) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const parsed = DiagnosticRunSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid diagnostic target." }, { status: 400 });
  }

  const diagnostics = await runDiagnosticSuite({
    supabase: auth.supabase,
    target: parsed.data.target as "all" | DiagnosticServiceId,
  });

  return NextResponse.json({
    diagnostics,
    allOverview: getFastDiagnosticOverview(),
  });
}
