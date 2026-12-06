import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { MediaProviderError } from "@/lib/media/types";
import { searchUnsplashImages } from "@/lib/media/unsplash";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { sanitizeLogMessage } from "@/lib/security/redaction";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`media-unsplash:${auth.user.id}`, 40, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Media search rate limit exceeded. Wait ${rate.resetAfterSeconds}s.` },
      { status: 429 }
    );
  }

  const { searchParams } = request.nextUrl;
  const q = searchParams.get("q")?.trim() ?? "";
  const pageRaw = Number(searchParams.get("page") ?? "1");
  const perPageRaw = Number(searchParams.get("perPage") ?? "12");
  const orientationParam = searchParams.get("orientation") ?? "portrait";

  if (!q) {
    return NextResponse.json(
      { error: "Search query parameter 'q' is required." },
      { status: 400 }
    );
  }

  const orientation =
    orientationParam === "portrait" ||
    orientationParam === "landscape" ||
    orientationParam === "squarish" ||
    orientationParam === "all"
      ? orientationParam
      : "portrait";

  try {
    const result = await searchUnsplashImages({
      query: q,
      page: Number.isFinite(pageRaw) ? pageRaw : 1,
      perPage: Number.isFinite(perPageRaw) ? perPageRaw : 12,
      orientation,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    if (err instanceof MediaProviderError) {
      return NextResponse.json(
        { error: err.message, code: err.code, provider: "unsplash" },
        { status: err.status }
      );
    }
    console.error(
      "[api/media/unsplash GET]",
      sanitizeLogMessage(err instanceof Error ? err.message : "unknown")
    );
    return NextResponse.json(
      { error: "Unable to query Unsplash API." },
      { status: 502 }
    );
  }
}
