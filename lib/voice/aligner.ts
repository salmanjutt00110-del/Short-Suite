import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { getServerGroqApiKey } from "@/lib/supabase/env";
import {
  normalizeWordForMatch,
  ScriptToken,
  tokenizeScriptWords,
} from "@/lib/voice/normalizer";
import { EdgeWordBoundaryEvent } from "@/lib/voice/edge-tts";

const execFileAsync = promisify(execFile);

export type AlignmentSource = "edge_word_boundary" | "whisper_groq" | "whisper_local";

export interface ProviderWordSpan {
  word: string;
  start: number;
  end: number;
  confidence?: number;
  source: AlignmentSource;
}

export interface AlignedWordTiming {
  index: number;
  word: string;
  start: number;
  end: number;
  confidence?: number;
  source: AlignmentSource;
  sentenceId?: number;
  captionGroupId?: number;
  highlight?: boolean;
}

export interface WordAlignmentResult {
  language: string;
  duration_seconds: number;
  words: AlignedWordTiming[];
  alignmentStatus: "completed" | "failed" | "review_required";
  alignmentProvider: string;
  warnings: string[];
  validationErrors: string[];
}

const LANGUAGE_ISO_MAP: Record<string, string> = {
  English: "en",
  Hindi: "hi",
  Urdu: "ur",
  Spanish: "es",
  Arabic: "ar",
  French: "fr",
  German: "de",
};

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0] ?? 0;
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j] ?? 0;
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j] ?? 0, dp[j - 1] ?? 0);
      }
      prev = temp;
    }
  }
  return dp[n] ?? m;
}

function tokenSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1.0;
  const maxLen = Math.max(a.length, b.length);
  const dist = levenshtein(a, b);
  return 1 - dist / maxLen;
}

/**
 * Queries Groq Whisper (`whisper-large-v3`) for genuine acoustic word-level timestamps.
 */
async function extractWhisperGroqWordSpans(options: {
  audioBuffer: Buffer;
  format: "wav" | "mp3";
  language: string;
  timeoutMs?: number;
}): Promise<{ spans: ProviderWordSpan[]; providerName: string }> {
  const apiKey = getServerGroqApiKey();
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not configured for Groq Whisper alignment.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 45000);

  try {
    const form = new FormData();
    const mimeType = options.format === "wav" ? "audio/wav" : "audio/mpeg";
    form.append(
      "file",
      new Blob([new Uint8Array(options.audioBuffer)], { type: mimeType }),
      `voice.${options.format}`
    );
    form.append("model", "whisper-large-v3");
    form.append("response_format", "verbose_json");
    form.append("timestamp_granularities[]", "word");
    const iso = LANGUAGE_ISO_MAP[options.language];
    if (iso) {
      form.append("language", iso);
    }

    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => null)) as {
      words?: Array<{ word?: string; start?: number; end?: number }>;
      error?: { message?: string };
    } | null;

    if (!res.ok) {
      throw new Error(
        data?.error?.message || `Groq Whisper alignment failed (HTTP ${res.status}).`
      );
    }

    const rawWords = Array.isArray(data?.words) ? data.words : [];
    const spans: ProviderWordSpan[] = rawWords
      .filter(
        (w) =>
          typeof w?.word === "string" &&
          w.word.trim().length > 0 &&
          typeof w.start === "number" &&
          typeof w.end === "number"
      )
      .map((w) => ({
        word: (w.word as string).trim(),
        start: Number((w.start as number).toFixed(3)),
        end: Number(Math.max((w.start as number) + 0.03, w.end as number).toFixed(3)),
        source: "whisper_groq" as const,
      }));

    if (spans.length === 0) {
      throw new Error("Groq Whisper returned zero word-level timestamps.");
    }

    return { spans, providerName: "groq:whisper-large-v3" };
  } finally {
    clearTimeout(timeout);
  }
}

async function extractWhisperGroqWithRetry(options: {
  audioBuffer: Buffer;
  format: "wav" | "mp3";
  language: string;
}): Promise<{ spans: ProviderWordSpan[]; providerName: string }> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await extractWhisperGroqWordSpans({
        ...options,
        timeoutMs: attempt === 1 ? 45000 : 55000,
      });
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("GROQ_API_KEY is not configured")) {
        throw err;
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 900));
      }
    }
  }
  throw lastErr;
}

const LOCAL_WHISPER_SCRIPT = `
import json, sys, whisper

audio_path = sys.argv[1]
lang = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] else None
model_name = "tiny.en" if lang == "en" else "base"
model = whisper.load_model(model_name, device="cpu")
result = model.transcribe(audio_path, language=lang, word_timestamps=True, fp16=False)
words = []
for seg in result.get("segments", []):
  for w in seg.get("words", []):
    text = (w.get("word") or "").strip()
    if not text:
      continue
    start = round(float(w.get("start", 0.0)), 3)
    end = round(max(start + 0.03, float(w.get("end", start + 0.05))), 3)
    prob = w.get("probability")
    words.append({
      "word": text,
      "start": start,
      "end": end,
      "confidence": round(float(prob), 3) if prob is not None else None
    })
print(json.dumps({"model": model_name, "words": words}, ensure_ascii=False))
`;

/**
 * Backup acoustic word timestamp extraction via locally installed openai-whisper.
 */
async function extractLocalWhisperWordSpans(options: {
  audioBuffer: Buffer;
  format: "wav" | "mp3";
  language: string;
  timeoutMs?: number;
}): Promise<{ spans: ProviderWordSpan[]; providerName: string }> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "shortsuite-whisper-"));
  try {
    const audioPath = path.join(tmpDir, `voice.${options.format}`);
    const scriptPath = path.join(tmpDir, "align.py");
    await fs.writeFile(audioPath, options.audioBuffer);
    await fs.writeFile(scriptPath, LOCAL_WHISPER_SCRIPT, "utf8");

    const iso = LANGUAGE_ISO_MAP[options.language] ?? "";
    const pythonBin = process.env.PYTHON_BINARY?.trim() || "python";
    const { stdout } = await execFileAsync(pythonBin, [scriptPath, audioPath, iso], {
      timeout: options.timeoutMs ?? 90000,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
    });

    const parsed = JSON.parse(stdout) as {
      model: string;
      words: Array<{ word: string; start: number; end: number; confidence?: number | null }>;
    };

    const spans: ProviderWordSpan[] = (parsed.words || []).map((w) => ({
      word: w.word,
      start: w.start,
      end: w.end,
      confidence: typeof w.confidence === "number" ? w.confidence : undefined,
      source: "whisper_local" as const,
    }));

    if (spans.length === 0) {
      throw new Error("Local Whisper returned zero word-level timestamps.");
    }

    return { spans, providerName: `local:whisper-${parsed.model}` };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Reconciles provider timed spans (`ProviderWordSpan[]`) back onto the exact
 * normalized spoken script tokens via deterministic monotonic Needleman-Wunsch DP
 * so punctuation, repeated words, and multilingual Unicode are preserved verbatim.
 */
export function reconcileTokensWithProviderSpans(options: {
  scriptTokens: ScriptToken[];
  providerSpans: ProviderWordSpan[];
  durationSeconds: number;
}): {
  words: AlignedWordTiming[];
  matchedRatio: number;
  warnings: string[];
} {
  const { scriptTokens, providerSpans, durationSeconds } = options;
  const n = scriptTokens.length;
  const m = providerSpans.length;
  const warnings: string[] = [];

  if (n === 0 || m === 0) {
    return { words: [], matchedRatio: 0, warnings: ["No tokens or spans available for alignment."] };
  }

  const spanKeys = providerSpans.map((s) => normalizeWordForMatch(s.word));

  // Monotonic Needleman-Wunsch alignment matrix
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  const back: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  const GAP_SCRIPT = -0.35;
  const GAP_SPAN = -0.25;

  for (let i = 1; i <= n; i++) {
    dp[i]![0] = (dp[i - 1]?.[0] ?? 0) + GAP_SCRIPT;
    back[i]![0] = 1; // up (script token unmatched)
  }
  for (let j = 1; j <= m; j++) {
    dp[0]![j] = (dp[0]?.[j - 1] ?? 0) + GAP_SPAN;
    back[0]![j] = 2; // left (extra provider token)
  }

  for (let i = 1; i <= n; i++) {
    const sk = scriptTokens[i - 1]?.matchKey ?? "";
    const dpRow = dp[i]!;
    const dpPrevRow = dp[i - 1]!;
    const backRow = back[i]!;
    for (let j = 1; j <= m; j++) {
      const pk = spanKeys[j - 1] ?? "";
      const sim = tokenSimilarity(sk, pk);
      const matchScore = sim >= 0.72 ? 1.0 + sim : -0.6;
      const diag = (dpPrevRow[j - 1] ?? 0) + matchScore;
      const up = (dpPrevRow[j] ?? 0) + GAP_SCRIPT;
      const left = (dpRow[j - 1] ?? 0) + GAP_SPAN;

      if (diag >= up && diag >= left) {
        dpRow[j] = diag;
        backRow[j] = 0; // match/sub
      } else if (up >= left) {
        dpRow[j] = up;
        backRow[j] = 1;
      } else {
        dpRow[j] = left;
        backRow[j] = 2;
      }
    }
  }

  const matchedSpanByScriptIdx = new Array<ProviderWordSpan | null>(n).fill(null);
  let i = n;
  let j = m;
  let matchedCount = 0;

  while (i > 0 || j > 0) {
    const dir = i > 0 && j > 0 ? (back[i]?.[j] ?? 0) : i > 0 ? 1 : 2;
    if (dir === 0) {
      const sk = scriptTokens[i - 1]?.matchKey ?? "";
      const pk = spanKeys[j - 1] ?? "";
      const span = providerSpans[j - 1] ?? null;
      const sim = tokenSimilarity(sk, pk);
      if (sim >= 0.55 && span) {
        matchedSpanByScriptIdx[i - 1] = span;
        matchedCount++;
      }
      i--;
      j--;
    } else if (dir === 1) {
      i--;
    } else {
      j--;
    }
  }

  const matchedRatio = Number((matchedCount / n).toFixed(3));
  if (matchedCount === 0) {
    return {
      words: [],
      matchedRatio: 0,
      warnings: ["Zero spoken script words matched acoustic timestamps."],
    };
  }

  // Merge adjacent matched spans safely & bound gaps using ONLY real acoustic anchor times
  const result: Array<AlignedWordTiming | null> = new Array(n).fill(null);
  for (let idx = 0; idx < n; idx++) {
    const matched = matchedSpanByScriptIdx[idx];
    const token = scriptTokens[idx];
    if (matched && token) {
      result[idx] = {
        index: idx,
        word: token.word,
        start: Math.max(0, Math.min(durationSeconds - 0.02, matched.start)),
        end: Math.min(durationSeconds, Math.max(matched.start + 0.02, matched.end)),
        confidence: matched.confidence,
        source: matched.source,
      };
    }
  }

  // Fill small unmatched gaps strictly bounded between neighboring acoustic anchors
  const defaultSource = providerSpans[0]?.source ?? "whisper_groq";
  let cursor = 0;
  let gapWords = 0;
  while (cursor < n) {
    if (result[cursor] !== null) {
      cursor++;
      continue;
    }
    const gapStartIdx = cursor;
    while (cursor < n && result[cursor] === null) cursor++;
    const gapEndIdx = cursor - 1;
    const count = gapEndIdx - gapStartIdx + 1;
    gapWords += count;

    const prevAnchor = gapStartIdx > 0 ? (result[gapStartIdx - 1] ?? null) : null;
    const nextAnchor = cursor < n ? (result[cursor] ?? null) : null;

    const windowStart = prevAnchor ? prevAnchor.end : 0;
    const windowEnd = nextAnchor ? nextAnchor.start : durationSeconds;

    let safeStart = Math.max(0, windowStart);
    let safeEnd = Math.min(durationSeconds, Math.max(safeStart + count * 0.04, windowEnd));
    if (safeEnd > windowEnd && nextAnchor && windowEnd > safeStart + 0.02) {
      safeEnd = windowEnd;
    } else if (safeEnd <= safeStart) {
      // Shift slightly within neighboring anchor without crossing bounds
      safeStart = Math.max(0, Math.min(durationSeconds - count * 0.02, windowStart - 0.02));
      safeEnd = Math.min(durationSeconds, safeStart + count * 0.02);
    }

    const step = (safeEnd - safeStart) / count;
    for (let k = 0; k < count; k++) {
      const idx = gapStartIdx + k;
      const token = scriptTokens[idx];
      if (!token) continue;
      const wStart = Number((safeStart + k * step).toFixed(3));
      const wEnd = Number((safeStart + (k + 1) * step).toFixed(3));
      result[idx] = {
        index: idx,
        word: token.word,
        start: wStart,
        end: Math.max(Number((wStart + 0.015).toFixed(3)), wEnd),
        confidence: 0.4,
        source: defaultSource,
      };
    }
  }

  if (gapWords > 0) {
    warnings.push(
      `${gapWords} of ${n} script tokens were reconciled between adjacent acoustic anchors.`
    );
  }

  // Enforce strict monotonic ordering & bounds within [0, durationSeconds]
  const finalized: AlignedWordTiming[] = [];
  for (let idx = 0; idx < n; idx++) {
    const item = result[idx];
    if (!item) continue;
    const prevWord = idx > 0 ? finalized[idx - 1] : undefined;
    const minStart = prevWord ? prevWord.start : 0;
    let start = Math.max(minStart, Number(item.start.toFixed(3)));
    let end = Math.min(durationSeconds, Number(item.end.toFixed(3)));

    if (prevWord && start < prevWord.end) {
      // Clamp overlapping boundary cleanly while maintaining strict progression
      if (prevWord.end <= end - 0.02) {
        start = prevWord.end;
      } else {
        const midpoint = Number(((prevWord.start + end) / 2).toFixed(3));
        if (midpoint > prevWord.start + 0.015 && midpoint < end - 0.015) {
          prevWord.end = midpoint;
          start = midpoint;
        }
      }
    }

    if (end <= start) {
      end = Math.min(durationSeconds, Number((start + 0.02).toFixed(3)));
    }
    if (start >= durationSeconds) {
      start = Math.max(minStart, Number((durationSeconds - 0.02).toFixed(3)));
      end = durationSeconds;
    }

    finalized.push({
      index: idx,
      word: item.word,
      start,
      end,
      confidence: item.confidence,
      source: item.source,
    });
  }

  return { words: finalized, matchedRatio, warnings };
}

/**
 * Validates word-level timings for strict mathematical & structural correctness.
 * Never allows `start >= end`, negative timestamps, backward jumps, durations
 * exceeding actual audio, or dropped words.
 */
export function validateWordTimings(options: {
  words: AlignedWordTiming[];
  expectedTokens: ScriptToken[];
  durationSeconds: number;
}): { valid: boolean; errors: string[] } {
  const { words, expectedTokens, durationSeconds } = options;
  const errors: string[] = [];

  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    errors.push("Audio duration must be positive before validating alignment.");
  }

  if (words.length === 0) {
    errors.push("Alignment produced zero timed words.");
    return { valid: false, errors };
  }

  if (words.length !== expectedTokens.length) {
    errors.push(
      `Word alignment coverage mismatch: expected ${expectedTokens.length} words, got ${words.length}.`
    );
  }

  let prevStart = -1;
  let prevEnd = 0;

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w) continue;
    if (!w.word || w.word.trim().length === 0) {
      errors.push(`Word ${i} has empty text.`);
    }
    if (!Number.isFinite(w.start) || !Number.isFinite(w.end)) {
      errors.push(`Word ${i} ("${w.word}") has non-finite timestamps.`);
      continue;
    }
    if (w.start < 0) {
      errors.push(`Word ${i} ("${w.word}") has negative start time (${w.start}s).`);
    }
    if (w.end <= w.start) {
      errors.push(`Word ${i} ("${w.word}") must satisfy start < end (${w.start} >= ${w.end}).`);
    }
    if (w.end > durationSeconds + 0.05) {
      errors.push(
        `Word ${i} ("${w.word}") end (${w.end}s) exceeds audio duration (${durationSeconds}s).`
      );
    }
    if (w.start < prevStart || w.start < prevEnd - 0.05) {
      errors.push(
        `Word ${i} ("${w.word}") timestamp (${w.start}s) moves backward before previous word (${prevEnd}s).`
      );
    }
    const expectedTok = expectedTokens[i];
    if (expectedTok && normalizeWordForMatch(w.word) !== expectedTok.matchKey) {
      errors.push(
        `Word ${i} mismatch: expected "${expectedTok.word}", got "${w.word}".`
      );
    }

    prevStart = w.start;
    prevEnd = w.end;
  }

  return { valid: errors.length === 0, errors };
}

export function annotateWordsWithCaptionStructure(
  words: AlignedWordTiming[],
  explicitHighlightWords?: readonly string[]
): AlignedWordTiming[] {
  const explicitSet = new Set(
    (explicitHighlightWords ?? [])
      .flatMap((w) => w.split(/\s+/))
      .map((w) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
      .filter((w) => w.length >= 2)
  );
  const stopSet = new Set([
    "the", "and", "for", "with", "that", "this", "from", "into", "your", "their", "have", "were", "what", "when", "why",
  ]);

  let sentenceId = 1;
  let captionGroupId = 1;
  let groupLen = 0;

  return words.map((w, idx) => {
    const prev = idx > 0 ? words[idx - 1] : undefined;
    const prevText = prev?.word.trim() ?? "";
    const prevEndedSentence = /[.!?؟۔।]+$/.test(prevText);
    const prevClauseBreak = /[,;:،؛]+$/.test(prevText);
    const gap = prev ? w.start - prev.end : 0;

    if (prevEndedSentence) {
      sentenceId += 1;
    }

    if (
      idx > 0 &&
      (prevEndedSentence ||
        gap >= 0.35 ||
        groupLen >= 4 ||
        (prevClauseBreak && groupLen >= 2))
    ) {
      captionGroupId += 1;
      groupLen = 0;
    }
    groupLen += 1;

    const clean = w.word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    const isHighlight = Boolean(
      /\d/.test(w.word) ||
        (clean && explicitSet.has(clean)) ||
        /[!؟]$/.test(w.word.trim()) ||
        (clean.length >= 7 && !stopSet.has(clean))
    );

    return {
      ...w,
      sentenceId,
      captionGroupId,
      highlight: isHighlight,
    };
  });
}

export async function generateWordLevelAlignment(options: {
  normalizedScript: string;
  language: string;
  audioBuffer: Buffer;
  format: "wav" | "mp3";
  durationSeconds: number;
  edgeWordEvents?: EdgeWordBoundaryEvent[];
  highlightWords?: readonly string[];
}): Promise<WordAlignmentResult> {
  const scriptTokens = tokenizeScriptWords(options.normalizedScript);
  const warnings: string[] = [];

  if (scriptTokens.length === 0) {
    return {
      language: options.language,
      duration_seconds: options.durationSeconds,
      words: [],
      alignmentStatus: "failed",
      alignmentProvider: "none",
      warnings,
      validationErrors: ["Script contains no spoken words to align."],
    };
  }

  let providerSpans: ProviderWordSpan[] = [];
  let alignmentProvider = "none";

  // 1. Prefer Edge TTS native WordBoundary events when density matches the script
  if (
    options.edgeWordEvents &&
    options.edgeWordEvents.length >= Math.max(1, Math.floor(scriptTokens.length * 0.65))
  ) {
    providerSpans = options.edgeWordEvents
      .filter((e) => e.text && e.text.trim().length > 0)
      .map((e) => ({
        word: e.text.trim(),
        start: e.start,
        end: e.end,
        confidence: 1.0,
        source: "edge_word_boundary" as const,
      }));
    alignmentProvider = "edge_tts:word_boundary";
  }

  // 2. Otherwise use Groq Whisper (primary acoustic aligner, with transient retry)
  if (providerSpans.length === 0) {
    try {
      const groqResult = await extractWhisperGroqWithRetry({
        audioBuffer: options.audioBuffer,
        format: options.format,
        language: options.language,
      });
      providerSpans = groqResult.spans;
      alignmentProvider = groqResult.providerName;
    } catch (groqErr) {
      warnings.push(
        groqErr instanceof Error
          ? `Groq Whisper fallback triggered: ${groqErr.message}`
          : "Groq Whisper unavailable; attempting local Whisper fallback."
      );
      try {
        const localResult = await extractLocalWhisperWordSpans({
          audioBuffer: options.audioBuffer,
          format: options.format,
          language: options.language,
        });
        providerSpans = localResult.spans;
        alignmentProvider = localResult.providerName;
      } catch (localErr) {
        return {
          language: options.language,
          duration_seconds: options.durationSeconds,
          words: [],
          alignmentStatus: "failed",
          alignmentProvider: "unavailable",
          warnings,
          validationErrors: [
            localErr instanceof Error
              ? `Real word alignment failed: ${localErr.message}`
              : "Real word alignment failed across all providers.",
          ],
        };
      }
    }
  }

  const reconciled = reconcileTokensWithProviderSpans({
    scriptTokens,
    providerSpans,
    durationSeconds: options.durationSeconds,
  });

  const combinedWarnings = [...warnings, ...reconciled.warnings];
  const validation = validateWordTimings({
    words: reconciled.words,
    expectedTokens: scriptTokens,
    durationSeconds: options.durationSeconds,
  });

  if (!validation.valid || reconciled.matchedRatio < 0.7) {
    if (reconciled.matchedRatio < 0.7) {
      validation.errors.push(
        `Acoustic alignment coverage too low (${Math.round(reconciled.matchedRatio * 100)}%).`
      );
    }
    return {
      language: options.language,
      duration_seconds: options.durationSeconds,
      words: reconciled.words,
      alignmentStatus: "failed",
      alignmentProvider,
      warnings: combinedWarnings,
      validationErrors: validation.errors,
    };
  }

  const annotatedWords = annotateWordsWithCaptionStructure(
    reconciled.words,
    options.highlightWords
  );

  const alignmentStatus =
    reconciled.matchedRatio < 0.88 || combinedWarnings.length > 0
      ? "review_required"
      : "completed";

  return {
    language: options.language,
    duration_seconds: options.durationSeconds,
    words: annotatedWords,
    alignmentStatus,
    alignmentProvider,
    warnings: combinedWarnings,
    validationErrors: [],
  };
}
