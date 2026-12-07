import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { resolveAiProviderKeys } from "@/lib/ai/byok-resolver";
import { validateHookAndScript } from "@/lib/ai/hook-validator";
import { SUPPORTED_SCRIPT_LANGUAGES } from "@/lib/ai/schemas";
import { AiProviderError, generateStructuredScript } from "@/lib/ai/script-generator";
import { inferVisualBriefWithAi } from "@/lib/ai/visual-intelligence";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { detectSpokenLanguageFromText, parseWizardOptions } from "@/lib/create-short/schemas";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import type { Json, VideoRow } from "@/types/database";

export const maxDuration = 120;

const GenerateShortScriptBodySchema = z
  .object({
    topic: z.string().trim().min(6).max(500).optional(),
    customPrompt: z.string().trim().max(600).optional(),
    durationSeconds: z.union([z.literal(30), z.literal(40), z.literal(50), z.literal(60)]).optional(),
    spokenLanguage: z.string().trim().max(40).optional(),
  })
  .optional();

function toSupportedScriptLanguage(lang: string): (typeof SUPPORTED_SCRIPT_LANGUAGES)[number] {
  const match = SUPPORTED_SCRIPT_LANGUAGES.find(
    (entry) => entry.toLowerCase() === lang.toLowerCase()
  );
  return match ?? "English";
}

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

  const rate = checkRateLimit(`create-short-script:${auth.user.id}`, 15, 5 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Rate limit reached. Try again in ${rate.resetAfterSeconds}s.` },
      { status: 429 }
    );
  }

  let parsedBody: z.infer<typeof GenerateShortScriptBodySchema>;
  try {
    const raw = await request.text();
    parsedBody = raw ? GenerateShortScriptBodySchema.parse(JSON.parse(raw)) : undefined;
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const { data: videoData } = await auth.supabase
    .from("videos")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (!videoData) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const video = videoData as VideoRow;
  const wiz = parseWizardOptions(video.wizard_options);
  const topic = parsedBody?.topic ?? video.topic;
  const customPrompt = parsedBody?.customPrompt ?? wiz.customPrompt;
  const durationSeconds = (parsedBody?.durationSeconds ?? video.duration ?? 40) as 30 | 40 | 50 | 60;
  const spokenLangRaw = detectSpokenLanguageFromText(
    topic,
    parsedBody?.spokenLanguage ?? wiz.spokenLanguage
  );
  const scriptLanguage = toSupportedScriptLanguage(spokenLangRaw);

  const startedAtIso = new Date().toISOString();
  const { data: jobRow } = await auth.supabase
    .from("generation_jobs")
    .insert({
      user_id: auth.user.id,
      video_id: id,
      status: "processing",
      progress: 20,
      current_step: "generating_script_and_detecting_niche",
      job_type: "script_generation",
      started_at: startedAtIso,
    })
    .select("id")
    .single();

  try {
    const keys = await resolveAiProviderKeys(auth.user.id);
    const [generated, visualBrief] = await Promise.all([
      generateStructuredScript(
        {
          topic,
          customPrompt,
          category: "auto",
          durationSeconds,
          language: scriptLanguage,
          voicePreference: video.voice_preference || "am_michael",
          captionPreference: video.caption_preference || "kinetic-pro",
          musicMood: video.music_mood || "Epic",
          videoId: id,
        },
        keys
      ),
      inferVisualBriefWithAi({
        topic,
        customPrompt,
        categoryOverride: "auto",
        keys,
      }),
    ]);

    const validation = validateHookAndScript({
      topic,
      script: generated.script,
      targetDurationSeconds: durationSeconds,
    });

    const completedAtIso = new Date().toISOString();
    const autoApprove = wiz.autoApproveScript !== false;

    const { data: updatedVideo, error: updErr } = await auth.supabase
      .from("videos")
      .update({
        title: generated.script.video_title.slice(0, 200),
        topic,
        category: visualBrief.detected_category,
        detected_category: visualBrief.detected_category_label,
        visual_brief: visualBrief as unknown as Json,
        language: scriptLanguage,
        duration: durationSeconds,
        hook: generated.script.hook,
        complete_script: generated.script.complete_script,
        estimated_word_count: generated.script.estimated_word_count,
        ending_cta: generated.script.ending_cta,
        suggested_titles: generated.script.suggested_titles,
        suggested_description: generated.script.suggested_description,
        suggested_hashtags: generated.script.suggested_hashtags,
        hook_validation: validation.hookValidation as unknown as Json,
        script_validation: validation.scriptValidation as unknown as Json,
        workflow_step: 4,
        production_stage: "script_ready",
        approved_at: autoApprove ? completedAtIso : null,
        status: "draft",
      })
      .eq("id", id)
      .eq("user_id", auth.user.id)
      .select("*")
      .single();

    if (updErr || !updatedVideo) {
      throw new Error(updErr?.message || "Failed persisting generated script.");
    }

    await auth.supabase.from("video_scenes").delete().eq("video_id", id);

    const scenesToInsert = generated.script.scenes.map((scene) => ({
      video_id: id,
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

    if (jobRow?.id) {
      await auth.supabase
        .from("generation_jobs")
        .update({
          status: "completed",
          progress: 100,
          current_step: generated.fallbackUsed
            ? "script_ready_groq_fallback"
            : "script_and_hook_validated",
          provider: generated.provider,
          model: generated.model,
          completed_at: completedAtIso,
        })
        .eq("id", jobRow.id)
        .eq("user_id", auth.user.id);
    }

    return NextResponse.json({
      video: updatedVideo,
      scenes: insertedScenes ?? [],
      script: generated.script,
      visualBrief,
      hookValidation: validation.hookValidation,
      scriptValidation: validation.scriptValidation,
      providerMeta: {
        provider: generated.provider,
        model: generated.model,
        fallbackUsed: generated.fallbackUsed,
      },
    });
  } catch (err) {
    const safeMsg = sanitizeLogMessage(
      err instanceof Error ? err.message : "AI script generation failed."
    );
    if (jobRow?.id) {
      await auth.supabase
        .from("generation_jobs")
        .update({
          status: "failed",
          error_message: safeMsg,
          completed_at: new Date().toISOString(),
        })
        .eq("id", jobRow.id)
        .eq("user_id", auth.user.id);
    }
    const status = err instanceof AiProviderError ? 502 : 500;
    return NextResponse.json({ error: safeMsg }, { status });
  }
}
