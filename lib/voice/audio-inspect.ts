import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface WavInspection {
  format: "wav";
  channels: number;
  sampleRate: number;
  byteRate: number;
  bitsPerSample: number;
  dataBytes: number;
  durationSeconds: number;
  fileSizeBytes: number;
}

export interface AudioInspection {
  format: "wav" | "mp3";
  channels: number;
  sampleRate: number;
  durationSeconds: number;
  fileSizeBytes: number;
}

const MPEG_BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MPEG_BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const MPEG_SAMPLE_RATES_V1 = [44100, 48000, 32000, 0];
const MPEG_SAMPLE_RATES_V2 = [22050, 24000, 16000, 0];
const MPEG_SAMPLE_RATES_V25 = [11025, 12000, 8000, 0];

function skipId3v2Offset(buffer: Buffer): number {
  if (
    buffer.length >= 10 &&
    buffer[0] === 0x49 &&
    buffer[1] === 0x44 &&
    buffer[2] === 0x33
  ) {
    const size =
      ((buffer[6]! & 0x7f) << 21) |
      ((buffer[7]! & 0x7f) << 14) |
      ((buffer[8]! & 0x7f) << 7) |
      (buffer[9]! & 0x7f);
    return Math.min(buffer.length, 10 + size);
  }
  return 0;
}

/**
 * Pure-JS MPEG Layer-3 frame parser used when FFmpeg binary is absent (e.g. serverless).
 */
export function parseMp3Buffer(buffer: Buffer): AudioInspection {
  if (buffer.length < 128) {
    throw new Error(`MP3 buffer too small (${buffer.length} bytes).`);
  }

  let offset = skipId3v2Offset(buffer);
  let totalDuration = 0;
  let detectedSampleRate = 24000;
  let detectedChannels = 1;
  let validFrames = 0;

  while (offset + 4 <= buffer.length) {
    const b0 = buffer[offset]!;
    const b1 = buffer[offset + 1]!;
    if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) {
      offset++;
      continue;
    }

    const versionBits = (b1 >> 3) & 0x03;
    const layerBits = (b1 >> 1) & 0x03;
    if (versionBits === 1 || layerBits !== 1) {
      offset++;
      continue;
    }

    const b2 = buffer[offset + 2]!;
    const b3 = buffer[offset + 3]!;
    const bitrateIdx = (b2 >> 4) & 0x0f;
    const srIdx = (b2 >> 2) & 0x03;
    const padding = (b2 >> 1) & 0x01;
    const channelMode = (b3 >> 6) & 0x03;

    const isV1 = versionBits === 3;
    const bitrateKbps = isV1
      ? (MPEG_BITRATES_V1_L3[bitrateIdx] ?? 0)
      : (MPEG_BITRATES_V2_L3[bitrateIdx] ?? 0);
    const sampleRate = isV1
      ? (MPEG_SAMPLE_RATES_V1[srIdx] ?? 0)
      : versionBits === 2
        ? (MPEG_SAMPLE_RATES_V2[srIdx] ?? 0)
        : (MPEG_SAMPLE_RATES_V25[srIdx] ?? 0);

    if (bitrateKbps <= 0 || sampleRate <= 0) {
      offset++;
      continue;
    }

    const samplesPerFrame = isV1 ? 1152 : 576;
    const frameLength = Math.floor(((samplesPerFrame / 8) * (bitrateKbps * 1000)) / sampleRate) + padding;
    if (frameLength < 24 || offset + frameLength > buffer.length) {
      break;
    }

    detectedSampleRate = sampleRate;
    detectedChannels = channelMode === 3 ? 1 : 2;
    totalDuration += samplesPerFrame / sampleRate;
    validFrames++;
    offset += frameLength;
  }

  if (validFrames === 0 || totalDuration <= 0) {
    throw new Error("MP3 audio buffer contains no decodable MPEG frames.");
  }

  return {
    format: "mp3",
    channels: detectedChannels,
    sampleRate: detectedSampleRate,
    durationSeconds: Number(totalDuration.toFixed(3)),
    fileSizeBytes: buffer.length,
  };
}

function getFfmpegBinary(): string {
  const configured = process.env.FFMPEG_PATH?.trim();
  return configured && configured.length > 0 ? configured : "ffmpeg";
}

export function parseWavBuffer(buffer: Buffer): WavInspection {
  if (buffer.length < 44) {
    throw new Error(`WAV buffer too small (${buffer.length} bytes).`);
  }
  const riff = buffer.subarray(0, 4).toString("ascii");
  const wave = buffer.subarray(8, 12).toString("ascii");
  if (riff !== "RIFF" || wave !== "WAVE") {
    throw new Error("Invalid WAV container header.");
  }

  let channels = 0;
  let sampleRate = 0;
  let byteRate = 0;
  let bitsPerSample = 0;
  let dataBytes = 0;

  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.subarray(offset, offset + 4).toString("ascii");
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;

    if (chunkId === "fmt " && bodyStart + 16 <= buffer.length) {
      channels = buffer.readUInt16LE(bodyStart + 2);
      sampleRate = buffer.readUInt32LE(bodyStart + 4);
      byteRate = buffer.readUInt32LE(bodyStart + 8);
      bitsPerSample = buffer.readUInt16LE(bodyStart + 14);
    } else if (chunkId === "data") {
      dataBytes = Math.min(chunkSize, buffer.length - bodyStart);
      break;
    }

    // Chunks are word-aligned (padded to even byte boundary)
    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (sampleRate <= 0 || byteRate <= 0 || dataBytes <= 0) {
    throw new Error("WAV file contains missing fmt/data metadata or empty audio.");
  }

  const durationSeconds = Number((dataBytes / byteRate).toFixed(3));
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error("WAV audio duration resolved to zero.");
  }

  return {
    format: "wav",
    channels,
    sampleRate,
    byteRate,
    bitsPerSample,
    dataBytes,
    durationSeconds,
    fileSizeBytes: buffer.length,
  };
}

function extractWavPcmData(buffer: Buffer): {
  meta: WavInspection;
  pcm: Buffer;
} {
  const meta = parseWavBuffer(buffer);
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.subarray(offset, offset + 4).toString("ascii");
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (chunkId === "data") {
      const end = Math.min(bodyStart + chunkSize, buffer.length);
      return { meta, pcm: buffer.subarray(bodyStart, end) };
    }
    offset = bodyStart + chunkSize + (chunkSize % 2);
  }
  throw new Error("WAV data chunk not found.");
}

/**
 * Merges multiple PCM WAV chunks cleanly without gaps or duplicate headers.
 * Falls back to FFmpeg re-mux if format parameters differ across chunks.
 */
export async function mergeWavBuffers(buffers: Buffer[]): Promise<Buffer> {
  const firstBuffer = buffers[0];
  if (!firstBuffer) {
    throw new Error("Cannot merge empty WAV chunk list.");
  }
  if (buffers.length === 1) {
    parseWavBuffer(firstBuffer);
    return firstBuffer;
  }

  const parts = buffers.map(extractWavPcmData);
  const firstPart = parts[0];
  if (!firstPart) {
    throw new Error("Missing reference WAV metadata.");
  }
  const ref = firstPart.meta;
  const uniformPcm = parts.every(
    ({ meta }) =>
      meta.channels === ref.channels &&
      meta.sampleRate === ref.sampleRate &&
      meta.bitsPerSample === ref.bitsPerSample
  );

  if (!uniformPcm) {
    return mergeAudioChunksWithFfmpeg(buffers, "wav");
  }

  const pauseSamples = Math.round(ref.sampleRate * 0.08);
  const bytesPerSample = Math.max(2, Math.round((ref.channels * ref.bitsPerSample) / 8));
  const interChunkSilence = Buffer.alloc(pauseSamples * bytesPerSample);

  const stitched: Buffer[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    stitched.push(part.pcm);
    if (i < parts.length - 1) {
      stitched.push(interChunkSilence);
    }
  }

  const totalDataBytes = stitched.reduce((acc, chunk) => acc + chunk.length, 0);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + totalDataBytes, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(ref.channels, 22);
  header.writeUInt32LE(ref.sampleRate, 24);
  header.writeUInt32LE(ref.byteRate, 28);
  header.writeUInt16LE(bytesPerSample, 32);
  header.writeUInt16LE(ref.bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(totalDataBytes, 40);

  return Buffer.concat([header, ...stitched]);
}

export async function mergeAudioChunksWithFfmpeg(
  buffers: Buffer[],
  format: "wav" | "mp3"
): Promise<Buffer> {
  const firstBuffer = buffers[0];
  if (!firstBuffer) {
    throw new Error("Cannot merge empty audio chunk list.");
  }
  if (buffers.length === 1) {
    return firstBuffer;
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "shortsuite-merge-"));
  try {
    const chunkPaths: string[] = [];
    for (let i = 0; i < buffers.length; i++) {
      const chunkBuf = buffers[i];
      if (!chunkBuf) continue;
      const p = path.join(tmpDir, `chunk-${i}.${format}`);
      await fs.writeFile(p, chunkBuf);
      chunkPaths.push(p);
    }

    const listPath = path.join(tmpDir, "concat.txt");
    const listContent = chunkPaths
      .map((p) => `file '${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`)
      .join("\n");
    await fs.writeFile(listPath, listContent, "utf8");

    const outPath = path.join(tmpDir, `merged.${format}`);
    const args =
      format === "mp3"
        ? [
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            listPath,
            "-c:a",
            "libmp3lame",
            "-b:a",
            "128k",
            "-ar",
            "24000",
            "-ac",
            "1",
            outPath,
          ]
        : ["-y", "-f", "concat", "-safe", "0", "-i", listPath, "-c", "copy", outPath];

    try {
      await execFileAsync(getFfmpegBinary(), args, { timeout: 45000 });
      const merged = await fs.readFile(outPath);
      if (merged.length < 128) {
        throw new Error("Merged audio output is unexpectedly empty.");
      }
      return merged;
    } catch (ffmpegErr) {
      const code = (ffmpegErr as { code?: string }).code;
      if (format === "mp3" && (code === "ENOENT" || process.env.VERCEL === "1")) {
        const cleanedParts = buffers.map((buf, idx) =>
          idx === 0 ? buf : buf.subarray(skipId3v2Offset(buf))
        );
        return Buffer.concat(cleanedParts);
      }
      throw ffmpegErr;
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

function parseDurationFromFfmpegStderr(stderr: string): {
  durationSeconds: number;
  sampleRate: number;
  channels: number;
} {
  const durMatch = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (!durMatch) {
    throw new Error("Unable to extract audio duration via ffmpeg.");
  }
  const hours = Number(durMatch[1]);
  const minutes = Number(durMatch[2]);
  const seconds = Number(durMatch[3]);
  const durationSeconds = Number((hours * 3600 + minutes * 60 + seconds).toFixed(3));

  const srMatch = stderr.match(/Audio:\s*[^,]+,\s*(\d+)\s*Hz/);
  const sampleRate = srMatch ? Number(srMatch[1]) : 24000;
  const channels = /\bstereo\b/i.test(stderr) ? 2 : 1;

  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error("Audio duration is zero or invalid.");
  }

  return { durationSeconds, sampleRate, channels };
}

export async function inspectAudioBuffer(
  buffer: Buffer,
  format: "wav" | "mp3"
): Promise<AudioInspection> {
  if (!buffer || buffer.length < 128) {
    throw new Error("Generated audio buffer is empty.");
  }

  if (format === "wav") {
    const wav = parseWavBuffer(buffer);
    return {
      format: "wav",
      channels: wav.channels,
      sampleRate: wav.sampleRate,
      durationSeconds: wav.durationSeconds,
      fileSizeBytes: wav.fileSizeBytes,
    };
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "shortsuite-inspect-"));
  const filePath = path.join(tmpDir, "audio.mp3");
  try {
    await fs.writeFile(filePath, buffer);
    let stderr = "";
    try {
      const res = await execFileAsync(getFfmpegBinary(), ["-i", filePath, "-f", "null", "-"], {
        timeout: 20000,
      });
      stderr = res.stderr;
    } catch (error) {
      const errObj = error as { code?: string; stderr?: string };
      if (errObj.code === "ENOENT" || !errObj.stderr) {
        return parseMp3Buffer(buffer);
      }
      stderr = errObj.stderr || "";
    }

    if (!/Duration:/i.test(stderr)) {
      return parseMp3Buffer(buffer);
    }

    const parsed = parseDurationFromFfmpegStderr(stderr);
    return {
      format: "mp3",
      channels: parsed.channels,
      sampleRate: parsed.sampleRate,
      durationSeconds: parsed.durationSeconds,
      fileSizeBytes: buffer.length,
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
