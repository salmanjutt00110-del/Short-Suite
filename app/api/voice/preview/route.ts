import { NextResponse, type NextRequest } from "next/server";
import { getVoiceById } from "@/config/voices";
import { requireApiAuth } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import { VoicePreviewRequestSchema } from "@/lib/voice/schemas";
import { prepareScriptForSpeech } from "@/lib/voice/normalizer";
import { clampSpeechSpeed } from "@/lib/voice/kokoro";
import { executeTtsWithFallback, VoicePipelineError } from "@/lib/voice/pipeline";
import {
  buildPreviewCacheKey,
  getCachedPreview,
  setCachedPreview,
} from "@/lib/voice/preview-cache";

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`voice-preview:${auth.user.id}`, 18, 5 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Voice preview rate limit reached. Try again in ${rate.resetAfterSeconds}s.`,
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

  const parsed = VoicePreviewRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid preview payload." },
      { status: 400 }
    );
  }

  const voice = getVoiceById(parsed.data.voiceId);
  if (!voice) {
    return NextResponse.json(
      { error: `Voice "${parsed.data.voiceId}" is unavailable.` },
      { status: 404 }
    );
  }

  const speechRate = Number(
    Math.max(
      voice.supportedControls.minRate,
      Math.min(voice.supportedControls.maxRate, clampSpeechSpeed(parsed.data.speechRate))
    ).toFixed(2)
  );

  const sampleRaw = (parsed.data.sampleText || voice.sampleLine).trim();
  const prepared = prepareScriptForSpeech(sampleRaw, 300);
  if (prepared.wordCount === 0) {
    return NextResponse.json({ error: "Preview text contains no spoken words." }, { status: 400 });
  }

  const cacheKey = buildPreviewCacheKey({
    provider: voice.provider,
    voiceId: voice.voiceId,
    speechRate,
    sampleText: prepared.normalizedScript,
  });

  const cached = getCachedPreview(cacheKey);
  if (cached) {
    return new NextResponse(new Uint8Array(cached.audioBuffer), {
      status: 200,
      headers: {
        "Content-Type": cached.mimeType,
        "Content-Length": String(cached.audioBuffer.length),
        "Cache-Control": "private, max-age=1800",
        "X-Voice-Preview-Cache": "HIT",
        "X-Voice-Provider": voice.provider,
        "X-Voice-Id": voice.voiceId,
        "X-Voice-Duration": String(cached.durationSeconds),
        "X-Voice-Sample-Rate": String(cached.sampleRate),
      },
    });
  }

  try {
    const synth = await executeTtsWithFallback({
      primaryVoice: voice,
      normalizedScript: prepared.normalizedScript,
      speechRate,
      previewSingleChunk: true,
    });

    setCachedPreview(cacheKey, {
      audioBuffer: synth.audioBuffer,
      mimeType: synth.mimeType,
      format: synth.format,
      durationSeconds: synth.durationSeconds,
      sampleRate: synth.sampleRate,
    });

    return new NextResponse(new Uint8Array(synth.audioBuffer), {
      status: 200,
      headers: {
        "Content-Type": synth.mimeType,
        "Content-Length": String(synth.audioBuffer.length),
        "Cache-Control": "private, max-age=1800",
        "X-Voice-Preview-Cache": "MISS",
        "X-Voice-Provider": synth.effectiveVoice.provider,
        "X-Voice-Id": synth.effectiveVoice.voiceId,
        "X-Voice-Fallback": synth.fallbackUsed ? "true" : "false",
        "X-Voice-Duration": String(synth.durationSeconds),
        "X-Voice-Sample-Rate": String(synth.sampleRate),
      },
    });
  } catch (err) {
    const message = sanitizeLogMessage(
      err instanceof Error ? err.message : "Voice preview synthesis failed."
    );
    const status = err instanceof VoicePipelineError ? err.status : 502;
    console.error("[api/voice/preview]", message);
    return NextResponse.json({ error: message }, { status });
  }
}
