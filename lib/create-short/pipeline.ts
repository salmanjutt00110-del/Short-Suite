import type { SupabaseClient } from "@supabase/supabase-js";
import { STUDIO_SFX_BY_KEY, type SfxKey } from "@/config/sfx";
import { resolveCaptionStyleSpec } from "@/config/captions";
import { getDefaultVoiceForLanguage } from "@/config/voices";
import { renderAndUploadAudioMix, type AudioMixValidationReport } from "@/lib/audio/mixer";
import {
  buildMusicTimelinePlan,
  recommendMusicForVideo,
  type MusicTimelinePlan,
} from "@/lib/audio/music-engine";
import { extractSpeechIntervals, generateAutoSfxCues, type GeneratedSfxCue } from "@/lib/audio/sfx-automation";
import { recommendCaptionStyleForVideo } from "@/lib/captions/recommender";
import {
  buildPhase07RenderManifest,
  getSafeMarginsForZone,
} from "@/lib/captions/manifest";
import { buildSrtFromSegments, segmentWordTimingsToCaptions } from "@/lib/captions/segmenter";
import {
  detectSpokenLanguageFromText,
  parseWizardOptions,
} from "@/lib/create-short/schemas";
import { matchMediaForScenes } from "@/lib/media/matcher";
import { persistSelectedSceneAsset } from "@/lib/media/persist";
import { computeManifestChecksum } from "@/lib/render/manifest-validator";
import { computeBackendProductionEta } from "@/lib/render/eta";
import { createAndDispatchRenderJob } from "@/lib/render/orchestrator";
import { validateR2Configuration } from "@/lib/render/r2-storage";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import type { AlignedWordTiming } from "@/lib/voice/aligner";
import { runVoiceGenerationPipeline } from "@/lib/voice/pipeline";
import type {
  AudioAssetRow,
  Database,
  Json,
  Phase06RenderPackageRow,
  VideoAudioMixRow,
  VideoCaptionTrackRow,
  VideoRow,
  VideoSceneRow,
  VoiceGenerationRow,
} from "@/types/database";
import type {
  MusicMood,
  Phase06CaptionSettings,
  Phase06DuckingSettings,
  Phase06SpeechInterval,
  SceneVisualIntent,
  VisualBrief,
} from "@/types/shortsuite";

const activeProductionJobs = new Set<string>();

export { detectSpokenLanguageFromText, parseWizardOptions };

async function updatePipelineProgress(options: {
  supabase: SupabaseClient<Database>;
  userId: string;
  videoId: string;
  jobId: string;
  stageKey: string;
  status: Database["public"]["Tables"]["generation_jobs"]["Update"]["status"];
  progress: number;
  message: string;
  durationSeconds: number;
  clipCount: number;
  captionStyleId: string;
  startedAtIso: string;
  telemetry?: Record<string, unknown>;
}) {
  const eta = await computeBackendProductionEta({
    supabase: options.supabase,
    userId: options.userId,
    targetDurationSeconds: options.durationSeconds,
    clipCount: options.clipCount,
    captionStyleId: options.captionStyleId,
    currentStage: options.stageKey,
    progress: options.progress,
    startedAtIso: options.startedAtIso,
  });

  await Promise.all([
    options.supabase
      .from("videos")
      .update({
        production_stage: options.stageKey,
        estimated_completion_at: eta.estimatedCompletionAt,
        ...(options.stageKey !== "completed" && options.stageKey !== "failed"
          ? { workflow_step: 6 }
          : {}),
      })
      .eq("id", options.videoId)
      .eq("user_id", options.userId),
    options.supabase
      .from("generation_jobs")
      .update({
        status: options.status,
        progress: options.progress,
        current_step: options.message,
        estimated_completion_at: eta.estimatedCompletionAt,
        ...(options.telemetry ? { stage_telemetry: options.telemetry as unknown as Json } : {}),
      })
      .eq("id", options.jobId)
      .eq("user_id", options.userId),
  ]);
}

async function isJobCancelled(
  supabase: SupabaseClient<Database>,
  jobId: string
): Promise<boolean> {
  const { data } = await supabase
    .from("generation_jobs")
    .select("status")
    .eq("id", jobId)
    .maybeSingle();
  return data?.status === "cancelled";
}

/**
 * Automated Phase 07.1 end-to-end production pipeline.
 * Preserves completed stages (scenes/media, voice, mix, captions) so retry picks up
 * safely from the exact unfinished step without recreating finished work.
 */
export async function runCreateShortBackgroundPipeline(options: {
  supabase: SupabaseClient<Database>;
  userId: string;
  videoId: string;
  jobId: string;
}): Promise<void> {
  if (activeProductionJobs.has(options.videoId)) return;
  activeProductionJobs.add(options.videoId);

  const startedAtIso = new Date().toISOString();
  const { supabase, userId, videoId, jobId } = options;

  try {
    // DB-level lock check so multiple Cloud Run workers cannot execute the same production job twice
    const { data: jobRow } = await supabase
      .from("generation_jobs")
      .select("status, stage_telemetry")
      .eq("id", jobId)
      .eq("user_id", userId)
      .maybeSingle();

    if (!jobRow || ["completed", "cancelled"].includes(jobRow.status)) {
      return;
    }
    const existingTel =
      jobRow.stage_telemetry &&
      typeof jobRow.stage_telemetry === "object" &&
      !Array.isArray(jobRow.stage_telemetry)
        ? (jobRow.stage_telemetry as Record<string, unknown>)
        : {};
    const lockTs =
      typeof existingTel.workerLockedAt === "string"
        ? new Date(existingTel.workerLockedAt).getTime()
        : 0;
    if (lockTs > 0 && Date.now() - lockTs < 10 * 60_000) {
      return;
    }

    await supabase
      .from("generation_jobs")
      .update({
        stage_telemetry: { ...existingTel, workerLockedAt: startedAtIso } as unknown as Json,
      })
      .eq("id", jobId)
      .eq("user_id", userId);

    const { data: videoData } = await supabase
      .from("videos")
      .select("*")
      .eq("id", videoId)
      .eq("user_id", userId)
      .single();

    if (!videoData) {
      throw new Error("Project not found during pipeline initialization.");
    }
    const video = videoData as VideoRow;
    const wiz = parseWizardOptions(video.wizard_options);
    const captionSpec = resolveCaptionStyleSpec(video.caption_preference || "kinetic-pro");
    const targetDur = Number(video.duration || 40);

    const { data: scenesData } = await supabase
      .from("video_scenes")
      .select("*")
      .eq("video_id", videoId)
      .order("scene_number", { ascending: true });

    let scenes = (scenesData ?? []) as VideoSceneRow[];
    if (scenes.length === 0) {
      throw new Error("Generate and validate script scenes before starting automated production.");
    }

    // STAGE A: Automatic Media Discovery (reusing Phase 06.1 multi-pass Pixabay/Unsplash matcher)
    const missingMediaScenes = scenes.filter((s) => !s.selected_media_asset_id);
    if (missingMediaScenes.length > 0) {
      if (await isJobCancelled(supabase, jobId)) return;
      await updatePipelineProgress({
        supabase,
        userId,
        videoId,
        jobId,
        stageKey: "media_searching",
        status: "processing",
        progress: 16,
        message: `Finding real stock visuals across ${scenes.length} scenes`,
        durationSeconds: targetDur,
        clipCount: scenes.length,
        captionStyleId: captionSpec.id,
        startedAtIso,
      });

      const vb =
        video.visual_brief && typeof video.visual_brief === "object" && !Array.isArray(video.visual_brief)
          ? (video.visual_brief as unknown as Partial<VisualBrief>)
          : null;

      const { matches, summary } = await matchMediaForScenes(
        scenes.map((row) => ({
          scene_number: row.scene_number,
          visual_description: row.visual_description,
          estimated_duration: Number(row.duration),
          shot_type: row.shot_type,
          visual_intent:
            row.visual_intent && typeof row.visual_intent === "object" && !Array.isArray(row.visual_intent)
              ? (row.visual_intent as unknown as Partial<SceneVisualIntent>)
              : null,
          primary_search_keywords:
            row.visual_search_terms.length > 0 ? row.visual_search_terms : ["cinematic focus"],
          alternative_search_keywords: row.alternative_search_terms,
          preferred_media_type: row.preferred_media_type,
        })),
        {
          targetDurationSeconds: targetDur,
          visualBrief: vb,
        }
      );

      for (const m of matches) {
        const sceneRow = scenes.find((s) => s.scene_number === m.sceneNumber);
        if (!sceneRow) continue;

        await supabase
          .from("video_scenes")
          .update({
            search_queries: m.searchTermsTried as unknown as Json,
            candidate_media: m.candidates.slice(0, 6) as unknown as Json,
            selection_reason: m.recommended?.selectionReason ?? m.rejectionNotes[0] ?? null,
            quality_score:
              m.recommended?.qualityBreakdown?.totalScore ?? m.recommended?.relevanceScore ?? null,
          })
          .eq("id", sceneRow.id);

        if (m.recommended && !sceneRow.selected_media_asset_id) {
          await persistSelectedSceneAsset({
            supabase,
            userId,
            videoId,
            sceneId: sceneRow.id,
            sceneNumber: sceneRow.scene_number,
            asset: {
              provider: m.recommended.provider,
              providerAssetId: m.recommended.providerAssetId,
              mediaType: m.recommended.mediaType,
              sourceUrl: m.recommended.sourceUrl,
              previewUrl: m.recommended.previewUrl,
              pageUrl: m.recommended.pageUrl,
              width: m.recommended.width,
              height: m.recommended.height,
              durationSeconds: m.recommended.durationSeconds,
              attributionText: m.recommended.attributionText,
              authorName: m.recommended.authorName,
              authorUrl: m.recommended.authorUrl,
              licenseSummary: m.recommended.licenseSummary,
              cropStrategy:
                wiz.reframeMode === "center_crop"
                  ? "center_crop_fallback"
                  : m.recommended.cropStrategy,
              motionEffectSuggestion: wiz.autoTransitions
                ? m.recommended.motionEffectSuggestion
                : "none-native-motion",
              relevanceScore: m.recommended.relevanceScore,
              selectionReason: m.recommended.selectionReason,
            },
          });
        }
      }

      const { data: refreshedScenes } = await supabase
        .from("video_scenes")
        .select("*")
        .eq("video_id", videoId)
        .order("scene_number", { ascending: true });
      scenes = (refreshedScenes ?? scenes) as VideoSceneRow[];

      const matchedCount = scenes.filter((s) => Boolean(s.selected_media_asset_id)).length;
      if (matchedCount === 0) {
        throw new Error(
          summary.unmetTargetNotice || "Stock media providers returned zero usable HD clips for this topic."
        );
      }

      await updatePipelineProgress({
        supabase,
        userId,
        videoId,
        jobId,
        stageKey: "media_completed",
        status: "processing",
        progress: 28,
        message: `Matched ${matchedCount}/${scenes.length} verified stock visuals`,
        durationSeconds: targetDur,
        clipCount: scenes.length,
        captionStyleId: captionSpec.id,
        startedAtIso,
      });
    }

    // STAGE B: Automatic Voiceover Generation + Real Word Timings
    let voiceGen: VoiceGenerationRow | null = null;
    if (video.selected_voice_generation_id) {
      const { data: existingVoice } = await supabase
        .from("voice_generations")
        .select("*")
        .eq("id", video.selected_voice_generation_id)
        .eq("user_id", userId)
        .maybeSingle();
      if (existingVoice?.audio_storage_path && existingVoice.word_count > 0) {
        voiceGen = existingVoice as VoiceGenerationRow;
      }
    }

    if (!voiceGen) {
      if (await isJobCancelled(supabase, jobId)) return;
      await updatePipelineProgress({
        supabase,
        userId,
        videoId,
        jobId,
        stageKey: "voice_generating",
        status: "aligning",
        progress: 36,
        message: "Generating AI voiceover & word-level timings",
        durationSeconds: targetDur,
        clipCount: scenes.length,
        captionStyleId: captionSpec.id,
        startedAtIso,
      });

      const lang = detectSpokenLanguageFromText(video.complete_script || video.topic, video.language);
      const voicePreset = getDefaultVoiceForLanguage(lang);
      const voiceRes = await runVoiceGenerationPipeline({
        supabase,
        userId,
        videoId,
        voiceId: voicePreset.id,
        speechRate: 1.0,
        scriptOverride: video.complete_script || scenes.map((s) => s.narration).join(" "),
      });
      voiceGen = voiceRes.voiceGeneration;

      await supabase
        .from("videos")
        .update({
          selected_voice_generation_id: voiceGen.id,
          voice_approved_at: new Date().toISOString(),
          voice_preference: voiceGen.voice_id,
        })
        .eq("id", videoId)
        .eq("user_id", userId);
    }

    const wordTimings = Array.isArray(voiceGen.word_timings)
      ? (voiceGen.word_timings as unknown as AlignedWordTiming[])
      : [];

    // STAGE C: Automatic Music, Context SFX & FFmpeg Audio Mix
    let mixRow: VideoAudioMixRow | null = null;
    if (video.selected_audio_mix_id) {
      const { data: existingMix } = await supabase
        .from("video_audio_mix")
        .select("*")
        .eq("id", video.selected_audio_mix_id)
        .eq("user_id", userId)
        .maybeSingle();
      if (existingMix?.output_storage_path) {
        mixRow = existingMix as VideoAudioMixRow;
      }
    }

    let finalSfxCues: GeneratedSfxCue[] = [];
    if (!mixRow) {
      if (await isJobCancelled(supabase, jobId)) return;
      await updatePipelineProgress({
        supabase,
        userId,
        videoId,
        jobId,
        stageKey: "audio_mixing",
        status: "mixing_audio",
        progress: 50,
        message: "Matching background music, Studio SFX & EBU R128 loudness mix",
        durationSeconds: Number(voiceGen.duration_seconds || targetDur),
        clipCount: scenes.length,
        captionStyleId: captionSpec.id,
        startedAtIso,
      });

      const musicRec = await recommendMusicForVideo({
        supabase,
        category: video.detected_category || video.category,
        topic: video.topic,
        scriptText: video.complete_script || "",
        preferredMood: (video.music_mood as MusicMood) || undefined,
      });

      const selectedTrack = wiz.autoMusic ? musicRec.recommendedTrack : null;
      let rawMusicAsset: AudioAssetRow | null = null;
      if (selectedTrack) {
        const { data: mRow } = await supabase
          .from("audio_assets")
          .select("*")
          .eq("id", selectedTrack.id)
          .maybeSingle();
        rawMusicAsset = (mRow as AudioAssetRow | null) ?? null;
      }
      const speechIntervals = extractSpeechIntervals(wordTimings);
      const totalVoiceDur = Math.max(2, Number(voiceGen.duration_seconds || targetDur));

      if (wiz.autoSfx) {
        finalSfxCues = generateAutoSfxCues({
          category: video.detected_category || video.category,
          scenes,
          wordTimings,
          totalDurationSeconds: totalVoiceDur,
          endingCta: video.ending_cta,
        });

        if (finalSfxCues.length > 0) {
          await supabase.from("video_sfx_cues").delete().eq("video_id", videoId).eq("user_id", userId);
          await supabase.from("video_sfx_cues").insert(
            finalSfxCues.map((c) => ({
              user_id: userId,
              video_id: videoId,
              scene_id: c.sceneId,
              scene_number: c.sceneNumber,
              sfx_key: c.sfxKey,
              start_seconds: c.startSeconds,
              end_seconds: c.endSeconds,
              volume: c.volume,
              fade_in_ms: c.fadeInMs,
              fade_out_ms: c.fadeOutMs,
              cue_type: String(c.cueType),
              target_event: c.targetEvent,
              priority: c.priority,
              reason: c.reason,
              approval_status: "approved" as const,
            }))
          );
        }
      }

      const mixSettings: Phase06DuckingSettings = {
        enabled: true,
        intensity: musicRec.guidance.defaultDuckingIntensity,
        musicVolume: musicRec.guidance.defaultMusicVolume,
        voiceVolume: 1.0,
        sfxVolume: 0.92,
        fadeInSeconds: musicRec.guidance.fadeInSeconds,
        fadeOutSeconds: musicRec.guidance.fadeOutSeconds,
        musicTrimStartSeconds: 0,
        musicTrimEndSeconds: null,
        targetLufs: -14,
        truePeakLimitDb: -1.5,
      };

      const mixResult = await renderAndUploadAudioMix({
        supabase,
        userId,
        videoId,
        version: 1,
        voiceStorageBucket: voiceGen.storage_bucket,
        voiceStoragePath: voiceGen.audio_storage_path!,
        voiceDurationSeconds: totalVoiceDur,
        wordTimings,
        musicAsset: rawMusicAsset,
        musicMuted: !wiz.autoMusic || !rawMusicAsset,
        mixSettings,
        sfxCues: finalSfxCues,
        autoSfxEnabled: wiz.autoSfx,
      });

      const timelinePlan: MusicTimelinePlan | null = selectedTrack
        ? buildMusicTimelinePlan({
            trackId: selectedTrack.id,
            trackTitle: selectedTrack.title,
            sourceDurationSeconds: selectedTrack.durationSeconds,
            targetDurationSeconds: totalVoiceDur,
          })
        : null;

      const { data: savedMix, error: mixSaveErr } = await supabase
        .from("video_audio_mix")
        .insert({
          user_id: userId,
          video_id: videoId,
          voice_generation_id: voiceGen.id,
          music_asset_id: selectedTrack?.id ?? null,
          version: 1,
          mix_settings: mixSettings as unknown as Json,
          music_timeline: timelinePlan as unknown as Json,
          speech_intervals: speechIntervals as unknown as Json,
          duration_seconds: mixResult.durationSeconds,
          storage_bucket: mixResult.storageBucket,
          output_storage_path: mixResult.storagePath,
          validation_metadata: mixResult.validation as unknown as Json,
          approval_status: "approved",
          approved_at: new Date().toISOString(),
        })
        .select("*")
        .single();

      if (mixSaveErr || !savedMix) {
        throw new Error(mixSaveErr?.message || "Failed saving FFmpeg audio mix.");
      }
      mixRow = savedMix as VideoAudioMixRow;
    }

    // STAGE D: Synchronized Animated Captions + Manifest Approval
    let pkgRow: Phase06RenderPackageRow | null = null;
    if (video.selected_phase06_package_id) {
      const { data: existingPkg } = await supabase
        .from("phase06_render_packages")
        .select("*")
        .eq("id", video.selected_phase06_package_id)
        .eq("user_id", userId)
        .maybeSingle();
      if (existingPkg?.status === "approved") {
        pkgRow = existingPkg as Phase06RenderPackageRow;
      }
    }

    if (!pkgRow) {
      if (await isJobCancelled(supabase, jobId)) return;
      await updatePipelineProgress({
        supabase,
        userId,
        videoId,
        jobId,
        stageKey: "caption_rendering",
        status: "generating_captions",
        progress: 62,
        message: `Synchronizing ${captionSpec.name} animated captions`,
        durationSeconds: Number(mixRow.duration_seconds || targetDur),
        clipCount: scenes.length,
        captionStyleId: captionSpec.id,
        startedAtIso,
      });

      const recCaption = recommendCaptionStyleForVideo({
        category: video.detected_category || video.category,
        topic: video.topic,
        language: voiceGen.language || video.language,
        scenes,
      });

      const safeMargins = getSafeMarginsForZone(wiz.captionPosition);
      const captionSettings: Phase06CaptionSettings = {
        styleId: captionSpec.id,
        displayMode: wiz.displayMode,
        animationPreset: captionSpec.defaultAnimation,
        animationSpeed: wiz.animationSpeed,
        animationIntensity: "balanced",
        fontSizePx: wiz.captionSizePx,
        positionZone: wiz.captionPosition,
        maxWordsPerLine: 4,
        uppercase: true,
        highlightColorOverride: video.highlight_color || null,
        highlightIntensity: "balanced",
        outlineStrength: Math.max(wiz.outlineStrength, recCaption.recommendedOutlineStrength),
        glowStrength: wiz.glowStrength,
        shadowStrength: wiz.shadowStrength,
        safeMargins,
      };

      const { direction, segments } = segmentWordTimingsToCaptions({
        wordTimings,
        language: voiceGen.language || video.language,
        displayMode: captionSettings.displayMode,
        maxWordsPerLine: 4,
        highlightWords: scenes.flatMap((s) => s.caption_highlight_words || []),
        highlightIntensity: "balanced",
      });

      captionSettings.uppercase = direction === "rtl" ? false : true;
      const srtStoragePath = `${userId}/${videoId}/captions-auto-v1.srt`;
      await supabase.storage
        .from("audio-assets")
        .upload(srtStoragePath, Buffer.from(buildSrtFromSegments(segments), "utf8"), {
          contentType: "text/plain",
          upsert: true,
        });

      const approvedAt = new Date().toISOString();
      const { data: capTrack, error: capErr } = await supabase
        .from("video_caption_tracks")
        .insert({
          user_id: userId,
          video_id: videoId,
          voice_generation_id: voiceGen.id,
          version: 1,
          style_id: captionSpec.id,
          language: voiceGen.language || video.language,
          direction,
          word_timings: wordTimings as unknown as Json,
          segments: segments as unknown as Json,
          caption_settings: captionSettings as unknown as Json,
          subtitle_manifest_path: srtStoragePath,
          approval_status: "approved",
          approved_at: approvedAt,
        })
        .select("*")
        .single();

      if (capErr || !capTrack) {
        throw new Error(capErr?.message || "Failed generating synchronized caption track.");
      }

      const manifest = buildPhase07RenderManifest({
        videoId,
        packageVersion: 1,
        approvedAt,
        category: video.category,
        detectedCategory: video.detected_category,
        visualBrief:
          video.visual_brief && typeof video.visual_brief === "object" && !Array.isArray(video.visual_brief)
            ? (video.visual_brief as unknown as VisualBrief)
            : null,
        language: direction === "rtl" ? voiceGen.language : video.language,
        direction,
        narration: {
          voiceGenerationId: voiceGen.id,
          provider: voiceGen.provider,
          voiceId: voiceGen.voice_id,
          voiceName: voiceGen.voice_name,
          speechRate: Number(voiceGen.speech_rate),
          durationSeconds: Number(voiceGen.duration_seconds || 0),
          wordCount: voiceGen.word_count,
          storageBucket: voiceGen.storage_bucket,
          audioStoragePath: voiceGen.audio_storage_path!,
        },
        audioMix: {
          audioMixId: mixRow.id,
          version: mixRow.version,
          durationSeconds: Number(mixRow.duration_seconds || voiceGen.duration_seconds || 0),
          storageBucket: mixRow.storage_bucket,
          outputStoragePath: mixRow.output_storage_path!,
          musicAssetId: mixRow.music_asset_id,
          musicTimeline: (mixRow.music_timeline as unknown as MusicTimelinePlan | null) ?? null,
          duckingSettings: mixRow.mix_settings as unknown as Phase06DuckingSettings,
          speechIntervals: (mixRow.speech_intervals as unknown as Phase06SpeechInterval[]) ?? [],
          validation: mixRow.validation_metadata as unknown as AudioMixValidationReport,
        },
        sfxCues: finalSfxCues,
        sfxPathResolver: (key) => STUDIO_SFX_BY_KEY[key as SfxKey]?.localAssetPath || `public/audio/sfx/${key}.wav`,
        captions: {
          captionTrackId: capTrack.id,
          version: capTrack.version,
          settings: captionSettings,
          segmentCount: segments.length,
          segments,
          srtStoragePath,
        },
        scenes: scenes.map((s) => ({
          sceneNumber: s.scene_number,
          durationSeconds: Number(s.duration),
          shotType: s.shot_type,
          narration: s.narration,
          visualDescription: s.visual_description,
          selectedMediaAssetId: s.selected_media_asset_id,
          selectionReason: s.selection_reason,
          transitionSuggestion: s.transition_suggestion,
        })),
      });

      const manifestStoragePath = `${userId}/${videoId}/phase07-manifest-v1.json`;
      await supabase.storage
        .from("audio-assets")
        .upload(manifestStoragePath, Buffer.from(JSON.stringify(manifest, null, 2), "utf8"), {
          contentType: "application/json",
          upsert: true,
        });

      const { data: savedPkg, error: pkgSaveErr } = await supabase
        .from("phase06_render_packages")
        .insert({
          user_id: userId,
          video_id: videoId,
          version: 1,
          voice_generation_id: voiceGen.id,
          audio_mix_id: mixRow.id,
          caption_track_id: capTrack.id,
          manifest: manifest as unknown as Json,
          manifest_storage_path: manifestStoragePath,
          manifest_checksum: computeManifestChecksum(manifest),
          status: "approved",
          approved_at: approvedAt,
        })
        .select("*")
        .single();

      if (pkgSaveErr || !savedPkg) {
        throw new Error(pkgSaveErr?.message || "Failed persisting Phase 07 manifest package.");
      }
      pkgRow = savedPkg as Phase06RenderPackageRow;

      await supabase
        .from("videos")
        .update({
          selected_audio_mix_id: mixRow.id,
          selected_caption_track_id: (capTrack as VideoCaptionTrackRow).id,
          selected_phase06_package_id: pkgRow.id,
          phase06_approved_at: approvedAt,
        })
        .eq("id", videoId)
        .eq("user_id", userId);
    }

    // STAGE E: Trigger Final Phase 07 MP4 Render Engine Honestly
    if (await isJobCancelled(supabase, jobId)) return;
    await updatePipelineProgress({
      supabase,
      userId,
      videoId,
      jobId,
      stageKey: "video_rendering",
      status: "encoding",
      progress: 72,
      message: "Dispatching 1080×1920 MP4 composition & FFprobe verification",
      durationSeconds: Number(mixRow.duration_seconds || targetDur),
      clipCount: scenes.length,
      captionStyleId: captionSpec.id,
      startedAtIso,
      telemetry: {
        workerLockedAt: startedAtIso,
        packageId: pkgRow.id,
        matchedScenes: scenes.filter((s) => s.selected_media_asset_id).length,
      },
    });

    const r2Val = validateR2Configuration();
    const hasStorageTarget =
      r2Val.configured || Boolean(supabase) || process.env.SHORTSUITE_ALLOW_LOCAL_EXPORT_STAGING === "true";

    if (!hasStorageTarget) {
      throw new Error(
        `All creative assets are saved (script, ${scenes.filter((s) => s.selected_media_asset_id).length} clips, voiceover, audio mix & captions ready), but final video storage requires Cloudflare R2 (${r2Val.missingVariables.join(", ")}).`
      );
    }

    const renderDispatch = await createAndDispatchRenderJob({
      supabase,
      userId,
      videoId,
      packageId: pkgRow.id,
      allowLocalStagingFallback: true,
      skipQuotaReservation: true,
    });

    await supabase
      .from("generation_jobs")
      .update({
        status: "completed",
        progress: 100,
        current_step: `Handed off to Render Job ${renderDispatch.render.id}`,
        completed_at: new Date().toISOString(),
        stage_telemetry: {
          renderId: renderDispatch.render.id,
          queueMode: renderDispatch.queueMode,
        } as unknown as Json,
      })
      .eq("id", jobId)
      .eq("user_id", userId);
  } catch (err) {
    const safeMsg = sanitizeLogMessage(err instanceof Error ? err.message : "Automated production failed.");
    try {
      await supabase.rpc("refund_daily_video_quota");
    } catch {
      // Best-effort quota refund on pre-render pipeline failure
    }
    await Promise.all([
      supabase
        .from("videos")
        .update({
          production_stage: "failed",
        })
        .eq("id", videoId)
        .eq("user_id", userId),
      supabase
        .from("generation_jobs")
        .update({
          status: "failed",
          error_message: safeMsg,
          current_step: "Failed — retry preserves prepared assets",
          completed_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .eq("user_id", userId),
    ]);
  } finally {
    activeProductionJobs.delete(videoId);
  }
}
