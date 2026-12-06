import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Phase07RenderManifest } from "@/lib/captions/manifest";
import { validateCaptionSafeMargins } from "@/lib/captions/manifest";
import { RenderPipelineError } from "@/lib/render/media-resolver";
import { DEFAULT_RENDER_PROFILE } from "@/lib/render/profiles";
import type {
  Database,
  MediaAssetRow,
  Phase06RenderPackageRow,
  VideoAudioMixRow,
  VideoCaptionTrackRow,
  VideoRow,
  VideoSceneRow,
  VoiceGenerationRow,
} from "@/types/database";

export interface ResolvedRenderSceneInput {
  sceneId: string;
  sceneNumber: number;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  shotType: string | null;
  narration: string;
  transitionSuggestion: string | null;
  asset: {
    id: string;
    source: string;
    mediaType: "video" | "image";
    sourceUrl: string | null;
    storageBucket: string | null;
    storagePath: string | null;
    width: number;
    height: number;
    durationSeconds: number | null;
    motionEffect: string | null;
    cropStrategy: "portrait_preserve" | "landscape_smart_crop" | "center_crop_fallback";
    focalX: number;
    focalY: number;
  };
}

export interface ValidatedRenderJobBundle {
  video: VideoRow;
  pkg: Phase06RenderPackageRow;
  manifest: Phase07RenderManifest;
  manifestChecksum: string;
  voiceGeneration: VoiceGenerationRow;
  audioMix: VideoAudioMixRow;
  captionTrack: VideoCaptionTrackRow;
  scenes: ResolvedRenderSceneInput[];
}

function canonicalJsonValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Object.is(value, -0) ? 0 : value;
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) => canonicalJsonValue(item));
  }
  const obj = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    const val = obj[key];
    if (val !== undefined) {
      sorted[key] = canonicalJsonValue(val);
    }
  }
  return sorted;
}

export function computeManifestChecksum(manifest: Phase07RenderManifest): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonicalJsonValue(manifest)))
    .digest("hex");
}

/**
 * Strictly validates Phase 06.1 manifest, ownership, duration bounds (30-60s),
 * approved audio/captions, and owned scene media references before any render starts.
 */
export async function validateAndResolveRenderManifest(options: {
  supabase: SupabaseClient<Database>;
  userId: string;
  videoId: string;
  packageId?: string;
}): Promise<ValidatedRenderJobBundle> {
  const { supabase, userId, videoId, packageId } = options;

  const { data: videoData, error: videoErr } = await supabase
    .from("videos")
    .select("*")
    .eq("id", videoId)
    .eq("user_id", userId)
    .maybeSingle();

  if (videoErr) {
    throw new RenderPipelineError("INVALID_RENDER_MANIFEST", videoErr.message, { httpStatus: 500 });
  }
  if (!videoData) {
    throw new RenderPipelineError("UNAPPROVED_PROJECT", "Video project not found or unauthorized.", {
      httpStatus: 404,
    });
  }
  const video = videoData as VideoRow;

  const targetPkgId = packageId || video.selected_phase06_package_id;
  let pkgQuery = supabase
    .from("phase06_render_packages")
    .select("*")
    .eq("video_id", video.id)
    .eq("user_id", userId);

  if (targetPkgId) {
    pkgQuery = pkgQuery.eq("id", targetPkgId);
  } else {
    pkgQuery = pkgQuery.eq("status", "approved").order("version", { ascending: false }).limit(1);
  }

  const { data: pkgData, error: pkgErr } = await pkgQuery.maybeSingle();
  if (pkgErr || !pkgData) {
    throw new RenderPipelineError(
      "UNAPPROVED_PROJECT",
      "Approve your Phase 06 Audio & Captions Package before generating a final MP4 video.",
      { httpStatus: 409 }
    );
  }
  const pkg = pkgData as Phase06RenderPackageRow;
  if (pkg.status !== "approved") {
    throw new RenderPipelineError(
      "UNAPPROVED_PROJECT",
      "Selected Phase 06 package is superseded. Please approve the latest mix and captions.",
      { httpStatus: 409 }
    );
  }

  const manifest = pkg.manifest as unknown as Phase07RenderManifest;
  if (
    !manifest ||
    manifest.manifestVersion !== "phase06.1.v2" ||
    manifest.videoId !== video.id ||
    manifest.canvas?.width !== DEFAULT_RENDER_PROFILE.width ||
    manifest.canvas?.height !== DEFAULT_RENDER_PROFILE.height
  ) {
    throw new RenderPipelineError(
      "INVALID_RENDER_MANIFEST",
      "Render manifest failed schema or 1080x1920 canvas validation.",
      { httpStatus: 422 }
    );
  }

  const computedChecksum = computeManifestChecksum(manifest);
  if (pkg.manifest_checksum && pkg.manifest_checksum !== computedChecksum) {
    throw new RenderPipelineError(
      "INVALID_RENDER_MANIFEST",
      "Render manifest failed SHA-256 integrity checksum verification.",
      { httpStatus: 422 }
    );
  }

  const marginCheck = validateCaptionSafeMargins(manifest.captions?.settings?.safeMargins);
  if (!marginCheck.valid) {
    throw new RenderPipelineError(
      "INVALID_RENDER_MANIFEST",
      marginCheck.reason || "Caption safe margins are invalid.",
      { httpStatus: 422 }
    );
  }

  if (!Array.isArray(manifest.captions?.segments) || manifest.captions.segments.length === 0) {
    throw new RenderPipelineError(
      "CAPTION_RENDER_FAILED",
      "Approved manifest has zero synchronized caption segments.",
      { httpStatus: 422 }
    );
  }

  const totalDur = Number(manifest.audioMix?.durationSeconds || manifest.narration?.durationSeconds || 0);
  if (
    totalDur < DEFAULT_RENDER_PROFILE.minDurationSeconds - 0.2 ||
    totalDur > DEFAULT_RENDER_PROFILE.maxDurationSeconds + 0.5
  ) {
    throw new RenderPipelineError(
      "INVALID_RENDER_MANIFEST",
      `Narration duration (${totalDur.toFixed(1)}s) must be between ${DEFAULT_RENDER_PROFILE.minDurationSeconds}s and ${DEFAULT_RENDER_PROFILE.maxDurationSeconds}s for final 9:16 export.`,
      { httpStatus: 422 }
    );
  }

  const [{ data: vg }, { data: mix }, { data: cap }, { data: sceneRows }, { data: assetRows }] =
    await Promise.all([
      supabase
        .from("voice_generations")
        .select("*")
        .eq("id", pkg.voice_generation_id)
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("video_audio_mix")
        .select("*")
        .eq("id", pkg.audio_mix_id)
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("video_caption_tracks")
        .select("*")
        .eq("id", pkg.caption_track_id)
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("video_scenes")
        .select("*")
        .eq("video_id", video.id)
        .order("scene_number", { ascending: true }),
      supabase
        .from("media_assets")
        .select("*")
        .eq("video_id", video.id)
        .eq("user_id", userId),
    ]);

  if (!vg || !vg.audio_storage_path) {
    throw new RenderPipelineError("ASSET_MISSING", "Approved voiceover audio record is missing.", {
      httpStatus: 409,
    });
  }
  if (!mix || !mix.output_storage_path) {
    throw new RenderPipelineError("AUDIO_COMPOSITION_FAILED", "Approved mixed audio file is missing.", {
      httpStatus: 409,
    });
  }
  if (!cap) {
    throw new RenderPipelineError("CAPTION_RENDER_FAILED", "Approved caption track record is missing.", {
      httpStatus: 409,
    });
  }

  const dbScenes = (sceneRows ?? []) as VideoSceneRow[];
  const assetsById = new Map<string, MediaAssetRow>(
    ((assetRows ?? []) as MediaAssetRow[]).map((a) => [a.id, a])
  );

  if (!Array.isArray(manifest.scenes) || manifest.scenes.length === 0) {
    throw new RenderPipelineError("ASSET_MISSING", "Manifest contains zero video scenes.", {
      httpStatus: 422,
    });
  }

  const resolvedScenes: ResolvedRenderSceneInput[] = [];
  for (const mScene of manifest.scenes) {
    const dbScene = dbScenes.find((s) => s.scene_number === mScene.sceneNumber);
    const assetId = mScene.selectedMediaAssetId || dbScene?.selected_media_asset_id || null;
    if (!assetId) {
      throw new RenderPipelineError(
        "ASSET_MISSING",
        `Scene ${mScene.sceneNumber} does not have an approved selected stock video or photo.`,
        { httpStatus: 409 }
      );
    }

    const asset = assetsById.get(assetId);
    if (!asset) {
      throw new RenderPipelineError(
        "ASSET_MISSING",
        `Selected media asset for Scene ${mScene.sceneNumber} could not be found or is unauthorized.`,
        { httpStatus: 409 }
      );
    }

    if (String(asset.source) === "pexels") {
      throw new RenderPipelineError(
        "UNSUPPORTED_MEDIA",
        `Scene ${mScene.sceneNumber} uses prohibited source "pexels". Replace with Pixabay or Unsplash.`,
        { httpStatus: 422 }
      );
    }

    const hasRemote = Boolean(asset.source_url);
    const hasStorage = Boolean(asset.storage_bucket && asset.storage_path);
    if (!hasRemote && !hasStorage) {
      throw new RenderPipelineError(
        "ASSET_MISSING",
        `Scene ${mScene.sceneNumber} media asset has neither remote URL nor Storage reference.`,
        { httpStatus: 409 }
      );
    }

    const w = asset.width ?? 1080;
    const h = asset.height ?? 1920;
    const isPortrait = h >= w;
    const cropStrategy: ResolvedRenderSceneInput["asset"]["cropStrategy"] = isPortrait
      ? "portrait_preserve"
      : asset.crop_suitability
        ? "landscape_smart_crop"
        : "center_crop_fallback";

    resolvedScenes.push({
      sceneId: dbScene?.id || `scene-${mScene.sceneNumber}`,
      sceneNumber: mScene.sceneNumber,
      startSeconds: mScene.startSeconds,
      endSeconds: mScene.endSeconds,
      durationSeconds: Math.max(0.5, mScene.durationSeconds),
      shotType: mScene.shotType ?? dbScene?.shot_type ?? null,
      narration: mScene.narration,
      transitionSuggestion: mScene.transitionSuggestion ?? dbScene?.transition_suggestion ?? null,
      asset: {
        id: asset.id,
        source: asset.source,
        mediaType: asset.asset_type === "image" ? "image" : "video",
        sourceUrl: asset.source_url,
        storageBucket: asset.storage_bucket,
        storagePath: asset.storage_path,
        width: w,
        height: h,
        durationSeconds: asset.duration_seconds,
        motionEffect: asset.motion_effect,
        cropStrategy,
        focalX: 0.5,
        focalY: 0.45,
      },
    });
  }

  return {
    video,
    pkg,
    manifest,
    manifestChecksum: computedChecksum,
    voiceGeneration: vg as VoiceGenerationRow,
    audioMix: mix as VideoAudioMixRow,
    captionTrack: cap as VideoCaptionTrackRow,
    scenes: resolvedScenes,
  };
}
