import { NextResponse, type NextRequest } from "next/server";
import { validateHookAndScript } from "@/lib/ai/hook-validator";
import type { GeneratedScript } from "@/lib/ai/schemas";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { CreateShortApproveSchema } from "@/lib/create-short/schemas";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import type { Database, Json, VideoRow, VideoSceneRow } from "@/types/database";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  let rawBody: unknown = {};
  try {
    const text = await request.text();
    rawBody = text ? JSON.parse(text) : {};
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = CreateShortApproveSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid script approval payload." },
      { status: 400 }
    );
  }

  const [{ data: videoData }, { data: scenesData }] = await Promise.all([
    auth.supabase
      .from("videos")
      .select("*")
      .eq("id", id)
      .eq("user_id", auth.user.id)
      .maybeSingle(),
    auth.supabase
      .from("video_scenes")
      .select("*")
      .eq("video_id", id)
      .order("scene_number", { ascending: true }),
  ]);

  if (!videoData) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const video = videoData as VideoRow;
  let scenes = (scenesData ?? []) as VideoSceneRow[];
  const input = parsed.data;

  // Persist optional scene-level narration edits
  if (input.scenes && input.scenes.length > 0) {
    for (const edited of input.scenes) {
      await auth.supabase
        .from("video_scenes")
        .update({ narration: edited.narration })
        .eq("video_id", id)
        .eq("scene_number", edited.sceneNumber);
    }
    const { data: refreshedScenes } = await auth.supabase
      .from("video_scenes")
      .select("*")
      .eq("video_id", id)
      .order("scene_number", { ascending: true });
    scenes = (refreshedScenes ?? scenes) as VideoSceneRow[];
  }

  const nextHook = input.hook ?? video.hook ?? "";
  const nextCompleteScript =
    input.completeScript ??
    (input.scenes && input.scenes.length > 0
      ? scenes.map((s) => s.narration).join(" ")
      : video.complete_script ?? "");

  if (nextCompleteScript.length < 12 || scenes.length === 0) {
    return NextResponse.json(
      { error: "Generate script and scenes before approving." },
      { status: 400 }
    );
  }

  const syntheticScript: GeneratedScript = {
    video_title: input.title ?? video.title,
    topic: video.topic,
    category: input.detectedCategory ?? video.detected_category ?? video.category,
    duration_seconds: (video.duration || 40) as 30 | 40 | 50 | 60,
    language: "English",
    hook: nextHook,
    complete_script: nextCompleteScript,
    estimated_word_count: nextCompleteScript.split(/\s+/).filter(Boolean).length,
    ending_cta: input.endingCta ?? video.ending_cta ?? "",
    suggested_titles: video.suggested_titles,
    suggested_description: video.suggested_description ?? "",
    suggested_hashtags: video.suggested_hashtags,
    scenes: scenes.map((s) => ({
      scene_number: s.scene_number,
      narration_text: s.narration,
      visual_description: s.visual_description,
      primary_search_keywords: s.visual_search_terms,
      alternative_search_keywords: s.alternative_search_terms,
      preferred_media_type: (s.preferred_media_type === "image" ? "image" : "video") as
        | "video"
        | "image",
      caption_highlight_words: s.caption_highlight_words,
      transition_suggestion: s.transition_suggestion || "Cut",
      estimated_duration: Number(s.duration || 4),
    })),
  };

  const validation = validateHookAndScript({
    topic: video.topic,
    script: syntheticScript,
    targetDurationSeconds: Number(video.duration || 40),
  });

  const nowIso = new Date().toISOString();
  const updates: Database["public"]["Tables"]["videos"]["Update"] = {
    title: input.title ?? video.title,
    hook: nextHook,
    complete_script: nextCompleteScript,
    estimated_word_count: syntheticScript.estimated_word_count,
    ending_cta: input.endingCta ?? video.ending_cta ?? "",
    hook_validation: validation.hookValidation as unknown as Json,
    script_validation: validation.scriptValidation as unknown as Json,
    approved_at: nowIso,
    workflow_step: Math.max(video.workflow_step ?? 4, 5),
    production_stage: "script_ready",
  };

  if (input.detectedCategory) {
    updates.detected_category = input.detectedCategory;
    updates.category = input.detectedCategory;
  }

  const { data: updatedVideo, error } = await auth.supabase
    .from("videos")
    .update(updates)
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("*")
    .single();

  if (error || !updatedVideo) {
    console.error("[api/create-short/approve]", sanitizeLogMessage(error?.message ?? "unknown"));
    return NextResponse.json({ error: "Failed saving script approval." }, { status: 500 });
  }

  return NextResponse.json({
    video: updatedVideo,
    scenes,
    hookValidation: validation.hookValidation,
    scriptValidation: validation.scriptValidation,
  });
}
