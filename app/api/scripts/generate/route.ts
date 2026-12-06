import { NextResponse, type NextRequest } from "next/server";
import { resolveAiProviderKeys } from "@/lib/ai/byok-resolver";
import { ScriptGenerationRequestSchema } from "@/lib/ai/schemas";
import {
  AiProviderError,
  generateStructuredScript,
} from "@/lib/ai/script-generator";
import {
  inferVisualBriefWithAi,
  planDurationAwareClipTargets,
} from "@/lib/ai/visual-intelligence";
import { requireApiAuth } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import type { Json } from "@/types/database";

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`scripts-generate:${auth.user.id}`, 10, 5 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Script generation rate limit reached. Try again in ${rate.resetAfterSeconds}s.`,
        code: "RATE_LIMITED",
      },
      { status: 429 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = ScriptGenerationRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return NextResponse.json(
      { error: firstIssue?.message ?? "Invalid script generation request." },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const startedAtIso = new Date().toISOString();

  let videoId = input.videoId ?? null;
  if (videoId) {
    const { data: existingVideo, error: verifyErr } = await auth.supabase
      .from("videos")
      .select("id")
      .eq("id", videoId)
      .eq("user_id", auth.user.id)
      .maybeSingle();

    if (verifyErr || !existingVideo) {
      return NextResponse.json(
        { error: "Target video project was not found for your account." },
        { status: 404 }
      );
    }

    await auth.supabase
      .from("videos")
      .update({
        topic: input.topic,
        category: input.category,
        language: input.language,
        duration: input.durationSeconds,
        voice_preference: input.voicePreference,
        caption_preference: input.captionPreference,
        music_mood: input.musicMood,
        status: "processing",
      })
      .eq("id", videoId)
      .eq("user_id", auth.user.id);
  } else {
    const { data: createdVideo, error: createErr } = await auth.supabase
      .from("videos")
      .insert({
        user_id: auth.user.id,
        title: input.topic.slice(0, 80),
        topic: input.topic,
        category: input.category,
        language: input.language,
        duration: input.durationSeconds,
        voice_preference: input.voicePreference,
        caption_preference: input.captionPreference,
        music_mood: input.musicMood,
        status: "pending",
      })
      .select("id")
      .single();

    if (createErr || !createdVideo) {
      console.error(
        "[api/scripts/generate create video]",
        sanitizeLogMessage(createErr?.message ?? "unknown")
      );
      return NextResponse.json(
        { error: "Unable to create video project record." },
        { status: 500 }
      );
    }
    videoId = createdVideo.id;
  }

  const { data: jobRow, error: jobErr } = await auth.supabase
    .from("generation_jobs")
    .insert({
      user_id: auth.user.id,
      video_id: videoId,
      status: "processing",
      progress: 15,
      current_step: "generating_script",
      job_type: "script_generation",
      started_at: startedAtIso,
    })
    .select("id")
    .single();

  const jobId = jobRow?.id ?? null;
  if (jobErr) {
    console.error("[api/scripts/generate create job]", sanitizeLogMessage(jobErr.message));
  }

  try {
    const keys = await resolveAiProviderKeys(auth.user.id);
    const [generated, visualBrief] = await Promise.all([
      generateStructuredScript(input, keys),
      inferVisualBriefWithAi({
        topic: input.topic,
        customPrompt: input.customPrompt,
        categoryOverride: input.category,
        keys,
      }),
    ]);
    const completedAtIso = new Date().toISOString();
    const resolvedCategory =
      input.category && input.category !== "auto"
        ? input.category
        : visualBrief.detected_category;

    const { data: updatedVideo, error: updateVideoErr } = await auth.supabase
      .from("videos")
      .update({
        title: generated.script.video_title.slice(0, 200),
        topic: generated.script.topic,
        category: resolvedCategory,
        detected_category: visualBrief.detected_category_label,
        visual_brief: visualBrief as unknown as Json,
        language: generated.script.language,
        duration: generated.script.duration_seconds,
        hook: generated.script.hook,
        complete_script: generated.script.complete_script,
        estimated_word_count: generated.script.estimated_word_count,
        ending_cta: generated.script.ending_cta,
        suggested_titles: generated.script.suggested_titles,
        suggested_description: generated.script.suggested_description,
        suggested_hashtags: generated.script.suggested_hashtags,
        status: "draft",
      })
      .eq("id", videoId)
      .eq("user_id", auth.user.id)
      .select("*")
      .single();

    if (updateVideoErr) {
      throw new Error(updateVideoErr.message);
    }

    // Replace previous draft scenes for this video cleanly
    await auth.supabase.from("video_scenes").delete().eq("video_id", videoId);

    const scenesToInsert = generated.script.scenes.map((scene) => ({
      video_id: videoId!,
      scene_number: scene.scene_number,
      narration: scene.narration_text,
      visual_description: scene.visual_description,
      visual_search_terms: scene.primary_search_keywords,
      alternative_search_terms: scene.alternative_search_keywords,
      preferred_media_type: scene.preferred_media_type,
      caption_highlight_words: scene.caption_highlight_words,
      transition_suggestion: scene.transition_suggestion,
      shot_type: scene.shot_type ?? null,
      search_queries: [
        ...scene.primary_search_keywords,
        ...scene.alternative_search_keywords,
      ] as unknown as Json,
      duration: Number(scene.estimated_duration.toFixed(2)),
    }));

    const { data: insertedScenes, error: scenesErr } = await auth.supabase
      .from("video_scenes")
      .insert(scenesToInsert)
      .select("*")
      .order("scene_number", { ascending: true });

    if (scenesErr) {
      throw new Error(scenesErr.message);
    }

    if (jobId) {
      const attemptSummary = generated.attempts
        .map(
          (a) =>
            `${a.provider}[try=${a.retryAttempt},ok=${a.outcome === "succeeded"},http=${a.httpStatus ?? "-"},code=${a.errorCode ?? "OK"},req=${a.requestId ?? "-"},ms=${a.durationMs}]`
        )
        .join(" -> ");

      await auth.supabase
        .from("generation_jobs")
        .update({
          status: "completed",
          progress: 100,
          current_step: generated.fallbackUsed
            ? "script_and_scenes_ready_groq_fallback"
            : "script_and_scenes_ready",
          provider: generated.provider,
          model: generated.model,
          error_message: null,
          completed_at: completedAtIso,
        })
        .eq("id", jobId)
        .eq("user_id", auth.user.id);

      await auth.supabase.from("generation_logs").insert({
        user_id: auth.user.id,
        job_id: jobId,
        log_level: generated.fallbackUsed ? "warn" : "info",
        message: sanitizeLogMessage(
          `Script generated via provider=${generated.provider} model=${generated.model} key_source=${generated.keySource} fallback_used=${generated.fallbackUsed}${
            generated.fallbackErrorCode ? ` fallback_code=${generated.fallbackErrorCode}` : ""
          } scenes=${insertedScenes?.length ?? 0} trace=${attemptSummary}`
        ),
      });
    }

    return NextResponse.json(
      {
        video: updatedVideo,
        scenes: insertedScenes ?? [],
        script: generated.script,
        visualBrief,
        clipTargetPlan: planDurationAwareClipTargets(input.durationSeconds),
        job: {
          id: jobId,
          status: "completed",
          provider: generated.provider,
          model: generated.model,
          fallbackUsed: generated.fallbackUsed,
          fallbackReason: generated.fallbackReason,
          fallbackErrorCode: generated.fallbackErrorCode,
        },
      },
      { status: 200 }
    );
  } catch (err) {
    const safeMsg = sanitizeLogMessage(
      err instanceof Error ? err.message : "Script generation failed."
    );
    const status = err instanceof AiProviderError ? err.status : 500;
    const errorCode =
      err instanceof AiProviderError ? err.code : "INVALID_SCRIPT_OUTPUT";
    const attempts = err instanceof AiProviderError ? err.attempts ?? [] : [];

    await auth.supabase
      .from("videos")
      .update({ status: "failed" })
      .eq("id", videoId)
      .eq("user_id", auth.user.id);

    if (jobId) {
      const attemptTrace = attempts
        .map(
          (a) =>
            `${a.provider}[try=${a.retryAttempt},http=${a.httpStatus ?? "-"},code=${a.errorCode ?? "-"},req=${a.requestId ?? "-"},ms=${a.durationMs}]`
        )
        .join(" -> ");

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

      await auth.supabase.from("generation_logs").insert({
        user_id: auth.user.id,
        job_id: jobId,
        log_level: "error",
        message: sanitizeLogMessage(
          `[${errorCode}] ${safeMsg}${attemptTrace ? ` | attempts=${attemptTrace}` : ""}`
        ),
      });
    }

    return NextResponse.json(
      {
        error: safeMsg,
        code: errorCode,
        videoId,
        jobId,
        jobStatus: "failed",
        attempts: attempts.map((a) => ({
          provider: a.provider,
          model: a.model,
          outcome: a.outcome,
          httpStatus: a.httpStatus ?? null,
          errorCode: a.errorCode ?? null,
          retryAttempt: a.retryAttempt,
          durationMs: a.durationMs,
        })),
      },
      { status }
    );
  }
}
