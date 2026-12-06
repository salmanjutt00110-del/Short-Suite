import {
  selectSegmentHighlightIndices,
  type HighlightIntensity,
} from "@/lib/captions/highlights";
import type { AlignedWordTiming } from "@/lib/voice/aligner";
import type {
  CaptionDisplayMode,
  CaptionSegment,
  CaptionWordEntry,
} from "@/types/shortsuite";

const RTL_LANGUAGES = new Set(["Arabic", "Urdu", "arabic", "urdu", "ar", "ur"]);
const RTL_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const SENTENCE_END_REGEX = /[.!?؟۔।]+$/;
const CLAUSE_BREAK_REGEX = /[,;:،؛]+$/;

export function detectTextDirection(
  language: string,
  wordTimings: readonly AlignedWordTiming[]
): "ltr" | "rtl" {
  if (RTL_LANGUAGES.has(language.trim())) return "rtl";
  const sampleText = wordTimings
    .slice(0, 12)
    .map((w) => w.word)
    .join(" ");
  return RTL_CHAR_REGEX.test(sampleText) ? "rtl" : "ltr";
}

function normalizeHighlightToken(word: string): string {
  return word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

export function segmentWordTimingsToCaptions(options: {
  wordTimings: readonly AlignedWordTiming[];
  language: string;
  displayMode?: CaptionDisplayMode;
  maxWordsPerLine?: 3 | 4 | 5;
  highlightWords?: readonly string[];
  highlightIntensity?: HighlightIntensity;
  pauseBreakSeconds?: number;
}): {
  direction: "ltr" | "rtl";
  segments: CaptionSegment[];
} {
  const mode: CaptionDisplayMode = options.displayMode ?? "word_by_word";
  const maxWords =
    mode === "sentence_by_sentence"
      ? 11
      : mode === "phrase_by_phrase"
      ? 7
      : options.maxWordsPerLine ?? 4;
  const maxChars =
    mode === "sentence_by_sentence"
      ? 58
      : mode === "phrase_by_phrase"
      ? 42
      : 28;
  const pauseBreak =
    options.pauseBreakSeconds ??
    (mode === "sentence_by_sentence" ? 0.72 : mode === "phrase_by_phrase" ? 0.55 : 0.42);

  const validWords = options.wordTimings.filter(
    (w) =>
      typeof w.word === "string" &&
      w.word.trim().length > 0 &&
      Number.isFinite(w.start) &&
      Number.isFinite(w.end) &&
      w.end >= w.start
  );

  if (validWords.length === 0) {
    throw new Error(
      "Approved Phase 05 word-level timings are missing or empty. Re-run voice alignment before generating captions."
    );
  }

  const direction = detectTextDirection(options.language, validWords);
  const explicitSet = new Set(
    (options.highlightWords ?? [])
      .flatMap((phrase) => phrase.split(/\s+/))
      .map(normalizeHighlightToken)
      .filter((token) => token.length >= 2)
  );

  const rawChunks: AlignedWordTiming[][] = [];
  let current: AlignedWordTiming[] = [];

  for (let i = 0; i < validWords.length; i++) {
    const token = validWords[i]!;
    const prev = current[current.length - 1];

    if (prev) {
      const gap = token.start - prev.end;
      const prevSentenceEnd = SENTENCE_END_REGEX.test(prev.word.trim());
      const prevClauseBreak = CLAUSE_BREAK_REGEX.test(prev.word.trim());
      const approxCharCount = current.reduce((acc, item) => acc + item.word.length + 1, 0);

      const breakOnClause =
        mode === "word_by_word"
          ? prevClauseBreak && current.length >= 2
          : mode === "phrase_by_phrase"
          ? prevClauseBreak && current.length >= 3
          : false;

      if (
        current.length >= maxWords ||
        prevSentenceEnd ||
        gap >= pauseBreak ||
        approxCharCount > maxChars ||
        breakOnClause
      ) {
        rawChunks.push(current);
        current = [];
      }
    }

    current.push(token);
  }

  if (current.length > 0) {
    const prevChunk = rawChunks[rawChunks.length - 1];
    if (
      mode === "word_by_word" &&
      current.length === 1 &&
      prevChunk &&
      prevChunk.length < 5 &&
      !SENTENCE_END_REGEX.test(prevChunk[prevChunk.length - 1]!.word) &&
      current[0]!.start - prevChunk[prevChunk.length - 1]!.end < 0.35
    ) {
      prevChunk.push(current[0]!);
    } else {
      rawChunks.push(current);
    }
  }

  const segments: CaptionSegment[] = rawChunks.map((chunk, idx) => {
    const startSeconds = Number(chunk[0]!.start.toFixed(3));
    const lastEnd = chunk[chunk.length - 1]!.end;
    const endSeconds = Number(Math.max(startSeconds + 0.12, lastEnd).toFixed(3));

    const highlightIndices = selectSegmentHighlightIndices({
      chunk,
      explicitHighlightWords: explicitSet,
      intensity: options.highlightIntensity ?? "balanced",
      isLastChunk: idx === rawChunks.length - 1,
    });
    const hlSet = new Set(highlightIndices);

    const words: CaptionWordEntry[] = chunk.map((item, wIdx) => ({
      word: item.word,
      startSeconds: Number(item.start.toFixed(3)),
      endSeconds: Number(Math.max(item.start + 0.04, item.end).toFixed(3)),
      isHighlight: hlSet.has(wIdx),
    }));

    return {
      id: `seg-${idx + 1}`,
      index: idx,
      startSeconds,
      endSeconds,
      text: words.map((w) => w.word).join(" "),
      direction,
      words,
      highlightIndices,
    };
  });

  return { direction, segments };
}

function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hrs = Math.floor(totalMin / 60);

  return `${String(hrs).padStart(2, "0")}:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function buildSrtFromSegments(segments: readonly CaptionSegment[]): string {
  return segments
    .map(
      (seg, i) =>
        `${i + 1}\n${formatSrtTimestamp(seg.startSeconds)} --> ${formatSrtTimestamp(seg.endSeconds)}\n${seg.text}`
    )
    .join("\n\n");
}
