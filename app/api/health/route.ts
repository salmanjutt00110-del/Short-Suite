import { NextResponse } from "next/server";
import { getBackendEnvDiagnostic } from "@/lib/supabase/env";

export async function GET() {
  const diagnostic = getBackendEnvDiagnostic();

  return NextResponse.json(
    {
      ok: true,
      service: "shortsuite-api",
      phase: "phase-05-voice-and-alignment",
      ...diagnostic,
    },
    { status: 200 }
  );
}
