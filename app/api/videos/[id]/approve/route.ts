import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { sanitizeLogMessage } from "@/lib/security/redaction";

const ApproveScriptSchema = z.object({
  title: z.string().trim().min(1).max(200),
  hook: z.string().trim().min(5).max(300),
  completeScript: z.string().trim().min(30).max(3000),
  endingCta: z.string().trim().max(250).optional(),
  suggestedTitles: z.array(z.string().trim().min(1).max(160)).max(8).optional(),
  suggestedDescription: z.string().trim().max(600).optional(),
  suggestedHashtags: z.array(z.string().trim().min(2).max(50)).max(20).optional(),
  markApproved: z.boolean().default(true),
  scenes: z
    .array(
      z.object({
        sceneNumber: z.number().int().min(1).max(30),
        narration: z.string().trim().min(1).max(800),
        visualDescription: z.string().trim().max(500),
        visualSearchTerms: z.array(z.string().trim().min(1).max(60)).min(1).max(6),
        duration: z.number().positive().max(60),
      })
    )
    .optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid video id." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = ApproveScriptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid approval payload." },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const wordCount = input.completeScript.trim().split(/\s+/).filter(Boolean).length;

  const { data: video, error: updateErr } = await auth.supabase
    .from("videos")
    .update({
      title: input.title,
      hook: input.hook,
      complete_script: input.completeScript,
      estimated_word_count: wordCount,
      ending_cta: input.endingCta ?? null,
      suggested_titles: input.suggestedTitles ?? [],
      suggested_description: input.suggestedDescription ?? null,
      suggested_hashtags: input.suggestedHashtags ?? [],
      approved_at: input.markApproved ? new Date().toISOString() : null,
      status: input.markApproved ? "pending" : "draft",
    })
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("*")
    .maybeSingle();

  if (updateErr) {
    console.error("[api/videos/[id]/approve]", sanitizeLogMessage(updateErr.message));
    return NextResponse.json({ error: "Unable to save script updates." }, { status: 500 });
  }

  if (!video) {
    return NextResponse.json({ error: "Video project not found." }, { status: 404 });
  }

  if (input.scenes && input.scenes.length > 0) {
    for (const s of input.scenes) {
      await auth.supabase
        .from("video_scenes")
        .update({
          narration: s.narration,
          visual_description: s.visualDescription,
          visual_search_terms: s.visualSearchTerms,
          duration: s.duration,
        })
        .eq("video_id", id)
        .eq("scene_number", s.sceneNumber);
    }
  }

  return NextResponse.json({ video }, { status: 200 });
}
