import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { detectSpokenLanguageFromText, parseWizardOptions } from "@/lib/create-short/pipeline";
import { CreateShortSettingsPatchSchema } from "@/lib/create-short/schemas";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import type { Database, Json, VideoRow } from "@/types/database";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = CreateShortSettingsPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid settings payload." },
      { status: 400 }
    );
  }

  const { data: existingData } = await auth.supabase
    .from("videos")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (!existingData) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const existing = existingData as VideoRow;
  const input = parsed.data;
  const mergedOptions = {
    ...parseWizardOptions(existing.wizard_options),
    ...(input.wizardOptions ?? {}),
  };

  const nextTopic = input.topic ?? existing.topic;
  const nextLanguage = detectSpokenLanguageFromText(nextTopic, mergedOptions.spokenLanguage);

  const updates: Database["public"]["Tables"]["videos"]["Update"] = {
    wizard_options: mergedOptions as unknown as Json,
    language: nextLanguage,
  };

  if (input.workflowStep !== undefined) updates.workflow_step = input.workflowStep;
  if (input.topic !== undefined) updates.topic = input.topic;
  if (input.durationSeconds !== undefined) updates.duration = input.durationSeconds;
  if (input.captionStyleId !== undefined) {
    updates.caption_preference = input.captionStyleId;
    if (input.captionStyleId !== existing.caption_preference) {
      updates.selected_caption_track_id = null;
      updates.selected_phase06_package_id = null;
    }
  }
  if (input.highlightColor !== undefined) {
    updates.highlight_color = input.highlightColor;
    if (input.highlightColor !== existing.highlight_color) {
      updates.selected_caption_track_id = null;
      updates.selected_phase06_package_id = null;
    }
  }
  if (input.wizardOptions !== undefined) {
    if (
      input.wizardOptions.autoMusic !== undefined ||
      input.wizardOptions.autoSfx !== undefined
    ) {
      updates.selected_audio_mix_id = null;
      updates.selected_phase06_package_id = null;
    }
    if (
      input.wizardOptions.captionSizePx !== undefined ||
      input.wizardOptions.captionPosition !== undefined ||
      input.wizardOptions.glowStrength !== undefined ||
      input.wizardOptions.shadowStrength !== undefined ||
      input.wizardOptions.outlineStrength !== undefined ||
      input.wizardOptions.animationSpeed !== undefined ||
      input.wizardOptions.displayMode !== undefined
    ) {
      updates.selected_caption_track_id = null;
      updates.selected_phase06_package_id = null;
    }
  }
  if (input.detectedCategory !== undefined) {
    updates.detected_category = input.detectedCategory;
    updates.category = input.detectedCategory;
  }

  const { data: updated, error } = await auth.supabase
    .from("videos")
    .update(updates)
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("*")
    .single();

  if (error || !updated) {
    console.error("[api/create-short/settings]", sanitizeLogMessage(error?.message ?? "unknown"));
    return NextResponse.json({ error: "Failed saving wizard settings." }, { status: 500 });
  }

  return NextResponse.json({ video: updated });
}
