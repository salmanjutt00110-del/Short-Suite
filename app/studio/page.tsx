import { Suspense } from "react";
import { createPageMetadata } from "@/lib/metadata";
import { requireAuthenticatedPage } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { StudioFoundationPreview } from "@/components/StudioFoundationPreview";
import { resolveSfxItem, type SfxKey } from "@/config/sfx";
import { AUDIO_ASSETS_BUCKET } from "@/lib/audio/ingest";
import { listVerifiedMusicTracks, type VerifiedMusicTrack } from "@/lib/audio/music-engine";
import type { GeneratedSfxCue } from "@/lib/audio/sfx-automation";
import { createVoiceSignedUrl } from "@/lib/voice/storage";
import type {
  MediaAssetRow,
  VideoAudioMixRow,
  VideoCaptionTrackRow,
  VideoRenderRow,
  VideoRow,
  VideoSceneRow,
  VideoSfxCueRow,
  VoiceGenerationRow,
} from "@/types/database";
import type {
  CaptionStyleId,
  CreatorPreferences,
  DurationTarget,
  MusicMood,
} from "@/types/shortsuite";

export const dynamic = "force-dynamic";

export const metadata = createPageMetadata(
  "Studio",
  "ShortSuite AI Video Studio for script generation, scene breakdown, Unsplash & Pixabay stock matching, and project persistence.",
  "/studio"
);

function StudioLoadingFallback() {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-7">
        <div className="ss-card h-44 animate-pulse rounded-2xl" />
        <div className="ss-card h-64 animate-pulse rounded-2xl" />
      </div>
      <div className="ss-card h-96 animate-pulse rounded-2xl lg:col-span-5" />
    </div>
  );
}

interface StudioPageProps {
  searchParams?: Promise<{ category?: string; videoId?: string }>;
}

export default async function StudioPage({ searchParams }: StudioPageProps) {
  const { user, supabase } = await requireAuthenticatedPage("/studio");
  const resolvedParams = searchParams ? await searchParams : {};
  const requestedVideoId =
    resolvedParams.videoId && isValidUuid(resolvedParams.videoId)
      ? resolvedParams.videoId
      : null;

  const [settingsRes, creditsRes] = await Promise.all([
    supabase
      .from("user_settings")
      .select(
        "preferred_language, default_voice, default_music_mood, default_caption_style, default_duration"
      )
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("usage_credits")
      .select("available_credits")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  let initialVideo: VideoRow | null = null;
  let initialScenes: VideoSceneRow[] = [];
  let initialMediaAssets: MediaAssetRow[] = [];
  let initialVoiceGeneration: VoiceGenerationRow | null = null;
  let initialSignedAudioUrl: string | null = null;
  let initialAudioMix: VideoAudioMixRow | null = null;
  let initialSignedMixUrl: string | null = null;
  let initialSfxCues: GeneratedSfxCue[] = [];
  let initialCaptionTrack: VideoCaptionTrackRow | null = null;
  let initialPackageVersion: number | null = null;
  let initialLatestRender: VideoRenderRow | null = null;

  const initialMusicTracks: VerifiedMusicTrack[] = await listVerifiedMusicTracks({
    supabase,
    includeSignedUrls: true,
  }).catch(() => []);

  if (requestedVideoId) {
    const { data: loadedVideo } = await supabase
      .from("videos")
      .select("*")
      .eq("id", requestedVideoId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (loadedVideo) {
      initialVideo = loadedVideo;
      const [scenesData, assetsData, voiceData, mixData, cuesData, capData, pkgData, renderData] =
        await Promise.all([
          supabase
            .from("video_scenes")
            .select("*")
            .eq("video_id", loadedVideo.id)
            .order("scene_number", { ascending: true }),
          supabase
            .from("media_assets")
            .select("*")
            .eq("video_id", loadedVideo.id)
            .eq("user_id", user.id)
            .order("scene_number", { ascending: true }),
          supabase
            .from("voice_generations")
            .select("*")
            .eq("video_id", loadedVideo.id)
            .eq("user_id", user.id)
            .order("created_at", { ascending: false })
            .limit(5),
          supabase
            .from("video_audio_mix")
            .select("*")
            .eq("video_id", loadedVideo.id)
            .eq("user_id", user.id)
            .order("version", { ascending: false })
            .limit(3),
          supabase
            .from("video_sfx_cues")
            .select("*")
            .eq("video_id", loadedVideo.id)
            .eq("user_id", user.id)
            .order("start_seconds", { ascending: true }),
          supabase
            .from("video_caption_tracks")
            .select("*")
            .eq("video_id", loadedVideo.id)
            .eq("user_id", user.id)
            .order("version", { ascending: false })
            .limit(3),
          supabase
            .from("phase06_render_packages")
            .select("version")
            .eq("video_id", loadedVideo.id)
            .eq("user_id", user.id)
            .order("version", { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase
            .from("video_renders")
            .select("*")
            .eq("video_id", loadedVideo.id)
            .eq("user_id", user.id)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);
      initialScenes = scenesData.data ?? [];
      initialMediaAssets = assetsData.data ?? [];
      const voiceRows = voiceData.data ?? [];
      initialVoiceGeneration =
        voiceRows.find((v) => v.id === loadedVideo.selected_voice_generation_id) ??
        voiceRows[0] ??
        null;

      if (initialVoiceGeneration?.audio_storage_path) {
        initialSignedAudioUrl = await createVoiceSignedUrl({
          supabase,
          bucket: initialVoiceGeneration.storage_bucket,
          storagePath: initialVoiceGeneration.audio_storage_path,
        }).catch(() => null);
      }

      const mixRows = (mixData.data ?? []) as VideoAudioMixRow[];
      initialAudioMix =
        mixRows.find((m) => m.id === loadedVideo.selected_audio_mix_id) ?? mixRows[0] ?? null;

      if (initialAudioMix?.output_storage_path) {
        initialSignedMixUrl = await createVoiceSignedUrl({
          supabase,
          bucket: initialAudioMix.storage_bucket || AUDIO_ASSETS_BUCKET,
          storagePath: initialAudioMix.output_storage_path,
        }).catch(() => null);
      }

      initialSfxCues = ((cuesData.data ?? []) as VideoSfxCueRow[]).map((r) => ({
        sceneId: r.scene_id,
        sceneNumber: r.scene_number,
        sfxKey: r.sfx_key as SfxKey,
        startSeconds: Number(r.start_seconds),
        endSeconds: Number(r.end_seconds),
        volume: Number(r.volume),
        fadeInMs: r.fade_in_ms,
        fadeOutMs: r.fade_out_ms,
        cueType: r.cue_type,
        targetEvent: r.target_event,
        priority: r.priority,
        reason: r.reason || resolveSfxItem(r.sfx_key)?.description || "",
        approvalStatus: r.approval_status,
      }));

      const capRows = (capData.data ?? []) as VideoCaptionTrackRow[];
      initialCaptionTrack =
        capRows.find((c) => c.id === loadedVideo.selected_caption_track_id) ??
        capRows[0] ??
        null;

      initialPackageVersion = pkgData.data?.version ?? null;
      initialLatestRender = (renderData.data as VideoRenderRow | null) ?? null;
    }
  }

  const initialDbSettings: CreatorPreferences | undefined = settingsRes.data
    ? {
        defaultLanguage: settingsRes.data.preferred_language,
        defaultVoiceId: settingsRes.data.default_voice,
        defaultMusicMood: settingsRes.data.default_music_mood as MusicMood,
        defaultCaptionStyleId: settingsRes.data.default_caption_style as CaptionStyleId,
        defaultDurationTarget: settingsRes.data.default_duration as DurationTarget,
      }
    : undefined;

  return (
    <WorkspaceShell
      badge="ShortSuite Studio"
      title="Create a 9:16 Faceless Short"
      subtitle="Generate a hook-first script, match stock media, synthesize AI voiceovers, mix music & Studio SFX, and lock synchronized animated captions."
      sessionEmail={user.email ?? null}
    >
      <Suspense fallback={<StudioLoadingFallback />}>
        <StudioFoundationPreview
          initialDbSettings={initialDbSettings}
          availableCredits={creditsRes.data?.available_credits ?? null}
          initialVideo={initialVideo}
          initialScenes={initialScenes}
          initialMediaAssets={initialMediaAssets}
          initialVoiceGeneration={initialVoiceGeneration}
          initialSignedAudioUrl={initialSignedAudioUrl}
          initialMusicTracks={initialMusicTracks}
          initialAudioMix={initialAudioMix}
          initialSignedMixUrl={initialSignedMixUrl}
          initialSfxCues={initialSfxCues}
          initialCaptionTrack={initialCaptionTrack}
          initialPackageVersion={initialPackageVersion}
          initialLatestRender={initialLatestRender}
        />
      </Suspense>
    </WorkspaceShell>
  );
}
