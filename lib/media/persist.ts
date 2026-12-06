import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json, MediaAssetRow, VideoSceneRow } from "@/types/database";

export interface SelectSceneAssetInput {
  provider: "unsplash" | "pixabay";
  providerAssetId: string;
  mediaType: "image" | "video";
  sourceUrl: string;
  previewUrl: string;
  pageUrl: string;
  width: number;
  height: number;
  durationSeconds?: number | null;
  attributionText: string;
  authorName?: string;
  authorUrl?: string;
  licenseSummary?: string;
  cropStrategy?: string;
  motionEffectSuggestion?: string;
  relevanceScore?: number;
  selectionReason?: string;
}

export async function persistSelectedSceneAsset(options: {
  supabase: SupabaseClient<Database>;
  userId: string;
  videoId: string;
  sceneId: string;
  sceneNumber: number;
  asset: SelectSceneAssetInput;
}): Promise<{ mediaAsset: MediaAssetRow; scene: VideoSceneRow }> {
  const { supabase, userId, videoId, sceneId, sceneNumber, asset } = options;

  const { data: existingInOtherScene } = await supabase
    .from("media_assets")
    .select("id, scene_number")
    .eq("video_id", videoId)
    .eq("user_id", userId)
    .eq("source", asset.provider)
    .eq("provider_asset_id", asset.providerAssetId)
    .neq("scene_number", sceneNumber)
    .maybeSingle();

  if (existingInOtherScene) {
    const err = new Error(
      `This ${asset.provider} asset is already assigned to Scene #${existingInOtherScene.scene_number}. Choose a unique asset per scene.`
    );
    (err as Error & { status?: number; code?: string }).status = 409;
    (err as Error & { code?: string }).code = "DUPLICATE_SCENE_ASSET";
    throw err;
  }

  await supabase
    .from("media_assets")
    .delete()
    .eq("video_id", videoId)
    .eq("user_id", userId)
    .eq("scene_number", sceneNumber);

  const { data: insertedAsset, error: insertErr } = await supabase
    .from("media_assets")
    .insert({
      user_id: userId,
      video_id: videoId,
      asset_type: asset.mediaType === "video" ? "video_clip" : "image",
      source: asset.provider,
      provider_asset_id: asset.providerAssetId,
      source_url: asset.sourceUrl,
      preview_url: asset.previewUrl,
      page_url: asset.pageUrl,
      scene_number: sceneNumber,
      width: asset.width,
      height: asset.height,
      duration_seconds: asset.durationSeconds ?? null,
      attribution_text: asset.attributionText,
      motion_effect: asset.motionEffectSuggestion ?? "slow-zoom-in",
      quality_score: asset.relevanceScore ?? null,
      selection_reason: asset.selectionReason ?? null,
      crop_suitability: asset.cropStrategy ?? null,
      license_metadata: {
        authorName: asset.authorName ?? null,
        authorUrl: asset.authorUrl ?? null,
        licenseSummary: asset.licenseSummary ?? null,
        cropStrategy: asset.cropStrategy ?? null,
      } as unknown as Json,
    })
    .select("*")
    .single();

  if (insertErr || !insertedAsset) {
    throw new Error(insertErr?.message || "Unable to persist selected media asset.");
  }

  const { data: updatedScene, error: linkErr } = await supabase
    .from("video_scenes")
    .update({
      selected_media_asset_id: insertedAsset.id,
      scene_approved: true,
      ...(asset.selectionReason ? { selection_reason: asset.selectionReason } : {}),
      ...(typeof asset.relevanceScore === "number" ? { quality_score: asset.relevanceScore } : {}),
    })
    .eq("id", sceneId)
    .select("*")
    .single();

  if (linkErr || !updatedScene) {
    throw new Error(linkErr?.message || "Saved media asset but failed to link scene.");
  }

  return {
    mediaAsset: insertedAsset as MediaAssetRow,
    scene: updatedScene as VideoSceneRow,
  };
}
