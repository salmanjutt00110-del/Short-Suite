import { z } from "zod";
import { CAPTION_STYLES } from "@/config/captions";
import { ALL_MUSIC_MOODS } from "@/config/music";
import { LEGACY_SFX_ALIASES, STUDIO_SFX_CATALOG } from "@/config/sfx";

const CAPTION_STYLE_IDS = [
  CAPTION_STYLES[0]!.id,
  ...CAPTION_STYLES.slice(1).map((c) => c.id),
  "bold-black-box",
  "punch-focus",
] as [string, ...string[]];
const MUSIC_MOOD_VALUES = ALL_MUSIC_MOODS as unknown as [string, ...string[]];
const SFX_KEYS = [
  ...STUDIO_SFX_CATALOG.map((s) => s.key),
  ...Object.keys(LEGACY_SFX_ALIASES),
] as [string, ...string[]];

export const AudioRecommendSchema = z.object({
  videoId: z.string().uuid(),
  preferredMood: z.enum(MUSIC_MOOD_VALUES).optional(),
});

export const SfxGenerateCuesSchema = z.object({
  videoId: z.string().uuid(),
  voiceGenerationId: z.string().uuid().optional(),
  enabled: z.boolean().default(true),
  maxCues: z.number().int().min(1).max(16).default(8),
  minSpacingSeconds: z.number().min(0.8).max(6).default(1.6),
  defaultVolume: z.number().min(0.05).max(0.85).default(0.36),
});

export const SfxCueInputSchema = z.object({
  id: z.string().uuid().optional(),
  sceneNumber: z.number().int().min(1).max(40).nullable().optional(),
  sfxKey: z.enum(SFX_KEYS),
  startSeconds: z.number().min(0).max(300),
  volume: z.number().min(0).max(1).default(0.35),
  fadeInMs: z.number().int().min(0).max(1000).default(20),
  fadeOutMs: z.number().int().min(0).max(1500).default(80),
  cueType: z.string().min(1).max(40).default("transition"),
  targetEvent: z.string().min(1).max(80).default("manual_cue"),
  reason: z.string().max(240).default(""),
  approvalStatus: z.enum(["suggested", "approved", "removed"]).default("approved"),
});

export const DuckingSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  intensity: z.enum(["subtle", "balanced", "strong"]).default("balanced"),
  musicVolume: z.number().min(0).max(1).default(0.25),
  voiceVolume: z.number().min(0.5).max(1.5).default(1.0),
  sfxVolume: z.number().min(0).max(1.2).default(0.75),
  fadeInSeconds: z.number().min(0).max(5).default(0.6),
  fadeOutSeconds: z.number().min(0).max(6).default(1.2),
  musicTrimStartSeconds: z.number().min(0).max(600).default(0),
  musicTrimEndSeconds: z.number().min(0.5).max(600).nullable().default(null),
  targetLufs: z.number().min(-20).max(-9).default(-14),
  truePeakLimitDb: z.number().min(-3).max(-0.5).default(-1.5),
});

export const AudioMixPreviewSchema = z.object({
  videoId: z.string().uuid(),
  voiceGenerationId: z.string().uuid().optional(),
  musicAssetId: z.string().uuid().nullable().default(null),
  musicMuted: z.boolean().default(false),
  autoSfxEnabled: z.boolean().default(true),
  mood: z.enum(MUSIC_MOOD_VALUES).optional(),
  mixSettings: DuckingSettingsSchema.default({
    enabled: true,
    intensity: "balanced",
    musicVolume: 0.25,
    voiceVolume: 1.0,
    sfxVolume: 0.75,
    fadeInSeconds: 0.6,
    fadeOutSeconds: 1.2,
    musicTrimStartSeconds: 0,
    musicTrimEndSeconds: null,
    targetLufs: -14,
    truePeakLimitDb: -1.5,
  }),
  sfxCues: z.array(SfxCueInputSchema).max(20).optional(),
});

export const CaptionSettingsInputSchema = z.object({
  styleId: z.enum(CAPTION_STYLE_IDS),
  displayMode: z
    .enum(["word_by_word", "phrase_by_phrase", "sentence_by_sentence"])
    .default("word_by_word"),
  animationPreset: z
    .enum([
      "pop-in",
      "soft-scale",
      "fade-in",
      "slide-up",
      "keyword-highlight",
      "underline-reveal",
      "subtle-glow",
      "sentence-transition",
    ])
    .default("pop-in"),
  animationSpeed: z.enum(["slow", "normal", "snappy"]).default("normal"),
  animationIntensity: z.enum(["subtle", "balanced", "punchy"]).default("balanced"),
  fontSizePx: z.number().int().min(32).max(96).default(56),
  positionZone: z.enum(["upper-mid", "center", "lower-third"]).default("lower-third"),
  maxWordsPerLine: z.union([z.literal(3), z.literal(4), z.literal(5)]).default(4),
  uppercase: z.boolean().default(true),
  highlightColorOverride: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .nullable()
    .optional(),
  highlightIntensity: z.enum(["low", "balanced", "high"]).default("balanced"),
  outlineStrength: z.number().min(0.4).max(2.0).default(1.0),
  glowStrength: z.number().min(0).max(2.0).default(1.0),
  shadowStrength: z.number().min(0).max(2.0).default(1.0),
});

export const CaptionRecommendSchema = z.object({
  videoId: z.string().uuid(),
});

export const CaptionPreviewSchema = z.object({
  videoId: z.string().uuid(),
  voiceGenerationId: z.string().uuid().optional(),
  captionSettings: CaptionSettingsInputSchema,
});

export const CaptionApproveSchema = z.object({
  videoId: z.string().uuid(),
  voiceGenerationId: z.string().uuid().optional(),
  captionTrackId: z.string().uuid().optional(),
  captionSettings: CaptionSettingsInputSchema,
  saveAsDefault: z.boolean().default(false),
});

export const Phase06ApproveSchema = z.object({
  videoId: z.string().uuid(),
  voiceGenerationId: z.string().uuid().optional(),
  audioMixId: z.string().uuid(),
  captionTrackId: z.string().uuid(),
  mood: z.enum(MUSIC_MOOD_VALUES).optional(),
  saveDefaults: z.boolean().default(false),
});
