export type StockMediaProvider = "unsplash" | "pixabay";
export type StockMediaType = "image" | "video";

export interface QualityScoreBreakdown {
  sceneRelevance: number; // weight 30%
  subjectAction: number; // weight 20%
  technicalQuality: number; // weight 15%
  compositionCrop: number; // weight 15%
  cinematicFit: number; // weight 10%
  shotVariety: number; // weight 10%
  totalScore: number; // weighted 0-100 composite computed strictly from metadata/relevance
  scoringBasis: "provider_metadata_and_query_relevance";
}

export interface StockMediaItem {
  provider: StockMediaProvider;
  providerAssetId: string;
  mediaType: StockMediaType;
  title: string;
  previewUrl: string;
  sourceUrl: string;
  pageUrl: string;
  width: number;
  height: number;
  durationSeconds: number | null;
  aspectRatio: "9:16" | "landscape" | "square" | "portrait";
  isVertical: boolean;
  resolutionTier?: "1080p+" | "720p" | "sd";
  cropFeasibilityScore?: number;
  attributionText: string;
  authorName: string;
  authorUrl: string;
  licenseSummary: string;
  cropStrategy: "native-vertical" | "smart-9x16-center-crop";
  motionEffectSuggestion:
    | "none-native-motion"
    | "slow-zoom-in"
    | "subtle-pan-left"
    | "parallax-push";
  relevanceScore: number;
  qualityBreakdown?: QualityScoreBreakdown;
  selectionReason?: string;
  searchPassUsed?: number;
}

export interface MediaSearchResponse {
  provider: StockMediaProvider;
  mediaType: StockMediaType;
  query: string;
  page: number;
  perPage: number;
  totalResults: number;
  totalPages: number;
  items: StockMediaItem[];
}

export class MediaProviderError extends Error {
  provider: StockMediaProvider;
  status: number;
  code: "UNAUTHORIZED" | "RATE_LIMIT" | "MISSING_KEY" | "TIMEOUT" | "UPSTREAM_ERROR";

  constructor(
    provider: StockMediaProvider,
    code: MediaProviderError["code"],
    message: string,
    status = 502
  ) {
    super(message);
    this.name = "MediaProviderError";
    this.provider = provider;
    this.code = code;
    this.status = status;
  }
}

export function classifyAspectRatio(
  width: number,
  height: number
): { aspectRatio: StockMediaItem["aspectRatio"]; isVertical: boolean } {
  if (!width || !height) {
    return { aspectRatio: "landscape", isVertical: false };
  }
  const ratio = width / height;
  if (Math.abs(ratio - 9 / 16) <= 0.1) {
    return { aspectRatio: "9:16", isVertical: true };
  }
  if (height > width) {
    return { aspectRatio: "portrait", isVertical: true };
  }
  if (Math.abs(width - height) / Math.max(width, height) <= 0.08) {
    return { aspectRatio: "square", isVertical: false };
  }
  return { aspectRatio: "landscape", isVertical: false };
}

export function computeCropFeasibilityScore(width: number, height: number): {
  score: number;
  suitabilityLabel: string;
} {
  if (!width || !height) return { score: 45, suitabilityLabel: "unknown-aspect-fallback" };
  const ratio = width / height;
  if (Math.abs(ratio - 9 / 16) <= 0.12) {
    return { score: 100, suitabilityLabel: "native-vertical-9x16" };
  }
  if (height > width) {
    return { score: 92, suitabilityLabel: "portrait-vertical-fit" };
  }
  if (ratio <= 1.15) {
    return { score: 80, suitabilityLabel: "square-minimal-crop" };
  }
  if (ratio <= 1.85) {
    return { score: 68, suitabilityLabel: "standard-16x9-center-crop" };
  }
  // Ultrawide banner aspect ratios (> 1.85:1) risk severe subject clipping in 9:16
  return { score: 30, suitabilityLabel: "ultrawide-high-crop-risk" };
}
