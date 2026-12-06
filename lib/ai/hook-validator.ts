import type { GeneratedScene, GeneratedScript } from "@/lib/ai/schemas";

export type HookArchetype =
  | "unexpected_fact"
  | "curiosity_gap"
  | "contradiction"
  | "powerful_statement"
  | "question"
  | "surprising_consequence";

export interface HookValidationResult {
  passed: boolean;
  score: number; // 0-100
  pattern: HookArchetype;
  patternLabel: string;
  estimatedHookSeconds: number;
  feedback: string;
  warnings: string[];
}

export interface ScriptValidationResult {
  passed: boolean;
  targetDurationSeconds: number;
  estimatedSpeechSeconds: number;
  wordCount: number;
  sceneCount: number;
  feedback: string;
  warnings: string[];
}

const FILLER_OPENERS = [
  /^(hey|hi|hello)\s+(guys|everyone|friends|there)/i,
  /^welcome back/i,
  /^in this video/i,
  /^today (i|we)('re| are|'ll| will) (talk|discuss|show)/i,
];

function classifyHookPattern(hook: string): { pattern: HookArchetype; label: string } {
  const lower = hook.toLowerCase().trim();
  if (lower.endsWith("?") || /^(why|how|what if|did you know|could|can)\b/.test(lower)) {
    return { pattern: "question", label: "Curiosity Question" };
  }
  if (/(beats|wrong|stop|never|isn't|aren't|doesn't|lie|myth|actually)/.test(lower)) {
    return { pattern: "contradiction", label: "Direct Contradiction" };
  }
  if (/(secret|hidden|nobody|most people don't|wait until|real reason)/.test(lower)) {
    return { pattern: "curiosity_gap", label: "Curiosity Gap" };
  }
  if (/(\d+%|million|billion|scientists|research|confirmed|study)/.test(lower)) {
    return { pattern: "unexpected_fact", label: "Unexpected Fact" };
  }
  if (/(destroy|collapse|cost|changed everything|inside|deadliest|fastest)/.test(lower)) {
    return { pattern: "surprising_consequence", label: "Surprising Consequence" };
  }
  return { pattern: "powerful_statement", label: "Powerful Statement" };
}

export function validateHookAndScript(options: {
  topic: string;
  script: GeneratedScript;
  targetDurationSeconds: number;
}): {
  hookValidation: HookValidationResult;
  scriptValidation: ScriptValidationResult;
} {
  const hookText = (options.script.hook || options.script.scenes[0]?.narration_text || "").trim();
  const hookWords = hookText.split(/\s+/).filter(Boolean);
  const warnings: string[] = [];

  // Natural TTS speed ~2.65 words/sec -> 3 seconds = ~8 words max ideally 4–12 words
  const estimatedHookSeconds = Number((Math.max(1.2, hookWords.length / 2.65)).toFixed(2));
  const { pattern, label } = classifyHookPattern(hookText);

  let score = 88;
  const hasFiller = FILLER_OPENERS.some((rx) => rx.test(hookText));
  if (hasFiller) {
    score -= 28;
    warnings.push("Avoid slow generic greeting openers in the first 3 seconds.");
  }

  if (hookWords.length < 4) {
    score -= 15;
    warnings.push("Hook is slightly too brief to build curiosity.");
  } else if (hookWords.length > 18) {
    score -= 14;
    warnings.push(`Hook runs ~${estimatedHookSeconds}s; tighten under 15 words for a <3.5s opener.`);
  } else if (estimatedHookSeconds <= 3.5) {
    score += 7;
  }

  // Check relevance to original topic keywords
  const topicWords = options.topic
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF\u0900-\u097F\s]/gi, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4);
  const fullLower = `${hookText} ${options.script.complete_script}`.toLowerCase();
  const matchedTopicTerms = topicWords.filter((w) => fullLower.includes(w));
  if (topicWords.length > 0 && matchedTopicTerms.length === 0) {
    score -= 10;
    warnings.push("Hook has low literal term overlap with topic; review opening alignment.");
  }

  score = Math.max(35, Math.min(99, score));
  const hookPassed = score >= 65 && !hasFiller;

  // Validate overall spoken script cadence vs selected duration (no fake stretching!)
  const totalWords = options.script.complete_script
    .split(/\s+/)
    .filter(Boolean).length;
  const estimatedSpeechSeconds = Number((totalWords / 2.55).toFixed(1));
  const scriptWarnings: string[] = [];
  const diff = Math.abs(estimatedSpeechSeconds - options.targetDurationSeconds);

  if (diff > 14) {
    scriptWarnings.push(
      `Natural narration pacing is ~${estimatedSpeechSeconds}s for ${totalWords} words vs ${options.targetDurationSeconds}s target.`
    );
  }
  if (options.script.scenes.length < 4) {
    scriptWarnings.push("Fewer than 4 visual scenes generated; add scenes for dynamic cuts.");
  }

  return {
    hookValidation: {
      passed: hookPassed,
      score,
      pattern,
      patternLabel: label,
      estimatedHookSeconds,
      feedback: hookPassed
        ? `Strong ${label.toLowerCase()} (~${estimatedHookSeconds}s) with immediate topic relevance.`
        : warnings[0] || "Hook strength below optimal retention threshold.",
      warnings,
    },
    scriptValidation: {
      passed: totalWords >= 20 && options.script.scenes.length >= 3,
      targetDurationSeconds: options.targetDurationSeconds,
      estimatedSpeechSeconds,
      wordCount: totalWords,
      sceneCount: options.script.scenes.length,
      feedback: `Natural pacing: ~${estimatedSpeechSeconds}s across ${options.script.scenes.length} visual scenes (${totalWords} words).`,
      warnings: scriptWarnings,
    },
  };
}

/**
 * Normalizes manual script edits into clean ordered scenes if user edited only text or scenes.
 */
export function calculateScenesDurationTotal(scenes: readonly GeneratedScene[]): number {
  return Number(
    scenes.reduce((sum, s) => sum + Math.max(1.5, Number(s.estimated_duration || 4)), 0).toFixed(2)
  );
}
