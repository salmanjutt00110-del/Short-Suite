import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ALL_MUSIC_MOODS } from "@/config/music";
import { createVoiceSignedUrl } from "@/lib/voice/storage";
import type { AudioAssetRow, Database } from "@/types/database";

const execFileAsync = promisify(execFile);

export const AUDIO_ASSETS_BUCKET = "audio-assets";
export const MAX_MUSIC_IMPORT_BYTES = 30 * 1024 * 1024; // 30 MB

export interface MusicImportMetadata {
  title: string;
  creator: string;
  mood: string;
  bpm?: number | null;
  categoryTags?: string[];
  sourceProvider: string;
  sourceUrl?: string | null;
  licenseName: string;
  licenseUrl?: string | null;
  attributionRequired?: boolean;
  attributionText?: string | null;
  commercialUseCleared: boolean;
}

export interface InspectedMusicFile {
  format: "wav" | "mp3" | "ogg";
  durationSeconds: number;
  sampleRate: number;
  channels: number;
  maxVolumeDb: number;
  checksum: string;
}

function getFfmpegBinary(): string {
  const configured = process.env.FFMPEG_PATH?.trim();
  return configured && configured.length > 0 ? configured : "ffmpeg";
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower === "metadata.google.internal"
  ) {
    return true;
  }

  const ipType = net.isIP(hostname);
  if (ipType === 4) {
    const parts = hostname.split(".").map((n) => Number(n));
    const [a = 0, b = 0] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  if (ipType === 6) {
    if (
      lower === "::1" ||
      lower === "::" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe80")
    ) {
      return true;
    }
  }

  return false;
}

export function validateExternalAudioUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid audio source URL format.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Only HTTPS audio URLs are permitted for external track import.");
  }
  if (!parsed.hostname || isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new Error("Refusing private, loopback, or internal network host for audio import.");
  }
  return parsed;
}

export function detectAudioFormatFromBuffer(
  buffer: Buffer,
  filenameHint?: string | null,
  mimeHint?: string | null
): "wav" | "mp3" | "ogg" {
  if (buffer.length >= 12) {
    const riff = buffer.subarray(0, 4).toString("ascii");
    const wave = buffer.subarray(8, 12).toString("ascii");
    if (riff === "RIFF" && wave === "WAVE") return "wav";
    if (buffer.subarray(0, 4).toString("ascii") === "OggS") return "ogg";
    const id3 = buffer.subarray(0, 3).toString("ascii");
    const b0 = buffer[0] ?? 0;
    const b1 = buffer[1] ?? 0;
    if (id3 === "ID3" || (b0 === 0xff && (b1 & 0xe0) === 0xe0)) return "mp3";
  }

  const ext = (filenameHint ?? "").toLowerCase().split(".").pop();
  if (ext === "wav" || mimeHint?.includes("wav")) return "wav";
  if (ext === "ogg" || mimeHint?.includes("ogg")) return "ogg";
  if (ext === "mp3" || mimeHint?.includes("mpeg") || mimeHint?.includes("mp3")) return "mp3";

  throw new Error("Unsupported or unrecognized audio file format. Upload a valid MP3, WAV, or OGG track.");
}

export async function inspectAndChecksumAudio(
  buffer: Buffer,
  format: "wav" | "mp3" | "ogg"
): Promise<InspectedMusicFile> {
  if (buffer.length < 512) {
    throw new Error("Uploaded audio file is too small or empty.");
  }
  if (buffer.length > MAX_MUSIC_IMPORT_BYTES) {
    throw new Error("Uploaded music track exceeds the 30 MB limit.");
  }

  const checksum = crypto.createHash("sha256").update(buffer).digest("hex");
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "shortsuite-music-inspect-"));
  const filePath = path.join(tmpDir, `track.${format}`);

  try {
    await fs.writeFile(filePath, buffer);
    let stderr = "";
    try {
      const res = await execFileAsync(
        getFfmpegBinary(),
        ["-hide_banner", "-i", filePath, "-af", "volumedetect", "-f", "null", "-"],
        { timeout: 30000 }
      );
      stderr = res.stderr || "";
    } catch (error) {
      const errObj = error as { stderr?: string };
      stderr = errObj.stderr || "";
    }

    const durMatch = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
    if (!durMatch) {
      throw new Error("FFmpeg could not decode a valid audio stream from this file.");
    }
    const durationSeconds = Number(
      (
        Number(durMatch[1]) * 3600 +
        Number(durMatch[2]) * 60 +
        Number(durMatch[3])
      ).toFixed(3)
    );

    if (!Number.isFinite(durationSeconds) || durationSeconds < 1.0 || durationSeconds > 1800) {
      throw new Error("Music track duration must be between 1 second and 30 minutes.");
    }

    const srMatch = stderr.match(/Audio:\s*[^,]+,\s*(\d+)\s*Hz/);
    const sampleRate = srMatch ? Number(srMatch[1]) : 44100;
    const channels = /\bstereo\b/i.test(stderr) ? 2 : 1;
    const maxVolMatch = stderr.match(/max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
    const maxVolumeDb = maxVolMatch ? Number(maxVolMatch[1]) : -6;

    if (maxVolumeDb < -65) {
      throw new Error("Uploaded audio track appears silent and cannot be used as background music.");
    }

    return {
      format,
      durationSeconds,
      sampleRate,
      channels,
      maxVolumeDb,
      checksum,
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function downloadExternalMusicSafely(urlString: string): Promise<{
  buffer: Buffer;
  filename: string;
  contentType: string | null;
}> {
  const safeUrl = validateExternalAudioUrl(urlString);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(safeUrl.toString(), {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
    });

    if (response.status >= 300 && response.status < 400) {
      throw new Error("Redirects are blocked during verified music URL import. Provide the direct HTTPS file URL.");
    }
    if (!response.ok) {
      throw new Error(`Failed to fetch external audio URL (HTTP ${response.status}).`);
    }

    const contentLength = Number(response.headers.get("content-length") || "0");
    if (contentLength > MAX_MUSIC_IMPORT_BYTES) {
      throw new Error("Remote audio file exceeds the 30 MB limit.");
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length > MAX_MUSIC_IMPORT_BYTES) {
      throw new Error("Remote audio file exceeds the 30 MB limit.");
    }

    const filename = path.basename(safeUrl.pathname) || "imported-track.mp3";
    return {
      buffer,
      filename,
      contentType: response.headers.get("content-type"),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function importVerifiedMusicAsset(options: {
  supabase: SupabaseClient<Database>;
  userId: string;
  buffer: Buffer;
  filename?: string | null;
  mimeType?: string | null;
  metadata: MusicImportMetadata;
}): Promise<{ asset: AudioAssetRow; signedUrl: string }> {
  if (!options.metadata.commercialUseCleared) {
    throw new Error(
      "You must confirm commercial-use licensing before importing a background music track."
    );
  }

  const title = options.metadata.title.trim();
  const creator = options.metadata.creator.trim();
  const licenseName = options.metadata.licenseName.trim();
  if (title.length < 2 || creator.length < 1 || licenseName.length < 2) {
    throw new Error("Title, creator credit, and license name are required.");
  }

  const moodValid = (ALL_MUSIC_MOODS as readonly string[]).includes(options.metadata.mood);
  const mood = moodValid ? options.metadata.mood : "Cinematic";

  const format = detectAudioFormatFromBuffer(
    options.buffer,
    options.filename,
    options.mimeType
  );
  const inspected = await inspectAndChecksumAudio(options.buffer, format);

  const assetId = crypto.randomUUID();
  const storagePath = `${options.userId}/music/${assetId}.${format}`;
  const contentType =
    format === "wav"
      ? "audio/wav"
      : format === "ogg"
      ? "audio/ogg"
      : "audio/mpeg";

  const upload = await options.supabase.storage
    .from(AUDIO_ASSETS_BUCKET)
    .upload(storagePath, options.buffer, {
      contentType,
      upsert: false,
    });

  if (upload.error) {
    throw new Error(`Failed to store audio track in private storage: ${upload.error.message}`);
  }

  const { data, error } = await options.supabase
    .from("audio_assets")
    .insert({
      id: assetId,
      user_id: options.userId,
      asset_type: "music",
      title: title.slice(0, 150),
      creator: creator.slice(0, 115),
      storage_bucket: AUDIO_ASSETS_BUCKET,
      storage_path: storagePath,
      duration_seconds: inspected.durationSeconds,
      format: inspected.format,
      sample_rate: inspected.sampleRate,
      bpm: options.metadata.bpm ?? null,
      mood,
      category_tags: options.metadata.categoryTags ?? [],
      source_provider: options.metadata.sourceProvider.trim() || "user_verified_upload",
      source_url: options.metadata.sourceUrl?.trim() || null,
      license_name: licenseName.slice(0, 120),
      license_url: options.metadata.licenseUrl?.trim() || null,
      attribution_required: Boolean(options.metadata.attributionRequired),
      attribution_text: options.metadata.attributionText?.trim() || null,
      commercial_use_cleared: true,
      license_verified_at: new Date().toISOString(),
      checksum: inspected.checksum,
      status: "verified",
    })
    .select("*")
    .single();

  if (error || !data) {
    await options.supabase.storage.from(AUDIO_ASSETS_BUCKET).remove([storagePath]).catch(() => {});
    throw new Error(error?.message || "Failed to register verified music asset.");
  }

  const signedUrl = await createVoiceSignedUrl({
    supabase: options.supabase,
    bucket: AUDIO_ASSETS_BUCKET,
    storagePath,
  });

  return {
    asset: data as AudioAssetRow,
    signedUrl,
  };
}
