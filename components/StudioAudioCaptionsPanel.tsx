"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Columns2,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
} from "lucide-react";
import { CaptionPreviewRenderer } from "@/components/CaptionPreviewRenderer";
import { StudioAudioTimeline } from "@/components/StudioAudioTimeline";
import {
  CAPTION_ANIMATION_PRESETS,
  CAPTION_PRESET_GROUPS,
  CAPTION_STYLES,
  resolveCaptionStyleSpec,
} from "@/config/captions";
import { ALL_MUSIC_MOODS } from "@/config/music";
import { SFX_CATEGORIES, STUDIO_SFX_CATALOG, type SfxCategory, type SfxKey } from "@/config/sfx";
import type { AudioMixValidationReport } from "@/lib/audio/mixer";
import type { MusicRecommendationResult, VerifiedMusicTrack } from "@/lib/audio/music-engine";
import type { GeneratedSfxCue } from "@/lib/audio/sfx-automation";
import type { CaptionStyleRecommendation } from "@/lib/captions/recommender";
import type {
  VideoAudioMixRow,
  VideoCaptionTrackRow,
  VoiceGenerationRow,
} from "@/types/database";
import type {
  CaptionAnimationPreset,
  CaptionDisplayMode,
  CaptionPositionZone,
  CaptionPresetGroupId,
  CaptionSegment,
  CaptionStyleId,
  MusicMood,
  Phase06CaptionSettings,
  Phase06DuckingSettings,
} from "@/types/shortsuite";

interface StudioAudioCaptionsPanelProps {
  videoId: string | null;
  category: string;
  language: string;
  voiceGeneration: VoiceGenerationRow | null;
  signedVoiceUrl: string | null;
  selectedMood: MusicMood;
  onSelectMood: (mood: MusicMood) => void;
  selectedCaptionId: CaptionStyleId;
  onSelectCaptionId: (styleId: CaptionStyleId) => void;
  initialMusicTracks?: VerifiedMusicTrack[];
  initialAudioMix?: VideoAudioMixRow | null;
  initialSignedMixUrl?: string | null;
  initialSfxCues?: GeneratedSfxCue[];
  initialCaptionTrack?: VideoCaptionTrackRow | null;
  initialPackageVersion?: number | null;
  scenes?: readonly { sceneNumber: number; durationSeconds: number }[];
  previewSceneMedia?: {
    sceneNumber: number;
    mediaType: "video" | "image";
    sourceUrl: string;
    previewUrl: string;
    title: string;
  } | null;
  onLiveStateChange?: (state: {
    signedMixUrl: string | null;
    segments: CaptionSegment[];
    captionSettings: Phase06CaptionSettings;
    currentTimeSeconds: number;
    isPlaying: boolean;
    packageVersion: number | null;
  }) => void;
}

const DEFAULT_DUCKING_SETTINGS: Phase06DuckingSettings = {
  enabled: true,
  intensity: "balanced",
  musicVolume: 0.25,
  voiceVolume: 1.0,
  sfxVolume: 0.78,
  fadeInSeconds: 0.6,
  fadeOutSeconds: 1.2,
  musicTrimStartSeconds: 0,
  musicTrimEndSeconds: null,
  targetLufs: -14,
  truePeakLimitDb: -1.5,
};

export function StudioAudioCaptionsPanel({
  videoId,
  category,
  language,
  voiceGeneration,
  signedVoiceUrl,
  selectedMood,
  onSelectMood,
  selectedCaptionId,
  onSelectCaptionId,
  initialMusicTracks = [],
  initialAudioMix = null,
  initialSignedMixUrl = null,
  initialSfxCues = [],
  initialCaptionTrack = null,
  initialPackageVersion = null,
  scenes = [],
  previewSceneMedia = null,
  onLiveStateChange,
}: StudioAudioCaptionsPanelProps) {
  const [activeTab, setActiveTab] = useState<"audio" | "captions">("audio");

  // Music state
  const [musicTracks, setMusicTracks] = useState<VerifiedMusicTrack[]>(initialMusicTracks);
  const [selectedMusicId, setSelectedMusicId] = useState<string | null>(
    initialAudioMix?.music_asset_id ?? initialMusicTracks[0]?.id ?? null
  );
  const [musicMuted, setMusicMuted] = useState<boolean>(
    initialAudioMix ? initialAudioMix.music_asset_id === null : false
  );
  const [musicRec, setMusicRec] = useState<MusicRecommendationResult | null>(null);
  const [showImportForm, setShowImportForm] = useState(false);

  // Import track fields
  const [importMode, setImportMode] = useState<"file" | "url">("file");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importUrl, setImportUrl] = useState("");
  const [importTitle, setImportTitle] = useState("");
  const [importCreator, setImportCreator] = useState("");
  const [importLicense, setImportLicense] = useState("CC0-1.0 Public Domain");
  const [importCommercial, setImportCommercial] = useState(false);
  const [importBusy, setImportBusy] = useState(false);

  // Ducking + Timeline settings
  const [mixSettings, setMixSettings] = useState<Phase06DuckingSettings>(() => {
    const raw = initialAudioMix?.mix_settings;
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      return { ...DEFAULT_DUCKING_SETTINGS, ...(raw as Partial<Phase06DuckingSettings>) };
    }
    return DEFAULT_DUCKING_SETTINGS;
  });

  // SFX state
  const [autoSfxEnabled, setAutoSfxEnabled] = useState(true);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [sfxCategoryFilter, setSfxCategoryFilter] = useState<"all" | SfxCategory>("all");
  const [sfxCues, setSfxCues] = useState<GeneratedSfxCue[]>(initialSfxCues);
  const [sfxBusy, setSfxBusy] = useState(false);

  // Caption gallery & comparison UI state
  const [captionGroupFilter, setCaptionGroupFilter] = useState<"all" | CaptionPresetGroupId>("all");
  const [compareMode, setCompareMode] = useState(false);
  const [compareStyleId, setCompareStyleId] = useState<CaptionStyleId>("neon-outline");

  // Audio Mix result state
  const [audioMix, setAudioMix] = useState<VideoAudioMixRow | null>(initialAudioMix);
  const [signedMixUrl, setSignedMixUrl] = useState<string | null>(initialSignedMixUrl);
  const [mixBusy, setMixBusy] = useState(false);

  // Caption state
  const [captionRec, setCaptionRec] = useState<CaptionStyleRecommendation | null>(null);
  const [captionTrack, setCaptionTrack] = useState<VideoCaptionTrackRow | null>(initialCaptionTrack);
  const [segments, setSegments] = useState<CaptionSegment[]>(() => {
    if (initialCaptionTrack && Array.isArray(initialCaptionTrack.segments)) {
      return initialCaptionTrack.segments as unknown as CaptionSegment[];
    }
    return [];
  });
  const [captionSettings, setCaptionSettings] = useState<Phase06CaptionSettings>(() => {
    const saved = initialCaptionTrack?.caption_settings;
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      const s = saved as Partial<Phase06CaptionSettings>;
      return {
        styleId: (s.styleId as CaptionStyleId) || selectedCaptionId,
        displayMode: (s.displayMode as CaptionDisplayMode) || "word_by_word",
        animationPreset: (s.animationPreset as CaptionAnimationPreset) || "pop-in",
        animationSpeed: s.animationSpeed || "normal",
        animationIntensity: s.animationIntensity || "balanced",
        fontSizePx: s.fontSizePx || 56,
        positionZone: s.positionZone || "lower-third",
        maxWordsPerLine: (s.maxWordsPerLine as 3 | 4 | 5) || 4,
        uppercase: s.uppercase ?? (language !== "Urdu" && language !== "Arabic"),
        highlightIntensity: s.highlightIntensity || "balanced",
        outlineStrength: s.outlineStrength ?? 1.0,
        glowStrength: s.glowStrength ?? 1.0,
        shadowStrength: s.shadowStrength ?? 1.0,
        safeMargins: s.safeMargins || { topPx: 1240, bottomPx: 320, leftPx: 76, rightPx: 76 },
      };
    }
    return {
      styleId: selectedCaptionId,
      displayMode: "word_by_word",
      animationPreset:
        resolveCaptionStyleSpec(selectedCaptionId).defaultAnimation ?? "pop-in",
      animationSpeed: "normal",
      animationIntensity: "balanced",
      fontSizePx: 56,
      positionZone: "lower-third",
      maxWordsPerLine: 4,
      uppercase: language !== "Urdu" && language !== "Arabic",
      highlightIntensity: "balanced",
      outlineStrength: 1.0,
      glowStrength: 1.0,
      shadowStrength: 1.0,
      safeMargins: { topPx: 1240, bottomPx: 320, leftPx: 76, rightPx: 76 },
    };
  });
  const [showSafeZones, setShowSafeZones] = useState(true);
  const [captionBusy, setCaptionBusy] = useState(false);

  // Package Approval + Playback sync state
  const [packageVersion, setPackageVersion] = useState<number | null>(initialPackageVersion);
  const [approveBusy, setApproveBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error" | "info"; message: string } | null>(
    null
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const sfxPreviewAudioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSeconds, setCurrentTimeSeconds] = useState(0);

  const voiceReady = Boolean(voiceGeneration?.audio_storage_path && (voiceGeneration.word_count ?? 0) > 0);
  const activeAudioSrc = signedMixUrl || signedVoiceUrl;
  const totalDuration = Number(
    audioMix?.duration_seconds ?? voiceGeneration?.duration_seconds ?? 30
  );

  // Derive effective styleId directly from parent selectedCaptionId (avoids cascading setState in useEffect)
  const effectiveCaptionSettings: Phase06CaptionSettings = useMemo(
    () => ({ ...captionSettings, styleId: selectedCaptionId }),
    [captionSettings, selectedCaptionId]
  );

  useEffect(() => {
    onLiveStateChange?.({
      signedMixUrl,
      segments,
      captionSettings: effectiveCaptionSettings,
      currentTimeSeconds,
      isPlaying,
      packageVersion,
    });
  }, [
    signedMixUrl,
    segments,
    effectiveCaptionSettings,
    currentTimeSeconds,
    isPlaying,
    packageVersion,
    onLiveStateChange,
  ]);

  const activeSegmentInfo = useMemo(() => {
    if (segments.length === 0) return { segment: null, activeWordIndex: -1 };
    const t = currentTimeSeconds;
    let found = segments.find((s) => t >= s.startSeconds && t <= s.endSeconds);
    if (!found) {
      found = segments.find((s) => s.endSeconds >= t) ?? segments[segments.length - 1]!;
    }
    const activeWordIndex = found.words.findIndex(
      (w) => t >= w.startSeconds && t <= w.endSeconds + 0.08
    );
    return { segment: found, activeWordIndex };
  }, [segments, currentTimeSeconds]);

  const validationMeta = useMemo(() => {
    if (!audioMix?.validation_metadata || typeof audioMix.validation_metadata !== "object") {
      return null;
    }
    return audioMix.validation_metadata as unknown as AudioMixValidationReport;
  }, [audioMix]);

  const handleLoadMusicLibraryAndRecommend = async (overrideMood?: MusicMood) => {
    if (!videoId) return;
    setFeedback(null);
    try {
      const res = await fetch("/api/audio/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId,
          preferredMood: overrideMood ?? selectedMood,
        }),
      });
      const json = (await res.json()) as { recommendation?: MusicRecommendationResult; error?: string };
      if (!res.ok || !json.recommendation) {
        throw new Error(json.error || "Unable to evaluate background music.");
      }
      setMusicRec(json.recommendation);
      setMusicTracks(json.recommendation.candidateTracks);
      if (!overrideMood) {
        onSelectMood(json.recommendation.recommendedMood);
      }
      if (json.recommendation.recommendedTrack) {
        setSelectedMusicId(json.recommendation.recommendedTrack.id);
        setMusicMuted(false);
      }
      setMixSettings((prev) => ({
        ...prev,
        musicVolume: json.recommendation!.guidance.defaultMusicVolume,
        intensity: json.recommendation!.guidance.defaultDuckingIntensity,
        fadeInSeconds: json.recommendation!.guidance.fadeInSeconds,
        fadeOutSeconds: json.recommendation!.guidance.fadeOutSeconds,
      }));
      setFeedback({
        type: "info",
        message: json.recommendation.reason,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to recommend music.",
      });
    }
  };

  const handleImportMusicTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportBusy(true);
    setFeedback(null);
    try {
      let res: Response;
      if (importMode === "file") {
        if (!importFile) throw new Error("Choose an MP3, WAV, or OGG file to import.");
        const form = new FormData();
        form.append("file", importFile);
        form.append("title", importTitle);
        form.append("creator", importCreator);
        form.append("mood", selectedMood);
        form.append("categoryTags", category);
        form.append("licenseName", importLicense);
        form.append("commercialUseCleared", String(importCommercial));
        res = await fetch("/api/audio/music/import", { method: "POST", body: form });
      } else {
        res = await fetch("/api/audio/music/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sourceUrl: importUrl,
            title: importTitle,
            creator: importCreator,
            mood: selectedMood,
            categoryTags: [category],
            licenseName: importLicense,
            commercialUseCleared: importCommercial,
          }),
        });
      }

      const json = (await res.json()) as { track?: VerifiedMusicTrack; error?: string };
      if (!res.ok || !json.track) {
        throw new Error(json.error || "Failed to import verified music track.");
      }

      setMusicTracks((prev) => [json.track!, ...prev]);
      setSelectedMusicId(json.track.id);
      setMusicMuted(false);
      setShowImportForm(false);
      setImportTitle("");
      setImportCreator("");
      setImportFile(null);
      setImportUrl("");
      setImportCommercial(false);
      setFeedback({
        type: "success",
        message: `Imported verified track "${json.track.title}" (${json.track.durationSeconds}s, ${json.track.format.toUpperCase()}) into private audio storage.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Music track import failed.",
      });
    } finally {
      setImportBusy(false);
    }
  };

  const handleGenerateSfxCues = async () => {
    if (!videoId) return;
    setSfxBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/audio/sfx/generate-cues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId,
          voiceGenerationId: voiceGeneration?.id,
          enabled: autoSfxEnabled,
        }),
      });
      const json = (await res.json()) as { cues?: GeneratedSfxCue[]; error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to auto-place SFX cues.");
      setSfxCues(json.cues ?? []);
      setFeedback({
        type: "success",
        message: `Placed ${json.cues?.length ?? 0} anti-overlap SFX cues aligned to voiceover word timings.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "SFX cue placement failed.",
      });
    } finally {
      setSfxBusy(false);
    }
  };

  const handleAuditionSfx = (sfxKey: SfxKey) => {
    const spec = STUDIO_SFX_CATALOG.find((s) => s.key === sfxKey);
    if (!spec) return;
    if (sfxPreviewAudioRef.current) {
      sfxPreviewAudioRef.current.src = spec.publicUrl;
      void sfxPreviewAudioRef.current.play().catch(() => {});
    }
  };

  const handleAddManualSfxCue = () => {
    const t = Math.min(Math.max(0.2, currentTimeSeconds || 1.0), Math.max(0.5, totalDuration - 0.3));
    const whoosh = STUDIO_SFX_CATALOG[0]!;
    setSfxCues((prev) =>
      [
        ...prev,
        {
          sceneId: null,
          sceneNumber: null,
          sfxKey: whoosh.key,
          startSeconds: Number(t.toFixed(2)),
          endSeconds: Number((t + whoosh.durationSeconds).toFixed(2)),
          volume: 0.34,
          fadeInMs: 15,
          fadeOutMs: 80,
          cueType: "transition",
          targetEvent: "manual_studio_cue",
          priority: 5,
          reason: "Added manually in Studio timeline",
          approvalStatus: "approved" as const,
        },
      ].sort((a, b) => a.startSeconds - b.startSeconds)
    );
  };

  const handleRenderMixPreview = async () => {
    if (!videoId || !voiceGeneration) return;
    setMixBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/audio/mix/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId,
          voiceGenerationId: voiceGeneration.id,
          musicAssetId: musicMuted ? null : selectedMusicId,
          musicMuted,
          autoSfxEnabled: autoSfxEnabled && !sfxMuted,
          mood: selectedMood,
          mixSettings,
          sfxCues: sfxMuted ? [] : sfxCues,
        }),
      });
      const json = (await res.json()) as {
        audioMix?: VideoAudioMixRow;
        signedMixUrl?: string;
        sfxCues?: GeneratedSfxCue[];
        error?: string;
      };
      if (!res.ok || !json.audioMix) {
        throw new Error(json.error || "Failed to mix master audio with FFmpeg.");
      }
      setAudioMix(json.audioMix);
      setSignedMixUrl(json.signedMixUrl || null);
      if (json.sfxCues) setSfxCues(json.sfxCues);
      setPackageVersion(null);
      setFeedback({
        type: "success",
        message: `Master mix v${json.audioMix.version} rendered via FFmpeg (${json.audioMix.duration_seconds}s) and uploaded securely.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Audio mix failed.",
      });
    } finally {
      setMixBusy(false);
    }
  };

  const handleRecommendCaptionStyle = async () => {
    if (!videoId) return;
    setCaptionBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/captions/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId }),
      });
      const json = (await res.json()) as {
        recommendation?: CaptionStyleRecommendation;
        error?: string;
      };
      if (!res.ok || !json.recommendation) {
        throw new Error(json.error || "Failed to analyze caption contrast & style.");
      }
      setCaptionRec(json.recommendation);
      onSelectCaptionId(json.recommendation.recommendedStyleId);
      setCaptionSettings((prev) => ({
        ...prev,
        styleId: json.recommendation!.recommendedStyleId,
        animationPreset: json.recommendation!.recommendedAnimationPreset,
        fontSizePx: json.recommendation!.recommendedFontSizePx,
        positionZone: json.recommendation!.recommendedPositionZone,
        outlineStrength: json.recommendation!.recommendedOutlineStrength,
        glowStrength: json.recommendation!.recommendedGlowStrength,
      }));
      setFeedback({
        type: "info",
        message: json.recommendation.explanation,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Caption style recommendation failed.",
      });
    } finally {
      setCaptionBusy(false);
    }
  };

  const handleGenerateCaptionPreview = async (overrideSettings?: Phase06CaptionSettings) => {
    if (!videoId || !voiceGeneration) return;
    setCaptionBusy(true);
    setFeedback(null);
    const settingsToSend = overrideSettings ?? effectiveCaptionSettings;
    try {
      const res = await fetch("/api/captions/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId,
          voiceGenerationId: voiceGeneration.id,
          captionSettings: {
            styleId: settingsToSend.styleId,
            displayMode: settingsToSend.displayMode ?? "word_by_word",
            animationPreset: settingsToSend.animationPreset,
            animationSpeed: settingsToSend.animationSpeed,
            animationIntensity: settingsToSend.animationIntensity,
            fontSizePx: settingsToSend.fontSizePx,
            positionZone: settingsToSend.positionZone,
            maxWordsPerLine: settingsToSend.maxWordsPerLine,
            uppercase: settingsToSend.uppercase,
            highlightIntensity: settingsToSend.highlightIntensity ?? "balanced",
            outlineStrength: settingsToSend.outlineStrength ?? 1.0,
            glowStrength: settingsToSend.glowStrength ?? 1.0,
            shadowStrength: settingsToSend.shadowStrength ?? 1.0,
          },
        }),
      });
      const json = (await res.json()) as {
        captionTrack?: VideoCaptionTrackRow;
        segments?: CaptionSegment[];
        captionSettings?: Phase06CaptionSettings;
        error?: string;
      };
      if (!res.ok || !json.captionTrack) {
        throw new Error(json.error || "Failed to generate synchronized caption segments.");
      }
      setCaptionTrack(json.captionTrack);
      setSegments(json.segments ?? []);
      if (json.captionSettings) setCaptionSettings(json.captionSettings);
      setPackageVersion(null);
      setFeedback({
        type: "success",
        message: `Generated ${json.segments?.length ?? 0} word-synced caption segments (${json.captionTrack.direction.toUpperCase()}) inside 1080x1920 safe zones.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Caption segmentation failed.",
      });
    } finally {
      setCaptionBusy(false);
    }
  };

  const handleSaveCaptionAsDefault = async () => {
    if (!videoId || !voiceGeneration) return;
    setCaptionBusy(true);
    try {
      const res = await fetch("/api/captions/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId,
          voiceGenerationId: voiceGeneration.id,
          captionSettings: {
            styleId: effectiveCaptionSettings.styleId,
            displayMode: effectiveCaptionSettings.displayMode ?? "word_by_word",
            animationPreset: effectiveCaptionSettings.animationPreset,
            animationSpeed: effectiveCaptionSettings.animationSpeed,
            animationIntensity: effectiveCaptionSettings.animationIntensity,
            fontSizePx: effectiveCaptionSettings.fontSizePx,
            positionZone: effectiveCaptionSettings.positionZone,
            maxWordsPerLine: effectiveCaptionSettings.maxWordsPerLine,
            uppercase: effectiveCaptionSettings.uppercase,
            highlightIntensity: effectiveCaptionSettings.highlightIntensity ?? "balanced",
            outlineStrength: effectiveCaptionSettings.outlineStrength ?? 1.0,
            glowStrength: effectiveCaptionSettings.glowStrength ?? 1.0,
            shadowStrength: effectiveCaptionSettings.shadowStrength ?? 1.0,
          },
          saveAsDefault: true,
        }),
      });
      const json = (await res.json()) as {
        captionTrack?: VideoCaptionTrackRow;
        segments?: CaptionSegment[];
        error?: string;
      };
      if (!res.ok || !json.captionTrack) throw new Error(json.error || "Failed to save caption default.");
      setCaptionTrack(json.captionTrack);
      if (json.segments) setSegments(json.segments);
      setFeedback({
        type: "success",
        message: "Saved caption style & generated SRT manifest as your default Studio preference.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Could not save caption default.",
      });
    } finally {
      setCaptionBusy(false);
    }
  };

  const handleApprovePhase06Package = async () => {
    if (!videoId || !audioMix || !captionTrack) {
      setFeedback({
        type: "error",
        message: "Render your FFmpeg audio mix and generate synchronized captions before finalizing.",
      });
      return;
    }
    setApproveBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/phase06/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId,
          voiceGenerationId: voiceGeneration?.id,
          audioMixId: audioMix.id,
          captionTrackId: captionTrack.id,
          mood: selectedMood,
          saveDefaults: false,
        }),
      });
      const json = (await res.json()) as {
        package?: { version: number };
        manifestStoragePath?: string;
        error?: string;
      };
      if (!res.ok || !json.package) {
        throw new Error(json.error || "Failed to finalize audio & caption package.");
      }
      setPackageVersion(json.package.version);
      setFeedback({
        type: "success",
        message: `Render package v${json.package.version} locked and stored (${json.manifestStoragePath}). Ready for MP4 video export.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Package approval failed.",
      });
    } finally {
      setApproveBusy(false);
    }
  };

  const togglePlayback = () => {
    const audio = audioRef.current;
    if (!audio || !activeAudioSrc) return;
    if (audio.paused) {
      void audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  };

  return (
    <section
      id="phase06-audio-captions"
      className="ss-card ss-panel-shadow space-y-5 rounded-2xl p-5 sm:p-6"
    >
      <audio ref={sfxPreviewAudioRef} preload="none" />
      {activeAudioSrc ? (
        <audio
          ref={audioRef}
          src={activeAudioSrc}
          preload="metadata"
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
          onTimeUpdate={(e) => setCurrentTimeSeconds(e.currentTarget.currentTime)}
        />
      ) : null}

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#4A6CF7]/25 bg-[#EEF2FF] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#3730A3]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Step 11–12 • Audio Mixing, SFX &amp; Animated Captions
          </div>
          <h2 className="mt-2 text-lg font-extrabold tracking-tight text-[#111827] sm:text-xl">
            Pro Audio Mix &amp; Synced Captions
          </h2>
          <p className="mt-0.5 text-xs text-[#475569] sm:text-sm">
            Duck verified background music under your voiceover, synchronize Studio SFX, and fine-tune animated 9:16 captions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {packageVersion ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Render Manifest v{packageVersion} Ready
            </span>
          ) : null}
          <div className="inline-flex rounded-xl border border-slate-200 bg-[#F8FBFF] p-1">
            <button
              type="button"
              onClick={() => setActiveTab("audio")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "audio"
                  ? "bg-white text-[#111827] shadow-sm"
                  : "text-[#475569] hover:text-[#111827]"
              }`}
            >
              <Music className="h-3.5 w-3.5 text-[#4A6CF7]" aria-hidden="true" />
              Audio &amp; SFX Mix
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("captions")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "captions"
                  ? "bg-white text-[#111827] shadow-sm"
                  : "text-[#475569] hover:text-[#111827]"
              }`}
            >
              <Subtitles className="h-3.5 w-3.5 text-[#7C3AED]" aria-hidden="true" />
              Animated Captions
            </button>
          </div>
        </div>
      </div>

      {!voiceReady ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <div>
            <p className="font-semibold">Voiceover Required First</p>
            <p className="mt-0.5 text-amber-800">
              Generate your voiceover with word-level timing above to unlock FFmpeg music ducking, SFX synchronization, and exact animated captions.
            </p>
          </div>
        </div>
      ) : null}

      {feedback ? (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
            feedback.type === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-blue-200 bg-[#EFF6FF] text-[#1E40AF]"
          }`}
        >
          {feedback.type === "error" ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      ) : null}

      {/* AUDIO & SFX TAB */}
      {activeTab === "audio" ? (
        <div className="space-y-5">
          {/* Background Music Selection & Honest Empty Library State */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-[#F8FBFF] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-[#111827]">
                  <Music className="h-4 w-4 text-[#4A6CF7]" aria-hidden="true" />
                  Background Music &amp; Ducking
                </h3>
                <p className="text-[11px] text-[#475569]">
                  Category-matched mood, commercial license verification &amp; speech-priority ducking.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!voiceReady}
                  onClick={() => void handleLoadMusicLibraryAndRecommend()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#4A6CF7]/30 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1E40AF] hover:bg-[#EFF6FF] disabled:opacity-50"
                >
                  <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                  AI Mood Match
                </button>
                {musicRec ? (
                  <button
                    type="button"
                    onClick={() => void handleLoadMusicLibraryAndRecommend(musicRec.recommendedMood)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#475569] hover:text-[#111827]"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    Restore AI Mood
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setShowImportForm((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#111827] hover:bg-slate-50"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Import Licensed Track
                </button>
              </div>
            </div>

            {/* 9 Moods Bar */}
            <div className="flex flex-wrap gap-1.5">
              {ALL_MUSIC_MOODS.map((mood) => {
                const active = selectedMood === mood;
                return (
                  <button
                    key={mood}
                    type="button"
                    onClick={() => onSelectMood(mood)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      active
                        ? "bg-gradient-to-r from-[#4A6CF7] to-[#7C3AED] text-white shadow-sm"
                        : "border border-slate-200 bg-white text-[#475569] hover:border-[#4A6CF7]/40 hover:text-[#111827]"
                    }`}
                  >
                    {mood}
                  </button>
                );
              })}
            </div>

            {/* Optional Verified Track Importer */}
            {showImportForm ? (
              <form
                onSubmit={handleImportMusicTrack}
                className="space-y-3 rounded-xl border border-[#4A6CF7]/25 bg-white p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#111827]">
                    Import Verified Royalty-Free Music (Stored Privately Under Your Account)
                  </p>
                  <div className="inline-flex rounded-lg border border-slate-200 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setImportMode("file")}
                      className={`rounded-md px-2 py-1 font-semibold ${
                        importMode === "file" ? "bg-[#EEF2FF] text-[#3730A3]" : "text-slate-600"
                      }`}
                    >
                      Audio File
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportMode("url")}
                      className={`rounded-md px-2 py-1 font-semibold ${
                        importMode === "url" ? "bg-[#EEF2FF] text-[#3730A3]" : "text-slate-600"
                      }`}
                    >
                      Verified HTTPS URL
                    </button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155]">
                      Track Title *
                    </label>
                    <input
                      type="text"
                      required
                      value={importTitle}
                      onChange={(e) => setImportTitle(e.target.value)}
                      placeholder="e.g. Horizon Rise Ambient"
                      className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-[#111827]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155]">
                      Creator / Composer *
                    </label>
                    <input
                      type="text"
                      required
                      value={importCreator}
                      onChange={(e) => setImportCreator(e.target.value)}
                      placeholder="e.g. Composer Name"
                      className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-[#111827]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155]">
                      License Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={importLicense}
                      onChange={(e) => setImportLicense(e.target.value)}
                      placeholder="CC0-1.0 / CC-BY 4.0 / Commercial Cleared"
                      className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-[#111827]"
                    />
                  </div>
                  <div>
                    {importMode === "file" ? (
                      <>
                        <label className="block text-[11px] font-semibold text-[#334155]">
                          MP3, WAV, or OGG File *
                        </label>
                        <input
                          type="file"
                          accept=".mp3,.wav,.ogg,audio/*"
                          onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
                          className="mt-1 w-full text-xs text-[#475569]"
                        />
                      </>
                    ) : (
                      <>
                        <label className="block text-[11px] font-semibold text-[#334155]">
                          Direct HTTPS Audio URL *
                        </label>
                        <input
                          type="url"
                          required
                          value={importUrl}
                          onChange={(e) => setImportUrl(e.target.value)}
                          placeholder="https://example.com/licensed-track.mp3"
                          className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-[#111827]"
                        />
                      </>
                    )}
                  </div>
                </div>

                <label className="flex items-start gap-2 text-xs text-[#334155]">
                  <input
                    type="checkbox"
                    checked={importCommercial}
                    onChange={(e) => setImportCommercial(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>
                    I confirm this track is royalty-free or properly licensed for commercial Shorts production.
                  </span>
                </label>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowImportForm(false)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-[#475569]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={importBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#4A6CF7] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3B5BDB] disabled:opacity-50"
                  >
                    {importBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    Verify &amp; Import Track
                  </button>
                </div>
              </form>
            ) : null}

            {/* Library Track List or Honest Empty Library State */}
            {musicTracks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-xs">
                <p className="font-semibold text-[#111827]">
                  Verified Music Library Is Empty (No Fake Tracks Shown)
                </p>
                <p className="mt-1 text-[#475569]">
                  ShortSuite never displays unverified or fabricated stock music tracks. Import a licensed MP3/WAV/OGG track above, or render a crisp{" "}
                  <span className="font-semibold text-[#111827]">Voice + SFX Only</span> mix cleanly right now.
                </p>
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {musicTracks.map((track) => {
                  const selected = !musicMuted && selectedMusicId === track.id;
                  return (
                    <div
                      key={track.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border p-3 transition ${
                        selected
                          ? "border-[#4A6CF7] bg-white shadow-sm ring-1 ring-[#4A6CF7]/20"
                          : "border-slate-200 bg-white/80 hover:border-slate-300"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMusicId(track.id);
                          setMusicMuted(false);
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-xs font-bold text-[#111827]">{track.title}</p>
                        <p className="truncate text-[11px] text-[#475569]">
                          {track.creator} • {track.mood || "General"} • {track.durationSeconds}s •{" "}
                          <span className="text-emerald-700">{track.licenseName}</span>
                        </p>
                      </button>
                      {track.signedUrl ? (
                        <audio src={track.signedUrl} controls className="h-7 w-28 shrink-0" />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Ducking & Timeline Controls */}
            <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#334155]">
                  <span>Music Level ({Math.round(mixSettings.musicVolume * 100)}%)</span>
                  <button
                    type="button"
                    onClick={() => setMusicMuted((m) => !m)}
                    className="inline-flex items-center gap-1 text-[#4A6CF7]"
                  >
                    {musicMuted ? (
                      <>
                        <VolumeX className="h-3.5 w-3.5" /> Muted
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5" /> Active
                      </>
                    )}
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.6}
                  step={0.02}
                  disabled={musicMuted}
                  value={mixSettings.musicVolume}
                  onChange={(e) =>
                    setMixSettings((prev) => ({ ...prev, musicVolume: Number(e.target.value) }))
                  }
                  className="mt-2 w-full accent-[#4A6CF7]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#334155]">
                  Voice-Priority Ducking
                </label>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMixSettings((p) => ({ ...p, enabled: !p.enabled }))}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                      mixSettings.enabled
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {mixSettings.enabled ? "On" : "Off"}
                  </button>
                  <select
                    aria-label="Ducking intensity"
                    value={mixSettings.intensity}
                    disabled={!mixSettings.enabled}
                    onChange={(e) =>
                      setMixSettings((p) => ({
                        ...p,
                        intensity: e.target.value as Phase06DuckingSettings["intensity"],
                      }))
                    }
                    className="flex-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] text-[#111827]"
                  >
                    <option value="subtle">Subtle</option>
                    <option value="balanced">Balanced</option>
                    <option value="strong">Strong</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#334155]">
                  Fade In / Out (sec)
                </label>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={4}
                    step={0.1}
                    aria-label="Music fade-in seconds"
                    value={mixSettings.fadeInSeconds}
                    onChange={(e) =>
                      setMixSettings((p) => ({ ...p, fadeInSeconds: Number(e.target.value) || 0 }))
                    }
                    className="w-16 rounded-md border border-slate-200 px-2 py-1 text-xs text-[#111827]"
                  />
                  <span className="text-xs text-slate-400">/</span>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.1}
                    aria-label="Music fade-out seconds"
                    value={mixSettings.fadeOutSeconds}
                    onChange={(e) =>
                      setMixSettings((p) => ({ ...p, fadeOutSeconds: Number(e.target.value) || 0 }))
                    }
                    className="w-16 rounded-md border border-slate-200 px-2 py-1 text-xs text-[#111827]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#334155]">
                  Music Trim Start / End (sec)
                </label>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    aria-label="Music trim start seconds"
                    value={mixSettings.musicTrimStartSeconds}
                    onChange={(e) =>
                      setMixSettings((p) => ({
                        ...p,
                        musicTrimStartSeconds: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-16 rounded-md border border-slate-200 px-2 py-1 text-xs text-[#111827]"
                  />
                  <span className="text-xs text-slate-400">–</span>
                  <input
                    type="number"
                    min={0.5}
                    step={0.5}
                    placeholder="End"
                    aria-label="Music trim end seconds"
                    value={mixSettings.musicTrimEndSeconds ?? ""}
                    onChange={(e) =>
                      setMixSettings((p) => ({
                        ...p,
                        musicTrimEndSeconds: e.target.value ? Number(e.target.value) : null,
                      }))
                    }
                    className="w-16 rounded-md border border-slate-200 px-2 py-1 text-xs text-[#111827]"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Multi-Track Synchronized Audio Waveform Timeline */}
          <StudioAudioTimeline
            audioSrc={activeAudioSrc}
            totalDurationSeconds={totalDuration}
            currentTimeSeconds={currentTimeSeconds}
            isPlaying={isPlaying}
            onTogglePlay={togglePlayback}
            onSeek={(nextSeconds) => {
              setCurrentTimeSeconds(nextSeconds);
              if (audioRef.current) audioRef.current.currentTime = nextSeconds;
            }}
            scenes={scenes}
            segments={segments}
            sfxCues={sfxCues}
            musicMuted={musicMuted}
            onToggleMusicMute={() => setMusicMuted((m) => !m)}
            sfxMuted={sfxMuted}
            onToggleSfxMute={() => setSfxMuted((m) => !m)}
            onAuditionSfx={handleAuditionSfx}
            onUpdateSfxCue={(idx, patch) => {
              setSfxCues((prev) =>
                prev
                  .map((item, i) => (i === idx ? { ...item, ...patch } : item))
                  .sort((a, b) => a.startSeconds - b.startSeconds)
              );
            }}
            onRemoveSfxCue={(idx) => setSfxCues((prev) => prev.filter((_, i) => i !== idx))}
            onRestoreAiSfx={() => void handleGenerateSfxCues()}
            hasMusicSelected={!musicMuted && Boolean(selectedMusicId)}
          />

          {/* Curated SFX Library & Timeline Cues */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-[#F8FBFF] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-[#111827]">
                  <Sliders className="h-4 w-4 text-[#7C3AED]" aria-hidden="true" />
                  Sound Effects &amp; Cue Automation (30 CC0 Studio Assets)
                </h3>
                <p className="text-[11px] text-[#475569]">
                  30 verified 48kHz WAV SFX across 6 studio categories synced with 1.6s anti-overlap spacing.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155]">
                  <input
                    type="checkbox"
                    checked={autoSfxEnabled}
                    onChange={(e) => setAutoSfxEnabled(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Auto SFX
                </label>
                <button
                  type="button"
                  disabled={!voiceReady || sfxBusy || !autoSfxEnabled}
                  onClick={() => void handleGenerateSfxCues()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C3AED] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-50"
                >
                  {sfxBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  Auto-Place SFX Cues
                </button>
                <button
                  type="button"
                  disabled={!voiceReady}
                  onClick={handleAddManualSfxCue}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#111827] hover:bg-slate-50 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Cue
                </button>
              </div>
            </div>

            {/* 6 Category Filter Pills for 30 Auditionable SFX */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSfxCategoryFilter("all")}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  sfxCategoryFilter === "all"
                    ? "bg-[#7C3AED] text-white"
                    : "border border-slate-200 bg-white text-[#475569] hover:border-[#7C3AED]/40"
                }`}
              >
                All ({STUDIO_SFX_CATALOG.length})
              </button>
              {SFX_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSfxCategoryFilter(cat.id)}
                  title={cat.description}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    sfxCategoryFilter === cat.id
                      ? "bg-[#7C3AED] text-white"
                      : "border border-slate-200 bg-white text-[#475569] hover:border-[#7C3AED]/40"
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {/* Filtered Auditionable SFX Chips */}
            <div className="flex flex-wrap gap-1.5">
              {STUDIO_SFX_CATALOG.filter(
                (sfx) => sfxCategoryFilter === "all" || sfx.category === sfxCategoryFilter
              ).map((sfx) => (
                <button
                  key={sfx.key}
                  type="button"
                  onClick={() => handleAuditionSfx(sfx.key)}
                  title={`${sfx.description} (${sfx.durationSeconds}s)`}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#334155] hover:border-[#7C3AED]/40 hover:text-[#6D28D9]"
                >
                  <Play className="h-2.5 w-2.5 text-[#7C3AED]" aria-hidden="true" />
                  {sfx.name}
                </button>
              ))}
            </div>

            {sfxCues.length > 0 ? (
              <div className="space-y-2">
                {sfxCues.map((cue, idx) => (
                  <div
                    key={`${cue.sfxKey}-${cue.startSeconds}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#EEF2FF] px-2 py-0.5 font-mono text-[11px] font-bold text-[#3730A3]">
                        {cue.startSeconds.toFixed(2)}s
                      </span>
                      <select
                        aria-label={`SFX effect at ${cue.startSeconds.toFixed(2)}s`}
                        value={cue.sfxKey}
                        onChange={(e) => {
                          const nextKey = e.target.value as SfxKey;
                          setSfxCues((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, sfxKey: nextKey } : item))
                          );
                        }}
                        className="rounded border border-slate-200 px-2 py-1 text-xs font-semibold text-[#111827]"
                      >
                        {STUDIO_SFX_CATALOG.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.name}
                          </option>
                        ))}
                      </select>
                      <span className="text-[11px] text-[#475569]">{cue.reason}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        aria-label="Cue volume"
                        min={0.1}
                        max={0.8}
                        step={0.02}
                        value={cue.volume}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setSfxCues((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, volume: v } : item))
                          );
                        }}
                        className="w-20 accent-[#7C3AED]"
                      />
                      <button
                        type="button"
                        onClick={() => handleAuditionSfx(cue.sfxKey)}
                        className="rounded border border-slate-200 p-1 text-slate-600 hover:text-[#4A6CF7]"
                        title="Audition SFX"
                      >
                        <Play className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSfxCues((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded border border-slate-200 p-1 text-slate-500 hover:border-red-200 hover:text-red-600"
                        title="Remove cue"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#64748B]">
                No SFX cues placed yet. Click &ldquo;Auto-Place SFX Cues&rdquo; to detect hooks, transitions, and key emphasis words automatically.
              </p>
            )}
          </div>

          {/* FFmpeg Audio Mix Action & Validation Player */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#4A6CF7]/25 bg-gradient-to-r from-[#EFF6FF] to-[#F5F3FF] p-4">
            <div className="space-y-1">
              <p className="text-xs font-bold text-[#111827]">
                FFmpeg Master Mix &amp; EBU R128 Normalization (-14 LUFS)
              </p>
              {validationMeta ? (
                <p className="text-[11px] text-[#334155]">
                  v{audioMix?.version} • {validationMeta.durationSeconds}s • Mean:{" "}
                  {validationMeta.meanVolumeDb ?? "—"} dB • Max Peak:{" "}
                  {validationMeta.maxVolumeDb ?? "—"} dB • Ducking:{" "}
                  {validationMeta.duckingApplied ? "Sidechain Active" : "Off"} • SFX:{" "}
                  {validationMeta.sfxCountApplied}
                </p>
              ) : (
                <p className="text-[11px] text-[#475569]">
                  Mixes Track 1 (Voiceover), Track 2 (Optional Verified Music), and Track 3 (Synced SFX).
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {signedMixUrl ? (
                <button
                  type="button"
                  onClick={togglePlayback}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#111827] hover:bg-slate-50"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {isPlaying ? "Pause Mix" : "Listen to Mix"}
                </button>
              ) : null}
              <button
                type="button"
                disabled={!voiceReady || mixBusy}
                onClick={() => void handleRenderMixPreview()}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#4A6CF7] to-[#7C3AED] px-4 py-2 text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
              >
                {mixBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Volume2 className="h-4 w-4" />}
                {audioMix ? "Re-Mix Master Audio" : "Render FFmpeg Audio Mix"}
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* ANIMATED CAPTIONS TAB */
        <div className="space-y-5">
          {/* AI Recommender + Side-by-Side Compare Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-[#F8FBFF] p-3.5">
            <div>
              <p className="text-xs font-bold text-[#111827]">
                30 Transparent Motion Presets &amp; AI Contrast Analyzer
              </p>
              <p className="text-[11px] text-[#475569]">
                5 kinetic groups inspired by After Effects workflows — transparent text, outlines, glow, 3D &amp; word timing.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setCompareMode((m) => !m)}
                aria-pressed={compareMode}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  compareMode
                    ? "border-[#7C3AED] bg-[#F5F3FF] text-[#6D28D9]"
                    : "border-slate-200 bg-white text-[#334155] hover:bg-slate-50"
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
                {compareMode ? "Comparing Side-by-Side" : "Compare 2 Styles"}
              </button>
              <button
                type="button"
                disabled={!voiceReady || captionBusy}
                onClick={() => void handleRecommendCaptionStyle()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#4A6CF7]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#1E40AF] hover:bg-[#EFF6FF] disabled:opacity-50"
              >
                <Wand2 className="h-3.5 w-3.5" />
                Recommend Caption Style
              </button>
              {captionRec ? (
                <button
                  type="button"
                  onClick={() => {
                    onSelectCaptionId(captionRec.recommendedStyleId);
                    setCaptionSettings((p) => ({
                      ...p,
                      styleId: captionRec.recommendedStyleId,
                      animationPreset: captionRec.recommendedAnimationPreset,
                    }));
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#475569]"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset to AI
                </button>
              ) : null}
            </div>
          </div>

          {/* 5 Preset Group Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCaptionGroupFilter("all")}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                captionGroupFilter === "all"
                  ? "bg-[#4A6CF7] text-white shadow-sm"
                  : "border border-slate-200 bg-white text-[#475569] hover:border-[#4A6CF7]/40"
              }`}
            >
              All ({CAPTION_STYLES.length})
            </button>
            {CAPTION_PRESET_GROUPS.map((grp) => (
              <button
                key={grp.id}
                type="button"
                onClick={() => setCaptionGroupFilter(grp.id)}
                title={grp.description}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  captionGroupFilter === grp.id
                    ? "bg-[#4A6CF7] text-white shadow-sm"
                    : "border border-slate-200 bg-white text-[#475569] hover:border-[#4A6CF7]/40"
                }`}
              >
                {grp.label}
              </button>
            ))}
          </div>

          {/* Interactive 30-Preset Gallery (scrollable viewport so controls remain close) */}
          <div className="grid max-h-[420px] gap-3 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
            {CAPTION_STYLES.filter(
              (s) => captionGroupFilter === "all" || s.groupId === captionGroupFilter
            ).map((style) => {
              const selected = selectedCaptionId === style.id;
              const isCompareB = compareMode && compareStyleId === style.id;
              const isAiMatch = captionRec?.recommendedStyleId === style.id;
              return (
                <div
                  key={style.id}
                  onClick={() => {
                    onSelectCaptionId(style.id);
                    setCaptionSettings((prev) => ({
                      ...prev,
                      styleId: style.id,
                      animationPreset: style.defaultAnimation,
                    }));
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectCaptionId(style.id);
                      setCaptionSettings((prev) => ({
                        ...prev,
                        styleId: style.id,
                        animationPreset: style.defaultAnimation,
                      }));
                    }
                  }}
                  className={`flex cursor-pointer flex-col justify-between rounded-xl border p-3 text-left transition ${
                    selected
                      ? "border-[#4A6CF7] bg-white shadow-sm ring-2 ring-[#4A6CF7]/20"
                      : isCompareB
                      ? "border-[#7C3AED] bg-[#FAF5FF] ring-2 ring-[#7C3AED]/20"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between gap-1.5">
                    <span className="truncate text-xs font-bold text-[#111827]">{style.name}</span>
                    <div className="flex shrink-0 items-center gap-1">
                      {compareMode ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCompareStyleId(style.id);
                          }}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition ${
                            isCompareB
                              ? "bg-[#7C3AED] text-white"
                              : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          {isCompareB ? "Side B" : "Set B"}
                        </button>
                      ) : null}
                      {isAiMatch ? (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          AI Pick
                        </span>
                      ) : style.badge ? (
                        <span className="rounded-full bg-[#EEF2FF] px-2 py-0.5 text-[10px] font-bold text-[#3730A3]">
                          {style.badge}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex min-h-[60px] items-center justify-center rounded-lg bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#0B1120] px-2 py-2.5">
                    <CaptionPreviewRenderer
                      styleId={style.id}
                      compact
                      animate={selected || isCompareB}
                    />
                  </div>
                  <p className="mt-2 line-clamp-2 text-[11px] leading-snug text-[#475569]">
                    {style.lookSummary}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Display Mode, Motion, Typography & 1080x1920 Safe-Zone Controls */}
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-[#F8FBFF] p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-[11px] font-semibold text-[#334155]">
                Caption Display Mode
              </label>
              <select
                aria-label="Caption display mode"
                value={captionSettings.displayMode ?? "word_by_word"}
                onChange={(e) =>
                  setCaptionSettings((p) => ({
                    ...p,
                    displayMode: e.target.value as CaptionDisplayMode,
                  }))
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#111827]"
              >
                <option value="word_by_word">Word-by-Word Focus (3–5w)</option>
                <option value="phrase_by_phrase">Phrase-by-Phrase Rhythm</option>
                <option value="sentence_by_sentence">Sentence Editorial</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334155]">
                Animation Preset
              </label>
              <select
                aria-label="Caption animation preset"
                value={captionSettings.animationPreset}
                onChange={(e) =>
                  setCaptionSettings((p) => ({
                    ...p,
                    animationPreset: e.target.value as CaptionAnimationPreset,
                  }))
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#111827]"
              >
                {CAPTION_ANIMATION_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334155]">
                Safe-Zone Placement
              </label>
              <select
                aria-label="Caption vertical safe zone"
                value={captionSettings.positionZone}
                onChange={(e) =>
                  setCaptionSettings((p) => ({
                    ...p,
                    positionZone: e.target.value as CaptionPositionZone,
                  }))
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#111827]"
              >
                <option value="lower-third">Lower Third (Shorts Safe)</option>
                <option value="center">Center Stage</option>
                <option value="upper-mid">Upper Mid</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334155]">
                Font Size ({captionSettings.fontSizePx}px) &amp; Line Width
              </label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="range"
                  aria-label="Caption font size"
                  min={40}
                  max={74}
                  step={2}
                  value={captionSettings.fontSizePx}
                  onChange={(e) =>
                    setCaptionSettings((p) => ({ ...p, fontSizePx: Number(e.target.value) }))
                  }
                  className="flex-1 accent-[#4A6CF7]"
                />
                <select
                  aria-label="Max words per caption segment"
                  value={captionSettings.maxWordsPerLine}
                  onChange={(e) =>
                    setCaptionSettings((p) => ({
                      ...p,
                      maxWordsPerLine: Number(e.target.value) as 3 | 4 | 5,
                    }))
                  }
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-[#111827]"
                >
                  <option value={3}>3w</option>
                  <option value={4}>4w</option>
                  <option value={5}>5w</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334155]">
                Highlight Intensity
              </label>
              <select
                aria-label="Highlight intensity"
                value={captionSettings.highlightIntensity ?? "balanced"}
                onChange={(e) =>
                  setCaptionSettings((p) => ({
                    ...p,
                    highlightIntensity: e.target.value as "low" | "balanced" | "high",
                  }))
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#111827]"
              >
                <option value="low">Subtle (1 key/phrase)</option>
                <option value="balanced">Balanced (Smart Focus)</option>
                <option value="high">Dynamic (Multi-Accent)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334155]">
                Outline Stroke ({(captionSettings.outlineStrength ?? 1).toFixed(2)}×)
              </label>
              <input
                type="range"
                aria-label="Outline stroke strength"
                min={0.5}
                max={1.8}
                step={0.05}
                value={captionSettings.outlineStrength ?? 1}
                onChange={(e) =>
                  setCaptionSettings((p) => ({ ...p, outlineStrength: Number(e.target.value) }))
                }
                className="mt-2.5 w-full accent-[#4A6CF7]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334155]">
                Outer Glow ({(captionSettings.glowStrength ?? 1).toFixed(2)}×)
              </label>
              <input
                type="range"
                aria-label="Outer glow strength"
                min={0}
                max={1.8}
                step={0.05}
                value={captionSettings.glowStrength ?? 1}
                onChange={(e) =>
                  setCaptionSettings((p) => ({ ...p, glowStrength: Number(e.target.value) }))
                }
                className="mt-2.5 w-full accent-[#7C3AED]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334155]">
                Shadow Depth ({(captionSettings.shadowStrength ?? 1).toFixed(2)}×)
              </label>
              <input
                type="range"
                aria-label="Shadow depth strength"
                min={0.4}
                max={1.8}
                step={0.05}
                value={captionSettings.shadowStrength ?? 1}
                onChange={(e) =>
                  setCaptionSettings((p) => ({ ...p, shadowStrength: Number(e.target.value) }))
                }
                className="mt-2.5 w-full accent-[#0F172A]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334155]">
                Speed &amp; Guides
              </label>
              <div className="mt-1 flex items-center gap-2">
                <select
                  aria-label="Animation speed"
                  value={captionSettings.animationSpeed}
                  onChange={(e) =>
                    setCaptionSettings((p) => ({
                      ...p,
                      animationSpeed: e.target.value as Phase06CaptionSettings["animationSpeed"],
                    }))
                  }
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-[#111827]"
                >
                  <option value="slow">Slow</option>
                  <option value="normal">Normal</option>
                  <option value="snappy">Snappy</option>
                </select>
                <label className="inline-flex items-center gap-1 text-[11px] font-medium text-[#334155]">
                  <input
                    type="checkbox"
                    checked={showSafeZones}
                    onChange={(e) => setShowSafeZones(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Safe Box
                </label>
              </div>
            </div>
          </div>

          {/* Live Interactive Scrubber + 9:16 Stage Preview (Single or Side-by-Side Compare) */}
          <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-12">
            <div
              className={`flex flex-col items-center justify-center gap-3 ${
                compareMode ? "md:col-span-6" : "md:col-span-5"
              }`}
            >
              {compareMode ? (
                <div className="flex w-full items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-[#1E40AF]">
                    A: {resolveCaptionStyleSpec(effectiveCaptionSettings.styleId).name}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-[#6D28D9]">B:</span>
                    <select
                      aria-label="Select comparison caption style B"
                      value={compareStyleId}
                      onChange={(e) => setCompareStyleId(e.target.value as CaptionStyleId)}
                      className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#111827]"
                    >
                      {CAPTION_STYLES.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectCaptionId(compareStyleId);
                        setCaptionSettings((prev) => ({
                          ...prev,
                          styleId: compareStyleId,
                          animationPreset: resolveCaptionStyleSpec(compareStyleId).defaultAnimation,
                        }));
                      }}
                      className="rounded bg-[#7C3AED] px-2 py-0.5 text-[10px] font-bold text-white hover:bg-[#6D28D9]"
                    >
                      Use B
                    </button>
                  </div>
                </div>
              ) : null}

              <div className={compareMode ? "grid w-full grid-cols-2 gap-2.5" : "flex w-full justify-center"}>
                {(compareMode
                  ? ([effectiveCaptionSettings.styleId, compareStyleId] as const)
                  : ([effectiveCaptionSettings.styleId] as const)
                ).map((previewId, idx) => (
                  <div
                    key={`${previewId}-${idx}`}
                    className={`relative aspect-[9/16] w-full overflow-hidden rounded-[1.5rem] border-2 bg-gradient-to-b from-[#0F172A] via-[#1E293B] to-[#0B1120] p-3 shadow-lg ${
                      idx === 1 ? "border-[#7C3AED]/60" : "max-w-[230px] border-slate-200"
                    }`}
                  >
                    {previewSceneMedia ? (
                      previewSceneMedia.mediaType === "video" ? (
                        <video
                          src={previewSceneMedia.sourceUrl}
                          autoPlay
                          muted
                          loop
                          playsInline
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={previewSceneMedia.sourceUrl || previewSceneMedia.previewUrl}
                          alt={previewSceneMedia.title}
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                      )
                    ) : null}
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/45" />
                    {compareMode ? (
                      <span
                        className={`absolute top-2 left-2 z-20 rounded px-1.5 py-0.5 text-[9px] font-extrabold text-white ${
                          idx === 0 ? "bg-[#2563EB]/90" : "bg-[#7C3AED]/90"
                        }`}
                      >
                        {idx === 0 ? "STYLE A" : "STYLE B"} • {resolveCaptionStyleSpec(previewId).name}
                      </span>
                    ) : null}
                    {showSafeZones ? (
                      <div className="pointer-events-none absolute inset-x-3 top-5 bottom-12 rounded-xl border border-dashed border-cyan-400/50">
                        <span className="absolute -top-2.5 left-2 rounded bg-[#0F172A]/85 px-1 text-[9px] font-semibold text-cyan-300">
                          1080×1920 Safe Area
                        </span>
                      </div>
                    ) : null}

                    <div
                      className={`relative z-10 flex h-full w-full flex-col items-center px-2 ${
                        captionSettings.positionZone === "upper-mid"
                          ? "justify-start pt-14"
                          : captionSettings.positionZone === "center"
                          ? "justify-center"
                          : "justify-end pb-14"
                      }`}
                    >
                      <CaptionPreviewRenderer
                        styleId={previewId}
                        segment={activeSegmentInfo.segment}
                        activeWordIndex={activeSegmentInfo.activeWordIndex}
                        animationPreset={effectiveCaptionSettings.animationPreset}
                        animationSpeed={effectiveCaptionSettings.animationSpeed}
                        animationIntensity={effectiveCaptionSettings.animationIntensity}
                        fontSizePx={
                          compareMode
                            ? Math.max(36, Math.round(effectiveCaptionSettings.fontSizePx * 0.72))
                            : effectiveCaptionSettings.fontSizePx
                        }
                        uppercase={effectiveCaptionSettings.uppercase}
                        direction={captionTrack?.direction}
                        outlineStrength={effectiveCaptionSettings.outlineStrength}
                        glowStrength={effectiveCaptionSettings.glowStrength}
                        shadowStrength={effectiveCaptionSettings.shadowStrength}
                        liveStage
                        animate
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div
              className={`flex flex-col justify-between space-y-3 ${
                compareMode ? "md:col-span-6" : "md:col-span-7"
              }`}
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#111827]">
                    Synchronized Caption Scrubber ({segments.length} segments)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!voiceReady || captionBusy}
                      onClick={() => void handleGenerateCaptionPreview()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#4A6CF7] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#3B5BDB] disabled:opacity-50"
                    >
                      {captionBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Subtitles className="h-3.5 w-3.5" />
                      )}
                      {segments.length > 0 ? "Re-Sync Captions" : "Generate Synced Captions"}
                    </button>
                    <button
                      type="button"
                      disabled={!voiceReady || captionBusy}
                      onClick={() => void handleSaveCaptionAsDefault()}
                      className="rounded-lg border border-slate-200 bg-[#F8FBFF] px-2.5 py-1.5 text-xs font-semibold text-[#334155] hover:bg-slate-100 disabled:opacity-50"
                    >
                      Save as Default
                    </button>
                  </div>
                </div>

                {/* Scrubber */}
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-[#F8FBFF] px-3 py-2">
                  <button
                    type="button"
                    disabled={!activeAudioSrc}
                    onClick={togglePlayback}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#4A6CF7] text-white disabled:opacity-40"
                    aria-label={isPlaying ? "Pause synced preview" : "Play synced preview"}
                  >
                    {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </button>
                  <input
                    type="range"
                    aria-label="Audio and caption timeline scrubber"
                    min={0}
                    max={Math.max(1, totalDuration)}
                    step={0.05}
                    value={currentTimeSeconds}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setCurrentTimeSeconds(next);
                      if (audioRef.current) audioRef.current.currentTime = next;
                    }}
                    className="flex-1 accent-[#4A6CF7]"
                  />
                  <span className="font-mono text-[11px] font-semibold text-[#475569]">
                    {currentTimeSeconds.toFixed(1)}s / {totalDuration.toFixed(1)}s
                  </span>
                </div>
              </div>

              {/* Scrollable timed segments list */}
              <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                {segments.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 p-4 text-xs text-[#64748B]">
                    Click &ldquo;Generate Synced Captions&rdquo; to slice your word-level timings into 3–5 word rhythmic blocks (supporting English, Spanish, French, German, Hindi Devanagari, Arabic &amp; Urdu RTL).
                  </p>
                ) : (
                  segments.map((seg) => {
                    const active = activeSegmentInfo.segment?.id === seg.id;
                    return (
                      <button
                        key={seg.id}
                        type="button"
                        onClick={() => {
                          setCurrentTimeSeconds(seg.startSeconds);
                          if (audioRef.current) audioRef.current.currentTime = seg.startSeconds;
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                          active
                            ? "border-[#4A6CF7] bg-[#EFF6FF] font-semibold text-[#1E3A8A]"
                            : "border-slate-100 bg-slate-50/70 text-[#334155] hover:bg-slate-100"
                        }`}
                      >
                        <span dir={seg.direction} className="truncate">
                          {seg.text}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-[#64748B]">
                          {seg.startSeconds.toFixed(2)}s–{seg.endSeconds.toFixed(2)}s
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Footer: Phase 06 Approval Action */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <div className="text-xs text-[#475569]">
          <span className="font-semibold text-[#111827]">Render Readiness:</span>{" "}
          {audioMix ? "Mix Rendered" : "Pending Mix"} •{" "}
          {captionTrack ? `${segments.length} Synced Segments` : "Pending Captions"} •{" "}
          {sfxCues.length} SFX Cues
        </div>

        <button
          type="button"
          disabled={!audioMix || !captionTrack || approveBusy}
          onClick={() => void handleApprovePhase06Package()}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {approveBusy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ShieldCheck className="h-4 w-4" />
          )}
          {packageVersion
            ? `Approved (Package v${packageVersion}) — Update Version`
            : "Approve Audio & Caption Package"}
        </button>
      </div>
    </section>
  );
}
