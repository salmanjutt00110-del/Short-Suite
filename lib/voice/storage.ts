import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { WordAlignmentResult } from "@/lib/voice/aligner";

export const VOICE_ASSETS_BUCKET = "voice-assets";
export const SIGNED_PLAYBACK_TTL_SECONDS = 900; // 15 minutes

export interface UploadedVoiceArtifacts {
  bucket: string;
  audioPath: string;
  alignmentPath: string;
  signedAudioUrl: string;
}

export async function uploadPrivateVoiceArtifacts(options: {
  supabase: SupabaseClient<Database>;
  userId: string;
  videoId: string;
  generationId: string;
  audioBuffer: Buffer;
  format: "wav" | "mp3";
  mimeType: string;
  alignmentPayload: WordAlignmentResult;
}): Promise<UploadedVoiceArtifacts> {
  const { supabase, userId, videoId, generationId } = options;

  // Path always starts with userId/ so Supabase Storage RLS matches foldername(name)[1] == auth.uid()
  const basePath = `${userId}/${videoId}/${generationId}`;
  const audioPath = `${basePath}/voiceover.${options.format}`;
  const alignmentPath = `${basePath}/word-timings.json`;

  const audioUpload = await supabase.storage
    .from(VOICE_ASSETS_BUCKET)
    .upload(audioPath, options.audioBuffer, {
      contentType: options.mimeType,
      upsert: true,
    });

  if (audioUpload.error) {
    throw new Error(`Failed to upload voice audio to private storage: ${audioUpload.error.message}`);
  }

  const timingJson = Buffer.from(
    JSON.stringify(
      {
        language: options.alignmentPayload.language,
        duration_seconds: options.alignmentPayload.duration_seconds,
        alignment_provider: options.alignmentPayload.alignmentProvider,
        alignment_status: options.alignmentPayload.alignmentStatus,
        words: options.alignmentPayload.words,
      },
      null,
      2
    ),
    "utf8"
  );

  const timingUpload = await supabase.storage
    .from(VOICE_ASSETS_BUCKET)
    .upload(alignmentPath, timingJson, {
      contentType: "application/json",
      upsert: true,
    });

  if (timingUpload.error) {
    throw new Error(
      `Failed to upload word timing artifact: ${timingUpload.error.message}`
    );
  }

  const signed = await supabase.storage
    .from(VOICE_ASSETS_BUCKET)
    .createSignedUrl(audioPath, SIGNED_PLAYBACK_TTL_SECONDS);

  if (signed.error || !signed.data?.signedUrl) {
    throw new Error(
      signed.error?.message || "Unable to create signed playback URL for voice audio."
    );
  }

  return {
    bucket: VOICE_ASSETS_BUCKET,
    audioPath,
    alignmentPath,
    signedAudioUrl: signed.data.signedUrl,
  };
}

export async function createVoiceSignedUrl(options: {
  supabase: SupabaseClient<Database>;
  bucket?: string | null;
  storagePath: string;
  expiresInSeconds?: number;
}): Promise<string> {
  const bucket = options.bucket || VOICE_ASSETS_BUCKET;
  const res = await options.supabase.storage
    .from(bucket)
    .createSignedUrl(
      options.storagePath,
      options.expiresInSeconds ?? SIGNED_PLAYBACK_TTL_SECONDS
    );

  if (res.error || !res.data?.signedUrl) {
    throw new Error(res.error?.message || "Failed to generate signed audio URL.");
  }

  return res.data.signedUrl;
}
