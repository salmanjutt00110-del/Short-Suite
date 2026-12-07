import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json, VoiceGenerationRow } from "@/types/database";
import {
  getFallbackVoiceChain,
  getVoiceById,
  type VoiceCatalogEntry,
} from "@/config/voices";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import { getVoiceWorkerConfig } from "@/lib/supabase/env";
import { prepareScriptForSpeech } from "@/lib/voice/normalizer";
import { clampSpeechSpeed, synthesizeWithKokoro } from "@/lib/voice/kokoro";
import { synthesizeWithEdgeTts, type EdgeWordBoundaryEvent } from "@/lib/voice/edge-tts";
import {
  isGoogleCloudTtsConfigured,
  synthesizeWithGoogleCloudTts,
} from "@/lib/voice/google-tts";
import { inspectAudioBuffer } from "@/lib/voice/audio-inspect";
import { generateWordLevelAlignment } from "@/lib/voice/aligner";
import { uploadPrivateVoiceArtifacts } from "@/lib/voice/storage";

export interface ExecutedTtsResult {
  effectiveVoice: VoiceCatalogEntry;
  fallbackUsed: boolean;
  attempts: Array<{ provider: string; voiceId: string; error?: string }>;
  audioBuffer: Buffer;
  format: "wav" | "mp3";
  mimeType: "audio/wav" | "audio/mpeg";
  durationSeconds: number;
  sampleRate: number;
  chunkCount: number;
  edgeWordEvents?: EdgeWordBoundaryEvent[];
}

export async function executeTtsWithFallback(options: {
  primaryVoice: VoiceCatalogEntry;
  normalizedScript: string;
  speechRate: number;
  previewSingleChunk?: boolean;
  onAttemptFailed?: (info: { provider: string; voiceId: string; message: string }) => Promise<void> | void;
}): Promise<ExecutedTtsResult> {
  const rawChain = getFallbackVoiceChain(options.primaryVoice, {
    includeGoogleTts: isGoogleCloudTtsConfigured(),
  });
  const skipLocalKokoro = process.env.VERCEL === "1" && !getVoiceWorkerConfig();
  const chain = skipLocalKokoro
    ? rawChain.filter((c) => c.provider !== "kokoro")
    : rawChain;
  const attempts: ExecutedTtsResult["attempts"] = [];

  for (let i = 0; i < chain.length; i++) {
    const cand = chain[i]!;
    const candRate = Number(
      Math.max(
        cand.supportedControls.minRate,
        Math.min(cand.supportedControls.maxRate, clampSpeechSpeed(options.speechRate))
      ).toFixed(2)
    );
    const prepared = prepareScriptForSpeech(
      options.normalizedScript,
      cand.provider === "kokoro" ? 320 : 420
    );
    const chunks = options.previewSingleChunk ? prepared.chunks.slice(0, 1) : prepared.chunks;

    try {
      let audioBuffer: Buffer;
      let format: "wav" | "mp3" = "wav";
      let mimeType: "audio/wav" | "audio/mpeg" = "audio/wav";
      let durationSeconds = 0;
      let sampleRate = 24000;
      let edgeWordEvents: EdgeWordBoundaryEvent[] | undefined;

      if (cand.provider === "kokoro") {
        const res = await synthesizeWithKokoro({
          chunks,
          voiceId: cand.voiceId,
          speechRate: candRate,
          timeoutMs: options.previewSingleChunk ? 60000 : 120000,
        });
        audioBuffer = res.audioBuffer;
        format = res.format;
        mimeType = res.mimeType;
        durationSeconds = res.durationSeconds;
        sampleRate = res.sampleRate;
      } else if (cand.provider === "edge_tts") {
        const res = await synthesizeWithEdgeTts({
          chunks,
          voiceId: cand.voiceId,
          speechRate: candRate,
          timeoutMs: options.previewSingleChunk ? 25000 : 60000,
        });
        audioBuffer = res.audioBuffer;
        format = res.format;
        mimeType = res.mimeType;
        durationSeconds = res.durationSeconds;
        sampleRate = res.sampleRate;
        edgeWordEvents = res.wordEvents;
      } else {
        const res = await synthesizeWithGoogleCloudTts({
          text: options.previewSingleChunk ? chunks[0] || prepared.normalizedScript : prepared.normalizedScript,
          voiceId: cand.voiceId,
          languageCode: cand.locale,
          speakingRate: candRate,
        });
        const inspected = await inspectAudioBuffer(res.audioBuffer, "mp3");
        audioBuffer = res.audioBuffer;
        format = "mp3";
        mimeType = "audio/mpeg";
        durationSeconds = inspected.durationSeconds;
        sampleRate = inspected.sampleRate;
      }

      if (!audioBuffer || audioBuffer.length < 256 || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
        throw new Error(`TTS provider "${cand.provider}" returned empty or zero-duration audio.`);
      }

      attempts.push({ provider: cand.provider, voiceId: cand.voiceId });
      return {
        effectiveVoice: cand,
        fallbackUsed: i > 0 || cand.id !== options.primaryVoice.id,
        attempts,
        audioBuffer,
        format,
        mimeType,
        durationSeconds,
        sampleRate,
        chunkCount: chunks.length,
        edgeWordEvents,
      };
    } catch (err) {
      const msg = sanitizeLogMessage(err instanceof Error ? err.message : "TTS provider failed.");
      attempts.push({ provider: cand.provider, voiceId: cand.voiceId, error: msg });
      await options.onAttemptFailed?.({ provider: cand.provider, voiceId: cand.voiceId, message: msg });
    }
  }

  const lastReason = attempts[attempts.length - 1]?.error || "All configured TTS engines are unavailable.";
  throw new VoicePipelineError(
    `Voice generation unavailable in this runtime (${attempts.map((a) => a.provider).join(" -> ")}): ${lastReason}`,
    503
  );
}

export interface VoicePipelineResult {
  voiceGeneration: VoiceGenerationRow;
  signedAudioUrl: string;
  jobId: string;
  metrics: {
    synthesisMs: number;
    alignmentMs: number;
    uploadMs: number;
    durationSeconds: number;
    fileSizeBytes: number;
    sampleRate: number;
    wordCount: number;
    chunkCount: number;
    alignmentProvider: string;
  };
}

export class VoicePipelineError extends Error {
  status: number;
  jobId?: string;
  voiceGenerationId?: string;

  constructor(message: string, status = 500, jobId?: string, voiceGenerationId?: string) {
    super(message);
    this.name = "VoicePipelineError";
    this.status = status;
    this.jobId = jobId;
    this.voiceGenerationId = voiceGenerationId;
  }
}

async function appendJobLog(
  supabase: SupabaseClient<Database>,
  userId: string,
  jobId: string,
  level: "debug" | "info" | "warn" | "error",
  message: string
): Promise<void> {
  await supabase.from("generation_logs").insert({
    user_id: userId,
    job_id: jobId,
    log_level: level,
    message: sanitizeLogMessage(message).slice(0, 500),
  });
}

export async function runVoiceGenerationPipeline(options: {
  supabase: SupabaseClient<Database>;
  userId: string;
  videoId: string;
  voiceId: string;
  speechRate: number;
  scriptOverride?: string;
  reason?: string;
}): Promise<VoicePipelineResult> {
  const { supabase, userId, videoId } = options;

  const voice: VoiceCatalogEntry | null = getVoiceById(options.voiceId);
  if (!voice) {
    throw new VoicePipelineError(
      `Voice "${options.voiceId}" is not available in the verified voice catalog.`,
      400
    );
  }

  // 1. Verify ownership and load approved/saved script from database
  const { data: video, error: videoError } = await supabase
    .from("videos")
    .select("id, user_id, title, language, complete_script, approved_at, status")
    .eq("id", videoId)
    .eq("user_id", userId)
    .maybeSingle();

  if (videoError || !video) {
    throw new VoicePipelineError(
      "Video project not found or unauthorized for this account.",
      404
    );
  }

  const rawScript = (options.scriptOverride ?? video.complete_script ?? "").trim();
  if (rawScript.length < 15) {
    throw new VoicePipelineError(
      "Generate and save a script before creating an AI voiceover.",
      400
    );
  }

  const clampedRate = Number(
    Math.max(
      voice.supportedControls.minRate,
      Math.min(voice.supportedControls.maxRate, clampSpeechSpeed(options.speechRate))
    ).toFixed(2)
  );

  // 2. Deterministic script normalization + sentence chunking
  const prepared = prepareScriptForSpeech(rawScript, voice.provider === "kokoro" ? 320 : 420);
  if (prepared.wordCount === 0) {
    throw new VoicePipelineError("Script contains no spoken words to synthesize.", 400);
  }

  const startedAtIso = new Date().toISOString();

  // 3. Create generation_jobs tracking record
  const { data: jobRow, error: jobCreateErr } = await supabase
    .from("generation_jobs")
    .insert({
      user_id: userId,
      video_id: videoId,
      status: "processing",
      progress: 15,
      current_step: `Normalizing script (${prepared.chunks.length} chunk${prepared.chunks.length === 1 ? "" : "s"}) for ${voice.displayName}`,
      provider: voice.provider,
      model: voice.voiceId,
      job_type: "voice_generation",
      started_at: startedAtIso,
    })
    .select("id")
    .single();

  if (jobCreateErr || !jobRow) {
    throw new VoicePipelineError(
      `Unable to create voice generation job: ${sanitizeLogMessage(jobCreateErr?.message ?? "unknown")}`,
      500
    );
  }

  const jobId = jobRow.id;
  const initialFormat = voice.provider === "kokoro" ? "wav" : "mp3";
  const initialMime = initialFormat === "wav" ? "audio/wav" : "audio/mpeg";

  // 4. Create voice_generations row
  const { data: vgRow, error: vgCreateErr } = await supabase
    .from("voice_generations")
    .insert({
      user_id: userId,
      video_id: videoId,
      job_id: jobId,
      provider: voice.provider,
      voice_id: voice.voiceId,
      voice_name: voice.displayName,
      language: voice.language,
      locale: voice.locale,
      speech_rate: clampedRate,
      original_script: prepared.originalScript,
      normalized_script: prepared.normalizedScript,
      chunk_count: prepared.chunks.length,
      storage_bucket: "voice-assets",
      audio_format: initialFormat,
      mime_type: initialMime,
      alignment_status: "pending",
      word_count: prepared.wordCount,
    })
    .select("*")
    .single();

  if (vgCreateErr || !vgRow) {
    await supabase
      .from("generation_jobs")
      .update({
        status: "failed",
        progress: 100,
        error_message: "Failed to initialize voice_generations record.",
        completed_at: new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("user_id", userId);
    throw new VoicePipelineError("Failed to initialize voice generation record.", 500, jobId);
  }

  const generationId = vgRow.id;

  const failJobAndRecord = async (errMsg: string, httpStatus = 502): Promise<never> => {
    const cleanMsg = sanitizeLogMessage(errMsg).slice(0, 480);
    await Promise.all([
      supabase
        .from("generation_jobs")
        .update({
          status: "failed",
          progress: 100,
          current_step: "Voice pipeline failed",
          error_message: cleanMsg,
          completed_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .eq("user_id", userId),
      supabase
        .from("voice_generations")
        .update({
          alignment_status: "failed",
          error_message: cleanMsg,
        })
        .eq("id", generationId)
        .eq("user_id", userId),
      appendJobLog(supabase, userId, jobId, "error", cleanMsg),
    ]);
    throw new VoicePipelineError(cleanMsg, httpStatus, jobId, generationId);
  };

  await appendJobLog(
    supabase,
    userId,
    jobId,
    "info",
    `${options.reason ? `[${options.reason}] ` : ""}Synthesizing ${prepared.wordCount} words (${prepared.chunks.length} chunks) via ${voice.provider} (${voice.voiceId} @ ${clampedRate}x).`
  );

  // 5. Real TTS synthesis with deterministic provider fallback (Kokoro -> Edge Neural TTS -> Google Cloud TTS)
  const synthStart = performance.now();
  let effectiveVoice = voice;
  let audioBuffer: Buffer;
  let audioFormat: "wav" | "mp3" = "wav";
  let mimeType: "audio/wav" | "audio/mpeg" = "audio/wav";
  let durationSeconds = 0;
  let sampleRate = 24000;
  let chunkCount = prepared.chunks.length;
  let edgeWordEvents: EdgeWordBoundaryEvent[] | undefined;

  try {
    const synthResult = await executeTtsWithFallback({
      primaryVoice: voice,
      normalizedScript: prepared.normalizedScript,
      speechRate: clampedRate,
      onAttemptFailed: async ({ provider, voiceId: attemptedVoiceId, message }) => {
        await appendJobLog(
          supabase,
          userId,
          jobId,
          "warn",
          `TTS fallback triggered from ${provider} (${attemptedVoiceId}): ${message}`
        );
      },
    });
    effectiveVoice = synthResult.effectiveVoice;
    audioBuffer = synthResult.audioBuffer;
    audioFormat = synthResult.format;
    mimeType = synthResult.mimeType;
    durationSeconds = synthResult.durationSeconds;
    sampleRate = synthResult.sampleRate;
    chunkCount = synthResult.chunkCount;
    edgeWordEvents = synthResult.edgeWordEvents;

    if (synthResult.fallbackUsed) {
      await appendJobLog(
        supabase,
        userId,
        jobId,
        "info",
        `Switched voice engine to ${effectiveVoice.provider} (${effectiveVoice.voiceId}) after primary fallback.`
      );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "TTS synthesis failed.";
    return failJobAndRecord(message, err instanceof VoicePipelineError ? err.status : 502);
  }

  const synthesisMs = Math.round(performance.now() - synthStart);

  // 6. Transition job & voice record to aligning (persisting ACTUAL provider + voice metadata)
  await Promise.all([
    supabase
      .from("generation_jobs")
      .update({
        status: "aligning",
        progress: 65,
        provider: effectiveVoice.provider,
        model: effectiveVoice.voiceId,
        current_step: `Audio ready (${durationSeconds.toFixed(2)}s via ${effectiveVoice.providerLabel}). Running word-level alignment.`,
      })
      .eq("id", jobId)
      .eq("user_id", userId),
    supabase
      .from("voice_generations")
      .update({
        provider: effectiveVoice.provider,
        voice_id: effectiveVoice.voiceId,
        voice_name: effectiveVoice.displayName,
        locale: effectiveVoice.locale,
        audio_format: audioFormat,
        mime_type: mimeType,
        chunk_count: chunkCount,
        alignment_status: "aligning",
        duration_seconds: durationSeconds,
        sample_rate: sampleRate,
        file_size_bytes: audioBuffer.length,
      })
      .eq("id", generationId)
      .eq("user_id", userId),
    appendJobLog(
      supabase,
      userId,
      jobId,
      "info",
      `TTS complete via ${effectiveVoice.provider}:${effectiveVoice.voiceId} in ${synthesisMs}ms: ${audioFormat.toUpperCase()}, ${durationSeconds}s, ${audioBuffer.length} bytes @ ${sampleRate} Hz.`
    ),
  ]);

  // 7. Genuine word-level timestamp extraction & deterministic validation
  const alignStart = performance.now();
  const alignment = await generateWordLevelAlignment({
    normalizedScript: prepared.normalizedScript,
    language: voice.language,
    audioBuffer,
    format: audioFormat,
    durationSeconds,
    edgeWordEvents,
  });
  const alignmentMs = Math.round(performance.now() - alignStart);

  if (alignment.alignmentStatus === "failed") {
    return failJobAndRecord(
      `Word alignment validation failed: ${alignment.validationErrors.join("; ")}`,
      422
    );
  }

  // 8. Upload private audio + timing artifacts into Supabase Storage bucket
  const uploadStart = performance.now();
  let uploaded;
  try {
    uploaded = await uploadPrivateVoiceArtifacts({
      supabase,
      userId,
      videoId,
      generationId,
      audioBuffer,
      format: audioFormat,
      mimeType,
      alignmentPayload: alignment,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Private storage upload failed.";
    return failJobAndRecord(message, 500);
  }
  const uploadMs = Math.round(performance.now() - uploadStart);

  // 9. Persist media_assets record + update voice_generations + link selected video voice
  const { error: mediaErr } = await supabase.from("media_assets").insert({
    user_id: userId,
    video_id: videoId,
    asset_type: "audio_voiceover",
    source: effectiveVoice.provider,
    provider_asset_id: generationId,
    storage_bucket: uploaded.bucket,
    storage_path: uploaded.audioPath,
    duration_seconds: durationSeconds,
    file_size_bytes: audioBuffer.length,
    sample_rate: sampleRate,
    attribution_text: `${effectiveVoice.providerLabel} — ${effectiveVoice.displayName} (${effectiveVoice.locale})`,
    license_metadata: {
      provider: effectiveVoice.provider,
      voice_id: effectiveVoice.voiceId,
      requested_voice_id: voice.voiceId,
      fallback_used: effectiveVoice.id !== voice.id,
      language: effectiveVoice.language,
      locale: effectiveVoice.locale,
      speech_rate: clampedRate,
      alignment_provider: alignment.alignmentProvider,
      alignment_status: alignment.alignmentStatus,
      word_count: alignment.words.length,
    } as Json,
  });

  if (mediaErr) {
    await appendJobLog(
      supabase,
      userId,
      jobId,
      "warn",
      `media_assets warning: ${mediaErr.message}`
    );
  }

  const { data: updatedVg, error: vgUpdateErr } = await supabase
    .from("voice_generations")
    .update({
      audio_storage_path: uploaded.audioPath,
      alignment_storage_path: uploaded.alignmentPath,
      audio_format: audioFormat,
      mime_type: mimeType,
      duration_seconds: durationSeconds,
      sample_rate: sampleRate,
      file_size_bytes: audioBuffer.length,
      alignment_status: alignment.alignmentStatus,
      alignment_provider: alignment.alignmentProvider,
      word_count: alignment.words.length,
      word_timings: alignment.words as unknown as Json,
      validation_warnings: alignment.warnings,
      error_message: null,
      is_approved: false,
      approved_at: null,
    })
    .eq("id", generationId)
    .eq("user_id", userId)
    .select("*")
    .single();

  if (vgUpdateErr || !updatedVg) {
    return failJobAndRecord(
      vgUpdateErr?.message || "Unable to finalize voice generation record.",
      500
    );
  }

  await Promise.all([
    supabase
      .from("videos")
      .update({
        selected_voice_generation_id: generationId,
        voice_preference: effectiveVoice.id,
        voice_approved_at: null,
      })
      .eq("id", videoId)
      .eq("user_id", userId),
    supabase
      .from("generation_jobs")
      .update({
        status: "completed",
        progress: 100,
        current_step: `Voiceover ready (${alignment.words.length} aligned words)`,
        completed_at: new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("user_id", userId),
    appendJobLog(
      supabase,
      userId,
      jobId,
      "info",
      `Completed in synth=${synthesisMs}ms align=${alignmentMs}ms (${alignment.alignmentProvider}) upload=${uploadMs}ms.`
    ),
  ]);

  return {
    voiceGeneration: updatedVg,
    signedAudioUrl: uploaded.signedAudioUrl,
    jobId,
    metrics: {
      synthesisMs,
      alignmentMs,
      uploadMs,
      durationSeconds,
      fileSizeBytes: audioBuffer.length,
      sampleRate,
      wordCount: alignment.words.length,
      chunkCount,
      alignmentProvider: alignment.alignmentProvider,
    },
  };
}
