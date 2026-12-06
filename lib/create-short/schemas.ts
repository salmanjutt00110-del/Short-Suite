import { z } from "zod";
import { CAPTION_STYLES } from "@/config/captions";
import type { CreateShortWizardOptions } from "@/types/shortsuite";

const CAPTION_STYLE_IDS = [
  CAPTION_STYLES[0]!.id,
  ...CAPTION_STYLES.slice(1).map((c) => c.id),
  "bold-black-box",
  "punch-focus",
] as [string, ...string[]];

export const WizardOptionsSchema = z.object({
  customPrompt: z.string().trim().max(600).optional(),
  reframeMode: z
    .enum(["auto", "smart_tracking", "center_crop", "preserve_framing"])
    .default("auto"),
  spokenLanguage: z
    .enum([
      "Auto-detect",
      "English",
      "Spanish",
      "Arabic",
      "French",
      "German",
      "Hindi",
      "Urdu",
    ])
    .default("Auto-detect"),
  autoApproveScript: z.boolean().default(true),
  autoMusic: z.boolean().default(true),
  autoSfx: z.boolean().default(true),
  autoTransitions: z.boolean().default(true),
  autoVisualStyle: z.boolean().default(true),
  captionSizePx: z.number().int().min(36).max(86).default(56),
  captionPosition: z.enum(["upper-mid", "center", "lower-third"]).default("lower-third"),
  glowStrength: z.number().min(0).max(2).default(1.0),
  shadowStrength: z.number().min(0.4).max(2).default(1.0),
  outlineStrength: z.number().min(0.4).max(2).default(1.0),
  animationSpeed: z.enum(["slow", "normal", "snappy"]).default("normal"),
  displayMode: z
    .enum(["word_by_word", "phrase_by_phrase", "sentence_by_sentence"])
    .default("word_by_word"),
});

export const DEFAULT_WIZARD_OPTIONS: CreateShortWizardOptions = {
  reframeMode: "auto",
  spokenLanguage: "Auto-detect",
  autoApproveScript: true,
  autoMusic: true,
  autoSfx: true,
  autoTransitions: true,
  autoVisualStyle: true,
  captionSizePx: 56,
  captionPosition: "lower-third",
  glowStrength: 1.0,
  shadowStrength: 1.0,
  outlineStrength: 1.0,
  animationSpeed: "normal",
  displayMode: "word_by_word",
};

export const CreateShortStartSchema = z.object({
  topic: z
    .string()
    .trim()
    .min(6, "Topic must be at least 6 characters long.")
    .max(500, "Topic must be 500 characters or fewer."),
  customPrompt: z.string().trim().max(600).optional(),
  durationSeconds: z.union([z.literal(30), z.literal(40), z.literal(50), z.literal(60)]).optional(),
  captionStyleId: z.enum(CAPTION_STYLE_IDS).optional(),
  highlightColor: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .nullable()
    .optional(),
  wizardOptions: WizardOptionsSchema.partial().optional(),
});

export const CreateShortSettingsPatchSchema = z.object({
  workflowStep: z.number().int().min(1).max(7).optional(),
  topic: z.string().trim().min(6).max(500).optional(),
  durationSeconds: z.union([z.literal(30), z.literal(40), z.literal(50), z.literal(60)]).optional(),
  captionStyleId: z.enum(CAPTION_STYLE_IDS).optional(),
  highlightColor: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .nullable()
    .optional(),
  detectedCategory: z.string().trim().min(2).max(80).optional(),
  wizardOptions: WizardOptionsSchema.partial().optional(),
});

export const CreateShortApproveSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  hook: z.string().trim().min(4).max(320).optional(),
  completeScript: z.string().trim().min(20).max(3200).optional(),
  endingCta: z.string().trim().min(3).max(280).optional(),
  detectedCategory: z.string().trim().min(2).max(80).optional(),
  scenes: z
    .array(
      z.object({
        sceneNumber: z.number().int().min(1).max(20),
        narration: z.string().trim().min(3).max(800),
      })
    )
    .optional(),
});
