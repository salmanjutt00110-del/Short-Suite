import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { VoiceGenerateRequestSchema } from "@/lib/voice/schemas";
import {
  runVoiceGenerationPipeline,
  VoicePipelineError,
} from "@/lib/voice/pipeline";

export const maxDuration = 120;

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`voice-generate:${auth.user.id}`, 8, 10 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Voiceover generation rate limit reached. Try again in ${rate.resetAfterSeconds}s.`,
        code: "RATE_LIMITED",
      },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = VoiceGenerateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid voice generation payload." },
      { status: 400 }
    );
  }

  try {
    const result = await runVoiceGenerationPipeline({
      supabase: auth.supabase,
      userId: auth.user.id,
      videoId: parsed.data.videoId,
      voiceId: parsed.data.voiceId,
      speechRate: parsed.data.speechRate,
      scriptOverride: parsed.data.scriptOverride,
      reason: "initial_voice_generation",
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof VoicePipelineError) {
      return NextResponse.json(
        {
          error: err.message,
          jobId: err.jobId ?? null,
          voiceGenerationId: err.voiceGenerationId ?? null,
        },
        { status: err.status }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Voice generation failed." },
      { status: 500 }
    );
  }
}
