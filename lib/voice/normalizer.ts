export interface ScriptToken {
  index: number;
  word: string;
  matchKey: string;
}

export interface NormalizedScriptResult {
  originalScript: string;
  normalizedScript: string;
  chunks: string[];
  tokens: ScriptToken[];
  wordCount: number;
  characterCount: number;
}

const LEADING_TRAILING_PUNCTUATION = /^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu;
const STRIP_COMBINING_HARAKAT = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;

/**
 * Produces a lowercase comparison key for a spoken token while preserving
 * Latin, Devanagari (Hindi combining matras `\p{M}`), and Urdu/Arabic letters.
 */
export function normalizeWordForMatch(token: string): string {
  const trimmed = token
    .trim()
    .replace(/[’‘]/g, "'")
    .replace(LEADING_TRAILING_PUNCTUATION, "");

  return trimmed
    .replace(STRIP_COMBINING_HARAKAT, "")
    .normalize("NFKC")
    .toLowerCase();
}

/**
 * Normalizes a script for TTS synthesis while keeping `originalScript` intact
 * and preserving sentence punctuation, numbers, Urdu/Arabic/Hindi Unicode.
 */
export function normalizeScriptText(rawScript: string): string {
  return rawScript
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    // Strip markdown wrappers without altering spoken words
    .replace(/[*_`~#]+/g, "")
    // Convert typographic quotes/dashes cleanly for TTS engines
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\u00A0/g, " ")
    // Remove only zero-width non-joiner noise at boundaries? Keep \u200C inside words!
    .replace(/[\u200B\uFEFF]/g, "")
    // Collapse horizontal whitespace while keeping paragraph breaks clear
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/ ?\n ?/g, "\n")
    // Collapse exaggerated dots (....) into clean ellipsis or period pause
    .replace(/\.{4,}/g, "...")
    .trim();
}

/**
 * Extracts spoken word tokens from normalized text for deterministic alignment
 * validation. Tokens containing only standalone punctuation (like "-" or "—")
 * are excluded from word alignment count unless they contain letters/digits.
 */
export function tokenizeScriptWords(text: string): ScriptToken[] {
  const rawParts = text.split(/\s+/).filter(Boolean);
  const tokens: ScriptToken[] = [];

  for (const part of rawParts) {
    const matchKey = normalizeWordForMatch(part);
    if (!matchKey || !/[\p{L}\p{N}]/u.test(matchKey)) {
      continue;
    }
    tokens.push({
      index: tokens.length,
      word: part,
      matchKey,
    });
  }

  return tokens;
}

function splitLongSentence(sentence: string, maxChars: number): string[] {
  if (sentence.length <= maxChars) return [sentence];

  // Try clause delimiters first
  const clauseParts = sentence
    .split(/(?<=[,;:\u060C\u2014])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (clauseParts.length > 1) {
    const merged: string[] = [];
    let current = "";
    for (const part of clauseParts) {
      const candidate = current ? `${current} ${part}` : part;
      if (candidate.length <= maxChars) {
        current = candidate;
      } else {
        if (current) merged.push(current);
        if (part.length <= maxChars) {
          current = part;
        } else {
          merged.push(...splitByWords(part, maxChars));
          current = "";
        }
      }
    }
    if (current) merged.push(current);
    return merged;
  }

  return splitByWords(sentence, maxChars);
}

function splitByWords(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) out.push(current);
      current = word;
    }
  }
  if (current) out.push(current);
  return out;
}

/**
 * Splits a normalized script along sentence boundaries into TTS-safe chunks
 * without breaking words or dropping content.
 */
export function chunkNormalizedScript(
  normalizedScript: string,
  maxChunkChars = 360
): string[] {
  if (!normalizedScript) return [];

  const paragraphs = normalizedScript
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const sentences: string[] = [];
  for (const para of paragraphs) {
    const parts = para
      .split(/(?<=[.!?\u06D4\u061F\u0964])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      sentences.push(...splitLongSentence(part, maxChunkChars));
    }
  }

  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length <= maxChunkChars) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = sentence;
    }
  }
  if (current) chunks.push(current);

  return chunks;
}

/**
 * Verifies chunking neither drops nor duplicates any token relative to the
 * normalized source script.
 */
export function verifyChunkIntegrity(
  normalizedScript: string,
  chunks: string[]
): boolean {
  const originalTokens = tokenizeScriptWords(normalizedScript);
  const chunkTokens = tokenizeScriptWords(chunks.join(" "));
  if (originalTokens.length !== chunkTokens.length) return false;

  for (let i = 0; i < originalTokens.length; i++) {
    const origTok = originalTokens[i];
    const chunkTok = chunkTokens[i];
    if (!origTok || !chunkTok || origTok.matchKey !== chunkTok.matchKey) {
      return false;
    }
  }
  return true;
}

export function prepareScriptForSpeech(
  rawScript: string,
  maxChunkChars = 360
): NormalizedScriptResult {
  const normalizedScript = normalizeScriptText(rawScript);
  const tokens = tokenizeScriptWords(normalizedScript);
  const chunks = chunkNormalizedScript(normalizedScript, maxChunkChars);

  if (!verifyChunkIntegrity(normalizedScript, chunks)) {
    throw new Error("Script chunk integrity check failed; cannot synthesize safely.");
  }

  return {
    originalScript: rawScript,
    normalizedScript,
    chunks,
    tokens,
    wordCount: tokens.length,
    characterCount: normalizedScript.length,
  };
}
