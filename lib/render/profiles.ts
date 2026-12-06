import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface RenderProfileSpec {
  id: "vertical-1080p-30fps";
  width: 1080;
  height: 1920;
  fps: 30;
  pixelFormat: "yuv420p";
  videoCodec: "h264";
  audioCodec: "aac";
  audioBitrate: "192k";
  audioSampleRate: 48000;
  audioChannels: 2;
  crf: number;
  maxBitrate: string;
  bufsize: string;
  keyframeIntervalFrames: 60;
  minDurationSeconds: 15;
  maxDurationSeconds: 65;
}

export const DEFAULT_RENDER_PROFILE: RenderProfileSpec = {
  id: "vertical-1080p-30fps",
  width: 1080,
  height: 1920,
  fps: 30,
  pixelFormat: "yuv420p",
  videoCodec: "h264",
  audioCodec: "aac",
  audioBitrate: "192k",
  audioSampleRate: 48000,
  audioChannels: 2,
  crf: 20,
  maxBitrate: "6500k",
  bufsize: "13000k",
  keyframeIntervalFrames: 60,
  minDurationSeconds: 15,
  maxDurationSeconds: 65,
};

export interface DetectedVideoEncoder {
  encoder: "libx264" | "h264_nvenc" | "h264_qsv" | "h264_amf";
  hardwareAccelerated: boolean;
  reason: string;
}

export function resolveFfmpegBinary(): string {
  return process.env.FFMPEG_PATH?.trim() || "ffmpeg";
}

/**
 * Probes real runtime encoder support instead of assuming a GPU is available.
 * Tests candidate hardware encoders on a tiny 2-frame synthetic clip and cleanly
 * falls back to software libx264 unless verified functional.
 */
export async function detectRuntimeVideoEncoder(
  ffmpegBin = resolveFfmpegBinary()
): Promise<DetectedVideoEncoder> {
  const forceCpu = process.env.SHORTSUITE_FORCE_CPU_ENCODER !== "false";
  if (forceCpu) {
    return {
      encoder: "libx264",
      hardwareAccelerated: false,
      reason: "Deterministic CPU libx264 baseline active for Cloud Run & quality parity.",
    };
  }

  let encoderList = "";
  try {
    const { stdout } = await execFileAsync(ffmpegBin, ["-hide_banner", "-encoders"], {
      timeout: 8000,
      windowsHide: true,
    });
    encoderList = stdout;
  } catch {
    return {
      encoder: "libx264",
      hardwareAccelerated: false,
      reason: "Encoder list unavailable; falling back to verified libx264 software encoder.",
    };
  }

  const hwCandidates: Array<DetectedVideoEncoder["encoder"]> = [
    "h264_nvenc",
    "h264_qsv",
    "h264_amf",
  ];

  for (const candidate of hwCandidates) {
    if (!encoderList.includes(candidate)) continue;
    try {
      await execFileAsync(
        ffmpegBin,
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-f",
          "lavfi",
          "-i",
          "color=c=black:s=64x64:d=0.07:r=30",
          "-c:v",
          candidate,
          "-f",
          "null",
          "-",
        ],
        { timeout: 6000, windowsHide: true }
      );
      return {
        encoder: candidate,
        hardwareAccelerated: true,
        reason: `Verified ${candidate} hardware encoder via live frame encode check.`,
      };
    } catch {
      // Driver or GPU absent; try next candidate
    }
  }

  return {
    encoder: "libx264",
    hardwareAccelerated: false,
    reason: "Hardware acceleration unavailable on host; using verified libx264 software encoder.",
  };
}

/**
 * Category-aware subtle finishing profile (never over-saturates or damages source media).
 */
export function resolveCategoryColorFilter(category: string): string {
  const c = category.toLowerCase();
  if (c.includes("space") || c.includes("cosmos") || c.includes("scifi")) {
    return "eq=contrast=1.06:brightness=-0.02:saturation=1.05";
  }
  if (c.includes("luxury") || c.includes("car") || c.includes("auto")) {
    return "eq=contrast=1.05:brightness=0.0:saturation=1.07";
  }
  if (c.includes("fact") || c.includes("science") || c.includes("tech")) {
    return "eq=contrast=1.03:brightness=0.01:saturation=1.03";
  }
  if (c.includes("podcast") || c.includes("mindset") || c.includes("interview")) {
    return "eq=contrast=1.02:brightness=0.01:saturation=1.01";
  }
  // Motivational / cinematic default: rich contrast, clean skin tones
  return "eq=contrast=1.05:brightness=-0.01:saturation=1.04";
}

export type SceneMotionPreset =
  | "slow_push_in"
  | "controlled_pull_out"
  | "subtle_pan"
  | "punch_zoom"
  | "native";

export type SceneTransitionKind =
  | "cut"
  | "fade"
  | "dissolve"
  | "wipeleft"
  | "smoothleft"
  | "fadeblack";

export function selectMotionPresetForScene(options: {
  sceneIndex: number;
  mediaType: "video" | "image";
  requestedEffect?: string | null;
}): SceneMotionPreset {
  const req = (options.requestedEffect || "").toLowerCase();
  if (options.mediaType === "image") {
    const cycle: SceneMotionPreset[] = ["slow_push_in", "controlled_pull_out", "subtle_pan"];
    return cycle[options.sceneIndex % cycle.length]!;
  }
  if (req.includes("push") || req.includes("zoom-in")) return "slow_push_in";
  if (req.includes("pull") || req.includes("zoom-out")) return "controlled_pull_out";
  if (req.includes("pan")) return "subtle_pan";
  if (req.includes("punch")) return "punch_zoom";
  // Selectively alternate gentle motion vs native motion so clips do not all zoom identically
  if (options.sceneIndex === 0) return "slow_push_in";
  if (options.sceneIndex % 3 === 1) return "native";
  if (options.sceneIndex % 3 === 2) return "controlled_pull_out";
  return "native";
}

export function selectTransitionForScene(options: {
  sceneIndex: number;
  transitionSuggestion?: string | null;
  hasWhooshAtBoundary?: boolean;
}): { kind: SceneTransitionKind; durationSec: number } {
  const sug = (options.transitionSuggestion || "").toLowerCase();
  if (options.hasWhooshAtBoundary || sug.includes("wipe") || sug.includes("whip")) {
    return { kind: "smoothleft", durationSec: 0.24 };
  }
  if (sug.includes("dissolve")) {
    return { kind: "dissolve", durationSec: 0.3 };
  }
  if (sug.includes("fade") || sug.includes("cross")) {
    return { kind: "fade", durationSec: 0.26 };
  }
  // Prefer crisp cuts interleaved with subtle dissolves/fades rather than spamming effects on every boundary
  if (options.sceneIndex % 3 === 0) {
    return { kind: "fade", durationSec: 0.22 };
  }
  return { kind: "cut", durationSec: 0 };
}
