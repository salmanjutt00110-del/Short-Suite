import { NextResponse } from "next/server";
import { probeCaptionCanvasRuntime } from "@/lib/render/caption-overlay";
import { getBackendEnvDiagnostic } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export async function GET() {
  const diagnostic = getBackendEnvDiagnostic();
  const captionRuntime = probeCaptionCanvasRuntime();

  return NextResponse.json(
    {
      ok: true,
      service: "shortsuite-api",
      phase: "phase-07-production",
      ...diagnostic,
      captionRuntime: {
        ready: captionRuntime.ready,
        fontsLoadedCount: captionRuntime.loadedFamilies.length,
        missingFilesCount: captionRuntime.missingFiles.length,
        nonZeroAlphaPixels: captionRuntime.nonZeroAlphaPixels,
        error: captionRuntime.error,
      },
    },
    { status: 200 }
  );
}
