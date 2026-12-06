import type { SupabaseClient } from "@supabase/supabase-js";
import type { AlignedWordTiming } from "@/lib/voice/aligner";
import type {
  Database,
  VideoRow,
  VideoSceneRow,
  VoiceGenerationRow,
} from "@/types/database";

export interface OwnedPhase06VideoContext {
  video: VideoRow;
  scenes: VideoSceneRow[];
  voiceGeneration: VoiceGenerationRow;
  wordTimings: AlignedWordTiming[];
}

export async function loadOwnedPhase06VideoContext(options: {
  supabase: SupabaseClient<Database>;
  userId: string;
  videoId: string;
  voiceGenerationId?: string;
}): Promise<OwnedPhase06VideoContext> {
  const { data: video, error: videoError } = await options.supabase
    .from("videos")
    .select("*")
    .eq("id", options.videoId)
    .eq("user_id", options.userId)
    .maybeSingle();

  if (videoError) {
    throw new Error(`Unable to load video: ${videoError.message}`);
  }
  if (!video) {
    const err = new Error("Video not found or you do not have access.");
    (err as Error & { status?: number }).status = 404;
    throw err;
  }

  const targetVoiceId = options.voiceGenerationId || video.selected_voice_generation_id;
  let voiceGen: VoiceGenerationRow | null = null;

  if (targetVoiceId) {
    const { data, error } = await options.supabase
      .from("voice_generations")
      .select("*")
      .eq("id", targetVoiceId)
      .eq("video_id", video.id)
      .eq("user_id", options.userId)
      .maybeSingle();
    if (error) {
      throw new Error(`Unable to load voice generation: ${error.message}`);
    }
    voiceGen = data as VoiceGenerationRow | null;
  } else {
    const { data, error } = await options.supabase
      .from("voice_generations")
      .select("*")
      .eq("video_id", video.id)
      .eq("user_id", options.userId)
      .order("is_approved", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      throw new Error(`Unable to load latest voice generation: ${error.message}`);
    }
    voiceGen = data as VoiceGenerationRow | null;
  }

  if (!voiceGen || !voiceGen.audio_storage_path) {
    const err = new Error(
      "Generate and verify a Phase 05 voiceover before running Phase 06 audio mixing and captions."
    );
    (err as Error & { status?: number }).status = 409;
    throw err;
  }

  const rawWords = Array.isArray(voiceGen.word_timings)
    ? (voiceGen.word_timings as unknown as AlignedWordTiming[])
    : [];

  if (rawWords.length === 0) {
    const err = new Error(
      "This voiceover has no real word-level timings yet. Re-align or regenerate the Phase 05 voiceover."
    );
    (err as Error & { status?: number }).status = 409;
    throw err;
  }

  const { data: scenes, error: scenesError } = await options.supabase
    .from("video_scenes")
    .select("*")
    .eq("video_id", video.id)
    .order("scene_number", { ascending: true });

  if (scenesError) {
    throw new Error(`Unable to load video scenes: ${scenesError.message}`);
  }

  return {
    video: video as VideoRow,
    scenes: (scenes ?? []) as VideoSceneRow[],
    voiceGeneration: voiceGen,
    wordTimings: rawWords,
  };
}
