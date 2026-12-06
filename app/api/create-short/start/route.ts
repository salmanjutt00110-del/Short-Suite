import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { detectSpokenLanguageFromText } from "@/lib/create-short/pipeline";
import {
  CreateShortStartSchema,
  DEFAULT_WIZARD_OPTIONS,
} from "@/lib/create-short/schemas";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import type { Json } from "@/types/database";

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`create-short-start:${auth.user.id}`, 30, 5 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Rate limit reached. Try again in ${rate.resetAfterSeconds}s.` },
      { status: 429 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = CreateShortStartSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid topic configuration." },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const mergedWizardOptions = {
    ...DEFAULT_WIZARD_OPTIONS,
    ...(input.wizardOptions ?? {}),
    ...(input.customPrompt !== undefined ? { customPrompt: input.customPrompt } : {}),
  };

  const detectedLanguage = detectSpokenLanguageFromText(
    input.topic,
    mergedWizardOptions.spokenLanguage
  );

  const { data: video, error } = await auth.supabase
    .from("videos")
    .insert({
      user_id: auth.user.id,
      title: input.topic.slice(0, 80),
      topic: input.topic,
      category: "auto",
      language: detectedLanguage,
      duration: input.durationSeconds ?? 40,
      caption_preference: input.captionStyleId ?? "kinetic-pro",
      highlight_color: input.highlightColor ?? null,
      wizard_options: mergedWizardOptions as unknown as Json,
      workflow_step: input.durationSeconds ? 3 : 2,
      production_stage: "draft",
      status: "draft",
    })
    .select("*")
    .single();

  if (error || !video) {
    console.error("[api/create-short/start]", sanitizeLogMessage(error?.message ?? "unknown"));
    return NextResponse.json(
      { error: "Unable to create Short project draft." },
      { status: 500 }
    );
  }

  return NextResponse.json({ video }, { status: 201 });
}
