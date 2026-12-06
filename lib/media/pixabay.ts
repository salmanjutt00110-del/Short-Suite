import { sanitizeLogMessage } from "@/lib/security/redaction";
import { getPixabayApiKey } from "@/lib/supabase/env";
import {
  classifyAspectRatio,
  computeCropFeasibilityScore,
  MediaProviderError,
  type MediaSearchResponse,
  type StockMediaItem,
} from "@/lib/media/types";

interface PixabayVideoVariant {
  url: string;
  width: number;
  height: number;
  size: number;
  thumbnail?: string;
}

interface PixabayVideoHit {
  id: number;
  pageURL: string;
  tags: string;
  duration: number;
  user: string;
  user_id: number;
  videos: {
    large?: PixabayVideoVariant;
    medium?: PixabayVideoVariant;
    small?: PixabayVideoVariant;
    tiny?: PixabayVideoVariant;
  };
}

interface PixabayImageHit {
  id: number;
  pageURL: string;
  tags: string;
  previewURL: string;
  webformatURL: string;
  largeImageURL: string;
  imageWidth: number;
  imageHeight: number;
  user: string;
  user_id: number;
}

function selectBestVideoStream(
  videos: PixabayVideoHit["videos"],
  minDimension = 640
): { stream: PixabayVideoVariant; resolutionTier: "1080p+" | "720p" | "sd" } | null {
  const candidates = [videos.medium, videos.small, videos.large, videos.tiny].filter(
    (v): v is PixabayVideoVariant => Boolean(v && v.url)
  );
  if (candidates.length === 0) return null;

  const MAX_FAST_STREAM_BYTES = 16 * 1024 * 1024; // Prefer snappy 720p/1080p HD clips under 16MB

  // Prefer crisp 1080p streams under 28MB first
  const compact1080 = candidates.find(
    (c) =>
      Math.max(c.width, c.height) >= 1080 &&
      Math.max(c.width, c.height) <= 2200 &&
      (!c.size || c.size <= MAX_FAST_STREAM_BYTES)
  );
  if (compact1080) return { stream: compact1080, resolutionTier: "1080p+" };

  // Prefer reliable fast 720p HD streams next (~2-8MB; scales cleanly to 1080x1920)
  const hd720 = candidates.find(
    (c) => Math.max(c.width, c.height) >= 1200 && (!c.size || c.size <= MAX_FAST_STREAM_BYTES)
  );
  if (hd720) return { stream: hd720, resolutionTier: "720p" };

  const any720 = candidates.find((c) => Math.max(c.width, c.height) >= 960);
  if (any720) return { stream: any720, resolutionTier: "720p" };

  const acceptable = candidates.find((c) => Math.max(c.width, c.height) >= minDimension);
  if (acceptable) return { stream: acceptable, resolutionTier: "sd" };

  return null;
}

export async function searchPixabayVideos(params: {
  query: string;
  page?: number;
  perPage?: number;
  orientation?: "vertical" | "horizontal" | "all";
  videoType?: "all" | "film" | "animation";
  editorsChoice?: boolean;
  order?: "popular" | "latest";
  minWidth?: number;
  minHeight?: number;
  overrideApiKey?: string | null;
}): Promise<MediaSearchResponse> {
  const apiKey = params.overrideApiKey ?? getPixabayApiKey();
  if (!apiKey) {
    throw new MediaProviderError(
      "pixabay",
      "MISSING_KEY",
      "PIXABAY_API_KEY is not configured.",
      503
    );
  }

  const trimmedQuery = params.query.trim();
  const page = Math.max(1, Math.min(50, params.page ?? 1));
  const perPage = Math.max(3, Math.min(30, params.perPage ?? 12));

  if (!trimmedQuery) {
    return {
      provider: "pixabay",
      mediaType: "video",
      query: "",
      page,
      perPage,
      totalResults: 0,
      totalPages: 0,
      items: [],
    };
  }

  // Official Pixabay Video API endpoint using ONLY documented parameters:
  // key, q, video_type, min_width, min_height, editors_choice, safesearch, order, page, per_page
  const url = new URL("https://pixabay.com/api/videos/");
  url.searchParams.set("key", apiKey);
  url.searchParams.set("q", trimmedQuery);
  url.searchParams.set("video_type", params.videoType ?? "film");
  url.searchParams.set("page", String(page));
  url.searchParams.set("per_page", String(perPage));
  url.searchParams.set("safesearch", "true");
  url.searchParams.set("order", params.order ?? "popular");
  url.searchParams.set("min_width", String(params.minWidth ?? 640));
  if (params.minHeight && params.minHeight > 0) {
    url.searchParams.set("min_height", String(params.minHeight));
  }
  if (params.editorsChoice) {
    url.searchParams.set("editors_choice", "true");
  }

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
    });
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    throw new MediaProviderError(
      "pixabay",
      isTimeout ? "TIMEOUT" : "UPSTREAM_ERROR",
      isTimeout ? "Pixabay video request timed out." : "Pixabay video request failed.",
      isTimeout ? 504 : 502
    );
  }

  const bodyText = await response.text();
  if (!response.ok) {
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new MediaProviderError(
        "pixabay",
        "UNAUTHORIZED",
        `Pixabay rejected request (${response.status}): verify PIXABAY_API_KEY.`,
        401
      );
    }
    if (response.status === 429) {
      throw new MediaProviderError(
        "pixabay",
        "RATE_LIMIT",
        "Pixabay API rate limit exceeded.",
        429
      );
    }
    throw new MediaProviderError(
      "pixabay",
      "UPSTREAM_ERROR",
      `Pixabay video error (${response.status}): ${sanitizeLogMessage(bodyText.slice(0, 180))}`,
      502
    );
  }

  let json: { totalHits?: number; hits?: PixabayVideoHit[] };
  try {
    json = JSON.parse(bodyText);
  } catch {
    throw new MediaProviderError(
      "pixabay",
      "UPSTREAM_ERROR",
      "Pixabay video API returned malformed JSON.",
      502
    );
  }

  const hits = Array.isArray(json.hits) ? json.hits : [];
  const items: StockMediaItem[] = [];

  hits.forEach((hit, index) => {
    const picked = selectBestVideoStream(hit.videos);
    if (!picked) return;
    const { stream: chosen, resolutionTier } = picked;

    const previewStream = hit.videos.medium ?? hit.videos.small ?? hit.videos.tiny ?? chosen;
    const width = chosen.width || 1920;
    const height = chosen.height || 1080;
    const { aspectRatio, isVertical } = classifyAspectRatio(width, height);
    const cropFeasibility = computeCropFeasibilityScore(width, height);

    // Filter locally by calculated aspect ratio (Pixabay video API has no native orientation flag)
    if (params.orientation === "vertical" && !isVertical) return;
    if (params.orientation === "horizontal" && isVertical) return;

    const durationSeconds = Number(hit.duration) || null;
    if (durationSeconds !== null && durationSeconds < 2) return;

    const thumbnailUrl =
      previewStream.thumbnail ||
      chosen.thumbnail ||
      hit.videos.tiny?.thumbnail ||
      "";

    const verticalBonus = isVertical ? 30 : cropFeasibility.score >= 65 ? 10 : 0;
    const qualityBonus = resolutionTier === "1080p+" ? 15 : resolutionTier === "720p" ? 8 : 0;

    items.push({
      provider: "pixabay",
      providerAssetId: `vid-${hit.id}`,
      mediaType: "video",
      title: hit.tags || `${trimmedQuery} clip`,
      previewUrl: thumbnailUrl,
      sourceUrl: chosen.url,
      pageUrl: hit.pageURL,
      width,
      height,
      durationSeconds,
      aspectRatio,
      isVertical,
      resolutionTier,
      cropFeasibilityScore: cropFeasibility.score,
      attributionText: `Video by ${hit.user} on Pixabay`,
      authorName: hit.user,
      authorUrl: `https://pixabay.com/users/${encodeURIComponent(hit.user)}-${hit.user_id}/`,
      licenseSummary: "Pixabay Content License (Free Commercial Use)",
      cropStrategy: isVertical ? "native-vertical" : "smart-9x16-center-crop",
      motionEffectSuggestion: "none-native-motion",
      relevanceScore: Math.max(
        25,
        Math.min(100, 62 + verticalBonus + qualityBonus - index * 2)
      ),
    });
  });

  const totalResults = typeof json.totalHits === "number" ? json.totalHits : items.length;
  const totalPages = Math.max(1, Math.ceil(totalResults / perPage));

  return {
    provider: "pixabay",
    mediaType: "video",
    query: trimmedQuery,
    page,
    perPage,
    totalResults,
    totalPages,
    items,
  };
}

export async function searchPixabayImages(params: {
  query: string;
  page?: number;
  perPage?: number;
  orientation?: "vertical" | "horizontal" | "all";
  overrideApiKey?: string | null;
}): Promise<MediaSearchResponse> {
  const apiKey = params.overrideApiKey ?? getPixabayApiKey();
  if (!apiKey) {
    throw new MediaProviderError(
      "pixabay",
      "MISSING_KEY",
      "PIXABAY_API_KEY is not configured.",
      503
    );
  }

  const trimmedQuery = params.query.trim();
  const page = Math.max(1, Math.min(50, params.page ?? 1));
  const perPage = Math.max(3, Math.min(30, params.perPage ?? 12));

  if (!trimmedQuery) {
    return {
      provider: "pixabay",
      mediaType: "image",
      query: "",
      page,
      perPage,
      totalResults: 0,
      totalPages: 0,
      items: [],
    };
  }

  const url = new URL("https://pixabay.com/api/");
  url.searchParams.set("key", apiKey);
  url.searchParams.set("q", trimmedQuery);
  url.searchParams.set("image_type", "photo");
  url.searchParams.set("page", String(page));
  url.searchParams.set("per_page", String(perPage));
  url.searchParams.set("safesearch", "true");
  url.searchParams.set("min_width", "720");
  if (params.orientation === "vertical") {
    url.searchParams.set("orientation", "vertical");
  } else if (params.orientation === "horizontal") {
    url.searchParams.set("orientation", "horizontal");
  }

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
    });
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    throw new MediaProviderError(
      "pixabay",
      isTimeout ? "TIMEOUT" : "UPSTREAM_ERROR",
      isTimeout ? "Pixabay image request timed out." : "Pixabay image request failed.",
      isTimeout ? 504 : 502
    );
  }

  const bodyText = await response.text();
  if (!response.ok) {
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new MediaProviderError(
        "pixabay",
        "UNAUTHORIZED",
        `Pixabay rejected request (${response.status}): verify PIXABAY_API_KEY.`,
        401
      );
    }
    if (response.status === 429) {
      throw new MediaProviderError(
        "pixabay",
        "RATE_LIMIT",
        "Pixabay API rate limit exceeded.",
        429
      );
    }
    throw new MediaProviderError(
      "pixabay",
      "UPSTREAM_ERROR",
      `Pixabay image error (${response.status}): ${sanitizeLogMessage(bodyText.slice(0, 180))}`,
      502
    );
  }

  let json: { totalHits?: number; hits?: PixabayImageHit[] };
  try {
    json = JSON.parse(bodyText);
  } catch {
    throw new MediaProviderError(
      "pixabay",
      "UPSTREAM_ERROR",
      "Pixabay image API returned malformed JSON.",
      502
    );
  }

  const hits = Array.isArray(json.hits) ? json.hits : [];
  const items: StockMediaItem[] = hits
    .filter((hit) => Boolean(hit.largeImageURL || hit.webformatURL))
    .map((hit, index) => {
      const width = hit.imageWidth || 1080;
      const height = hit.imageHeight || 1920;
      const { aspectRatio, isVertical } = classifyAspectRatio(width, height);
      const cropFeasibility = computeCropFeasibilityScore(width, height);

      return {
        provider: "pixabay",
        providerAssetId: `img-${hit.id}`,
        mediaType: "image",
        title: hit.tags || `${trimmedQuery} photo`,
        previewUrl: hit.webformatURL || hit.previewURL,
        sourceUrl: hit.largeImageURL || hit.webformatURL,
        pageUrl: hit.pageURL,
        width,
        height,
        durationSeconds: null,
        aspectRatio,
        isVertical,
        resolutionTier: Math.max(width, height) >= 1080 ? "1080p+" : "720p",
        cropFeasibilityScore: cropFeasibility.score,
        attributionText: `Image by ${hit.user} on Pixabay`,
        authorName: hit.user,
        authorUrl: `https://pixabay.com/users/${encodeURIComponent(hit.user)}-${hit.user_id}/`,
        licenseSummary: "Pixabay Content License (Free Commercial Use)",
        cropStrategy: isVertical ? "native-vertical" : "smart-9x16-center-crop",
        motionEffectSuggestion: isVertical ? "slow-zoom-in" : "subtle-pan-left",
        relevanceScore: Math.max(
          25,
          Math.min(100, 62 + (isVertical ? 28 : 0) - index * 2)
        ),
      };
    });

  const totalResults = typeof json.totalHits === "number" ? json.totalHits : items.length;
  const totalPages = Math.max(1, Math.ceil(totalResults / perPage));

  return {
    provider: "pixabay",
    mediaType: "image",
    query: trimmedQuery,
    page,
    perPage,
    totalResults,
    totalPages,
    items,
  };
}
