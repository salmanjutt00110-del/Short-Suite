import { z } from "zod";
import { CAPTION_STYLES } from "@/config/captions";
import { MVP_CATEGORIES } from "@/config/categories";
import { ALL_MUSIC_MOODS } from "@/config/music";

export const MVP_CATEGORY_IDS = MVP_CATEGORIES.map((c) => c.id) as [
  string,
  ...string[],
];

export const SUPPORTED_SCRIPT_LANGUAGES = [
  "English",
  "Spanish",
  "Arabic",
  "French",
  "German",
  "Hindi",
  "Urdu",
] as const;

export const SUPPORTED_SCRIPT_DURATIONS = [30, 40, 50, 60] as const;

export const CAPTION_STYLE_IDS = [
  "kinetic-pro",
  ...CAPTION_STYLES.map((c) => c.id),
  "bold-black-box",
] as [string, ...string[]];

const MUSIC_MOOD_LIST = ALL_MUSIC_MOODS as unknown as [string, ...string[]];

export const ScriptGenerationRequestSchema = z.object({
  topic: z
    .string()
    .trim()
    .min(6, "Topic must be at least 6 characters long.")
    .max(500, "Topic must be 500 characters or fewer."),
  customPrompt: z
    .string()
    .trim()
    .max(600, "Custom prompt must be 600 characters or fewer.")
    .optional(),
  category: z.string().trim().min(2).max(80).default("auto"),
  durationSeconds: z
    .union([z.literal(30), z.literal(40), z.literal(50), z.literal(60)])
    .default(40),
  language: z.enum(SUPPORTED_SCRIPT_LANGUAGES).default("English"),
  voicePreference: z.string().trim().min(1).max(80).default("am_michael"),
  captionPreference: z.enum(CAPTION_STYLE_IDS).default("kinetic-pro"),
  musicMood: z.enum(MUSIC_MOOD_LIST).default("Epic"),
  videoId: z.string().uuid().optional(),
});

export type ScriptGenerationRequest = z.infer<
  typeof ScriptGenerationRequestSchema
>;

export const GeneratedSceneSchema = z.object({
  scene_number: z.number().int().min(1).max(20),
  narration_text: z.string().trim().min(4).max(800),
  estimated_duration: z.number().min(1.5).max(30),
  visual_description: z.string().trim().min(4).max(500),
  primary_search_keywords: z.array(z.string().trim().min(1).max(80)).min(1).max(6),
  alternative_search_keywords: z
    .array(z.string().trim().min(1).max(80))
    .min(1)
    .max(6),
  preferred_media_type: z.enum(["video", "image"]),
  caption_highlight_words: z.array(z.string().trim().min(1).max(50)).min(1).max(8),
  transition_suggestion: z.string().trim().min(2).max(80),
  shot_type: z
    .enum([
      "wide_establishing",
      "medium_action",
      "closeup_detail",
      "slow_motion",
      "tracking_shot",
      "environment",
      "cutaway",
    ])
    .optional(),
});

export type GeneratedScene = z.infer<typeof GeneratedSceneSchema>;

export const GeneratedScriptSchema = z.object({
  video_title: z.string().trim().min(3).max(200),
  topic: z.string().trim().min(3).max(500),
  category: z.string().trim().min(2).max(80),
  language: z.enum(SUPPORTED_SCRIPT_LANGUAGES),
  duration_seconds: z.number().int().min(15).max(95),
  hook: z.string().trim().min(5).max(320),
  complete_script: z.string().trim().min(25).max(3200),
  estimated_word_count: z.number().int().min(15).max(400),
  scenes: z.array(GeneratedSceneSchema).min(3).max(16),
  ending_cta: z.string().trim().min(3).max(280),
  suggested_titles: z.array(z.string().trim().min(3).max(160)).min(1).max(8),
  suggested_description: z.string().trim().min(8).max(600),
  suggested_hashtags: z.array(z.string().trim().min(2).max(50)).min(2).max(15),
});

export type GeneratedScript = z.infer<typeof GeneratedScriptSchema>;

/**
 * Groq-compatible JSON Schema (strict structured output for openai/gpt-oss-120b).
 * Uses only JSON Schema Draft-07 subset supported by Groq Structured Outputs
 * (type, properties, required, additionalProperties: false, enum, items).
 */
export const GROQ_SCRIPT_RESPONSE_FORMAT = {
  type: "json_schema" as const,
  json_schema: {
    name: "shortsuite_script_response",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: [
        "video_title",
        "topic",
        "category",
        "language",
        "duration_seconds",
        "hook",
        "complete_script",
        "estimated_word_count",
        "ending_cta",
        "suggested_titles",
        "suggested_description",
        "suggested_hashtags",
        "scenes",
      ],
      properties: {
        video_title: { type: "string" },
        topic: { type: "string" },
        category: { type: "string" },
        language: { type: "string" },
        duration_seconds: { type: "integer" },
        hook: { type: "string" },
        complete_script: { type: "string" },
        estimated_word_count: { type: "integer" },
        ending_cta: { type: "string" },
        suggested_titles: { type: "array", items: { type: "string" } },
        suggested_description: { type: "string" },
        suggested_hashtags: { type: "array", items: { type: "string" } },
        scenes: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: [
              "scene_number",
              "narration_text",
              "estimated_duration",
              "visual_description",
              "primary_search_keywords",
              "alternative_search_keywords",
              "preferred_media_type",
              "caption_highlight_words",
              "transition_suggestion",
            ],
            properties: {
              scene_number: { type: "integer" },
              narration_text: { type: "string" },
              estimated_duration: { type: "number" },
              visual_description: { type: "string" },
              primary_search_keywords: { type: "array", items: { type: "string" } },
              alternative_search_keywords: { type: "array", items: { type: "string" } },
              preferred_media_type: { type: "string", enum: ["video", "image"] },
              caption_highlight_words: { type: "array", items: { type: "string" } },
              transition_suggestion: { type: "string" },
            },
          },
        },
      },
    },
  },
};

export const GROQ_SCENES_RESPONSE_FORMAT = {
  type: "json_schema" as const,
  json_schema: {
    name: "shortsuite_scenes_response",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["scenes"],
      properties: {
        scenes: GROQ_SCRIPT_RESPONSE_FORMAT.json_schema.schema.properties.scenes,
      },
    },
  },
};

const VALID_SHOT_TYPES = new Set([
  "wide_establishing",
  "medium_action",
  "closeup_detail",
  "slow_motion",
  "tracking_shot",
  "environment",
  "cutaway",
]);
const SHOT_TYPE_CYCLE = [
  "wide_establishing",
  "medium_action",
  "closeup_detail",
  "slow_motion",
  "tracking_shot",
  "environment",
  "cutaway",
] as const;

function coerceStringArray(val: unknown, maxLen: number): string[] | undefined {
  if (Array.isArray(val)) {
    const cleaned = val
      .map((item) => (typeof item === "string" ? item.trim() : String(item ?? "").trim()))
      .filter((s) => s.length > 0)
      .slice(0, maxLen);
    return cleaned.length > 0 ? cleaned : undefined;
  }
  if (typeof val === "string" && val.trim().length > 0) {
    const split = val
      .split(/[,|\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .slice(0, maxLen);
    return split.length > 0 ? split : undefined;
  }
  return undefined;
}

function coercePositiveNumber(val: unknown): number | undefined {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const n = Number(val.trim());
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

/**
 * Normalizes minor LLM synonym variations and numeric string drift cleanly
 * without fabricating missing scenes or narration content.
 */
function normalizeSceneObject(rawScene: unknown, index: number): unknown {
  if (!rawScene || typeof rawScene !== "object" || Array.isArray(rawScene)) {
    return rawScene;
  }
  const src = rawScene as Record<string, unknown>;
  const obj: Record<string, unknown> = { ...src };

  const num = coercePositiveNumber(obj.scene_number);
  obj.scene_number = num && num >= 1 ? Math.round(num) : index + 1;

  const estDur = coercePositiveNumber(obj.estimated_duration);
  if (estDur !== undefined) {
    obj.estimated_duration = Math.max(1.5, Math.min(30, Number(estDur.toFixed(2))));
  }

  if (typeof obj.preferred_media_type === "string") {
    const norm = obj.preferred_media_type.trim().toLowerCase();
    if (["image", "photo", "picture", "still", "photography"].includes(norm)) {
      obj.preferred_media_type = "image";
    } else if (["video", "clip", "footage", "video_clip", "motion"].includes(norm)) {
      obj.preferred_media_type = "video";
    }
  }

  const primaryKeywords = coerceStringArray(obj.primary_search_keywords, 6);
  if (primaryKeywords) {
    obj.primary_search_keywords = primaryKeywords;
  }

  const altKeywords = coerceStringArray(obj.alternative_search_keywords, 6);
  if (altKeywords) {
    obj.alternative_search_keywords = altKeywords;
  } else if (primaryKeywords) {
    obj.alternative_search_keywords = primaryKeywords.slice(0, 2);
  }

  const highlights = coerceStringArray(obj.caption_highlight_words, 8);
  if (highlights) {
    obj.caption_highlight_words = highlights;
  }

  if (typeof obj.transition_suggestion !== "string" || obj.transition_suggestion.trim().length < 2) {
    obj.transition_suggestion = "quick cut";
  } else {
    obj.transition_suggestion = obj.transition_suggestion.trim().slice(0, 80);
  }

  if (typeof obj.visual_description === "string") {
    obj.visual_description = obj.visual_description.trim().slice(0, 500);
  }
  if (typeof obj.narration_text === "string") {
    obj.narration_text = obj.narration_text.trim().slice(0, 800);
  }

  if (typeof obj.shot_type !== "string" || !VALID_SHOT_TYPES.has(obj.shot_type.trim())) {
    obj.shot_type = SHOT_TYPE_CYCLE[index % SHOT_TYPE_CYCLE.length];
  } else {
    obj.shot_type = obj.shot_type.trim();
  }

  return obj;
}

/**
 * Extracts a balanced top-level JSON object from raw LLM completion text and
 * validates it strictly against GeneratedScriptSchema.
 */
export function extractJsonObjectFromText(rawText: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    return { ok: false, error: "AI response did not contain a valid JSON object." };
  }

  const jsonSlice = cleaned.slice(start, end + 1).replace(/,\s*([}\]])/g, "$1");
  try {
    return { ok: true, value: JSON.parse(jsonSlice) };
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON syntax from provider: ${
        err instanceof Error ? err.message : "parse error"
      }`,
    };
  }
}

export function parseAndValidateGeneratedScript(
  rawText: string,
  fallbackDefaults: {
    topic: string;
    category: string;
    language: (typeof SUPPORTED_SCRIPT_LANGUAGES)[number];
    durationSeconds: number;
  }
): { ok: true; data: GeneratedScript } | { ok: false; error: string } {
  const extracted = extractJsonObjectFromText(rawText);
  if (!extracted.ok) {
    return extracted;
  }

  let parsed = extracted.value;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "AI JSON root must be an object." };
  }

  // Unwrap single wrapper key (e.g. { "script": { ... } } or { "data": { ... } }) when appropriate
  const top = parsed as Record<string, unknown>;
  if (!("scenes" in top) && !("complete_script" in top)) {
    const inner = top.script ?? top.data ?? top.result;
    if (inner && typeof inner === "object" && !Array.isArray(inner) && "scenes" in inner) {
      parsed = inner;
    }
  }

  const candidate = { ...(parsed as Record<string, unknown>) };
  candidate.topic =
    typeof candidate.topic === "string" && candidate.topic.trim().length >= 3
      ? candidate.topic.trim().slice(0, 500)
      : fallbackDefaults.topic;
  candidate.category = fallbackDefaults.category;
  candidate.language = fallbackDefaults.language;

  const coercedDur = coercePositiveNumber(candidate.duration_seconds);
  candidate.duration_seconds = coercedDur
    ? Math.max(15, Math.min(95, Math.round(coercedDur)))
    : fallbackDefaults.durationSeconds;

  if (typeof candidate.video_title === "string") {
    candidate.video_title = candidate.video_title.trim().slice(0, 200);
  }
  if (typeof candidate.hook === "string") {
    candidate.hook = candidate.hook.trim().slice(0, 320);
  }
  if (typeof candidate.complete_script === "string") {
    candidate.complete_script = candidate.complete_script.trim().slice(0, 3200);
  }
  if (typeof candidate.ending_cta === "string") {
    candidate.ending_cta = candidate.ending_cta.trim().slice(0, 280);
  }
  if (typeof candidate.suggested_description === "string") {
    candidate.suggested_description = candidate.suggested_description.trim().slice(0, 600);
  }

  const titles = coerceStringArray(candidate.suggested_titles, 8);
  if (titles) {
    candidate.suggested_titles = titles.map((t) => t.slice(0, 160));
  }

  const hashtags = coerceStringArray(candidate.suggested_hashtags, 15);
  if (hashtags) {
    candidate.suggested_hashtags = hashtags
      .map((tag) => {
        const clean = tag.replace(/\s+/g, "");
        const prefixed = clean.startsWith("#") ? clean : `#${clean}`;
        return prefixed.slice(0, 50);
      })
      .filter((t) => t.length >= 2);
  }

  if (Array.isArray(candidate.scenes)) {
    candidate.scenes = candidate.scenes.slice(0, 16).map((sc, i) => normalizeSceneObject(sc, i));
  }

  if (typeof candidate.complete_script === "string") {
    const words = candidate.complete_script.trim().split(/\s+/).filter(Boolean).length;
    const rawCount = coercePositiveNumber(candidate.estimated_word_count);
    candidate.estimated_word_count = rawCount && rawCount >= 15 ? Math.round(rawCount) : words;
  }

  const validated = GeneratedScriptSchema.safeParse(candidate);
  if (!validated.success) {
    const firstIssue = validated.error.issues[0];
    return {
      ok: false,
      error: `Schema validation failed at ${
        firstIssue?.path.join(".") || "root"
      }: ${firstIssue?.message || "invalid field"}`,
    };
  }

  return { ok: true, data: validated.data };
}

export function parseAndValidateScenesOnly(
  rawText: string
): { ok: true; scenes: GeneratedScene[] } | { ok: false; error: string } {
  const extracted = extractJsonObjectFromText(rawText);
  if (!extracted.ok) {
    return { ok: false, error: extracted.error };
  }

  const parsed = extracted.value;
  if (
    parsed &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    Array.isArray((parsed as { scenes?: unknown[] }).scenes)
  ) {
    (parsed as { scenes: unknown[] }).scenes = (
      parsed as { scenes: unknown[] }
    ).scenes
      .slice(0, 16)
      .map((sc, i) => normalizeSceneObject(sc, i));
  }

  const valid = ScenesOnlyResponseSchema.safeParse(parsed);
  if (!valid.success) {
    const first = valid.error.issues[0];
    return {
      ok: false,
      error: `Invalid scene schema at ${first?.path.join(".") || "scenes"}: ${
        first?.message ?? "invalid field"
      }`,
    };
  }
  return { ok: true, scenes: valid.data.scenes };
}

export const SceneGenerationRequestSchema = z.object({
  videoId: z.string().uuid(),
  completeScript: z.string().trim().min(25).max(3200),
  category: z.string().trim().min(2).max(80).default("auto"),
  language: z.enum(SUPPORTED_SCRIPT_LANGUAGES).default("English"),
  durationSeconds: z
    .union([z.literal(30), z.literal(40), z.literal(50), z.literal(60)])
    .default(40),
  topic: z.string().trim().min(6).max(500).optional(),
});

export const ScenesOnlyResponseSchema = z.object({
  scenes: z.array(GeneratedSceneSchema).min(3).max(16),
});
