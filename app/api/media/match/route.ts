import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth/session";
import { matchMediaForScenes } from "@/lib/media/matcher";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import type { Json } from "@/types/database";
import type { SceneVisualIntent, VisualBrief } from "@/types/shortsuite";

const MatchRequestSchema = z.object({
  videoId: z.string().uuid(),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`media-match:${auth.user.id}`, 12, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Media matching rate limit reached. Wait ${rate.resetAfterSeconds}s.` },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = MatchRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Valid videoId is required." }, { status: 400 });
  }

  const { videoId } = parsed.data;
  const { data: video, error: videoErr } = await auth.supabase
    .from("videos")
    .select("id, duration, visual_brief")
    .eq("id", videoId)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (videoErr || !video) {
    return NextResponse.json(
      { error: "Video project not found for your account." },
      { status: 404 }
    );
  }

  const { data: scenes, error: scenesErr } = await auth.supabase
    .from("video_scenes")
    .select(
      "id, scene_number, visual_description, visual_search_terms, alternative_search_terms, preferred_media_type, duration, shot_type, visual_intent"
    )
    .eq("video_id", videoId)
    .order("scene_number", { ascending: true });

  if (scenesErr || !scenes || scenes.length === 0) {
    return NextResponse.json(
      { error: "Generate scenes for this video before running media matching." },
      { status: 400 }
    );
  }

  try {
    const visualBrief =
      video.visual_brief && typeof video.visual_brief === "object" && !Array.isArray(video.visual_brief)
        ? (video.visual_brief as unknown as Partial<VisualBrief>)
        : null;

    const { matches, summary } = await matchMediaForScenes(
      scenes.map((row) => ({
        scene_number: row.scene_number,
        visual_description: row.visual_description,
        estimated_duration: Number(row.duration),
        shot_type: row.shot_type,
        visual_intent:
          row.visual_intent && typeof row.visual_intent === "object" && !Array.isArray(row.visual_intent)
            ? (row.visual_intent as unknown as Partial<SceneVisualIntent>)
            : null,
        primary_search_keywords:
          row.visual_search_terms.length > 0 ? row.visual_search_terms : ["cinema"],
        alternative_search_keywords: row.alternative_search_terms,
        preferred_media_type: row.preferred_media_type,
      })),
      {
        targetDurationSeconds: video.duration ?? undefined,
        visualBrief,
      }
    );

    // Persist multi-pass search queries, candidate rankings & match reasons per scene cleanly
    await Promise.all(
      matches.map((m) =>
        auth.supabase
          .from("video_scenes")
          .update({
            search_queries: m.searchTermsTried as unknown as Json,
            candidate_media: m.candidates.slice(0, 6) as unknown as Json,
            selection_reason: m.recommended?.selectionReason ?? m.rejectionNotes[0] ?? null,
            quality_score:
              m.recommended?.qualityBreakdown?.totalScore ?? m.recommended?.relevanceScore ?? null,
          })
          .eq("video_id", videoId)
          .eq("scene_number", m.sceneNumber)
      )
    );

    return NextResponse.json({ videoId, matches, summary }, { status: 200 });
  } catch (err) {
    console.error(
      "[api/media/match POST]",
      sanitizeLogMessage(err instanceof Error ? err.message : "unknown")
    );
    return NextResponse.json(
      { error: "Unable to complete scene media matching." },
      { status: 500 }
    );
  }
}
