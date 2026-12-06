import { NextResponse, type NextRequest } from "next/server";
import { AudioRecommendSchema } from "@/lib/audio/schemas";
import { recommendMusicForVideo } from "@/lib/audio/music-engine";
import { loadOwnedPhase06VideoContext } from "@/lib/audio/video-context";
import { requireApiAuth } from "@/lib/auth/session";
import type { MusicMood } from "@/types/shortsuite";

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = AudioRecommendSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid recommendation payload." },
      { status: 400 }
    );
  }

  try {
    const ctx = await loadOwnedPhase06VideoContext({
      supabase: auth.supabase,
      userId: auth.user.id,
      videoId: parsed.data.videoId,
    });

    const recommendation = await recommendMusicForVideo({
      supabase: auth.supabase,
      category: ctx.video.category,
      topic: ctx.video.topic,
      scriptText: ctx.video.complete_script || "",
      preferredMood: parsed.data.preferredMood as MusicMood | undefined,
    });

    return NextResponse.json({ recommendation }, { status: 200 });
  } catch (err) {
    const status = (err as Error & { status?: number }).status ?? 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to recommend music." },
      { status }
    );
  }
}
