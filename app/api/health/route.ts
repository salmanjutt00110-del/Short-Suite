import { NextResponse } from "next/server";
import { getBackendEnvDiagnostic } from "@/lib/supabase/env";

export async function GET() {
  const diagnostic = getBackendEnvDiagnostic();

  return NextResponse.json(
    {
      ok: true,
      service: "shortsuite-api",
      phase: "phase-07-production",
      ...diagnostic,
    },
    { status: 200 }
  );
}
