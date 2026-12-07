import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveSfxItem } from "@/config/sfx";
import { AUDIO_ASSETS_BUCKET } from "@/lib/audio/ingest";
import { buildMusicTimelinePlan, type MusicTimelinePlan } from "@/lib/audio/music-engine";
import { extractSpeechIntervals, type GeneratedSfxCue } from "@/lib/audio/sfx-automation";
import { createVoiceSignedUrl } from "@/lib/voice/storage";
import { resolveFfmpegBinary } from "@/lib/render/profiles";
import type { AlignedWordTiming } from "@/lib/voice/aligner";
import type { AudioAssetRow, Database } from "@/types/database";
import type { Phase06DuckingSettings, Phase06SpeechInterval } from "@/types/shortsuite";

const execFileAsync = promisify(execFile);

export interface AudioMixValidationReport {
  durationSeconds: number;
  expectedDurationSeconds: number;
  durationDeltaSeconds: number;
  meanVolumeDb: number | null;
  maxVolumeDb: number | null;
  clippingDetected: boolean;
  duckingApplied: boolean;
  sfxCountApplied: number;
  musicIncluded: boolean;
  workerMode: "local_ffmpeg" | "remote_audio_worker";
  filterSummary: string;
}

export interface MixRenderResult {
  buffer: Buffer;
  format: "mp3";
  mimeType: "audio/mpeg";
  durationSeconds: number;
  speechIntervals: Phase06SpeechInterval[];
  musicTimeline: MusicTimelinePlan | null;
  validation: AudioMixValidationReport;
  storageBucket: string;
  storagePath: string;
  signedMixUrl: string;
}

function getFfmpegBinary(): string {
  return resolveFfmpegBinary();
}

function getDuckingParams(intensity: Phase06DuckingSettings["intensity"]): {
  threshold: number;
  ratio: number;
  attackMs: number;
  releaseMs: number;
} {
  switch (intensity) {
    case "subtle":
      return { threshold: 0.045, ratio: 3.5, attackMs: 25, releaseMs: 240 };
    case "strong":
      return { threshold: 0.015, ratio: 9.0, attackMs: 12, releaseMs: 360 };
    case "balanced":
    default:
      return { threshold: 0.025, ratio: 6.0, attackMs: 18, releaseMs: 300 };
  }
}

async function resolvePublicAssetBuffer(localAssetPath: string): Promise<Buffer> {
  const cleanRel = localAssetPath.replace(/^\/+/, "").replace(/\\/g, "/");
  if (!cleanRel.startsWith("public/audio/")) {
    throw new Error("Blocked unsafe local audio asset path outside public/audio.");
  }
  const subRel = cleanRel.slice("public/audio/".length);
  if (subRel.includes("..")) {
    throw new Error("Invalid relative path traversal in audio asset path.");
  }
  const resolved = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "audio", subRel);
  return fs.readFile(resolved);
}

async function inspectRenderedMixWithFfmpeg(filePath: string): Promise<{
  durationSeconds: number;
  meanVolumeDb: number | null;
  maxVolumeDb: number | null;
}> {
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
    throw new Error("Mixed output could not be parsed by FFmpeg validation.");
  }
  const durationSeconds = Number(
    (
      Number(durMatch[1]) * 3600 +
      Number(durMatch[2]) * 60 +
      Number(durMatch[3])
    ).toFixed(3)
  );
  const meanMatch = stderr.match(/mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
  const maxMatch = stderr.match(/max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);

  return {
    durationSeconds,
    meanVolumeDb: meanMatch ? Number(meanMatch[1]) : null,
    maxVolumeDb: maxMatch ? Number(maxMatch[1]) : null,
  };
}

export async function renderAndUploadAudioMix(options: {
  supabase: SupabaseClient<Database>;
  userId: string;
  videoId: string;
  version: number;
  voiceStorageBucket: string;
  voiceStoragePath: string;
  voiceDurationSeconds: number;
  wordTimings: readonly AlignedWordTiming[];
  musicAsset: AudioAssetRow | null;
  musicMuted: boolean;
  mixSettings: Phase06DuckingSettings;
  sfxCues: readonly GeneratedSfxCue[];
  autoSfxEnabled: boolean;
}): Promise<MixRenderResult> {
  const narrationDuration = Math.max(0.5, Number(options.voiceDurationSeconds));
  const speechIntervals = extractSpeechIntervals(options.wordTimings);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "shortsuite-audio-mix-"));

  try {
    // 1. Download private Track 1: Voiceover
    const voiceDl = await options.supabase.storage
      .from(options.voiceStorageBucket)
      .download(options.voiceStoragePath);

    if (voiceDl.error || !voiceDl.data) {
      throw new Error(
        `Unable to load approved voiceover from storage: ${voiceDl.error?.message || "missing file"}`
      );
    }
    const voiceBuf = Buffer.from(await voiceDl.data.arrayBuffer());
    const voiceExt = options.voiceStoragePath.endsWith(".mp3") ? "mp3" : "wav";
    const voicePath = path.join(tmpDir, `voiceover.${voiceExt}`);
    await fs.writeFile(voicePath, voiceBuf);

    // 2. Optionally prepare Track 2: Background Music
    let musicFilePath: string | null = null;
    let musicTimeline: MusicTimelinePlan | null = null;

    if (
      options.musicAsset &&
      !options.musicMuted &&
      options.mixSettings.musicVolume > 0.005
    ) {
      let musicBuf: Buffer | null = null;
      if (options.musicAsset.storage_path) {
        const dl = await options.supabase.storage
          .from(options.musicAsset.storage_bucket || AUDIO_ASSETS_BUCKET)
          .download(options.musicAsset.storage_path);
        if (dl.error || !dl.data) {
          throw new Error(
            `Unable to download verified background music: ${dl.error?.message || "not found"}`
          );
        }
        musicBuf = Buffer.from(await dl.data.arrayBuffer());
      } else if (options.musicAsset.local_asset_path) {
        musicBuf = await resolvePublicAssetBuffer(options.musicAsset.local_asset_path);
      }

      if (musicBuf) {
        const mExt = options.musicAsset.format || "mp3";
        musicFilePath = path.join(tmpDir, `music.${mExt}`);
        await fs.writeFile(musicFilePath, musicBuf);
        musicTimeline = buildMusicTimelinePlan({
          trackId: options.musicAsset.id,
          trackTitle: options.musicAsset.title,
          sourceDurationSeconds: Number(options.musicAsset.duration_seconds),
          targetDurationSeconds: narrationDuration,
          trimStartSeconds: options.mixSettings.musicTrimStartSeconds,
          trimEndSeconds: options.mixSettings.musicTrimEndSeconds,
          fadeInSeconds: options.mixSettings.fadeInSeconds,
          fadeOutSeconds: options.mixSettings.fadeOutSeconds,
        });
      }
    }

    // 3. Prepare Track 3: Active SFX cues
    const activeCues = options.autoSfxEnabled
      ? options.sfxCues
          .filter((c) => c.approvalStatus !== "removed" && c.startSeconds < narrationDuration - 0.05)
          .slice(0, 14)
      : [];

    const cueInputs: Array<{ cue: GeneratedSfxCue; filePath: string }> = [];
    for (let i = 0; i < activeCues.length; i++) {
      const cue = activeCues[i]!;
      const sfxSpec = resolveSfxItem(cue.sfxKey);
      const buf = await resolvePublicAssetBuffer(sfxSpec.localAssetPath);
      const p = path.join(tmpDir, `sfx-${i}-${cue.sfxKey}.wav`);
      await fs.writeFile(p, buf);
      cueInputs.push({ cue, filePath: p });
    }

    // 4. Construct FFmpeg Filter Graph
    const inputArgs: string[] = ["-i", voicePath];
    let nextInputIdx = 1;
    let musicInputIdx: number | null = null;
    if (musicFilePath && musicTimeline) {
      inputArgs.push("-i", musicFilePath);
      musicInputIdx = nextInputIdx++;
    }
    const cueInputEntries = cueInputs.map((entry) => {
      inputArgs.push("-i", entry.filePath);
      return { ...entry, inputIdx: nextInputIdx++ };
    });

    const filters: string[] = [];
    const mixBusLabels: string[] = [];
    const totalSamples48k = Math.max(24_000, Math.round(narrationDuration * 48_000));

    // Voiceover bus: 48kHz stereo, clean speech gain, split if music uses sidechaincompress
    const needVoiceSidechain = Boolean(musicInputIdx !== null && options.mixSettings.enabled);
    if (needVoiceSidechain) {
      filters.push(
        `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${options.mixSettings.voiceVolume.toFixed(3)},apad=whole_len=${totalSamples48k},atrim=0:${narrationDuration.toFixed(3)},asetpts=PTS-STARTPTS,asplit=2[vo_dry][vo_sc]`
      );
    } else {
      filters.push(
        `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${options.mixSettings.voiceVolume.toFixed(3)},apad=whole_len=${totalSamples48k},atrim=0:${narrationDuration.toFixed(3)},asetpts=PTS-STARTPTS[vo_dry]`
      );
    }
    mixBusLabels.push("[vo_dry]");

    // Music bus: trim -> optional smooth loop if shorter -> fades -> base volume -> sidechaincompress
    if (musicInputIdx !== null && musicTimeline) {
      const { trimStartSeconds, trimEndSeconds, segmentDurationSeconds, loopCount, fadeInSeconds, fadeOutSeconds } =
        musicTimeline;

      const fadeOutStart = Math.max(0, Number((narrationDuration - fadeOutSeconds).toFixed(3)));
      const musicParts: string[] = [
        `[${musicInputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo`,
        `atrim=start=${trimStartSeconds.toFixed(3)}:end=${trimEndSeconds.toFixed(3)}`,
        `asetpts=PTS-STARTPTS`,
      ];

      if (loopCount > 1) {
        const segSamples = Math.max(4800, Math.round(segmentDurationSeconds * 48000));
        musicParts.push(`aloop=loop=${loopCount - 1}:size=${segSamples}`);
      }

      musicParts.push(`atrim=0:${narrationDuration.toFixed(3)}`, `asetpts=PTS-STARTPTS`);
      if (fadeInSeconds > 0.02) {
        musicParts.push(`afade=t=in:st=0:d=${fadeInSeconds.toFixed(3)}`);
      }
      if (fadeOutSeconds > 0.02 && fadeOutStart < narrationDuration) {
        musicParts.push(`afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOutSeconds.toFixed(3)}`);
      }
      musicParts.push(
        `volume=${options.mixSettings.musicVolume.toFixed(3)}`,
        `apad=whole_len=${totalSamples48k}`,
        `atrim=0:${narrationDuration.toFixed(3)}`,
        `asetpts=PTS-STARTPTS`
      );

      if (options.mixSettings.enabled) {
        const duck = getDuckingParams(options.mixSettings.intensity);
        filters.push(`${musicParts.join(",")}[music_pre]`);
        filters.push(
          `[music_pre][vo_sc]sidechaincompress=threshold=${duck.threshold}:ratio=${duck.ratio}:attack=${duck.attackMs}:release=${duck.releaseMs}:makeup=1[music_bus]`
        );
      } else {
        filters.push(`${musicParts.join(",")}[music_bus]`);
      }

      mixBusLabels.push("[music_bus]");
    }

    // SFX cues bus (uniform whole_len padding preserves exact linear gain without amix normalize=0)
    if (cueInputEntries.length > 0) {
      const sfxLabels: string[] = [];
      for (let i = 0; i < cueInputEntries.length; i++) {
        const entry = cueInputEntries[i]!;
        const delayMs = Math.max(0, Math.round(entry.cue.startSeconds * 1000));
        const cueVol = Math.max(0, Math.min(1, entry.cue.volume * options.mixSettings.sfxVolume));
        const maxAvailable = Math.max(0.08, narrationDuration - entry.cue.startSeconds);
        const sfxLabel = `sfx_n_${i}`;
        const fadeOutStart = Math.max(
          0,
          Number((maxAvailable - entry.cue.fadeOutMs / 1000).toFixed(3))
        );

        const parts = [
          `[${entry.inputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo`,
          `atrim=0:${maxAvailable.toFixed(3)}`,
          `asetpts=PTS-STARTPTS`,
        ];
        if (entry.cue.fadeInMs > 5) {
          parts.push(`afade=t=in:st=0:d=${(entry.cue.fadeInMs / 1000).toFixed(3)}`);
        }
        if (entry.cue.fadeOutMs > 10 && fadeOutStart > 0.04) {
          parts.push(
            `afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${(entry.cue.fadeOutMs / 1000).toFixed(3)}`
          );
        }
        parts.push(`volume=${cueVol.toFixed(3)}`);
        if (delayMs > 0) {
          parts.push(`adelay=${delayMs}|${delayMs}`);
        }
        parts.push(`apad=whole_len=${totalSamples48k}`, `atrim=0:${narrationDuration.toFixed(3)}`, `asetpts=PTS-STARTPTS`);
        filters.push(`${parts.join(",")}[${sfxLabel}]`);
        sfxLabels.push(`[${sfxLabel}]`);
      }

      if (sfxLabels.length === 1) {
        filters.push(`${sfxLabels[0]}anull[sfx_bus]`);
      } else {
        filters.push(
          `${sfxLabels.join("")}amix=inputs=${sfxLabels.length}:duration=shortest:dropout_transition=0,volume=${sfxLabels.length}[sfx_bus]`
        );
      }
      mixBusLabels.push("[sfx_bus]");
    }

    // Combine buses -> EBU R128 loudness normalization -> brickwall true-peak safety limiter
    const targetI = options.mixSettings.targetLufs ?? -14;
    const targetTp = options.mixSettings.truePeakLimitDb ?? -1.5;

    if (mixBusLabels.length === 1) {
      filters.push(
        `${mixBusLabels[0]}loudnorm=I=${targetI}:TP=${targetTp}:LRA=9,alimiter=limit=0.95:attack=5:release=50[master_out]`
      );
    } else {
      filters.push(
        `${mixBusLabels.join("")}amix=inputs=${mixBusLabels.length}:duration=first:dropout_transition=0,volume=${mixBusLabels.length},loudnorm=I=${targetI}:TP=${targetTp}:LRA=9,alimiter=limit=0.95:attack=5:release=50[master_out]`
      );
    }

    const filterComplex = filters.join(";");
    const outputPath = path.join(tmpDir, "master-mix.mp3");

    const ffmpegArgs = [
      "-y",
      "-hide_banner",
      ...inputArgs,
      "-filter_complex",
      filterComplex,
      "-map",
      "[master_out]",
      "-c:a",
      "libmp3lame",
      "-b:a",
      "192k",
      "-ar",
      "48000",
      "-ac",
      "2",
      outputPath,
    ];

    await execFileAsync(getFfmpegBinary(), ffmpegArgs, { timeout: 60000 });

    const mixedBuffer = await fs.readFile(outputPath);
    if (mixedBuffer.length < 512) {
      throw new Error("Mixed master audio output is unexpectedly empty.");
    }

    const inspected = await inspectRenderedMixWithFfmpeg(outputPath);
    const durationDeltaSeconds = Number(
      Math.abs(inspected.durationSeconds - narrationDuration).toFixed(3)
    );
    const clippingDetected =
      inspected.maxVolumeDb !== null && inspected.maxVolumeDb >= -0.05;

    if (clippingDetected) {
      throw new Error(
        `Master audio mix exceeded safe digital peak threshold (${inspected.maxVolumeDb} dBFS). Reduce gain and retry.`
      );
    }

    const storagePath = `${options.userId}/${options.videoId}/mix-v${options.version}.mp3`;
    const upload = await options.supabase.storage
      .from(AUDIO_ASSETS_BUCKET)
      .upload(storagePath, mixedBuffer, {
        contentType: "audio/mpeg",
        upsert: true,
      });

    if (upload.error) {
      throw new Error(`Failed to upload mixed master audio: ${upload.error.message}`);
    }

    const signedMixUrl = await createVoiceSignedUrl({
      supabase: options.supabase,
      bucket: AUDIO_ASSETS_BUCKET,
      storagePath,
    });

    const validation: AudioMixValidationReport = {
      durationSeconds: inspected.durationSeconds,
      expectedDurationSeconds: narrationDuration,
      durationDeltaSeconds,
      meanVolumeDb: inspected.meanVolumeDb,
      maxVolumeDb: inspected.maxVolumeDb,
      clippingDetected,
      duckingApplied: Boolean(musicInputIdx !== null && options.mixSettings.enabled),
      sfxCountApplied: cueInputEntries.length,
      musicIncluded: musicInputIdx !== null,
      workerMode: "local_ffmpeg",
      filterSummary: `Voice(48k stereo) + ${musicInputIdx !== null ? `Music(${options.mixSettings.enabled ? `sidechain-${options.mixSettings.intensity}` : "flat"}${musicTimeline && musicTimeline.loopCount > 1 ? `,loop=${musicTimeline.loopCount}x` : ""})` : "No Music"} + SFX(${cueInputEntries.length}) -> loudnorm(I=${targetI},TP=${targetTp}) + alimiter`,
    };

    return {
      buffer: mixedBuffer,
      format: "mp3",
      mimeType: "audio/mpeg",
      durationSeconds: inspected.durationSeconds,
      speechIntervals,
      musicTimeline,
      validation,
      storageBucket: AUDIO_ASSETS_BUCKET,
      storagePath,
      signedMixUrl,
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
