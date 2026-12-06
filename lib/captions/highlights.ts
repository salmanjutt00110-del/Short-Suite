import type { AlignedWordTiming } from "@/lib/voice/aligner";

export type HighlightIntensity = "low" | "balanced" | "high";

function cleanToken(word: string): string {
  return word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "but",
  "of",
  "to",
  "in",
  "on",
  "at",
  "for",
  "with",
  "by",
  "from",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "it",
  "this",
  "that",
  "these",
  "those",
  "your",
  "you",
  "my",
  "their",
  "our",
  "we",
  "they",
  "he",
  "she",
  "just",
  "very",
  "really",
  "not",
  "into",
  "when",
  "what",
  "how",
  "why",
  "will",
  "can",
]);

function scoreWordImportance(
  token: string,
  indexInChunk: number,
  totalInChunk: number,
  explicitHighlights: ReadonlySet<string>,
  durationSec: number,
  isLastChunk: boolean
): number {
  const cleaned = cleanToken(token);
  if (!cleaned || STOPWORDS.has(cleaned)) return 0;

  let score = 0;

  // Numbers, currency, percentages
  if (/\d+%|[$€£₹]\d+|\b\d+(?:\.\d+)?[kmb]?\b/i.test(token)) score += 60;

  // Explicit scene context highlight keywords
  if (explicitHighlights.has(cleaned)) score += 50;

  // Uppercase/proper nouns inside sentence body
  if (indexInChunk > 0 && /^\p{Lu}[\p{L}\p{N}-]{2,}$/u.test(token.replace(/[^\p{L}\p{N}-]/gu, ""))) {
    score += 24;
  }

  // Ending CTA / reveal position weight
  if (isLastChunk && indexInChunk === totalInChunk - 1) score += 28;

  // Longest / content-bearing nouns and strong verbs cleanly scaled by spoken dwell duration
  if (cleaned.length >= 7) score += 22;
  else if (cleaned.length >= 5) score += 12;

  if (durationSec >= 0.42) score += 15;

  // Strong exclamation punctuation emphasis
  if (/[!؟]$/.test(token.trim())) score += 18;

  return score;
}

/**
 * Selects restrained, meaningful highlight word indices within a 3-5 word caption segment
 * without coloring every token or relying on one static word list.
 */
export function selectSegmentHighlightIndices(options: {
  chunk: readonly AlignedWordTiming[];
  explicitHighlightWords: ReadonlySet<string>;
  intensity?: HighlightIntensity;
  isLastChunk?: boolean;
}): number[] {
  const { chunk, explicitHighlightWords } = options;
  if (chunk.length === 0) return [];

  const intensity = options.intensity ?? "balanced";
  const maxHighlights =
    intensity === "low" ? 1 : intensity === "high" ? Math.min(2, Math.max(1, Math.floor(chunk.length / 2))) : 1;
  const threshold = intensity === "low" ? 45 : intensity === "high" ? 12 : 20;

  const scored = chunk.map((w, idx) => ({
    idx,
    score: scoreWordImportance(
      w.word,
      idx,
      chunk.length,
      explicitHighlightWords,
      Math.max(0.05, w.end - w.start),
      Boolean(options.isLastChunk)
    ),
  }));

  const eligible = scored
    .filter((item) => item.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxHighlights)
    .map((item) => item.idx);

  // If balanced/high and zero strong matches hit threshold, softly accent the single highest non-stopword
  if (eligible.length === 0 && intensity !== "low") {
    const fallbackBest = scored.sort((a, b) => b.score - a.score)[0];
    if (fallbackBest && fallbackBest.score > 0) {
      return [fallbackBest.idx];
    }
  }

  return eligible.sort((a, b) => a - b);
}
