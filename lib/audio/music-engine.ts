import type { SupabaseClient } from "@supabase/supabase-js";
import { getCategoryMusicGuidance, MUSIC_MOOD_SPECS } from "@/config/music";
import { createVoiceSignedUrl } from "@/lib/voice/storage";
import type { AudioAssetRow, Database } from "@/types/database";
import type { MusicMood } from "@/types/shortsuite";

export interface VerifiedMusicTrack {
  id: string;
  title: string;
  creator: string;
  mood: string | null;
  bpm: number | null;
  durationSeconds: number;
  format: "wav" | "mp3" | "ogg";
  sampleRate: number;
  categoryTags: string[];
  licenseName: string;
  licenseUrl: string | null;
  attributionRequired: boolean;
  attributionText: string | null;
  commercialUseCleared: boolean;
  sourceProvider: string;
  sourceUrl: string | null;
  checksum: string;
  isSystemAsset: boolean;
  signedUrl: string | null;
}

export interface MusicRecommendationResult {
  recommendedMood: MusicMood;
  secondaryMoods: readonly MusicMood[];
  guidance: ReturnType<typeof getCategoryMusicGuidance>;
  recommendedTrack: VerifiedMusicTrack | null;
  candidateTracks: VerifiedMusicTrack[];
  libraryEmpty: boolean;
  reason: string;
  emptyLibraryGuidance: string | null;
}

export interface MusicTimelinePlan {
  trackId: string;
  trackTitle: string;
  sourceDurationSeconds: number;
  targetDurationSeconds: number;
  trimStartSeconds: number;
  trimEndSeconds: number;
  segmentDurationSeconds: number;
  loopCount: number;
  loopCrossfadeApplied: boolean;
  fadeInSeconds: number;
  fadeOutSeconds: number;
}

function scoreTrackForVideo(
  row: AudioAssetRow,
  targetMood: MusicMood,
  category: string,
  targetBpmRange: readonly [number, number]
): number {
  let score = 0;
  if (row.mood && row.mood.toLowerCase() === targetMood.toLowerCase()) score += 50;
  if (row.category_tags.includes(category)) score += 30;
  if (row.bpm !== null && row.bpm >= targetBpmRange[0] && row.bpm <= targetBpmRange[1]) {
    score += 15;
  }
  if (row.duration_seconds >= 25) score += 5;
  return score;
}

export async function listVerifiedMusicTracks(options: {
  supabase: SupabaseClient<Database>;
  mood?: string | null;
  category?: string | null;
  includeSignedUrls?: boolean;
}): Promise<VerifiedMusicTrack[]> {
  let query = options.supabase
    .from("audio_assets")
    .select("*")
    .eq("asset_type", "music")
    .eq("status", "verified")
    .eq("commercial_use_cleared", true)
    .order("created_at", { ascending: false });

  if (options.mood && options.mood !== "all") {
    query = query.eq("mood", options.mood);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`Failed to fetch verified music library: ${error.message}`);
  }

  const rows = (data ?? []) as AudioAssetRow[];
  const filtered = options.category
    ? rows.filter((r) => r.category_tags.length === 0 || r.category_tags.includes(options.category!))
    : rows;

  const tracks = await Promise.all(
    filtered.map(async (row): Promise<VerifiedMusicTrack> => {
      let signedUrl: string | null = null;
      if (options.includeSignedUrls !== false && row.storage_path) {
        try {
          signedUrl = await createVoiceSignedUrl({
            supabase: options.supabase,
            bucket: row.storage_bucket || "audio-assets",
            storagePath: row.storage_path,
          });
        } catch {
          signedUrl = null;
        }
      } else if (row.local_asset_path?.startsWith("public/")) {
        signedUrl = `/${row.local_asset_path.slice("public/".length)}`;
      }

      return {
        id: row.id,
        title: row.title,
        creator: row.creator,
        mood: row.mood,
        bpm: row.bpm,
        durationSeconds: Number(row.duration_seconds),
        format: row.format,
        sampleRate: row.sample_rate,
        categoryTags: row.category_tags ?? [],
        licenseName: row.license_name,
        licenseUrl: row.license_url,
        attributionRequired: row.attribution_required,
        attributionText: row.attribution_text,
        commercialUseCleared: row.commercial_use_cleared,
        sourceProvider: row.source_provider,
        sourceUrl: row.source_url,
        checksum: row.checksum,
        isSystemAsset: row.user_id === null,
        signedUrl,
      };
    })
  );

  return tracks;
}

export async function recommendMusicForVideo(options: {
  supabase: SupabaseClient<Database>;
  category: string;
  topic: string;
  scriptText: string;
  preferredMood?: MusicMood;
}): Promise<MusicRecommendationResult> {
  const guidance = getCategoryMusicGuidance(options.category, options.preferredMood);
  let recommendedMood: MusicMood = options.preferredMood ?? guidance.primaryMood;

  const textLower = `${options.topic} ${options.scriptText}`.toLowerCase();
  if (!options.preferredMood) {
    if (/(secret|mystery|dark|shadow|hidden|fear|danger|collapse)/.test(textLower)) {
      recommendedMood = options.category === "Motivational Cinematic" ? "Cinematic" : "Dark";
    } else if (/(inspire|dream|hope|believe|rise|overcome|peace)/.test(textLower)) {
      recommendedMood = "Inspirational";
    } else if (/(tear|heartbreak|grief|memory|loss|love)/.test(textLower)) {
      recommendedMood = "Emotional";
    }
  }

  const allTracksRaw = await options.supabase
    .from("audio_assets")
    .select("*")
    .eq("asset_type", "music")
    .eq("status", "verified")
    .eq("commercial_use_cleared", true);

  if (allTracksRaw.error) {
    throw new Error(`Failed to inspect music catalog: ${allTracksRaw.error.message}`);
  }

  const verifiedRows = (allTracksRaw.data ?? []) as AudioAssetRow[];
  const scoredRows = [...verifiedRows]
    .map((row) => ({
      row,
      score: scoreTrackForVideo(row, recommendedMood, options.category, guidance.targetBpmRange),
    }))
    .sort((a, b) => b.score - a.score);

  const hydrated = await listVerifiedMusicTracks({
    supabase: options.supabase,
    includeSignedUrls: true,
  });
  const byId = new Map(hydrated.map((t) => [t.id, t]));
  const candidateTracks = scoredRows
    .map((s) => byId.get(s.row.id))
    .filter((t): t is VerifiedMusicTrack => Boolean(t));

  const recommendedTrack = candidateTracks[0] ?? null;
  const moodSpec = MUSIC_MOOD_SPECS.find((m) => m.mood === recommendedMood);

  if (candidateTracks.length === 0) {
    return {
      recommendedMood,
      secondaryMoods: guidance.secondaryMoods,
      guidance,
      recommendedTrack: null,
      candidateTracks: [],
      libraryEmpty: true,
      reason: `${guidance.rationale} Recommended mood: ${recommendedMood} (${moodSpec?.bpmRange[0] ?? guidance.targetBpmRange[0]}–${moodSpec?.bpmRange[1] ?? guidance.targetBpmRange[1]} BPM).`,
      emptyLibraryGuidance:
        "No verified licensed background music tracks are currently in your ShortSuite library. Import a royalty-free / commercial-use cleared MP3, WAV, or OGG track with creator & license metadata, or mix Voice + SFX cleanly now.",
    };
  }

  return {
    recommendedMood,
    secondaryMoods: guidance.secondaryMoods,
    guidance,
    recommendedTrack,
    candidateTracks,
    libraryEmpty: false,
    reason: `${guidance.rationale} Best verified match for ${options.category} in ${recommendedMood} mood: "${recommendedTrack?.title}".`,
    emptyLibraryGuidance: null,
  };
}

export function buildMusicTimelinePlan(options: {
  trackId: string;
  trackTitle: string;
  sourceDurationSeconds: number;
  targetDurationSeconds: number;
  trimStartSeconds?: number;
  trimEndSeconds?: number | null;
  fadeInSeconds?: number;
  fadeOutSeconds?: number;
}): MusicTimelinePlan {
  const sourceDur = Math.max(0.5, Number(options.sourceDurationSeconds));
  const trimStart = Math.max(0, Math.min(sourceDur - 0.5, options.trimStartSeconds ?? 0));
  const rawTrimEnd = options.trimEndSeconds ?? sourceDur;
  const trimEnd = Math.max(trimStart + 0.5, Math.min(sourceDur, rawTrimEnd));
  const segmentDuration = Number((trimEnd - trimStart).toFixed(3));
  const targetDur = Math.max(0.5, Number(options.targetDurationSeconds));
  const loopNeeded = segmentDuration + 0.05 < targetDur;
  const loopCount = loopNeeded ? Math.ceil(targetDur / segmentDuration) : 1;

  const fadeInSeconds = Number(
    Math.min(options.fadeInSeconds ?? 0.6, targetDur * 0.25).toFixed(2)
  );
  const fadeOutSeconds = Number(
    Math.min(options.fadeOutSeconds ?? 1.2, targetDur * 0.35).toFixed(2)
  );

  return {
    trackId: options.trackId,
    trackTitle: options.trackTitle,
    sourceDurationSeconds: Number(sourceDur.toFixed(3)),
    targetDurationSeconds: Number(targetDur.toFixed(3)),
    trimStartSeconds: Number(trimStart.toFixed(3)),
    trimEndSeconds: Number(trimEnd.toFixed(3)),
    segmentDurationSeconds: segmentDuration,
    loopCount,
    loopCrossfadeApplied: loopNeeded,
    fadeInSeconds,
    fadeOutSeconds,
  };
}
