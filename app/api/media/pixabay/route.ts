import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { searchPixabayImages, searchPixabayVideos } from "@/lib/media/pixabay";
import { MediaProviderError } from "@/lib/media/types";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { sanitizeLogMessage } from "@/lib/security/redaction";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`media-pixabay:${auth.user.id}`, 40, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Media search rate limit exceeded. Wait ${rate.resetAfterSeconds}s.` },
      { status: 429 }
    );
  }

  const { searchParams } = request.nextUrl;
  const q = searchParams.get("q")?.trim() ?? "";
  const mediaType = searchParams.get("type") === "image" ? "image" : "video";
  const pageRaw = Number(searchParams.get("page") ?? "1");
  const perPageRaw = Number(searchParams.get("perPage") ?? "12");
  const orientationParam = searchParams.get("orientation") ?? "all";

  if (!q) {
    return NextResponse.json(
      { error: "Search query parameter 'q' is required." },
      { status: 400 }
    );
  }

  const orientation =
    orientationParam === "vertical" || orientationParam === "horizontal"
      ? orientationParam
      : "all";

  try {
    const result =
      mediaType === "image"
        ? await searchPixabayImages({
            query: q,
            page: Number.isFinite(pageRaw) ? pageRaw : 1,
            perPage: Number.isFinite(perPageRaw) ? perPageRaw : 12,
            orientation,
          })
        : await searchPixabayVideos({
            query: q,
            page: Number.isFinite(pageRaw) ? pageRaw : 1,
            perPage: Number.isFinite(perPageRaw) ? perPageRaw : 12,
            orientation,
          });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    if (err instanceof MediaProviderError) {
      return NextResponse.json(
        { error: err.message, code: err.code, provider: "pixabay" },
        { status: err.status }
      );
    }
    console.error(
      "[api/media/pixabay GET]",
      sanitizeLogMessage(err instanceof Error ? err.message : "unknown")
    );
    return NextResponse.json(
      { error: "Unable to query Pixabay API." },
      { status: 502 }
    );
  }
}
