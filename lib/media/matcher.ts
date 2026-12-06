import type { GeneratedScene } from "@/lib/ai/schemas";
import {
  buildMultiPassSceneQueries,
  planDurationAwareClipTargets,
  type ClipCountPlan,
} from "@/lib/ai/visual-intelligence";
import { searchPixabayImages, searchPixabayVideos } from "@/lib/media/pixabay";
import {
  computeCropFeasibilityScore,
  MediaProviderError,
  type QualityScoreBreakdown,
  type StockMediaItem,
} from "@/lib/media/types";
import { searchUnsplashImages } from "@/lib/media/unsplash";
import type { SceneVisualIntent, VisualBrief } from "@/types/shortsuite";

export interface QualityRankingWeights {
  sceneRelevance: number; // default 0.30
  subjectAction: number; // default 0.20
  technicalQuality: number; // default 0.15
  compositionCrop: number; // default 0.15
  cinematicFit: number; // default 0.10
  shotVariety: number; // default 0.10
}

export const DEFAULT_RANKING_WEIGHTS: QualityRankingWeights = {
  sceneRelevance: 0.3,
  subjectAction: 0.2,
  technicalQuality: 0.15,
  compositionCrop: 0.15,
  cinematicFit: 0.1,
  shotVariety: 0.1,
};

export interface SceneMediaMatchResult {
  sceneNumber: number;
  shotType?: string | null;
  searchTermsTried: string[];
  passesExecuted: number[];
  recommended: StockMediaItem | null;
  candidates: StockMediaItem[];
  rejectionNotes: string[];
  providerWarnings: string[];
}

export interface ProjectMediaMatchSummary {
  targetPlan: ClipCountPlan;
  totalScenes: number;
  matchedVideoCount: number;
  matchedImageCount: number;
  averageSceneDurationSeconds: number;
  targetMet: boolean;
  unmetTargetNotice: string | null;
}

function buildDedupeKey(item: Pick<StockMediaItem, "provider" | "providerAssetId">): string {
  return `${item.provider}:${item.providerAssetId}`;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

function jaccardSimilarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const item of a) {
    if (b.has(item)) inter++;
  }
  return inter / (a.size + b.size - inter);
}

export function filterUniqueMediaCandidates(
  items: readonly StockMediaItem[],
  alreadyAssignedKeys: ReadonlySet<string>
): StockMediaItem[] {
  const seen = new Set<string>(alreadyAssignedKeys);
  const filtered: StockMediaItem[] = [];

  for (const item of items) {
    const key = buildDedupeKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    filtered.push(item);
  }
  return filtered;
}

function scoreMediaCandidate(options: {
  item: StockMediaItem;
  sceneTokens: ReadonlySet<string>;
  subjectTokens: ReadonlySet<string>;
  visualMoodTokens: ReadonlySet<string>;
  preferredMediaType: "video" | "image";
  usedTagFingerprints: readonly { author: string; tokens: ReadonlySet<string> }[];
  weights?: QualityRankingWeights;
  passNumber: number;
}): { breakdown: QualityScoreBreakdown; rejectionReason: string | null; explanation: string } {
  const { item, sceneTokens, subjectTokens, visualMoodTokens } = options;
  const w = options.weights ?? DEFAULT_RANKING_WEIGHTS;
  const titleTokens = new Set(tokenize(`${item.title} ${item.attributionText}`));

  // Strict poor-quality & severe crop rejection
  if (Math.max(item.width, item.height) < 640) {
    return {
      breakdown: {
        sceneRelevance: 0,
        subjectAction: 0,
        technicalQuality: 0,
        compositionCrop: 0,
        cinematicFit: 0,
        shotVariety: 0,
        totalScore: 0,
        scoringBasis: "provider_metadata_and_query_relevance",
      },
      rejectionReason: `Rejected tiny source (${item.width}x${item.height})`,
      explanation: "",
    };
  }

  const cropEval = computeCropFeasibilityScore(item.width, item.height);
  if (cropEval.score < 35) {
    return {
      breakdown: {
        sceneRelevance: 0,
        subjectAction: 0,
        technicalQuality: 0,
        compositionCrop: cropEval.score,
        cinematicFit: 0,
        shotVariety: 0,
        totalScore: 0,
        scoringBasis: "provider_metadata_and_query_relevance",
      },
      rejectionReason: `Rejected extreme ultrawide aspect (${item.width}x${item.height}) unsuitable for 9:16 crop`,
      explanation: "",
    };
  }

  // Near-identical shot rejection (same author + >85% shared tags)
  const nearIdentical = options.usedTagFingerprints.some(
    (fp) =>
      fp.author === item.authorName && jaccardSimilarity(fp.tokens, titleTokens) >= 0.85
  );
  if (nearIdentical) {
    return {
      breakdown: {
        sceneRelevance: 0,
        subjectAction: 0,
        technicalQuality: 0,
        compositionCrop: 0,
        cinematicFit: 0,
        shotVariety: 0,
        totalScore: 0,
        scoringBasis: "provider_metadata_and_query_relevance",
      },
      rejectionReason: "Rejected near-identical shot from same creator already used in project",
      explanation: "",
    };
  }

  // 1. Scene Relevance (30%)
  let relHits = 0;
  for (const tok of sceneTokens) {
    if (titleTokens.has(tok)) relHits++;
  }
  const basePassScore = Math.max(35, 92 - (options.passNumber - 1) * 10);
  const sceneRelevance = Math.min(
    100,
    Math.round(basePassScore * 0.55 + Math.min(45, relHits * 16))
  );

  // 2. Subject / Action Match (20%)
  let subjHits = 0;
  for (const tok of subjectTokens) {
    if (titleTokens.has(tok)) subjHits++;
  }
  const typeMatchBonus = item.mediaType === options.preferredMediaType ? 18 : 0;
  const subjectAction = Math.min(100, 48 + Math.min(34, subjHits * 17) + typeMatchBonus);

  // 3. Technical Quality (15%)
  const maxDim = Math.max(item.width, item.height);
  const techBase = maxDim >= 1920 ? 96 : maxDim >= 1280 ? 84 : 64;
  const durOk =
    item.mediaType === "image" ||
    (item.durationSeconds !== null && item.durationSeconds >= 3 && item.durationSeconds <= 45);
  const technicalQuality = Math.min(100, techBase + (durOk ? 4 : -15));

  // 4. Composition & Crop Suitability (15%)
  const compositionCrop = cropEval.score;

  // 5. Cinematic / Aesthetic Fit (10%)
  let moodHits = 0;
  for (const tok of visualMoodTokens) {
    if (titleTokens.has(tok)) moodHits++;
  }
  const cinematicFit = Math.min(100, 60 + moodHits * 15 + (item.mediaType === "video" ? 12 : 0));

  // 6. Shot Variety & Narrative Coverage (10%)
  const maxOverlap = options.usedTagFingerprints.reduce(
    (max, fp) => Math.max(max, jaccardSimilarity(fp.tokens, titleTokens)),
    0
  );
  const shotVariety = Math.max(20, Math.round(100 - maxOverlap * 75));

  const totalScore = Number(
    (
      sceneRelevance * w.sceneRelevance +
      subjectAction * w.subjectAction +
      technicalQuality * w.technicalQuality +
      compositionCrop * w.compositionCrop +
      cinematicFit * w.cinematicFit +
      shotVariety * w.shotVariety
    ).toFixed(1)
  );

  const aspectNote = item.isVertical ? "native vertical framing" : "clean 9:16 center-crop framing";
  const resNote = item.resolutionTier === "1080p+" ? "1080p+ HD" : `${item.width}x${item.height}`;
  const explanation = `Matched via pass ${options.passNumber} (${resNote}, ${aspectNote}; tags: ${item.title.slice(0, 64)}).`;

  return {
    breakdown: {
      sceneRelevance,
      subjectAction,
      technicalQuality,
      compositionCrop,
      cinematicFit,
      shotVariety,
      totalScore,
      scoringBasis: "provider_metadata_and_query_relevance",
    },
    rejectionReason: null,
    explanation,
  };
}

export async function matchMediaForScenes(
  scenes: readonly (Pick<
    GeneratedScene,
    | "scene_number"
    | "primary_search_keywords"
    | "alternative_search_keywords"
    | "preferred_media_type"
  > & {
    visual_description?: string;
    estimated_duration?: number;
    shot_type?: string | null;
    visual_intent?: Partial<SceneVisualIntent> | null;
  })[],
  options?: {
    targetDurationSeconds?: number;
    visualBrief?: Partial<VisualBrief> | null;
  }
): Promise<{
  matches: SceneMediaMatchResult[];
  summary: ProjectMediaMatchSummary;
}> {
  const assignedKeys = new Set<string>();
  const assignedSourceUrls = new Set<string>();
  const usedFingerprints: Array<{ author: string; tokens: ReadonlySet<string> }> = [];
  const matches: SceneMediaMatchResult[] = [];

  const targetDur =
    options?.targetDurationSeconds ??
    Math.round(
      scenes.reduce((acc, s) => acc + Math.max(2, Number(s.estimated_duration ?? 4)), 0)
    );
  const targetPlan = planDurationAwareClipTargets(targetDur);
  const moodTokens = new Set(
    tokenize(
      `${options?.visualBrief?.visual_mood ?? ""} ${options?.visualBrief?.lighting_direction ?? ""} ${options?.visualBrief?.environment ?? ""}`
    )
  );

  for (const scene of scenes) {
    const queryPlan = buildMultiPassSceneQueries({
      primaryKeywords: scene.primary_search_keywords,
      alternativeKeywords: scene.alternative_search_keywords,
      visualDescription: scene.visual_description,
      visualIntent: scene.visual_intent,
      shotType: scene.shot_type,
      visualBrief: options?.visualBrief,
    });

    const passes: Array<{ passNumber: number; queries: string[] }> = [
      { passNumber: 1, queries: queryPlan.pass1Main },
      { passNumber: 2, queries: queryPlan.pass2Alternative },
      { passNumber: 3, queries: queryPlan.pass3SubjectAction },
      { passNumber: 4, queries: queryPlan.pass4ShotType },
      { passNumber: 5, queries: queryPlan.pass5SemanticFallback },
    ];

    const sceneTokens = new Set(
      tokenize(
        `${scene.primary_search_keywords.join(" ")} ${scene.alternative_search_keywords.join(" ")} ${scene.visual_description ?? ""}`
      )
    );
    const subjectTokens = new Set(
      tokenize(
        `${scene.visual_intent?.main_subject ?? ""} ${scene.visual_intent?.specific_action ?? ""} ${scene.primary_search_keywords[0] ?? ""}`
      )
    );

    const searchTermsTried: string[] = [];
    const passesExecuted: number[] = [];
    const rejectionNotes = new Set<string>();
    const providerWarnings = new Set<string>();
    const rawPool: Array<{ item: StockMediaItem; passNumber: number }> = [];

    for (const pass of passes) {
      if (pass.queries.length === 0) continue;
      // Stop running fallback Pass 5 if earlier targeted passes already produced strong candidates
      if (pass.passNumber === 5 && rawPool.length >= 4) break;
      if (pass.passNumber >= 3 && rawPool.length >= 6) break;

      passesExecuted.push(pass.passNumber);

      for (const term of pass.queries.slice(0, 2)) {
        searchTermsTried.push(term);

        const searchStrategies: Array<(q: string) => Promise<{ items: StockMediaItem[] }>> =
          scene.preferred_media_type === "image"
            ? [
                (q) => searchUnsplashImages({ query: q, perPage: 6, orientation: "portrait" }),
                (q) => searchPixabayImages({ query: q, perPage: 6 }),
                (q) => searchPixabayVideos({ query: q, perPage: 6 }),
              ]
            : [
                (q) => searchPixabayVideos({ query: q, perPage: 8, order: "popular" }),
                // Only fall back to still imagery if Pixabay video returned sparse results on later pass
                ...(pass.passNumber >= 4
                  ? [
                      (q: string) =>
                        searchUnsplashImages({ query: q, perPage: 4, orientation: "portrait" }),
                    ]
                  : []),
              ];

        for (const fn of searchStrategies) {
          try {
            const res = await fn(term);
            if (res.items.length > 0) {
              for (const item of res.items) {
                rawPool.push({ item, passNumber: pass.passNumber });
              }
            }
          } catch (err) {
            if (err instanceof MediaProviderError) {
              providerWarnings.add(`${err.provider}: ${err.message}`);
            } else {
              providerWarnings.add("Stock media request failed.");
            }
          }
        }
      }
    }

    // Deduplicate across project + score every candidate transparently
    const seenLocal = new Set<string>(assignedKeys);
    const scoredCandidates: StockMediaItem[] = [];

    for (const entry of rawPool) {
      const key = buildDedupeKey(entry.item);
      const urlKey = entry.item.sourceUrl.split("?")[0] || entry.item.sourceUrl;
      if (seenLocal.has(key) || assignedSourceUrls.has(urlKey)) {
        continue;
      }
      seenLocal.add(key);

      const evaluated = scoreMediaCandidate({
        item: entry.item,
        sceneTokens,
        subjectTokens,
        visualMoodTokens: moodTokens,
        preferredMediaType: scene.preferred_media_type,
        usedTagFingerprints: usedFingerprints,
        passNumber: entry.passNumber,
      });

      if (evaluated.rejectionReason) {
        rejectionNotes.add(evaluated.rejectionReason);
        continue;
      }

      if (evaluated.breakdown.totalScore < 28) {
        rejectionNotes.add(
          `Rejected low-relevance candidate (${evaluated.breakdown.totalScore}/100): ${entry.item.title.slice(0, 48)}`
        );
        continue;
      }

      scoredCandidates.push({
        ...entry.item,
        relevanceScore: Math.round(evaluated.breakdown.totalScore),
        qualityBreakdown: evaluated.breakdown,
        selectionReason: evaluated.explanation,
        searchPassUsed: entry.passNumber,
      });
    }

    scoredCandidates.sort(
      (a, b) =>
        (b.qualityBreakdown?.totalScore ?? b.relevanceScore) -
        (a.qualityBreakdown?.totalScore ?? a.relevanceScore)
    );

    const recommended = scoredCandidates[0] ?? null;
    if (recommended) {
      assignedKeys.add(buildDedupeKey(recommended));
      assignedSourceUrls.add(recommended.sourceUrl.split("?")[0] || recommended.sourceUrl);
      usedFingerprints.push({
        author: recommended.authorName,
        tokens: new Set(tokenize(recommended.title)),
      });
    } else {
      rejectionNotes.add("No candidate cleared minimum relevance/crop threshold for this scene.");
    }

    matches.push({
      sceneNumber: scene.scene_number,
      shotType: scene.shot_type ?? null,
      searchTermsTried: Array.from(new Set(searchTermsTried)),
      passesExecuted,
      recommended,
      candidates: scoredCandidates.slice(0, 10),
      rejectionNotes: Array.from(rejectionNotes).slice(0, 5),
      providerWarnings: Array.from(providerWarnings),
    });
  }

  const matchedVideoCount = matches.filter(
    (m) => m.recommended?.mediaType === "video"
  ).length;
  const matchedImageCount = matches.filter(
    (m) => m.recommended?.mediaType === "image"
  ).length;

  const avgDuration =
    scenes.length > 0
      ? Number(
          (
            scenes.reduce((acc, s) => acc + Math.max(2, Number(s.estimated_duration ?? 4)), 0) /
            scenes.length
          ).toFixed(2)
        )
      : targetPlan.avgClipSeconds;

  const targetMet = matchedVideoCount >= Math.min(targetPlan.minClips, scenes.length);
  const unmetTargetNotice = targetMet
    ? null
    : `Matched ${matchedVideoCount} unique video clips against target ${targetPlan.minClips}–${targetPlan.maxClips} clips for a ${targetDur}s Short (poor/unrelated clips were rejected rather than forcing irrelevant footage).`;

  return {
    matches,
    summary: {
      targetPlan,
      totalScenes: scenes.length,
      matchedVideoCount,
      matchedImageCount,
      averageSceneDurationSeconds: avgDuration,
      targetMet,
      unmetTargetNotice,
    },
  };
}
