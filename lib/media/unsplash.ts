import { sanitizeLogMessage } from "@/lib/security/redaction";
import { getUnsplashAccessKey } from "@/lib/supabase/env";
import {
  classifyAspectRatio,
  MediaProviderError,
  type MediaSearchResponse,
  type StockMediaItem,
} from "@/lib/media/types";

interface UnsplashPhotoResult {
  id: string;
  width: number;
  height: number;
  alt_description: string | null;
  description: string | null;
  urls: {
    raw?: string;
    full?: string;
    regular?: string;
    small?: string;
    thumb?: string;
  };
  links: {
    html?: string;
    download_location?: string;
  };
  user: {
    name?: string;
    username?: string;
    links?: {
      html?: string;
    };
  };
}

interface UnsplashSearchPayload {
  total?: number;
  total_pages?: number;
  results?: UnsplashPhotoResult[];
}

export async function searchUnsplashImages(params: {
  query: string;
  page?: number;
  perPage?: number;
  orientation?: "portrait" | "landscape" | "squarish" | "all";
  overrideAccessKey?: string | null;
}): Promise<MediaSearchResponse> {
  const accessKey = params.overrideAccessKey ?? getUnsplashAccessKey();
  if (!accessKey) {
    throw new MediaProviderError(
      "unsplash",
      "MISSING_KEY",
      "UNSPLASH_ACCESS_KEY is not configured.",
      503
    );
  }

  const trimmedQuery = params.query.trim();
  const page = Math.max(1, Math.min(50, params.page ?? 1));
  const perPage = Math.max(1, Math.min(30, params.perPage ?? 12));

  if (!trimmedQuery) {
    return {
      provider: "unsplash",
      mediaType: "image",
      query: "",
      page,
      perPage,
      totalResults: 0,
      totalPages: 0,
      items: [],
    };
  }

  const searchUrl = new URL("https://api.unsplash.com/search/photos");
  searchUrl.searchParams.set("query", trimmedQuery);
  searchUrl.searchParams.set("page", String(page));
  searchUrl.searchParams.set("per_page", String(perPage));
  searchUrl.searchParams.set("content_filter", "high");
  if (params.orientation && params.orientation !== "all") {
    searchUrl.searchParams.set("orientation", params.orientation);
  }

  let response: Response;
  try {
    response = await fetch(searchUrl.toString(), {
      headers: {
        Authorization: `Client-ID ${accessKey}`,
        "Accept-Version": "v1",
      },
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
    });
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    throw new MediaProviderError(
      "unsplash",
      isTimeout ? "TIMEOUT" : "UPSTREAM_ERROR",
      isTimeout ? "Unsplash request timed out." : "Unsplash network request failed.",
      isTimeout ? 504 : 502
    );
  }

  if (!response.ok) {
    const bodyText = sanitizeLogMessage((await response.text()).slice(0, 200));
    if (response.status === 401 || response.status === 403) {
      throw new MediaProviderError(
        "unsplash",
        "UNAUTHORIZED",
        `Unsplash rejected credentials (${response.status}): verify UNSPLASH_ACCESS_KEY.`,
        401
      );
    }
    if (response.status === 429) {
      throw new MediaProviderError(
        "unsplash",
        "RATE_LIMIT",
        "Unsplash hourly API rate limit reached.",
        429
      );
    }
    throw new MediaProviderError(
      "unsplash",
      "UPSTREAM_ERROR",
      `Unsplash error (${response.status}): ${bodyText}`,
      502
    );
  }

  const json = (await response.json()) as UnsplashSearchPayload;
  const results = Array.isArray(json.results) ? json.results : [];

  const items: StockMediaItem[] = results
    .filter((photo) => Boolean(photo.urls?.regular || photo.urls?.small))
    .map((photo, index) => {
      const width = Number(photo.width) || 1080;
      const height = Number(photo.height) || 1920;
      const { aspectRatio, isVertical } = classifyAspectRatio(width, height);
      const authorName = photo.user?.name?.trim() || "Unsplash Photographer";
      const authorUrl =
        photo.user?.links?.html || "https://unsplash.com/?utm_source=shortsuite&utm_medium=referral";
      const pageUrl =
        photo.links?.html || "https://unsplash.com/?utm_source=shortsuite&utm_medium=referral";
      const resolutionBonus = Math.min(width, height) >= 1000 ? 15 : 5;
      const verticalBonus = isVertical ? 30 : 0;

      return {
        provider: "unsplash",
        providerAssetId: String(photo.id),
        mediaType: "image",
        title:
          photo.alt_description?.trim() ||
          photo.description?.trim() ||
          `${trimmedQuery} visual`,
        previewUrl: photo.urls.small || photo.urls.regular || "",
        sourceUrl: photo.urls.regular || photo.urls.full || photo.urls.small || "",
        pageUrl,
        width,
        height,
        durationSeconds: null,
        aspectRatio,
        isVertical,
        attributionText: `Photo by ${authorName} on Unsplash`,
        authorName,
        authorUrl,
        licenseSummary: "Unsplash License (Hotlinked URL + Attribution Required)",
        cropStrategy: isVertical ? "native-vertical" : "smart-9x16-center-crop",
        motionEffectSuggestion:
          index % 3 === 0
            ? "slow-zoom-in"
            : index % 3 === 1
              ? "subtle-pan-left"
              : "parallax-push",
        relevanceScore: Math.max(10, 95 - index * 4 + verticalBonus + resolutionBonus),
      };
    });

  return {
    provider: "unsplash",
    mediaType: "image",
    query: trimmedQuery,
    page,
    perPage,
    totalResults: Number(json.total) || items.length,
    totalPages: Number(json.total_pages) || (items.length > 0 ? 1 : 0),
    items,
  };
}
