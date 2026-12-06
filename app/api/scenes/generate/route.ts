import { NextResponse, type NextRequest } from "next/server";
import { resolveAiProviderKeys } from "@/lib/ai/byok-resolver";
import { SceneGenerationRequestSchema } from "@/lib/ai/schemas";
import {
  AiProviderError,
  generateScenesFromScript,
} from "@/lib/ai/script-generator";
import { requireApiAuth } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { sanitizeLogMessage } from "@/lib/security/redaction";

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`scenes-generate:${auth.user.id}`, 12, 5 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Scene breakdown rate limit reached. Try again in ${rate.resetAfterSeconds}s.`,
      },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = SceneGenerationRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid scene generation payload." },
      { status: 400 }
    );
  }

  const input = parsed.data;

  const { data: video, error: videoErr } = await auth.supabase
    .from("videos")
    .select("id")
    .eq("id", input.videoId)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (videoErr || !video) {
    return NextResponse.json(
      { error: "Target video project not found for your account." },
      { status: 404 }
    );
  }

  const { data: jobRow } = await auth.supabase
    .from("generation_jobs")
    .insert({
      user_id: auth.user.id,
      video_id: input.videoId,
      status: "processing",
      progress: 25,
      current_step: "generating_scene_breakdown",
      job_type: "scene_breakdown",
      started_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  const jobId = jobRow?.id ?? null;

  try {
    const keys = await resolveAiProviderKeys(auth.user.id);
    const result = await generateScenesFromScript(
      {
        completeScript: input.completeScript,
        category: input.category,
        language: input.language,
        durationSeconds: input.durationSeconds,
        topic: input.topic,
      },
      keys
    );

    await auth.supabase
      .from("video_scenes")
      .delete()
      .eq("video_id", input.videoId);

    const rowsToInsert = result.scenes.map((scene) => ({
      video_id: input.videoId,
      scene_number: scene.scene_number,
      narration: scene.narration_text,
      visual_description: scene.visual_description,
      visual_search_terms: scene.primary_search_keywords,
      alternative_search_terms: scene.alternative_search_keywords,
      preferred_media_type: scene.preferred_media_type,
      caption_highlight_words: scene.caption_highlight_words,
      transition_suggestion: scene.transition_suggestion,
      shot_type: scene.shot_type ?? null,
      duration: Number(scene.estimated_duration.toFixed(2)),
    }));

    const { data: insertedScenes, error: insertErr } = await auth.supabase
      .from("video_scenes")
      .insert(rowsToInsert)
      .select("*")
      .order("scene_number", { ascending: true });

    if (insertErr) {
      throw new Error(insertErr.message);
    }

    if (jobId) {
      await auth.supabase
        .from("generation_jobs")
        .update({
          status: "completed",
          progress: 100,
          current_step: "scenes_updated",
          provider: result.provider,
          model: result.model,
          completed_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .eq("user_id", auth.user.id);
    }

    return NextResponse.json(
      {
        scenes: insertedScenes ?? [],
        provider: result.provider,
        model: result.model,
        fallbackUsed: result.fallbackUsed,
      },
      { status: 200 }
    );
  } catch (err) {
    const safeMsg = sanitizeLogMessage(
      err instanceof Error ? err.message : "Scene generation failed."
    );
    const errorCode =
      err instanceof AiProviderError ? err.code : "INVALID_SCRIPT_OUTPUT";
    if (jobId) {
      await auth.supabase
        .from("generation_jobs")
        .update({
          status: "failed",
          progress: 0,
          current_step: `failed:${errorCode}`,
          error_message: `[${errorCode}] ${safeMsg}`.slice(0, 500),
          completed_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .eq("user_id", auth.user.id);
    }
    return NextResponse.json(
      { error: safeMsg, code: errorCode },
      { status: err instanceof AiProviderError ? err.status : 500 }
    );
  }
}
