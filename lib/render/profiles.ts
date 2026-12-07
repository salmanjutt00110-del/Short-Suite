import { execFile } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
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
  maxBitrate: "5500k",
  bufsize: "11000k",
  keyframeIntervalFrames: 60,
  minDurationSeconds: 15,
  maxDurationSeconds: 65,
};

export interface DetectedVideoEncoder {
  encoder: "libx264" | "h264_nvenc" | "h264_qsv" | "h264_amf";
  hardwareAccelerated: boolean;
  reason: string;
}

let cachedFfmpegPath: string | null = null;

/**
 * Resolves the FFmpeg binary path across local dev, Vercel Fluid Compute, and Cloud Run.
 * Prefers explicit FFMPEG_PATH when valid, then bundled @ffmpeg-installer/ffmpeg, then PATH.
 */
export function resolveFfmpegBinary(): string {
  if (cachedFfmpegPath) return cachedFfmpegPath;

  const explicit = process.env.FFMPEG_PATH?.trim();
  if (explicit && (!path.isAbsolute(explicit) || fs.existsSync(/*turbopackIgnore: true*/ explicit))) {
    cachedFfmpegPath = explicit;
    return explicit;
  }

  try {
    const req = createRequire(/*turbopackIgnore: true*/ path.join(process.cwd(), "package.json"));
    const installer = req("@ffmpeg-installer/ffmpeg") as { path?: string };
    if (installer?.path && fs.existsSync(/*turbopackIgnore: true*/ installer.path)) {
      cachedFfmpegPath = installer.path;
      return installer.path;
    }
  } catch {
    // Fall through to system binary
  }

  cachedFfmpegPath = "ffmpeg";
  return cachedFfmpegPath;
}

/**
 * Probes real runtime encoder support cleanly; defaults to deterministic libx264 on CPU/Cloud Run/Vercel.
 */
export async function detectRuntimeVideoEncoder(
  ffmpegBin = resolveFfmpegBinary()
): Promise<DetectedVideoEncoder> {
  const forceCpu = process.env.SHORTSUITE_FORCE_CPU_ENCODER !== "false";
  if (forceCpu) {
    return {
      encoder: "libx264",
      hardwareAccelerated: false,
      reason: "Deterministic CPU libx264 baseline active for Vercel & Cloud Run quality parity.",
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
      // Try next encoder
    }
  }

  return {
    encoder: "libx264",
    hardwareAccelerated: false,
    reason: "Hardware acceleration unavailable on host; using verified libx264 software encoder.",
  };
}

/**
 * Niche-aware cinematic finishing filter chain (high contrast punch + crisp sharpness + soft dark vignette).
 */
export function resolveCategoryColorFilter(category: string): string {
  const c = category.toLowerCase();
  if (c.includes("luxury") || c.includes("car") || c.includes("auto") || c.includes("supercar")) {
    return "eq=contrast=1.09:brightness=-0.01:saturation=1.12,unsharp=5:5:0.48:3:3:0.0,vignette=PI/6.5";
  }
  if (c.includes("space") || c.includes("cosmos") || c.includes("scifi")) {
    return "eq=contrast=1.07:brightness=0.0:saturation=1.08,unsharp=5:5:0.35:3:3:0.0,vignette=PI/7";
  }
  if (c.includes("aesthetic") || c.includes("calm") || c.includes("lofi") || c.includes("dreamy")) {
    return "eq=contrast=1.04:brightness=0.01:saturation=1.05,vignette=PI/7.5";
  }
  if (c.includes("fact") || c.includes("science") || c.includes("tech")) {
    return "eq=contrast=1.06:brightness=0.01:saturation=1.07,unsharp=5:5:0.42:3:3:0.0,vignette=PI/7.2";
  }
  if (c.includes("podcast") || c.includes("mindset") || c.includes("interview")) {
    return "eq=contrast=1.04:brightness=0.01:saturation=1.03,vignette=PI/7";
  }
  // Motivational / fitness default: deep gritty contrast & crisp highlight pop
  return "eq=contrast=1.08:brightness=-0.015:saturation=1.07,unsharp=5:5:0.45:3:3:0.0,vignette=PI/6";
}

export type SceneMotionPreset =
  | "slow_push_in"
  | "controlled_pull_out"
  | "subtle_pan"
  | "punch_zoom"
  | "speed_ramp"
  | "native";

export type SceneTransitionKind =
  | "cut"
  | "flash"
  | "fade"
  | "dissolve"
  | "wipeleft"
  | "smoothleft"
  | "fadeblack";

export function isDynamicRampCategory(category: string): boolean {
  const c = category.toLowerCase();
  return /(luxury|car|supercar|auto|motivat|fitness|workout|sport|hype|viral)/.test(c);
}

export function selectMotionPresetForScene(options: {
  sceneIndex: number;
  mediaType: "video" | "image";
  requestedEffect?: string | null;
  category?: string;
}): SceneMotionPreset {
  const req = (options.requestedEffect || "").toLowerCase();
  if (options.mediaType === "image") {
    const cycle: SceneMotionPreset[] = ["slow_push_in", "controlled_pull_out", "subtle_pan", "punch_zoom"];
    return cycle[options.sceneIndex % cycle.length]!;
  }
  const cat = (options.category || "").toLowerCase();
  const isAutomotive = /(car|supercar|auto|luxury|racing|speed)/.test(cat);
  const isHighEnergy = isDynamicRampCategory(cat);

  if (req.includes("ramp")) return "speed_ramp";
  if (req.includes("punch")) return "punch_zoom";
  if (req.includes("push") || req.includes("zoom-in")) return "slow_push_in";
  if (req.includes("pull") || req.includes("zoom-out")) return "controlled_pull_out";
  if (req.includes("pan")) return "subtle_pan";

  if (isAutomotive) {
    const autoCycle: SceneMotionPreset[] = ["punch_zoom", "speed_ramp", "slow_push_in", "speed_ramp", "controlled_pull_out"];
    return autoCycle[options.sceneIndex % autoCycle.length]!;
  }
  if (isHighEnergy) {
    const energyCycle: SceneMotionPreset[] = ["punch_zoom", "slow_push_in", "speed_ramp", "controlled_pull_out"];
    return energyCycle[options.sceneIndex % energyCycle.length]!;
  }

  const calmCycle: SceneMotionPreset[] = ["slow_push_in", "subtle_pan", "controlled_pull_out"];
  return calmCycle[options.sceneIndex % calmCycle.length]!;
}

export function selectTransitionForScene(options: {
  sceneIndex: number;
  transitionSuggestion?: string | null;
  hasWhooshAtBoundary?: boolean;
  category?: string;
}): { kind: SceneTransitionKind; durationSec: number } {
  const sug = (options.transitionSuggestion || "").toLowerCase();
  const dynamic = isDynamicRampCategory(options.category || "");

  if (dynamic && (options.hasWhooshAtBoundary || sug.includes("flash") || sug.includes("whip") || options.sceneIndex % 2 === 0)) {
    return { kind: "flash", durationSec: 0.14 };
  }
  if (options.hasWhooshAtBoundary || sug.includes("wipe") || sug.includes("whip")) {
    return { kind: "smoothleft", durationSec: 0.18 };
  }
  if (sug.includes("dissolve")) {
    return { kind: "dissolve", durationSec: 0.2 };
  }
  if (sug.includes("fade") || sug.includes("cross")) {
    return { kind: "fade", durationSec: 0.18 };
  }
  if (options.sceneIndex % 3 === 0) {
    return { kind: "fade", durationSec: 0.16 };
  }
  return { kind: "cut", durationSec: 0 };
}
