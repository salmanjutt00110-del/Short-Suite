import { z } from "zod";

export const VoiceGenerateRequestSchema = z.object({
  videoId: z.string().uuid("A valid video project ID is required."),
  voiceId: z.string().trim().min(1).max(100),
  speechRate: z.number().min(0.7).max(1.4).default(1.0),
  scriptOverride: z.string().trim().min(15).max(3500).optional(),
  reason: z.string().trim().max(120).optional(),
});

export const VoicePreviewRequestSchema = z.object({
  voiceId: z.string().trim().min(1).max(100),
  speechRate: z.number().min(0.7).max(1.4).default(1.0),
  sampleText: z.string().trim().min(5).max(320).optional(),
});

export const VoiceApproveRequestSchema = z.object({
  voiceGenerationId: z.string().uuid("A valid voice generation ID is required."),
  approve: z.boolean().default(true),
});
