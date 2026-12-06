import { NextResponse, type NextRequest } from "next/server";
import { CaptionRecommendSchema } from "@/lib/audio/schemas";
import { loadOwnedPhase06VideoContext } from "@/lib/audio/video-context";
import { requireApiAuth } from "@/lib/auth/session";
import { recommendCaptionStyleForVideo } from "@/lib/captions/recommender";

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = CaptionRecommendSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid caption recommendation request." },
      { status: 400 }
    );
  }

  try {
    const ctx = await loadOwnedPhase06VideoContext({
      supabase: auth.supabase,
      userId: auth.user.id,
      videoId: parsed.data.videoId,
    });

    const recommendation = recommendCaptionStyleForVideo({
      category: ctx.video.category,
      topic: ctx.video.topic,
      language: ctx.video.language,
      scenes: ctx.scenes,
    });

    return NextResponse.json({ recommendation }, { status: 200 });
  } catch (err) {
    const status = (err as Error & { status?: number }).status ?? 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unable to recommend caption style." },
      { status }
    );
  }
}
