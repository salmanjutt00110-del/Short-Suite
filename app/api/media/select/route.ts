import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth/session";
import { persistSelectedSceneAsset } from "@/lib/media/persist";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { sanitizeLogMessage } from "@/lib/security/redaction";

const SelectMediaSchema = z.object({
  videoId: z.string().uuid(),
  sceneNumber: z.number().int().min(1).max(30),
  asset: z.object({
    provider: z.enum(["unsplash", "pixabay"]),
    providerAssetId: z.string().trim().min(1).max(120),
    mediaType: z.enum(["image", "video"]),
    sourceUrl: z.string().url(),
    previewUrl: z.string().url(),
    pageUrl: z.string().url(),
    width: z.number().int().positive().max(20000),
    height: z.number().int().positive().max(20000),
    durationSeconds: z.number().nonnegative().nullable().optional(),
    attributionText: z.string().trim().min(1).max(240),
    authorName: z.string().trim().max(120).optional(),
    authorUrl: z.string().url().optional(),
    licenseSummary: z.string().trim().max(240).optional(),
    cropStrategy: z.string().trim().max(80).optional(),
    motionEffectSuggestion: z.string().trim().max(80).optional(),
    relevanceScore: z.number().min(0).max(100).optional(),
    selectionReason: z.string().trim().max(320).optional(),
  }),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`media-select:${auth.user.id}`, 60, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Selection rate limit reached. Wait ${rate.resetAfterSeconds}s.` },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = SelectMediaSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid media selection payload." },
      { status: 400 }
    );
  }

  const { videoId, sceneNumber, asset } = parsed.data;

  // Verify video ownership strictly from server-verified user session
  const { data: video, error: videoErr } = await auth.supabase
    .from("videos")
    .select("id")
    .eq("id", videoId)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (videoErr || !video) {
    return NextResponse.json(
      { error: "Video project not found for your account." },
      { status: 404 }
    );
  }

  const { data: scene, error: sceneErr } = await auth.supabase
    .from("video_scenes")
    .select("id")
    .eq("video_id", videoId)
    .eq("scene_number", sceneNumber)
    .maybeSingle();

  if (sceneErr || !scene) {
    return NextResponse.json(
      { error: `Scene #${sceneNumber} does not exist for this video.` },
      { status: 404 }
    );
  }

  try {
    const saved = await persistSelectedSceneAsset({
      supabase: auth.supabase,
      userId: auth.user.id,
      videoId,
      sceneId: scene.id,
      sceneNumber,
      asset,
    });
    return NextResponse.json(saved, { status: 200 });
  } catch (err) {
    const e = err as Error & { status?: number; code?: string };
    console.error("[api/media/select persist]", sanitizeLogMessage(e.message));
    return NextResponse.json(
      { error: e.message || "Unable to persist selected media asset.", ...(e.code ? { code: e.code } : {}) },
      { status: e.status ?? 500 }
    );
  }
}
