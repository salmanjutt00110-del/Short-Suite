import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";
import { renderCaptionAlphaOverlayMov } from "@/lib/render/caption-overlay";
import {
  probeMediaFile,
  verifyRenderedMp4,
  type FfprobeVerificationReport,
} from "@/lib/render/ffprobe";
import {
  validateAndResolveRenderManifest,
  type ResolvedRenderSceneInput,
} from "@/lib/render/manifest-validator";
import {
  downloadRemoteAssetWithRetries,
  RenderPipelineError,
  safeResolveWorkspacePath,
} from "@/lib/render/media-resolver";
import {
  DEFAULT_RENDER_PROFILE,
  detectRuntimeVideoEncoder,
  resolveCategoryColorFilter,
  resolveFfmpegBinary,
  selectMotionPresetForScene,
  selectTransitionForScene,
} from "@/lib/render/profiles";
import { uploadRenderExportArtifacts } from "@/lib/render/r2-storage";
import { createVoiceSignedUrl } from "@/lib/voice/storage";
import type { Database } from "@/types/database";

const execFileAsync = promisify(execFile);

export interface RenderProgressEvent {
  status:
    | "preparing"
    | "downloading_assets"
    | "validating_manifest"
    | "composing_video"
    | "rendering_audio"
    | "encoding"
    | "verifying"
    | "uploading";
  stageStep: number;
  progress: number;
  message: string;
  telemetry?: {
    encodedFrames?: number;
    fps?: number;
    speed?: string;
    processedSeconds?: number;
    totalDurationSeconds?: number;
    encoderUsed?: string;
    hardwareAccelerated?: boolean;
  };
}

export interface ExecutedRenderResult {
  verification: FfprobeVerificationReport;
  encoderUsed: string;
  hardwareAccelerated: boolean;
  storageBackend: "r2" | "supabase_storage" | "local_qa_staging";
  bucket: string;
  mp4ObjectKey: string;
  thumbnailObjectKey: string;
  renderDurationMs: number;
  uploadDurationMs: number;
  peakRssMb: number;
  clipCount: number;
}

function buildSmartCropFilter(options: {
  scene: ResolvedRenderSceneInput;
  targetDurSec: number;
  fps: number;
  categoryFilter: string;
  sceneIndex: number;
  category: string;
  transitionKind: string;
}): string {
  const { scene, targetDurSec, fps, categoryFilter, sceneIndex, category, transitionKind } = options;
  const { asset } = scene;
  const W = 720;
  const H = 1280;
  const D = Math.max(1.2, targetDurSec);
  const totalFrames = Math.max(15, Math.ceil(D * fps));
  const motion = selectMotionPresetForScene({
    sceneIndex,
    mediaType: asset.mediaType,
    requestedEffect: asset.motionEffect,
    category,
  });

  const entryAccent =
    transitionKind === "flash"
      ? `eq=brightness=0.28:enable='between(t,0,0.09)',`
      : transitionKind === "fade" || transitionKind === "dissolve"
        ? `fade=t=in:st=0:d=0.10,`
        : "";

  if (asset.mediaType === "image") {
    const zoomExpr =
      motion === "controlled_pull_out"
        ? `max(1.0,1.14-0.14*(on/${totalFrames}))`
        : motion === "punch_zoom"
          ? `1.03+0.15*exp(-0.22*on)`
          : `min(1.14,1.0+0.14*(on/${totalFrames}))`;
    const xExpr =
      motion === "subtle_pan"
        ? `(iw-iw/zoom)*(0.32+0.36*(on/${totalFrames}))`
        : `(iw-iw/zoom)/2`;
    return [
      `scale=${Math.round(W * 1.2)}:${Math.round(H * 1.2)}:force_original_aspect_ratio=increase`,
      `crop=${Math.round(W * 1.2)}:${Math.round(H * 1.2)}`,
      `zoompan=z='${zoomExpr}':x='${xExpr}':y='(ih-ih/zoom)/2':d=${totalFrames}:s=${W}x${H}:fps=${fps}`,
      `${entryAccent}${categoryFilter}`,
      `setsar=1`,
      `format=yuv420p`,
    ].join(",");
  }

  // Video clip: animated subpixel motion via fps normalization -> smart crop -> zoompan(d=1)
  const cropXExpr = `max(0,min(iw-${W},round((iw-${W})*${asset.focalX})))`;
  const cropYExpr = `max(0,min(ih-${H},round((ih-${H})*${asset.focalY})))`;
  const dStr = D.toFixed(3);

  let ptsPrefix = "";
  let zoomPanFilter = "";

  if (motion === "slow_push_in") {
    zoomPanFilter = `,zoompan=z='min(1.12,1.0+0.12*(in/${totalFrames}))':d=1:x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':s=${W}x${H}:fps=${fps}`;
  } else if (motion === "controlled_pull_out") {
    zoomPanFilter = `,zoompan=z='max(1.0,1.12-0.12*(in/${totalFrames}))':d=1:x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':s=${W}x${H}:fps=${fps}`;
  } else if (motion === "subtle_pan") {
    zoomPanFilter = `,zoompan=z='1.12':d=1:x='(iw-iw/zoom)*(0.25+0.50*min(in/${totalFrames},1))':y='(ih-ih/zoom)/2':s=${W}x${H}:fps=${fps}`;
  } else if (motion === "punch_zoom") {
    // Exponential fast opening slam from 1.22x -> 1.03x over the first 0.45s
    zoomPanFilter = `,zoompan=z='1.03+0.19*exp(-0.22*in)':d=1:x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':s=${W}x${H}:fps=${fps}`;
  } else if (motion === "speed_ramp") {
    // Strictly monotonic CapCut-style speed ramp curve (slow intro -> rapid mid surge -> smooth slow reveal)
    ptsPrefix = `setpts='(PTS-STARTPTS)*(0.86-0.22*sin(PI*min(T/${dStr},1)))',`;
    zoomPanFilter = `,zoompan=z='1.02+0.17*exp(-0.18*in)+0.06*sin(PI*min(in/${totalFrames},1))':d=1:x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':s=${W}x${H}:fps=${fps}`;
  }

  return [
    `${ptsPrefix}fps=${fps}`,
    `scale=${W}:${H}:force_original_aspect_ratio=increase`,
    `crop=${W}:${H}:x='${cropXExpr}':y='${cropYExpr}'${zoomPanFilter}`,
    `${entryAccent}${categoryFilter}`,
    `setsar=1`,
    `format=yuv420p`,
  ].join(",");
}

async function detectLeadingBlackIntroSeconds(
  ffmpegBin: string,
  srcPath: string
): Promise<number> {
  try {
    const { stderr } = await execFileAsync(
      ffmpegBin,
      [
        "-hide_banner",
        "-t",
        "2.5",
        "-i",
        srcPath,
        "-vf",
        "scale=160:-2:flags=fast_bilinear,blackdetect=d=0.35:pix_th=0.08",
        "-f",
        "null",
        "-",
      ],
      { timeout: 10_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true }
    );
    const match = stderr.match(/black_start:\s*0(?:\.0+)?\s+black_end:\s*([\d.]+)/);
    const endSec = match ? Number(match[1]) : 0;
    return Number.isFinite(endSec) && endSec >= 0.35 ? Math.min(2.4, endSec + 0.08) : 0;
  } catch {
    return 0;
  }
}

async function prepareSceneClipMp4(options: {
  ffmpegBin: string;
  srcPath: string;
  destPath: string;
  scene: ResolvedRenderSceneInput;
  targetDurationSeconds: number;
  categoryFilter: string;
  sceneIndex: number;
  category: string;
  transitionKind: string;
}): Promise<number> {
  const { ffmpegBin, srcPath, destPath, scene, targetDurationSeconds } = options;
  let clipDur = 0;
  let startOffsetSec = 0;

  if (scene.asset.mediaType === "video") {
    const probed = await probeMediaFile(srcPath).catch(() => null);
    const vStream = probed?.streams?.find((s) => s.codec_type === "video");
    const parsedDur = Number(probed?.format?.duration || vStream?.duration || 0);
    clipDur = Number.isFinite(parsedDur) ? parsedDur : 0;

    const leadingBlack = await detectLeadingBlackIntroSeconds(ffmpegBin, srcPath);
    if (leadingBlack > 0 && clipDur > leadingBlack + 1.2) {
      startOffsetSec = Number(leadingBlack.toFixed(2));
      clipDur = Math.max(0, clipDur - startOffsetSec);
    }
  }

  const filterChain = buildSmartCropFilter({
    scene,
    targetDurSec: targetDurationSeconds,
    fps: DEFAULT_RENDER_PROFILE.fps,
    categoryFilter: options.categoryFilter,
    sceneIndex: options.sceneIndex,
    category: options.category,
    transitionKind: options.transitionKind,
  });

  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"];
  if (scene.asset.mediaType === "image") {
    args.push("-loop", "1", "-t", targetDurationSeconds.toFixed(3), "-i", srcPath);
  } else {
    // Allow extra loop margin so speed-ramped or faster scenes never run short
    if (clipDur <= 0 || clipDur * 0.78 < targetDurationSeconds + 0.2) {
      args.push("-stream_loop", "-1");
    }
    if (startOffsetSec > 0) {
      args.push("-ss", startOffsetSec.toFixed(2));
    }
    args.push("-i", srcPath);
  }

  args.push(
    "-t",
    targetDurationSeconds.toFixed(3),
    "-an",
    "-vf",
    filterChain,
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-crf",
    "16",
    "-pix_fmt",
    "yuv420p",
    "-r",
    String(DEFAULT_RENDER_PROFILE.fps),
    "-video_track_timescale",
    "90000",
    "-threads",
    "2",
    destPath
  );

  await execFileAsync(ffmpegBin, args, {
    timeout: 90_000,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  });

  const outProbed = await probeMediaFile(destPath).catch(() => null);
  const outStream = outProbed?.streams?.find((s) => s.codec_type === "video");
  const outDur = Number(outProbed?.format?.duration || outStream?.duration || targetDurationSeconds);
  return Number.isFinite(outDur) && outDur > 0 ? outDur : targetDurationSeconds;
}

async function encodeFinalMp4WithProgress(options: {
  ffmpegBin: string;
  args: string[];
  totalDurationSeconds: number;
  onTick?: (telemetry: {
    encodedFrames: number;
    fps: number;
    speed: string;
    processedSeconds: number;
    percentOfEncode: number;
  }) => void;
  isCancelled?: () => Promise<boolean>;
}): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const proc = spawn(options.ffmpegBin, [...options.args], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    let stderr = "";
    let lineBuf = "";
    const curTelemetry = {
      encodedFrames: 0,
      fps: 0,
      speed: "0x",
      processedSeconds: 0,
    };

    const killTimer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new RenderPipelineError("FFMPEG_TIMEOUT", "FFmpeg encoding exceeded 8-minute limit."));
    }, 8 * 60_000);

    const cancelPoller = setInterval(() => {
      if (!options.isCancelled) return;
      void options.isCancelled().then((cancelled) => {
        if (cancelled) {
          proc.kill("SIGKILL");
          reject(new RenderPipelineError("JOB_CANCELLED", "Render job cancelled by user."));
        }
      });
    }, 2500);

    proc.stdout.on("data", (chunk) => {
      lineBuf += chunk.toString();
      const lines = lineBuf.split(/\r?\n/);
      lineBuf = lines.pop() ?? "";
      for (const line of lines) {
        const eq = line.indexOf("=");
        if (eq === -1) continue;
        const k = line.slice(0, eq).trim();
        const v = line.slice(eq + 1).trim();
        if (k === "frame") curTelemetry.encodedFrames = Number(v) || curTelemetry.encodedFrames;
        if (k === "fps") curTelemetry.fps = Number(v) || curTelemetry.fps;
        if (k === "speed") curTelemetry.speed = v || curTelemetry.speed;
        if (k === "out_time_us") {
          curTelemetry.processedSeconds = Number(((Number(v) || 0) / 1_000_000).toFixed(2));
        }
        if (k === "progress") {
          const ratio = Math.min(
            1,
            curTelemetry.processedSeconds / Math.max(1, options.totalDurationSeconds)
          );
          options.onTick?.({
            ...curTelemetry,
            percentOfEncode: Math.round(ratio * 100),
          });
        }
      }
    });

    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    proc.on("error", (err) => {
      clearTimeout(killTimer);
      clearInterval(cancelPoller);
      reject(err);
    });

    proc.on("close", (code) => {
      clearTimeout(killTimer);
      clearInterval(cancelPoller);
      if (code === 0) resolve();
      else {
        reject(
          new RenderPipelineError(
            "FFMPEG_FAILED",
            `FFmpeg composite encode failed (exit ${code}): ${stderr.slice(-450)}`
          )
        );
      }
    });
  });
}

export async function executeVideoRenderPipeline(options: {
  supabase: SupabaseClient<Database>;
  userId: string;
  videoId: string;
  packageId?: string;
  renderJobId: string;
  allowLocalStagingFallback?: boolean;
  onProgress?: (ev: RenderProgressEvent) => Promise<void> | void;
  isCancelled?: () => Promise<boolean>;
}): Promise<ExecutedRenderResult> {
  const startedAtMs = Date.now();
  const ffmpegBin = resolveFfmpegBinary();
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "shortsuite-render-"));

  try {
    await options.onProgress?.({
      status: "validating_manifest",
      stageStep: 1,
      progress: 8,
      message: "1. Validating Project & Phase 06.1 Approved Manifest",
    });

    const bundle = await validateAndResolveRenderManifest({
      supabase: options.supabase,
      userId: options.userId,
      videoId: options.videoId,
      packageId: options.packageId,
    });

    const totalDuration = Number(bundle.manifest.audioMix.durationSeconds);
    const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL
      ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
      : undefined;

    await options.onProgress?.({
      status: "downloading_assets",
      stageStep: 2,
      progress: 18,
      message: `2. Downloading ${bundle.scenes.length} approved visual clips & audio stems`,
    });

    // Download approved mixed audio (Track 1+2+3 master mix)
    const audioBucket = bundle.audioMix.storage_bucket || "audio-assets";
    const audioPath = bundle.audioMix.output_storage_path!;
    const signedAudioUrl = await createVoiceSignedUrl({
      supabase: options.supabase,
      bucket: audioBucket,
      storagePath: audioPath,
      expiresInSeconds: 1800,
    });

    const localMixPath = safeResolveWorkspacePath(tmpDir, "master-audio.mp3");
    await downloadRemoteAssetWithRetries({
      url: signedAudioUrl,
      destPath: localMixPath,
      kind: "audio",
      supabaseHost,
    });

    // Download approved stock media clips in bounded concurrent batches (3 at a time)
    const localSceneSources: Array<{ scene: ResolvedRenderSceneInput; rawPath: string }> = new Array(
      bundle.scenes.length
    );
    let completedDownloads = 0;
    const downloadQueue = bundle.scenes.map((sc, idx) => ({ sc, idx }));
    const concurrency = Math.min(4, downloadQueue.length);

    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (downloadQueue.length > 0) {
          const item = downloadQueue.shift();
          if (!item) break;
          const { sc, idx } = item;
          if (await options.isCancelled?.()) {
            throw new RenderPipelineError("JOB_CANCELLED", "Render job cancelled by user.");
          }
          let mediaUrl = sc.asset.sourceUrl;
          if (!mediaUrl && sc.asset.storageBucket && sc.asset.storagePath) {
            mediaUrl = await createVoiceSignedUrl({
              supabase: options.supabase,
              bucket: sc.asset.storageBucket,
              storagePath: sc.asset.storagePath,
              expiresInSeconds: 1800,
            });
          }
          if (!mediaUrl) {
            throw new RenderPipelineError(
              "ASSET_MISSING",
              `Scene ${sc.sceneNumber} missing downloadable asset URL.`
            );
          }

          const ext = sc.asset.mediaType === "image" ? "jpg" : "mp4";
          const rawDest = safeResolveWorkspacePath(tmpDir, `raw-scene-${sc.sceneNumber}.${ext}`);
          await downloadRemoteAssetWithRetries({
            url: mediaUrl,
            destPath: rawDest,
            kind: sc.asset.mediaType,
            supabaseHost,
          });
          localSceneSources[idx] = { scene: sc, rawPath: rawDest };
          completedDownloads++;
          await options.onProgress?.({
            status: "downloading_assets",
            stageStep: 2,
            progress: Math.min(28, 18 + Math.round((completedDownloads / bundle.scenes.length) * 10)),
            message: `2. Downloaded clip ${completedDownloads}/${bundle.scenes.length}`,
          });
        }
      })
    );

    await options.onProgress?.({
      status: "rendering_audio",
      stageStep: 3,
      progress: 30,
      message: "3. Preparing Audio Master & Speech Alignment",
    });

    // Normalize/convert master audio to lossless PCM intermediate for sample-accurate muxing
    const preparedAudioWav = safeResolveWorkspacePath(tmpDir, "master-audio-48k.wav");
    await execFileAsync(
      ffmpegBin,
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        localMixPath,
        "-ar",
        "48000",
        "-ac",
        "2",
        "-t",
        totalDuration.toFixed(3),
        preparedAudioWav,
      ],
      { timeout: 30_000, windowsHide: true }
    );

    await options.onProgress?.({
      status: "composing_video",
      stageStep: 4,
      progress: 42,
      message: `4. Composing ${localSceneSources.length} smart-cropped 1080×1920 clips`,
    });

    const detectedCategoryLabel = bundle.manifest.detectedCategory || bundle.manifest.category;
    const categoryFilter = resolveCategoryColorFilter(detectedCategoryLabel);

    const preparedScenePaths: string[] = new Array(localSceneSources.length);
    const prepQueue = localSceneSources.map((item, i) => ({ item, i }));
    const prepConcurrency = Math.min(2, prepQueue.length);

    await Promise.all(
      Array.from({ length: prepConcurrency }, async () => {
        while (prepQueue.length > 0) {
          const entry = prepQueue.shift();
          if (!entry) break;
          const { item, i } = entry;
          if (await options.isCancelled?.()) {
            throw new RenderPipelineError("JOB_CANCELLED", "Render job cancelled by user.");
          }

          const prevScene = i > 0 ? localSceneSources[i - 1]!.scene : null;
          const entryTransition =
            i === 0
              ? { kind: "cut" as const, durationSec: 0 }
              : selectTransitionForScene({
                  sceneIndex: i - 1,
                  transitionSuggestion: prevScene?.transitionSuggestion,
                  hasWhooshAtBoundary: bundle.manifest.sfxCues.some(
                    (c) => prevScene && Math.abs(c.startSeconds - prevScene.endSeconds) <= 0.45
                  ),
                  category: detectedCategoryLabel,
                });

          const tailBufferSec = i === localSceneSources.length - 1 ? 0.35 : 0.0;
          const targetDur = Number((item.scene.durationSeconds + tailBufferSec).toFixed(3));
          const outClip = safeResolveWorkspacePath(tmpDir, `prep-scene-${item.scene.sceneNumber}.mp4`);
          await prepareSceneClipMp4({
            ffmpegBin,
            srcPath: item.rawPath,
            destPath: outClip,
            scene: item.scene,
            targetDurationSeconds: targetDur,
            categoryFilter,
            sceneIndex: i,
            category: detectedCategoryLabel,
            transitionKind: entryTransition.kind,
          });
          preparedScenePaths[i] = outClip;
          // Free /tmp disk immediately after each raw source is normalized
          await fsp.rm(item.rawPath, { force: true }).catch(() => {});
        }
      })
    );

    // Stream-copy concat demuxer keeps peak RAM < 100 MB (critical on 2 GB serverless containers)
    const stitchedVideoPath = safeResolveWorkspacePath(tmpDir, "stitched-scenes.mp4");
    if (preparedScenePaths.length === 1) {
      await fsp.copyFile(preparedScenePaths[0]!, stitchedVideoPath);
    } else {
      const concatListPath = safeResolveWorkspacePath(tmpDir, "concat-scenes.txt");
      const concatTxt = preparedScenePaths
        .map((p) => `file '${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`)
        .join("\n");
      await fsp.writeFile(concatListPath, concatTxt, "utf8");

      await execFileAsync(
        ffmpegBin,
        [
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-f",
          "concat",
          "-safe",
          "0",
          "-i",
          concatListPath,
          "-c",
          "copy",
          "-t",
          totalDuration.toFixed(3),
          stitchedVideoPath,
        ],
        {
          timeout: 60_000,
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true,
        }
      );
    }
    for (const p of preparedScenePaths) {
      await fsp.rm(p, { force: true }).catch(() => {});
    }

    // Safety guard: guarantee stitched video track never falls short of audio duration
    const stitchedProbe = await probeMediaFile(stitchedVideoPath).catch(() => null);
    const stitchedDur = Number(stitchedProbe?.format?.duration || totalDuration);
    if (Number.isFinite(stitchedDur) && stitchedDur < totalDuration - 0.15) {
      const padNeeded = Math.max(0.25, totalDuration - stitchedDur + 0.15);
      const paddedPath = safeResolveWorkspacePath(tmpDir, "stitched-padded.mp4");
      await execFileAsync(
        ffmpegBin,
        [
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-i",
          stitchedVideoPath,
          "-vf",
          `tpad=stop_mode=clone:stop_duration=${padNeeded.toFixed(3)}`,
          "-t",
          totalDuration.toFixed(3),
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "16",
          "-pix_fmt",
          "yuv420p",
          "-r",
          String(DEFAULT_RENDER_PROFILE.fps),
          paddedPath,
        ],
        { timeout: 60_000, windowsHide: true }
      );
      await fsp.rename(paddedPath, stitchedVideoPath);
    }

    await options.onProgress?.({
      status: "rendering_audio",
      stageStep: 5,
      progress: 58,
      message: `5. Rendering Captions (${bundle.manifest.captions.settings.styleId})`,
    });

    const overlayMovPath = safeResolveWorkspacePath(tmpDir, "captions-alpha.mov");
    const overlayResult = await renderCaptionAlphaOverlayMov({
      outputMovPath: overlayMovPath,
      totalDurationSeconds: totalDuration,
      fps: DEFAULT_RENDER_PROFILE.fps,
      segments: bundle.manifest.captions.segments,
      settings: bundle.manifest.captions.settings,
      language: bundle.manifest.language,
      direction: bundle.manifest.direction,
    });

    if (await options.isCancelled?.()) {
      throw new RenderPipelineError("JOB_CANCELLED", "Render job cancelled by user.");
    }

    const encoderInfo = await detectRuntimeVideoEncoder(ffmpegBin);
    const finalMp4Path = safeResolveWorkspacePath(tmpDir, "shortsuite-final-1080x1920.mp4");

    await options.onProgress?.({
      status: "encoding",
      stageStep: 6,
      progress: 68,
      message: `6. Encoding Final 1080×1920 MP4 (${encoderInfo.encoder})`,
      telemetry: {
        encoderUsed: encoderInfo.encoder,
        hardwareAccelerated: encoderInfo.hardwareAccelerated,
        totalDurationSeconds: totalDuration,
      },
    });

    const encodeArgs: string[] = [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      stitchedVideoPath,
      "-i",
      overlayResult.movPath,
      "-i",
      preparedAudioWav,
      "-filter_complex",
      `[0:v]setpts=PTS-STARTPTS,scale=${DEFAULT_RENDER_PROFILE.width}:${DEFAULT_RENDER_PROFILE.height}:flags=bicubic,setsar=1[v_up];[1:v]setpts=PTS-STARTPTS[v_cap];[v_up][v_cap]overlay=x=0:y=${overlayResult.bandTopPx}:eof_action=pass[v_final]`,
      "-map",
      "[v_final]",
      "-map",
      "2:a",
      "-t",
      totalDuration.toFixed(3),
      "-c:v",
      encoderInfo.encoder,
      ...(encoderInfo.encoder === "libx264"
        ? ["-preset", "superfast", "-crf", String(DEFAULT_RENDER_PROFILE.crf), "-profile:v", "high", "-level:v", "4.1"]
        : ["-b:v", "5500k"]),
      "-maxrate",
      DEFAULT_RENDER_PROFILE.maxBitrate,
      "-bufsize",
      DEFAULT_RENDER_PROFILE.bufsize,
      "-pix_fmt",
      DEFAULT_RENDER_PROFILE.pixelFormat,
      "-r",
      String(DEFAULT_RENDER_PROFILE.fps),
      "-g",
      String(DEFAULT_RENDER_PROFILE.keyframeIntervalFrames),
      "-c:a",
      "aac",
      "-b:a",
      DEFAULT_RENDER_PROFILE.audioBitrate,
      "-ar",
      String(DEFAULT_RENDER_PROFILE.audioSampleRate),
      "-ac",
      String(DEFAULT_RENDER_PROFILE.audioChannels),
      "-movflags",
      "+faststart",
      "-progress",
      "pipe:1",
      finalMp4Path,
    ];

    let lastPercentReport = 0;
    await encodeFinalMp4WithProgress({
      ffmpegBin,
      args: encodeArgs,
      totalDurationSeconds: totalDuration,
      isCancelled: options.isCancelled,
      onTick: (tick) => {
        if (tick.percentOfEncode - lastPercentReport >= 15) {
          lastPercentReport = tick.percentOfEncode;
          void options.onProgress?.({
            status: "encoding",
            stageStep: 6,
            progress: Math.min(84, 68 + Math.round((tick.percentOfEncode / 100) * 16)),
            message: `6. Encoding Video (${tick.encodedFrames} frames @ ${tick.fps} fps)`,
            telemetry: {
              encodedFrames: tick.encodedFrames,
              fps: tick.fps,
              speed: tick.speed,
              processedSeconds: tick.processedSeconds,
              totalDurationSeconds: totalDuration,
              encoderUsed: encoderInfo.encoder,
              hardwareAccelerated: encoderInfo.hardwareAccelerated,
            },
          });
        }
      },
    });

    await Promise.all([
      fsp.rm(stitchedVideoPath, { force: true }).catch(() => {}),
      fsp.rm(overlayResult.movPath, { force: true }).catch(() => {}),
      fsp.rm(preparedAudioWav, { force: true }).catch(() => {}),
      fsp.rm(localMixPath, { force: true }).catch(() => {}),
    ]);

    // Ensure MP4 stays safely below Supabase Storage's 50 MB per-object limit when R2 isn't set
    const encodedStat = await fsp.stat(finalMp4Path).catch(() => null);
    if (encodedStat && encodedStat.size > 47 * 1024 * 1024) {
      const compactPath = safeResolveWorkspacePath(tmpDir, "shortsuite-final-compact.mp4");
      await execFileAsync(
        ffmpegBin,
        [
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-i",
          finalMp4Path,
          "-c:v",
          "libx264",
          "-preset",
          "fast",
          "-crf",
          "23",
          "-maxrate",
          "4000k",
          "-bufsize",
          "8000k",
          "-c:a",
          "copy",
          "-movflags",
          "+faststart",
          compactPath,
        ],
        { timeout: 120_000, windowsHide: true }
      );
      await fsp.rename(compactPath, finalMp4Path);
    }

    // Extract poster thumbnail from clean hook frame
    const posterPath = safeResolveWorkspacePath(tmpDir, "poster-1080x1920.jpg");
    await execFileAsync(
      ffmpegBin,
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-ss",
        Math.min(2.2, Math.max(0.4, totalDuration * 0.12)).toFixed(2),
        "-i",
        finalMp4Path,
        "-frames:v",
        "1",
        "-q:v",
        "3",
        posterPath,
      ],
      { timeout: 15_000, windowsHide: true }
    ).catch(() => {});

    await options.onProgress?.({
      status: "verifying",
      stageStep: 7,
      progress: 88,
      message: "7. Verifying MP4 Output with FFprobe (Streams, Resolution, FPS & Audio)",
    });

    const verification = await verifyRenderedMp4({
      filePath: finalMp4Path,
      minDurationSeconds: DEFAULT_RENDER_PROFILE.minDurationSeconds,
      maxDurationSeconds: DEFAULT_RENDER_PROFILE.maxDurationSeconds,
      expectedWidth: DEFAULT_RENDER_PROFILE.width,
      expectedHeight: DEFAULT_RENDER_PROFILE.height,
      expectedFps: DEFAULT_RENDER_PROFILE.fps,
    });

    if (!verification.verified) {
      throw new RenderPipelineError(
        "OUTPUT_VALIDATION_FAILED",
        `FFprobe verification failed: ${verification.failureReasons.join(" ")}`
      );
    }

    await options.onProgress?.({
      status: "uploading",
      stageStep: 8,
      progress: 94,
      message: "8. Uploading Verified MP4 & Thumbnail to Cloud Storage",
    });

    const uploaded = await uploadRenderExportArtifacts({
      supabase: options.supabase,
      userId: options.userId,
      videoId: options.videoId,
      renderJobId: options.renderJobId,
      mp4FilePath: finalMp4Path,
      thumbnailFilePath: posterPath,
      allowLocalStagingFallback: options.allowLocalStagingFallback,
    });

    if (!fs.existsSync(finalMp4Path)) {
      throw new RenderPipelineError("OUTPUT_VALIDATION_FAILED", "Physical MP4 missing after verify.");
    }

    return {
      verification,
      encoderUsed: encoderInfo.encoder,
      hardwareAccelerated: encoderInfo.hardwareAccelerated,
      storageBackend: uploaded.storageBackend,
      bucket: uploaded.bucket,
      mp4ObjectKey: uploaded.mp4ObjectKey,
      thumbnailObjectKey: uploaded.thumbnailObjectKey,
      renderDurationMs: Date.now() - startedAtMs,
      uploadDurationMs: uploaded.uploadDurationMs,
      peakRssMb: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1)),
      clipCount: bundle.scenes.length,
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
