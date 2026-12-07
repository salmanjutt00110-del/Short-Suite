import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";
import { resolveFfmpegBinary } from "@/lib/render/profiles";

const execFileAsync = promisify(execFile);

export interface FfprobeStreamSummary {
  index: number;
  codec_type: string;
  codec_name: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  sample_rate?: string;
  channels?: number;
  bit_rate?: string;
  duration?: string;
}

export interface FfprobeRawJson {
  format?: {
    filename?: string;
    format_name?: string;
    duration?: string;
    size?: string;
    bit_rate?: string;
  };
  streams?: FfprobeStreamSummary[];
}

export interface FfprobeVerificationReport {
  verified: boolean;
  filePath: string;
  fileSizeBytes: number;
  sha256: string;
  container: string;
  videoCodec: string | null;
  audioCodec: string | null;
  width: number;
  height: number;
  fps: number;
  pixelFormat: string | null;
  durationSeconds: number;
  videoDurationSeconds: number | null;
  audioDurationSeconds: number | null;
  audioSampleRate: number | null;
  audioChannels: number | null;
  audioMeanVolumeDb: number | null;
  audioMaxVolumeDb: number | null;
  blackFrameSegments: number;
  failureReasons: string[];
  rawFfprobe: FfprobeRawJson;
}

let cachedFfprobePath: string | null = null;

export function resolveFfprobeBinary(): string {
  if (cachedFfprobePath) return cachedFfprobePath;

  const explicit = process.env.FFPROBE_PATH?.trim();
  if (explicit && (!path.isAbsolute(explicit) || fs.existsSync(/*turbopackIgnore: true*/ explicit))) {
    cachedFfprobePath = explicit;
    return explicit;
  }

  try {
    const req = createRequire(/*turbopackIgnore: true*/ path.join(process.cwd(), "package.json"));
    const installer = req("@ffprobe-installer/ffprobe") as { path?: string };
    if (installer?.path && fs.existsSync(/*turbopackIgnore: true*/ installer.path)) {
      cachedFfprobePath = installer.path;
      return installer.path;
    }
  } catch {
    // Fall through
  }

  const ffmpegBin = resolveFfmpegBinary();
  if (ffmpegBin.toLowerCase().endsWith("ffmpeg.exe")) {
    const sibling = `${ffmpegBin.slice(0, -10)}ffprobe.exe`;
    if (fs.existsSync(/*turbopackIgnore: true*/ sibling)) {
      cachedFfprobePath = sibling;
      return sibling;
    }
  } else if (ffmpegBin !== "ffmpeg") {
    const sibling = path.join(path.dirname(ffmpegBin), "ffprobe");
    if (fs.existsSync(/*turbopackIgnore: true*/ sibling)) {
      cachedFfprobePath = sibling;
      return sibling;
    }
  }

  cachedFfprobePath = "ffprobe";
  return cachedFfprobePath;
}

function parseFrameRate(rateStr: string | undefined): number {
  if (!rateStr) return 0;
  const parts = rateStr.split("/");
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Number((num / den).toFixed(3));
    }
  }
  const parsed = Number(rateStr);
  return Number.isFinite(parsed) ? Number(parsed.toFixed(3)) : 0;
}

export async function probeMediaFile(filePath: string): Promise<FfprobeRawJson> {
  const ffprobeBin = resolveFfprobeBinary();
  const { stdout } = await execFileAsync(
    ffprobeBin,
    ["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", filePath],
    { timeout: 25_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }
  );
  return JSON.parse(stdout) as FfprobeRawJson;
}

export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

async function analyzeAudioAndBlackFrames(
  ffmpegBin: string,
  filePath: string
): Promise<{ meanDb: number | null; maxDb: number | null; blackSegments: number }> {
  try {
    const { stderr } = await execFileAsync(
      ffmpegBin,
      [
        "-hide_banner",
        "-i",
        filePath,
        "-vf",
        "scale=160:284:flags=fast_bilinear,blackdetect=d=0.6:pix_th=0.04:pic_th=0.99",
        "-af",
        "volumedetect",
        "-f",
        "null",
        "-",
      ],
      { timeout: 45_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }
    );
    const meanMatch = stderr.match(/mean_volume:\s*(-?[\d.]+)\s*dB/i);
    const maxMatch = stderr.match(/max_volume:\s*(-?[\d.]+)\s*dB/i);
    const blackMatches = stderr.match(/black_start:/g) ?? [];
    return {
      meanDb: meanMatch ? Number(meanMatch[1]) : null,
      maxDb: maxMatch ? Number(maxMatch[1]) : null,
      blackSegments: blackMatches.length,
    };
  } catch {
    return { meanDb: null, maxDb: null, blackSegments: 0 };
  }
}

export async function verifyRenderedMp4(options: {
  filePath: string;
  minDurationSeconds: number;
  maxDurationSeconds: number;
  expectedWidth?: number;
  expectedHeight?: number;
  expectedFps?: number;
}): Promise<FfprobeVerificationReport> {
  const expectedWidth = options.expectedWidth ?? 1080;
  const expectedHeight = options.expectedHeight ?? 1920;
  const expectedFps = options.expectedFps ?? 30;
  const failureReasons: string[] = [];

  const stat = await fsp.stat(options.filePath).catch(() => null);
  if (!stat || !stat.isFile() || stat.size < 16_384) {
    throw new Error(
      `Rendered MP4 file missing or impossibly small (${stat?.size ?? 0} bytes).`
    );
  }

  const [rawFfprobe, sha256, diagnostics] = await Promise.all([
    probeMediaFile(options.filePath),
    computeFileSha256(options.filePath),
    analyzeAudioAndBlackFrames(resolveFfmpegBinary(), options.filePath),
  ]);

  const container = rawFfprobe.format?.format_name || "";
  const streams = Array.isArray(rawFfprobe.streams) ? rawFfprobe.streams : [];
  const videoStream = streams.find((s) => s.codec_type === "video") ?? null;
  const audioStream = streams.find((s) => s.codec_type === "audio") ?? null;

  const width = videoStream?.width ?? 0;
  const height = videoStream?.height ?? 0;
  const fps = parseFrameRate(videoStream?.avg_frame_rate || videoStream?.r_frame_rate);
  const pixelFormat = videoStream?.pix_fmt ?? null;
  const formatDuration = Number(rawFfprobe.format?.duration ?? 0);
  const videoDuration = videoStream?.duration ? Number(videoStream.duration) : null;
  const audioDuration = audioStream?.duration ? Number(audioStream.duration) : null;
  const durationSeconds = Number(
    (formatDuration || videoDuration || audioDuration || 0).toFixed(3)
  );
  const audioSampleRate = audioStream?.sample_rate ? Number(audioStream.sample_rate) : null;
  const audioChannels = audioStream?.channels ?? null;

  if (!container.toLowerCase().includes("mp4")) {
    failureReasons.push(`Invalid container format: "${container}" (expected mp4).`);
  }
  if (!videoStream || videoStream.codec_name !== "h264") {
    failureReasons.push(`Missing or non-H.264 video stream (${videoStream?.codec_name ?? "none"}).`);
  }
  if (!audioStream || audioStream.codec_name !== "aac") {
    failureReasons.push(`Missing or non-AAC audio stream (${audioStream?.codec_name ?? "none"}).`);
  }
  if (width !== expectedWidth || height !== expectedHeight) {
    failureReasons.push(
      `Invalid output dimensions ${width}x${height} (expected ${expectedWidth}x${expectedHeight}).`
    );
  }
  if (Math.abs(fps - expectedFps) > 0.5) {
    failureReasons.push(`Invalid frame rate ${fps} fps (expected ${expectedFps} fps).`);
  }
  if (
    durationSeconds < options.minDurationSeconds - 0.5 ||
    durationSeconds > options.maxDurationSeconds + 0.5
  ) {
    failureReasons.push(
      `Duration ${durationSeconds}s falls outside permitted [${options.minDurationSeconds}s, ${options.maxDurationSeconds}s] window.`
    );
  }
  if (
    videoDuration !== null &&
    audioDuration !== null &&
    Math.abs(videoDuration - audioDuration) > 0.75
  ) {
    failureReasons.push(
      `Audio/video drift detected (${videoDuration}s video vs ${audioDuration}s audio).`
    );
  }
  if (diagnostics.meanDb !== null && diagnostics.meanDb < -70) {
    failureReasons.push(
      `Audio stream appears silent (mean_volume ${diagnostics.meanDb} dB).`
    );
  }
  if (diagnostics.blackSegments > 0) {
    failureReasons.push(
      `Detected ${diagnostics.blackSegments} prolonged black-frame gap(s) >= 0.6s in composed video.`
    );
  }

  return {
    verified: failureReasons.length === 0,
    filePath: options.filePath,
    fileSizeBytes: stat.size,
    sha256,
    container,
    videoCodec: videoStream?.codec_name ?? null,
    audioCodec: audioStream?.codec_name ?? null,
    width,
    height,
    fps,
    pixelFormat,
    durationSeconds,
    videoDurationSeconds: videoDuration,
    audioDurationSeconds: audioDuration,
    audioSampleRate,
    audioChannels,
    audioMeanVolumeDb: diagnostics.meanDb,
    audioMaxVolumeDb: diagnostics.maxDb,
    blackFrameSegments: diagnostics.blackSegments,
    failureReasons,
    rawFfprobe,
  };
}
