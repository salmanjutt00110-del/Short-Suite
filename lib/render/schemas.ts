import { z } from "zod";

export const RenderCreateSchema = z.object({
  videoId: z.string().uuid(),
  packageId: z.string().uuid().optional(),
  idempotencyKey: z.string().trim().min(4).max(160).optional(),
});

export const WorkerCallbackSchema = z.object({
  renderId: z.string().uuid(),
  renderJobId: z.string().uuid(),
  status: z.enum([
    "preparing",
    "downloading_assets",
    "validating_manifest",
    "composing_video",
    "rendering_audio",
    "encoding",
    "verifying",
    "uploading",
    "completed",
    "failed",
    "cancelled",
  ]),
  stageStep: z.number().int().min(1).max(9),
  progress: z.number().int().min(0).max(100),
  message: z.string().min(1).max(400),
  telemetry: z.record(z.string(), z.unknown()).optional(),
  errorCode: z.string().max(80).optional(),
  safeErrorMessage: z.string().max(400).optional(),
});
