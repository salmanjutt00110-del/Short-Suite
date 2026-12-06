"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Film,
  Hash,
  Image as ImageIcon,
  Layers,
  Loader2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  Save,
  Search,
  Sliders,
  Sparkles,
  Subtitles,
  Wand2,
} from "lucide-react";
import { MVP_CATEGORIES } from "@/config/categories";
import { CAPTION_STYLES } from "@/config/captions";
import { ALL_MUSIC_MOODS } from "@/config/music";
import { VOICE_CATALOG } from "@/config/voices";
import { CaptionPreviewRenderer } from "@/components/CaptionPreviewRenderer";
import { CategoryIcon } from "@/components/CategoryArtwork";
import { StudioAudioCaptionsPanel } from "@/components/StudioAudioCaptionsPanel";
import { StudioExportPanel } from "@/components/StudioExportPanel";
import { StudioMediaBrowserModal } from "@/components/StudioMediaBrowserModal";
import { StudioVoicePanel } from "@/components/StudioVoicePanel";
import type { VerifiedMusicTrack } from "@/lib/audio/music-engine";
import type { GeneratedSfxCue } from "@/lib/audio/sfx-automation";
import type {
  ProjectMediaMatchSummary,
  SceneMediaMatchResult,
} from "@/lib/media/matcher";
import type { StockMediaItem } from "@/lib/media/types";
import { useCreatorPreferences } from "@/lib/preferences";
import type {
  MediaAssetRow,
  VideoAudioMixRow,
  VideoCaptionTrackRow,
  VideoRenderRow,
  VideoRow,
  VideoSceneRow,
  VoiceGenerationRow,
} from "@/types/database";
import type {
  CaptionSegment,
  CaptionStyleId,
  CreatorPreferences,
  MusicMood,
  Phase06CaptionSettings,
  VisualBrief,
} from "@/types/shortsuite";

const MUSIC_MOODS: readonly MusicMood[] = ALL_MUSIC_MOODS;
const SCRIPT_DURATIONS = [30, 40, 50, 60] as const;

const SAMPLE_TOPICS = [
  "Why discipline beats motivation at 5 AM",
  "3 bizarre black hole facts astronomers confirmed",
  "Inside the engineering obsession behind hypercars",
] as const;

const STUDIO_STEPS = [
  "Topic",
  "Category",
  "Configure",
  "Generate",
  "Script",
  "Scenes",
  "Search",
  "Select",
  "Save",
  "Voice",
  "Mix",
  "Captions",
  "Render",
] as const;

interface SceneEditableState {
  sceneNumber: number;
  narration: string;
  visualDescription: string;
  visualSearchTerms: string[];
  alternativeSearchTerms: string[];
  preferredMediaType: "video" | "image";
  captionHighlightWords: string[];
  transitionSuggestion: string;
  shotType?: string | null;
  selectionReason?: string | null;
  qualityScore?: number | null;
  searchQueries?: string[];
  sceneApproved?: boolean;
  duration: number;
  selectedAsset: StockMediaItem | null;
}

interface StudioFoundationPreviewProps {
  initialDbSettings?: CreatorPreferences;
  availableCredits?: number | null;
  initialVideo?: VideoRow | null;
  initialScenes?: VideoSceneRow[];
  initialMediaAssets?: MediaAssetRow[];
  initialVoiceGeneration?: VoiceGenerationRow | null;
  initialSignedAudioUrl?: string | null;
  initialMusicTracks?: VerifiedMusicTrack[];
  initialAudioMix?: VideoAudioMixRow | null;
  initialSignedMixUrl?: string | null;
  initialSfxCues?: GeneratedSfxCue[];
  initialCaptionTrack?: VideoCaptionTrackRow | null;
  initialPackageVersion?: number | null;
  initialLatestRender?: VideoRenderRow | null;
}

function mapAssetRowToStockItem(row: MediaAssetRow): StockMediaItem {
  const meta =
    row.license_metadata && typeof row.license_metadata === "object" && !Array.isArray(row.license_metadata)
      ? (row.license_metadata as Record<string, unknown>)
      : {};
  const width = row.width ?? 1080;
  const height = row.height ?? 1920;
  const isVertical = height > width;
  return {
    provider: row.source === "unsplash" ? "unsplash" : "pixabay",
    providerAssetId: row.provider_asset_id ?? row.id,
    mediaType: row.asset_type === "video_clip" ? "video" : "image",
    title: row.attribution_text ?? "Selected stock asset",
    previewUrl: row.preview_url ?? row.source_url ?? "",
    sourceUrl: row.source_url ?? "",
    pageUrl: row.page_url ?? row.source_url ?? "",
    width,
    height,
    durationSeconds: row.duration_seconds,
    aspectRatio: isVertical ? "9:16" : "landscape",
    isVertical,
    attributionText: row.attribution_text ?? `Asset from ${row.source}`,
    authorName: typeof meta.authorName === "string" ? meta.authorName : row.source,
    authorUrl: typeof meta.authorUrl === "string" ? meta.authorUrl : row.page_url ?? "",
    licenseSummary: typeof meta.licenseSummary === "string" ? meta.licenseSummary : "",
    cropStrategy:
      meta.cropStrategy === "native-vertical" ? "native-vertical" : "smart-9x16-center-crop",
    motionEffectSuggestion:
      row.motion_effect === "subtle-pan-left"
        ? "subtle-pan-left"
        : row.motion_effect === "parallax-push"
          ? "parallax-push"
          : row.asset_type === "video_clip"
            ? "none-native-motion"
            : "slow-zoom-in",
    relevanceScore: 100,
  };
}

function durationWindowToSeconds(window?: string): 30 | 40 | 50 | 60 {
  return window === "30-60s" ? 50 : 40;
}

export function StudioFoundationPreview({
  initialDbSettings,
  availableCredits = null,
  initialVideo = null,
  initialScenes = [],
  initialMediaAssets = [],
  initialVoiceGeneration = null,
  initialSignedAudioUrl = null,
  initialMusicTracks = [],
  initialAudioMix = null,
  initialSignedMixUrl = null,
  initialSfxCues = [],
  initialCaptionTrack = null,
  initialPackageVersion = null,
  initialLatestRender = null,
}: StudioFoundationPreviewProps = {}) {
  const searchParams = useSearchParams();
  const requestedCategory = searchParams.get("category");
  const localPrefs = useCreatorPreferences();
  const savedPrefs = initialDbSettings ?? localPrefs;

  const requestedPreset = MVP_CATEGORIES.find((c) => c.id === requestedCategory) ?? null;

  const [inputMode, setInputMode] = useState<"topic" | "prompt">("topic");
  const [topic, setTopic] = useState(initialVideo?.topic ?? "");
  const [customPrompt, setCustomPrompt] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState(
    initialVideo?.category ?? requestedPreset?.id ?? "auto"
  );
  const [detectedCategoryLabel, setDetectedCategoryLabel] = useState<string>(
    initialVideo?.detected_category ?? ""
  );
  const [visualBrief, setVisualBrief] = useState<VisualBrief | null>(() => {
    const vb = initialVideo?.visual_brief;
    if (vb && typeof vb === "object" && !Array.isArray(vb)) {
      return vb as unknown as VisualBrief;
    }
    return null;
  });
  const [showAdvancedCategory, setShowAdvancedCategory] = useState(
    Boolean(requestedPreset)
  );
  const [projectMatchSummary, setProjectMatchSummary] =
    useState<ProjectMediaMatchSummary | null>(null);
  const [selectedLanguage, setSelectedLanguage] = useState(
    initialVideo?.language ?? savedPrefs.defaultLanguage
  );
  const [selectedVoiceId, setSelectedVoiceId] = useState(
    initialVideo?.voice_preference ??
      requestedPreset?.defaultVoiceId ??
      savedPrefs.defaultVoiceId
  );
  const [selectedMood, setSelectedMood] = useState<MusicMood>(
    (initialVideo?.music_mood as MusicMood | undefined) ??
      requestedPreset?.musicMood ??
      savedPrefs.defaultMusicMood
  );
  const [selectedCaptionId, setSelectedCaptionId] = useState<CaptionStyleId>(
    (initialVideo?.caption_preference as CaptionStyleId | undefined) ??
      requestedPreset?.defaultCaptionStyleId ??
      savedPrefs.defaultCaptionStyleId
  );
  const [scriptDuration, setScriptDuration] = useState<30 | 40 | 50 | 60>(
    initialVideo?.duration === 30 ||
      initialVideo?.duration === 40 ||
      initialVideo?.duration === 50 ||
      initialVideo?.duration === 60
      ? initialVideo.duration
      : durationWindowToSeconds(savedPrefs.defaultDurationTarget)
  );
  const [captionDemoPlaying, setCaptionDemoPlaying] = useState(true);

  // Active persisted video + AI outputs
  const [activeVideoId, setActiveVideoId] = useState<string | null>(initialVideo?.id ?? null);
  const [videoTitle, setVideoTitle] = useState(initialVideo?.title ?? "");
  const [hookText, setHookText] = useState(initialVideo?.hook ?? "");
  const [completeScript, setCompleteScript] = useState(initialVideo?.complete_script ?? "");
  const [endingCta, setEndingCta] = useState(initialVideo?.ending_cta ?? "");
  const [suggestedTitles, setSuggestedTitles] = useState<string[]>(
    initialVideo?.suggested_titles ?? []
  );
  const [suggestedDescription, setSuggestedDescription] = useState(
    initialVideo?.suggested_description ?? ""
  );
  const [suggestedHashtags, setSuggestedHashtags] = useState<string[]>(
    initialVideo?.suggested_hashtags ?? []
  );
  const [approvedAt, setApprovedAt] = useState<string | null>(initialVideo?.approved_at ?? null);
  const [voiceGenerationState, setVoiceGenerationState] = useState<VoiceGenerationRow | null>(
    initialVoiceGeneration
  );
  const [signedVoiceUrlState, setSignedVoiceUrlState] = useState<string | null>(
    initialSignedAudioUrl
  );
  const [phase06Live, setPhase06Live] = useState<{
    signedMixUrl: string | null;
    segments: CaptionSegment[];
    captionSettings: Phase06CaptionSettings | null;
    currentTimeSeconds: number;
    isPlaying: boolean;
    packageVersion: number | null;
  }>({
    signedMixUrl: initialSignedMixUrl,
    segments:
      initialCaptionTrack && Array.isArray(initialCaptionTrack.segments)
        ? (initialCaptionTrack.segments as unknown as CaptionSegment[])
        : [],
    captionSettings:
      initialCaptionTrack?.caption_settings &&
      typeof initialCaptionTrack.caption_settings === "object" &&
      !Array.isArray(initialCaptionTrack.caption_settings)
        ? (initialCaptionTrack.caption_settings as unknown as Phase06CaptionSettings)
        : null,
    currentTimeSeconds: 0,
    isPlaying: false,
    packageVersion: initialPackageVersion,
  });

  // Initial scenes hydrated with initial media assets
  const assetById = useMemo(
    () => new Map(initialMediaAssets.map((a) => [a.id, a])),
    [initialMediaAssets]
  );

  const [scenes, setScenes] = useState<SceneEditableState[]>(() =>
    initialScenes.map((s) => {
      const linked = s.selected_media_asset_id
        ? assetById.get(s.selected_media_asset_id) ?? null
        : null;
      return {
        sceneNumber: s.scene_number,
        narration: s.narration,
        visualDescription: s.visual_description,
        visualSearchTerms: s.visual_search_terms,
        alternativeSearchTerms: s.alternative_search_terms,
        preferredMediaType: s.preferred_media_type,
        captionHighlightWords: s.caption_highlight_words,
        transitionSuggestion: s.transition_suggestion ?? "quick cut",
        shotType: s.shot_type ?? null,
        selectionReason: s.selection_reason ?? null,
        qualityScore: s.quality_score ?? null,
        searchQueries: Array.isArray(s.search_queries)
          ? (s.search_queries as unknown[]).map(String)
          : [],
        sceneApproved: Boolean(s.scene_approved),
        duration: Number(s.duration),
        selectedAsset: linked ? mapAssetRowToStockItem(linked) : null,
      };
    })
  );

  const [activePreviewSceneNumber, setActivePreviewSceneNumber] = useState<number>(1);
  const [jobState, setJobState] = useState<{
    status: "idle" | "pending" | "processing" | "completed" | "failed";
    provider?: "gemini" | "groq";
    model?: string;
    fallbackUsed?: boolean;
    fallbackReason?: string | null;
    message?: string;
  }>({ status: initialVideo?.complete_script ? "completed" : "idle" });

  const [sceneBusy, setSceneBusy] = useState(false);
  const [matchBusy, setMatchBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [studioError, setStudioError] = useState<string | null>(null);
  const [studioNotice, setStudioNotice] = useState<string | null>(null);
  const [mediaWarnings, setMediaWarnings] = useState<string[]>([]);
  const [matchSuggestionsByScene, setMatchSuggestionsByScene] = useState<
    Record<number, StockMediaItem[]>
  >({});

  // Modal state for Step 7-8 manual media browser
  const [mediaModalScene, setMediaModalScene] = useState<SceneEditableState | null>(null);

  const activeCategory =
    MVP_CATEGORIES.find((cat) => cat.id === selectedCategoryId) ??
    MVP_CATEGORIES.find((cat) => cat.id === visualBrief?.mapped_preset_id) ??
    MVP_CATEGORIES[0]!;
  const activeCaption =
    CAPTION_STYLES.find((cap) => cap.id === selectedCaptionId) ?? CAPTION_STYLES[0]!;

  const filteredVoices = useMemo(() => {
    if (selectedLanguage === "English") {
      return VOICE_CATALOG.filter((v) => v.isPrimaryLanguage);
    }
    return VOICE_CATALOG.filter((v) => v.language.startsWith(selectedLanguage));
  }, [selectedLanguage]);

  const liveWordCount = useMemo(() => {
    if (!completeScript.trim()) return 0;
    return completeScript.trim().split(/\s+/).filter(Boolean).length;
  }, [completeScript]);

  const matchedSceneCount = useMemo(
    () => scenes.filter((s) => Boolean(s.selectedAsset)).length,
    [scenes]
  );

  const activePreviewScene =
    scenes.find((s) => s.sceneNumber === activePreviewSceneNumber) ?? scenes[0] ?? null;

  const previewCaptionWords = useMemo(() => {
    if (activePreviewScene && activePreviewScene.captionHighlightWords.length > 0) {
      return activePreviewScene.narration.split(/\s+/).filter(Boolean).slice(0, 4);
    }
    const cleaned = topic.trim().split(/\s+/).filter(Boolean).slice(0, 4);
    return cleaned.length >= 2 ? cleaned : undefined;
  }, [activePreviewScene, topic]);

  const currentStepNumber = useMemo(() => {
    if (voiceGenerationState?.is_approved || voiceGenerationState?.audio_storage_path) return 10;
    if (approvedAt && matchedSceneCount === scenes.length && scenes.length > 0) return 9;
    if (matchedSceneCount > 0) return 8;
    if (scenes.length > 0) return 6;
    if (completeScript.trim().length > 0) return 5;
    if (jobState.status === "processing") return 4;
    if (topic.trim().length >= 6) return 3;
    return 1;
  }, [
    voiceGenerationState,
    approvedAt,
    matchedSceneCount,
    scenes.length,
    completeScript,
    jobState.status,
    topic,
  ]);

  const handleCategorySelect = (categoryId: string) => {
    const next = MVP_CATEGORIES.find((cat) => cat.id === categoryId);
    if (!next) return;
    setSelectedCategoryId(next.id);
    setSelectedMood(next.musicMood);
    setSelectedCaptionId(next.defaultCaptionStyleId);
    if (selectedLanguage === "English") {
      setSelectedVoiceId(next.defaultVoiceId);
    }
  };

  const handleLanguageChange = (nextLanguage: string) => {
    setSelectedLanguage(nextLanguage);
    const match = VOICE_CATALOG.find((v) =>
      nextLanguage === "English" ? v.isPrimaryLanguage : v.language.startsWith(nextLanguage)
    );
    if (match) setSelectedVoiceId(match.id);
  };

  const handleGenerateScript = async () => {
    const trimmed = topic.trim();
    if (trimmed.length < 6) {
      setStudioError("Enter a topic of at least 6 characters before generating an AI script.");
      return;
    }

    setStudioError(null);
    setStudioNotice(null);
    setMediaWarnings([]);
    setJobState({
      status: "processing",
      message: "Generating with Gemini Flash-Lite...",
    });

    const fallbackHintTimer = setTimeout(() => {
      setJobState((prev) =>
        prev.status === "processing"
          ? {
              ...prev,
              message:
                "Gemini temporarily busy — retrying or switching to Groq fallback...",
            }
          : prev
      );
    }, 4000);

    try {
      const response = await fetch("/api/scripts/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: trimmed,
          customPrompt: customPrompt.trim() || undefined,
          category: selectedCategoryId === "auto" ? "auto" : selectedCategoryId,
          durationSeconds: scriptDuration,
          language: selectedLanguage,
          voicePreference: selectedVoiceId,
          captionPreference: selectedCaptionId,
          musicMood: selectedMood,
          videoId: activeVideoId ?? undefined,
        }),
      });

      const data = (await response.json()) as {
        video?: VideoRow;
        scenes?: VideoSceneRow[];
        visualBrief?: VisualBrief;
        job?: {
          status: "completed" | "failed";
          provider: "gemini" | "groq";
          model: string;
          fallbackUsed: boolean;
          fallbackReason: string | null;
        };
        code?: string;
        error?: string;
      };

      if (!response.ok || !data.video) {
        const errMessage = data.error ?? "Unable to generate AI script.";
        setJobState({ status: "failed", message: `Generation failed — Retry (${errMessage})` });
        setStudioError(errMessage);
        return;
      }

      setActiveVideoId(data.video.id);
      if (typeof window !== "undefined") {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set("videoId", data.video.id);
        window.history.replaceState(null, "", nextUrl.toString());
      }
      setVideoTitle(data.video.title);
      setHookText(data.video.hook ?? "");
      setCompleteScript(data.video.complete_script ?? "");
      setEndingCta(data.video.ending_cta ?? "");
      setSuggestedTitles(data.video.suggested_titles ?? []);
      setSuggestedDescription(data.video.suggested_description ?? "");
      setSuggestedHashtags(data.video.suggested_hashtags ?? []);
      setApprovedAt(null);

      if (data.visualBrief) {
        setVisualBrief(data.visualBrief);
        setDetectedCategoryLabel(data.visualBrief.detected_category_label);
        if (selectedCategoryId === "auto" && data.visualBrief.caption_recommendation) {
          setSelectedCaptionId(data.visualBrief.caption_recommendation);
        }
      } else if (data.video.detected_category) {
        setDetectedCategoryLabel(data.video.detected_category);
      }

      const nextScenes: SceneEditableState[] = (data.scenes ?? []).map((s) => ({
        sceneNumber: s.scene_number,
        narration: s.narration,
        visualDescription: s.visual_description,
        visualSearchTerms: s.visual_search_terms,
        alternativeSearchTerms: s.alternative_search_terms,
        preferredMediaType: s.preferred_media_type,
        captionHighlightWords: s.caption_highlight_words,
        transitionSuggestion: s.transition_suggestion ?? "quick cut",
        shotType: s.shot_type ?? null,
        selectionReason: s.selection_reason ?? null,
        qualityScore: s.quality_score ?? null,
        searchQueries: Array.isArray(s.search_queries)
          ? (s.search_queries as unknown[]).map(String)
          : [],
        sceneApproved: Boolean(s.scene_approved),
        duration: Number(s.duration),
        selectedAsset: null,
      }));
      setScenes(nextScenes);
      setMatchSuggestionsByScene({});
      setActivePreviewSceneNumber(1);

      setJobState({
        status: "completed",
        provider: data.job?.provider,
        model: data.job?.model,
        fallbackUsed: data.job?.fallbackUsed,
        fallbackReason: data.job?.fallbackReason,
        message: `Generated via ${data.job?.provider ?? "ai"} (${data.job?.model ?? ""})`,
      });
      setStudioNotice(
        data.job?.fallbackUsed
          ? `Script generated cleanly via Groq backup (${data.job.model}) because primary Gemini could not complete (${data.job.fallbackReason ?? "provider fallback"}).`
          : `Script and ${nextScenes.length} visual scenes generated with ${data.job?.provider ?? "gemini"} (${data.job?.model ?? ""}) and saved to Supabase.`
      );
    } catch {
      const msg = "Network error while contacting /api/scripts/generate.";
      setJobState({ status: "failed", message: msg });
      setStudioError(msg);
    } finally {
      clearTimeout(fallbackHintTimer);
    }
  };

  const handleRegenerateScenes = async () => {
    if (!activeVideoId || completeScript.trim().length < 40) {
      setStudioError("Generate or write at least 40 characters of script before refreshing scenes.");
      return;
    }

    setStudioError(null);
    setSceneBusy(true);
    try {
      const response = await fetch("/api/scenes/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId: activeVideoId,
          completeScript: completeScript.trim(),
          category: activeCategory.id,
          language: selectedLanguage,
          durationSeconds: scriptDuration,
          topic: topic.trim() || undefined,
        }),
      });
      const data = (await response.json()) as {
        scenes?: VideoSceneRow[];
        provider?: string;
        model?: string;
        error?: string;
      };
      if (!response.ok || !data.scenes) {
        setStudioError(data.error ?? "Unable to regenerate scenes.");
        return;
      }
      setScenes(
        data.scenes.map((s) => ({
          sceneNumber: s.scene_number,
          narration: s.narration,
          visualDescription: s.visual_description,
          visualSearchTerms: s.visual_search_terms,
          alternativeSearchTerms: s.alternative_search_terms,
          preferredMediaType: s.preferred_media_type,
          captionHighlightWords: s.caption_highlight_words,
          transitionSuggestion: s.transition_suggestion ?? "quick cut",
          duration: Number(s.duration),
          selectedAsset: null,
        }))
      );
      setMatchSuggestionsByScene({});
      setStudioNotice(
        `Scene breakdown refreshed cleanly (${data.scenes.length} scenes via ${data.provider ?? "AI"}).`
      );
    } catch {
      setStudioError("Network error while regenerating scene breakdown.");
    } finally {
      setSceneBusy(false);
    }
  };

  const handleAutoMatchAllScenes = async () => {
    if (!activeVideoId || scenes.length === 0) {
      setStudioError("Generate script and scenes before running stock media matching.");
      return;
    }

    setStudioError(null);
    setMediaWarnings([]);
    setMatchBusy(true);
    try {
      const matchRes = await fetch("/api/media/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId: activeVideoId }),
      });
      const matchJson = (await matchRes.json()) as {
        matches?: SceneMediaMatchResult[];
        summary?: ProjectMediaMatchSummary;
        error?: string;
      };

      if (!matchRes.ok || !matchJson.matches) {
        setStudioError(matchJson.error ?? "Unable to auto-match media for scenes.");
        return;
      }

      if (matchJson.summary) {
        setProjectMatchSummary(matchJson.summary);
      }

      const warningsSet = new Set<string>();
      const nextSuggestions: Record<number, StockMediaItem[]> = {};
      const persistedByScene = new Map<number, StockMediaItem>();
      const metaByScene = new Map<number, SceneMediaMatchResult>();

      for (const m of matchJson.matches) {
        m.providerWarnings.forEach((w) => warningsSet.add(w));
        nextSuggestions[m.sceneNumber] = m.candidates;
        metaByScene.set(m.sceneNumber, m);
        if (m.recommended) {
          const selectRes = await fetch("/api/media/select", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              videoId: activeVideoId,
              sceneNumber: m.sceneNumber,
              asset: m.recommended,
            }),
          });
          if (selectRes.ok) {
            persistedByScene.set(m.sceneNumber, m.recommended);
          }
        }
      }

      setMatchSuggestionsByScene(nextSuggestions);
      setScenes((prev) =>
        prev.map((sc) => {
          const m = metaByScene.get(sc.sceneNumber);
          return {
            ...sc,
            shotType: m?.shotType ?? sc.shotType,
            searchQueries: m?.searchTermsTried ?? sc.searchQueries,
            selectionReason:
              m?.recommended?.selectionReason ?? m?.rejectionNotes[0] ?? sc.selectionReason,
            qualityScore:
              m?.recommended?.qualityBreakdown?.totalScore ??
              m?.recommended?.relevanceScore ??
              sc.qualityScore,
            sceneApproved: persistedByScene.has(sc.sceneNumber) ? true : sc.sceneApproved,
            selectedAsset: persistedByScene.get(sc.sceneNumber) ?? sc.selectedAsset,
          };
        })
      );
      setMediaWarnings(Array.from(warningsSet));
      setStudioNotice(
        matchJson.summary?.unmetTargetNotice
          ? matchJson.summary.unmetTargetNotice
          : `Matched and verified ${persistedByScene.size}/${scenes.length} distinct clips (avg ${matchJson.summary?.averageSceneDurationSeconds ?? 4.1}s/clip).`
      );
    } catch {
      setStudioError("Network error while matching scene media.");
    } finally {
      setMatchBusy(false);
    }
  };

  const handleSaveAndApprove = async () => {
    if (!activeVideoId) {
      setStudioError("Generate a script first so your project exists in Supabase.");
      return;
    }
    if (completeScript.trim().length < 30 || !videoTitle.trim()) {
      setStudioError("Ensure title and complete script are filled before approving.");
      return;
    }

    setStudioError(null);
    setSaveBusy(true);
    try {
      const response = await fetch(`/api/videos/${encodeURIComponent(activeVideoId)}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: videoTitle.trim(),
          hook: hookText.trim() || completeScript.trim().slice(0, 120),
          completeScript: completeScript.trim(),
          endingCta: endingCta.trim() || undefined,
          suggestedTitles,
          suggestedDescription: suggestedDescription.trim() || undefined,
          suggestedHashtags,
          markApproved: true,
          scenes: scenes.map((s) => ({
            sceneNumber: s.sceneNumber,
            narration: s.narration,
            visualDescription: s.visualDescription,
            visualSearchTerms: s.visualSearchTerms.length > 0 ? s.visualSearchTerms : ["abstract"],
            duration: s.duration,
          })),
        }),
      });
      const json = (await response.json()) as { video?: VideoRow; error?: string };
      if (!response.ok || !json.video) {
        setStudioError(json.error ?? "Unable to save and approve script.");
        return;
      }

      setApprovedAt(json.video.approved_at ?? new Date().toISOString());
      setStudioNotice(
        "Approved script, scenes, and selected stock media saved to Supabase PostgreSQL! Proceed below to Step 10 AI Voiceover & Timing."
      );
    } catch {
      setStudioError("Network error while saving approved project.");
    } finally {
      setSaveBusy(false);
    }
  };

  const assignedKeysExcludingScene = (excludeSceneNumber: number) => {
    const set = new Set<string>();
    scenes.forEach((sc) => {
      if (sc.sceneNumber !== excludeSceneNumber && sc.selectedAsset) {
        set.add(`${sc.selectedAsset.provider}:${sc.selectedAsset.providerAssetId}`);
      }
    });
    return set;
  };

  return (
    <div className="space-y-6 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-0">
      {/* 9-Step Progress Stepper */}
      <nav
        aria-label="Studio workflow steps"
        className="ss-card flex flex-wrap items-center gap-1.5 rounded-2xl p-3"
      >
        {STUDIO_STEPS.map((label, idx) => {
          const stepNum = idx + 1;
          const active = currentStepNumber === stepNum;
          const done = currentStepNumber > stepNum;
          return (
            <div
              key={label}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                active
                  ? "bg-[#2563EB] text-white"
                  : done
                    ? "bg-[#DCEEFF] text-[#1E40AF]"
                    : "bg-[#F8FBFF] text-[#64748B]"
              }`}
            >
              <span className="font-mono text-[11px]">{stepNum}.</span>
              <span>{label}</span>
            </div>
          );
        })}
      </nav>

      {/* Studio Status / Error Banners */}
      <AnimatePresence>
        {studioError ? (
          <motion.div
            role="alert"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-[#DC2626] sm:text-sm"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{studioError}</span>
            </div>
            {jobState.status === "failed" ? (
              <button
                type="button"
                onClick={handleGenerateScript}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-red-300 bg-white px-3 text-xs font-semibold text-[#B91C1C] transition hover:bg-red-100/70"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry</span>
              </button>
            ) : null}
          </motion.div>
        ) : null}

        {studioNotice ? (
          <motion.div
            role="status"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-[#059669] sm:text-sm"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{studioNotice}</span>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {mediaWarnings.length > 0 ? (
        <div
          role="note"
          className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          <strong>Stock Media Provider Notice:</strong> {mediaWarnings.join(" • ")}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left Side: Steps 1–8 Controls, Script Editor, Scenes & Media Selection */}
        <div className="space-y-5 lg:col-span-7">
          {/* STEP 1 — Enter Topic / Custom Prompt */}
          <section className="ss-card rounded-2xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label htmlFor="studio-topic-input" className="text-base font-bold text-[#111827]">
                1. Enter Topic &amp; Creative Prompt
              </label>

              <div
                className="relative inline-flex rounded-full border border-slate-200 bg-[#F8FBFF] p-1 text-xs"
                role="group"
                aria-label="Prompt input mode"
              >
                {(["topic", "prompt"] as const).map((mode) => {
                  const active = inputMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setInputMode(mode)}
                      aria-pressed={active}
                      className={`relative z-10 min-h-[34px] rounded-full px-3.5 font-semibold transition-colors ${
                        active ? "text-white" : "text-[#475569] hover:text-[#111827]"
                      }`}
                    >
                      {active ? (
                        <motion.span
                          layoutId="studioModeTab"
                          transition={{ type: "spring", stiffness: 380, damping: 32 }}
                          className="absolute inset-0 -z-10 rounded-full bg-[#2563EB] shadow-xs"
                        />
                      ) : null}
                      {mode === "topic" ? "Topic" : "Custom Prompt"}
                    </button>
                  );
                })}
              </div>
            </div>

            <textarea
              id="studio-topic-input"
              rows={2}
              maxLength={500}
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              placeholder="Example: The Mystery of Black Holes — why time bends near the event horizon"
              className="mt-3 w-full rounded-xl border border-slate-200 bg-[#F8FBFF] px-4 py-3 text-sm text-[#111827] placeholder:text-[#64748B] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />

            {inputMode === "prompt" ? (
              <textarea
                rows={2}
                maxLength={600}
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                aria-label="Optional custom AI instructions"
                placeholder="Optional tone, pacing, or narrative instructions for the AI writer..."
                className="mt-2.5 w-full rounded-xl border border-slate-200 bg-[#F8FBFF] px-4 py-2.5 text-xs text-[#111827] placeholder:text-[#64748B] focus:border-[#2563EB] focus:bg-white focus:outline-none"
              />
            ) : null}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#475569]">Try sample:</span>
              {SAMPLE_TOPICS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => setTopic(sample)}
                  className="min-h-[32px] rounded-full border border-slate-200 bg-[#F8FBFF] px-3 py-1 text-xs font-medium text-[#475569] hover:border-[#2563EB]/45 hover:text-[#111827]"
                >
                  {sample}
                </button>
              ))}
            </div>
          </section>

          {/* STEP 2 — AI Auto-Detected Category & Visual Direction (No Mandatory Cards) */}
          <section className="ss-card rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#4A6CF7]/25 bg-[#EEF2FF] px-3 py-1 text-[11px] font-bold text-[#3730A3]">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    {selectedCategoryId === "auto"
                      ? detectedCategoryLabel
                        ? `Auto-Detected: ${detectedCategoryLabel}`
                        : "2. AI Auto-Detect Category (Default)"
                      : `Manual Preset: ${activeCategory.name}`}
                  </span>
                  {detectedCategoryLabel ? (
                    <input
                      type="text"
                      aria-label="Edit detected category label"
                      value={detectedCategoryLabel}
                      onChange={(e) => setDetectedCategoryLabel(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-[#F8FBFF] px-2.5 py-1 text-xs font-semibold text-[#111827] focus:border-[#2563EB] focus:outline-none"
                    />
                  ) : null}
                </div>
                <p className="text-xs text-[#475569]">
                  {selectedCategoryId === "auto"
                    ? "Enter your topic above — ShortSuite automatically infers category, mood, lighting, and shot direction."
                    : activeCategory.shortDescription}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedCategoryId !== "auto" ? (
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId("auto")}
                    className="min-h-[32px] rounded-full border border-emerald-200 bg-emerald-50 px-3 text-[11px] font-semibold text-emerald-700"
                  >
                    Use Auto-Detect
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setShowAdvancedCategory((prev) => !prev)}
                  className="min-h-[32px] rounded-full border border-slate-200 bg-[#F8FBFF] px-3 text-[11px] font-semibold text-[#475569] hover:text-[#111827]"
                >
                  {showAdvancedCategory ? "Hide Category Override" : "Advanced Category Override"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedLanguage(savedPrefs.defaultLanguage);
                    setSelectedVoiceId(savedPrefs.defaultVoiceId);
                    setSelectedCaptionId(savedPrefs.defaultCaptionStyleId);
                    setSelectedMood(savedPrefs.defaultMusicMood);
                  }}
                  className="min-h-[32px] rounded-full border border-[#2563EB]/25 bg-[#DCEEFF]/70 px-3 text-[11px] font-semibold text-[#1E40AF] hover:bg-[#DCEEFF]"
                >
                  Load Defaults
                </button>
              </div>
            </div>

            {/* Structured AI Visual Brief summary once inferred */}
            {visualBrief ? (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-[#F8FBFF] p-2.5 text-[11px] text-[#334155]">
                <span className="font-bold text-[#111827]">Visual Brief:</span>
                <span className="rounded-md bg-white px-2 py-0.5 border border-slate-200">
                  Subject: {visualBrief.primary_subject}
                </span>
                <span className="rounded-md bg-white px-2 py-0.5 border border-slate-200">
                  Mood: {visualBrief.visual_mood}
                </span>
                <span className="rounded-md bg-white px-2 py-0.5 border border-slate-200">
                  Lighting: {visualBrief.lighting_direction}
                </span>
                <span className="rounded-md bg-white px-2 py-0.5 border border-slate-200">
                  Pacing: {visualBrief.visual_pacing}
                </span>
              </div>
            ) : null}

            {/* Optional Advanced Manual Category Override */}
            {showAdvancedCategory ? (
              <div className="grid grid-cols-1 gap-2.5 pt-2 sm:grid-cols-2 lg:grid-cols-3">
                {MVP_CATEGORIES.map((category) => {
                  const active = category.id === selectedCategoryId;
                  return (
                    <button
                      key={category.id}
                      type="button"
                      onClick={() => handleCategorySelect(category.id)}
                      aria-pressed={active}
                      className={`rounded-xl border p-2.5 text-left transition ${
                        active
                          ? "border-[#2563EB] bg-[#DCEEFF]/40"
                          : "border-slate-200 bg-[#F8FBFF] hover:border-[#2563EB]/40"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111827]">
                          <CategoryIcon categoryId={category.id} className="h-3.5 w-3.5 text-[#2563EB]" />
                          {category.name}
                        </span>
                        {active ? <Check className="h-3.5 w-3.5 text-[#2563EB]" /> : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </section>

          {/* STEP 3 & 4 — Script Duration, Language, Saved Prefs & Generate */}
          <section className="ss-card rounded-2xl p-5 sm:p-6 space-y-5">
            <h2 className="flex items-center gap-2 text-base font-bold text-[#111827]">
              <Sliders className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
              3. Configure Script &amp; Upcoming Editing Preferences
            </h2>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <span className="block text-xs font-semibold text-[#475569]">
                  Script Duration Target (75–150 words)
                </span>
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {SCRIPT_DURATIONS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setScriptDuration(sec)}
                      aria-pressed={scriptDuration === sec}
                      className={`min-h-[40px] rounded-xl text-xs font-bold transition-all ${
                        scriptDuration === sec
                          ? "bg-[#2563EB] text-white shadow-xs"
                          : "border border-slate-200 bg-[#F8FBFF] text-[#475569] hover:text-[#111827]"
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="studio-language"
                  className="block text-xs font-semibold text-[#475569]"
                >
                  Script Language
                </label>
                <select
                  id="studio-language"
                  value={selectedLanguage}
                  onChange={(e) => handleLanguageChange(e.target.value)}
                  className="mt-2 min-h-[40px] w-full rounded-xl border border-slate-200 bg-[#F8FBFF] px-3 text-sm text-[#111827] focus:border-[#2563EB] focus:bg-white focus:outline-none"
                >
                  <option value="English">English (Primary)</option>
                  <option value="Spanish">Spanish</option>
                  <option value="Arabic">Arabic</option>
                  <option value="French">French</option>
                  <option value="German">German</option>
                  <option value="Hindi">Hindi</option>
                  <option value="Urdu">Urdu</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="studio-voice" className="block text-xs font-semibold text-[#475569]">
                  Voice Preference
                </label>
                <select
                  id="studio-voice"
                  value={selectedVoiceId}
                  onChange={(e) => setSelectedVoiceId(e.target.value)}
                  className="mt-1.5 min-h-[40px] w-full rounded-xl border border-slate-200 bg-[#F8FBFF] px-3 text-xs text-[#111827]"
                >
                  {filteredVoices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                  {selectedLanguage === "English" ? (
                    <option value="natural-podcast">natural-podcast</option>
                  ) : null}
                </select>
              </div>

              <div>
                <label
                  htmlFor="studio-caption"
                  className="block text-xs font-semibold text-[#475569]"
                >
                  Caption Preference
                </label>
                <select
                  id="studio-caption"
                  value={selectedCaptionId}
                  onChange={(e) => setSelectedCaptionId(e.target.value as CaptionStyleId)}
                  className="mt-1.5 min-h-[40px] w-full rounded-xl border border-slate-200 bg-[#F8FBFF] px-3 text-xs text-[#111827]"
                >
                  {CAPTION_STYLES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="studio-mood" className="block text-xs font-semibold text-[#475569]">
                  Music Mood Preference
                </label>
                <select
                  id="studio-mood"
                  value={selectedMood}
                  onChange={(e) => setSelectedMood(e.target.value as MusicMood)}
                  className="mt-1.5 min-h-[40px] w-full rounded-xl border border-slate-200 bg-[#F8FBFF] px-3 text-xs text-[#111827]"
                >
                  {MUSIC_MOODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* STEP 4 — Generate AI Script CTA */}
            <div className="pt-1">
              <button
                type="button"
                disabled={jobState.status === "processing"}
                onClick={handleGenerateScript}
                className="ss-gradient-bg ss-pill-glow inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold text-white transition-all hover:opacity-95 disabled:opacity-65 sm:text-base"
              >
                {jobState.status === "processing" ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : (
                  <Wand2 className="h-5 w-5" aria-hidden="true" />
                )}
                <span>
                  {jobState.status === "processing"
                    ? "Generating AI Script & Scene Plan..."
                    : completeScript
                      ? "4. Regenerate AI Script (Gemini → Groq Fallback)"
                      : "4. Generate AI Script & Scenes"}
                </span>
              </button>
            </div>
          </section>

          {/* STEP 5 — Review, Edit & Approve Script */}
          {completeScript || activeVideoId ? (
            <section className="ss-card rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-3">
                <div>
                  <h2 className="text-base font-bold text-[#111827]">
                    5. Review &amp; Edit Generated Script
                  </h2>
                  <p className="text-xs text-[#475569]">
                    Live word count:{" "}
                    <strong className="text-[#111827]">{liveWordCount} words</strong> (target
                    75–150 words)
                  </p>
                </div>
                {approvedAt ? (
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-[#059669]">
                    Script Approved
                  </span>
                ) : null}
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="script-video-title"
                    className="block text-xs font-semibold text-[#475569]"
                  >
                    Video Title
                  </label>
                  <input
                    id="script-video-title"
                    type="text"
                    value={videoTitle}
                    onChange={(e) => setVideoTitle(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-[#F8FBFF] px-3.5 text-sm font-semibold text-[#111827] focus:border-[#2563EB] focus:bg-white focus:outline-none"
                  />
                </div>

                {suggestedTitles.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-[#64748B]">Alt titles:</span>
                    {suggestedTitles.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setVideoTitle(t)}
                        className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#475569] hover:border-[#2563EB] hover:text-[#2563EB]"
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                ) : null}

                <div>
                  <label
                    htmlFor="script-hook-input"
                    className="block text-xs font-semibold text-[#475569]"
                  >
                    0–3 Second Hook
                  </label>
                  <input
                    id="script-hook-input"
                    type="text"
                    value={hookText}
                    onChange={(e) => setHookText(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-[#F8FBFF] px-3.5 text-sm text-[#111827] focus:border-[#2563EB] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="script-body-input"
                    className="block text-xs font-semibold text-[#475569]"
                  >
                    Complete Spoken Script
                  </label>
                  <textarea
                    id="script-body-input"
                    rows={5}
                    value={completeScript}
                    onChange={(e) => {
                      setCompleteScript(e.target.value);
                      setApprovedAt(null);
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-[#F8FBFF] p-3.5 text-sm leading-relaxed text-[#111827] focus:border-[#2563EB] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="script-cta-input"
                    className="block text-xs font-semibold text-[#475569]"
                  >
                    Ending CTA
                  </label>
                  <input
                    id="script-cta-input"
                    type="text"
                    value={endingCta}
                    onChange={(e) => setEndingCta(e.target.value)}
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-[#F8FBFF] px-3.5 text-xs text-[#111827] focus:border-[#2563EB] focus:bg-white focus:outline-none"
                  />
                </div>

                {suggestedHashtags.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-[#F8FBFF] px-3 py-2 text-xs text-[#2563EB]">
                    <Hash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="font-mono">{suggestedHashtags.join(" ")}</span>
                  </div>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={saveBusy}
                  onClick={handleSaveAndApprove}
                  className="ss-gradient-bg inline-flex min-h-[42px] items-center gap-1.5 rounded-full px-5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
                >
                  {saveBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {saveBusy ? "Saving..." : "Approve & Save Script"}
                </button>
                <button
                  type="button"
                  disabled={sceneBusy}
                  onClick={handleRegenerateScenes}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 text-xs font-semibold text-[#111827] hover:border-[#2563EB] disabled:opacity-60"
                >
                  {sceneBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                  )}
                  Refresh Scenes from Script
                </button>
              </div>
            </section>
          ) : null}

          {/* STEP 6, 7 & 8 — Scene Breakdown + Stock Media Matching & Selection */}
          {scenes.length > 0 ? (
            <section className="ss-card rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-bold text-[#111827]">
                    <Layers className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                    6–8. Scene Breakdown &amp; Clip Selection ({matchedSceneCount}/
                    {scenes.length} clips)
                  </h2>
                  <p className="text-xs text-[#475569]">
                    {projectMatchSummary
                      ? `Target: ${projectMatchSummary.targetPlan.minClips}–${projectMatchSummary.targetPlan.maxClips} unique clips • Video clips: ${projectMatchSummary.matchedVideoCount} • Avg: ${projectMatchSummary.averageSceneDurationSeconds}s/clip`
                      : "Multi-pass Pixabay video discovery & quality ranking per scene, or compare & swap any clip."}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={matchBusy}
                  onClick={handleAutoMatchAllScenes}
                  className="ss-gradient-bg ss-pill-glow inline-flex min-h-[42px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-65"
                >
                  {matchBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {matchBusy ? "Matching Stock Media..." : "Auto-Match All Scenes"}
                </button>
              </div>

              <div className="space-y-4">
                {scenes.map((scene) => {
                  const selected = scene.selectedAsset;
                  const quickCandidates = matchSuggestionsByScene[scene.sceneNumber] ?? [];
                  const isPreviewActive = activePreviewSceneNumber === scene.sceneNumber;

                  return (
                    <article
                      key={scene.sceneNumber}
                      className={`rounded-2xl border p-4 transition-colors ${
                        isPreviewActive
                          ? "border-[#2563EB] bg-white shadow-sm"
                          : "border-slate-200 bg-[#F8FBFF]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-[#2563EB] px-2.5 py-0.5 font-mono text-xs font-bold text-white">
                            Scene #{scene.sceneNumber}
                          </span>
                          <span className="font-mono text-xs text-[#475569]">
                            {scene.duration}s
                          </span>
                          {scene.shotType ? (
                            <span className="rounded-full bg-[#EEF2FF] px-2 py-0.5 text-[10px] font-semibold capitalize text-[#3730A3]">
                              {scene.shotType.replace(/_/g, " ")}
                            </span>
                          ) : null}
                          {typeof scene.qualityScore === "number" ? (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-700 border border-emerald-200">
                              Rank {Math.round(scene.qualityScore)}/100
                            </span>
                          ) : null}
                          <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#475569]">
                            {scene.preferredMediaType === "video" ? (
                              <Film className="h-3 w-3 text-[#2563EB]" aria-hidden="true" />
                            ) : (
                              <ImageIcon className="h-3 w-3 text-[#8B5CF6]" aria-hidden="true" />
                            )}
                            {scene.preferredMediaType}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setActivePreviewSceneNumber(scene.sceneNumber)}
                            className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-semibold text-[#111827] hover:border-[#2563EB]"
                          >
                            {isPreviewActive ? "Previewing" : "Preview 9:16"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setMediaModalScene(scene)}
                            className="inline-flex items-center gap-1 rounded-full border border-[#2563EB]/35 bg-[#DCEEFF]/70 px-3 py-1 text-[11px] font-semibold text-[#1E40AF] hover:bg-[#DCEEFF]"
                          >
                            <Search className="h-3 w-3" aria-hidden="true" />
                            {selected ? "Replace Media" : "Search Media"}
                          </button>
                        </div>
                      </div>

                      <p className="mt-2.5 text-sm font-medium text-[#111827]">{scene.narration}</p>
                      <p className="mt-1 text-xs text-[#475569]">
                        <strong className="text-[#111827]">Visual:</strong>{" "}
                        {scene.visualDescription} &bull;{" "}
                        <span className="italic">{scene.transitionSuggestion}</span>
                      </p>

                      {/* Clickable Search Keywords */}
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        {scene.visualSearchTerms.map((kw) => (
                          <button
                            key={kw}
                            type="button"
                            onClick={() =>
                              setMediaModalScene({
                                ...scene,
                                visualSearchTerms: [kw, ...scene.visualSearchTerms],
                              })
                            }
                            className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#2563EB] hover:border-[#2563EB]"
                          >
                            {kw}
                          </button>
                        ))}
                      </div>

                      {/* Selected Media Card */}
                      {selected ? (
                        <div className="mt-3 flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 sm:flex-row sm:items-center">
                          <div className="aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-[#0F172A] sm:w-36">
                            {selected.mediaType === "video" ? (
                              <video
                                src={selected.sourceUrl}
                                muted
                                loop
                                autoPlay
                                playsInline
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={selected.previewUrl || selected.sourceUrl}
                                alt={selected.title}
                                className="h-full w-full object-cover"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1 text-xs">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-full bg-[#059669] px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                                Selected • {selected.provider}
                              </span>
                              <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-[#475569]">
                                {selected.cropStrategy}
                              </span>
                              {selected.mediaType === "image" ? (
                                <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-[#6D28D9]">
                                  Motion: {selected.motionEffectSuggestion}
                                </span>
                              ) : null}
                            </div>
                            <p className="truncate font-semibold text-[#111827]">
                              {selected.title} ({selected.width}×{selected.height}
                              {selected.durationSeconds ? ` • ${selected.durationSeconds}s` : ""})
                            </p>
                            {scene.selectionReason ? (
                              <p className="text-[11px] text-[#065F46]">{scene.selectionReason}</p>
                            ) : null}
                            <a
                              href={selected.pageUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-[#475569] hover:text-[#2563EB] hover:underline"
                            >
                              {selected.attributionText}
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white px-3.5 py-2.5 text-xs text-[#64748B]">
                          No stock asset selected yet — click <strong>Auto-Match All Scenes</strong>{" "}
                          or <strong>Search Media</strong>.
                        </div>
                      )}

                      {/* Alternative Matched Thumbnails if Auto-Match ran */}
                      {quickCandidates.length > 1 ? (
                        <div className="mt-2.5">
                          <span className="text-[11px] font-semibold text-[#64748B]">
                            Compare Candidates (1-click swap):
                          </span>
                          <div className="mt-1.5 flex gap-2 overflow-x-auto pb-1">
                            {quickCandidates.slice(0, 5).map((cand) => (
                              <button
                                key={`${cand.provider}:${cand.providerAssetId}`}
                                type="button"
                                onClick={async () => {
                                  if (!activeVideoId) return;
                                  const res = await fetch("/api/media/select", {
                                    method: "POST",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({
                                      videoId: activeVideoId,
                                      sceneNumber: scene.sceneNumber,
                                      asset: cand,
                                    }),
                                  });
                                  if (res.ok) {
                                    setScenes((prev) =>
                                      prev.map((s) =>
                                        s.sceneNumber === scene.sceneNumber
                                          ? {
                                              ...s,
                                              selectedAsset: cand,
                                              selectionReason:
                                                cand.selectionReason ?? s.selectionReason,
                                              qualityScore:
                                                cand.qualityBreakdown?.totalScore ??
                                                cand.relevanceScore,
                                              sceneApproved: true,
                                            }
                                          : s
                                      )
                                    );
                                  }
                                }}
                                className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#475569] hover:border-[#2563EB] hover:text-[#111827]"
                              >
                                {cand.provider} ({cand.width}×{cand.height}) •{" "}
                                {Math.round(
                                  cand.qualityBreakdown?.totalScore ?? cand.relevanceScore
                                )}
                                /100
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* STEP 10 — Phase 05 AI Voiceover & Word Timing Engine */}
          {completeScript || activeVideoId ? (
            <StudioVoicePanel
              key={activeVideoId ?? "new"}
              videoId={activeVideoId}
              scriptText={completeScript}
              scriptApprovedAt={approvedAt}
              scriptLanguage={selectedLanguage}
              selectedVoiceId={selectedVoiceId}
              onSelectVoice={setSelectedVoiceId}
              initialVoiceGeneration={initialVoiceGeneration}
              initialSignedAudioUrl={initialSignedAudioUrl}
              onVoiceStateChange={({ voiceGeneration, signedAudioUrl }) => {
                setVoiceGenerationState(voiceGeneration);
                setSignedVoiceUrlState(signedAudioUrl);
              }}
            />
          ) : null}

          {/* STEP 11–12 — Phase 06 Audio Mixing, Music, SFX & Animated Captions */}
          {completeScript || activeVideoId ? (
            <StudioAudioCaptionsPanel
              key={`phase06-${activeVideoId ?? "new"}`}
              videoId={activeVideoId}
              category={activeCategory.id}
              language={selectedLanguage}
              voiceGeneration={voiceGenerationState}
              signedVoiceUrl={signedVoiceUrlState}
              selectedMood={selectedMood}
              onSelectMood={setSelectedMood}
              selectedCaptionId={selectedCaptionId}
              onSelectCaptionId={setSelectedCaptionId}
              initialMusicTracks={initialMusicTracks}
              initialAudioMix={initialAudioMix}
              initialSignedMixUrl={initialSignedMixUrl}
              initialSfxCues={initialSfxCues}
              initialCaptionTrack={initialCaptionTrack}
              initialPackageVersion={initialPackageVersion}
              scenes={scenes.map((s) => ({
                sceneNumber: s.sceneNumber,
                durationSeconds: s.duration,
              }))}
              previewSceneMedia={
                activePreviewScene?.selectedAsset
                  ? {
                      sceneNumber: activePreviewScene.sceneNumber,
                      mediaType: activePreviewScene.selectedAsset.mediaType,
                      sourceUrl: activePreviewScene.selectedAsset.sourceUrl,
                      previewUrl: activePreviewScene.selectedAsset.previewUrl,
                      title: activePreviewScene.selectedAsset.title,
                    }
                  : null
              }
              onLiveStateChange={setPhase06Live}
            />
          ) : null}

          {/* STEP 13 — Phase 07 Final 1080×1920 MP4 Render & R2 Export */}
          {completeScript || activeVideoId ? (
            <StudioExportPanel
              key={`phase07-${activeVideoId ?? "new"}`}
              videoId={activeVideoId}
              title={videoTitle || topic}
              clipCount={scenes.filter((s) => Boolean(s.selectedAsset)).length}
              selectedCaptionId={selectedCaptionId}
              selectedMood={selectedMood}
              voiceGeneration={voiceGenerationState}
              packageVersion={phase06Live.packageVersion}
              initialLatestRender={initialLatestRender}
            />
          ) : null}
        </div>

        {/* Right Side: Live 9:16 Preview + Real Job Status + Save Project (Step 9) */}
        <aside className="space-y-5 lg:sticky lg:top-24 lg:col-span-5">
          {/* 9:16 Video Preview Area */}
          <div className="ss-card ss-panel-shadow rounded-2xl p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
                Live 9:16 Scene Preview
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCaptionDemoPlaying((prev) => !prev)}
                  aria-pressed={captionDemoPlaying}
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-[#2563EB]/25 bg-[#DCEEFF]/60 px-2.5 text-[11px] font-semibold text-[#1E40AF]"
                >
                  {captionDemoPlaying ? (
                    <>
                      <Pause className="h-3 w-3" aria-hidden="true" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3" aria-hidden="true" />
                      Animate
                    </>
                  )}
                </button>
                <span className="rounded-full border border-slate-200 bg-[#F8FBFF] px-2.5 py-1 text-[11px] font-medium text-[#475569]">
                  {phase06Live.packageVersion
                    ? `Render Ready v${phase06Live.packageVersion}`
                    : phase06Live.segments.length > 0
                    ? "Captions Synced"
                    : "Live Studio Preview"}
                </span>
              </div>
            </div>

            <div className="mx-auto relative aspect-[9/16] w-full max-w-[250px] overflow-hidden rounded-[1.85rem] border-[3px] border-white bg-[#0F172A] shadow-[0_18px_40px_-14px_rgba(37,99,235,0.28)]">
              {/* Background Selected Media if present */}
              {activePreviewScene?.selectedAsset ? (
                activePreviewScene.selectedAsset.mediaType === "video" ? (
                  <video
                    key={activePreviewScene.selectedAsset.sourceUrl}
                    src={activePreviewScene.selectedAsset.sourceUrl}
                    autoPlay
                    muted
                    loop
                    playsInline
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={
                      activePreviewScene.selectedAsset.sourceUrl ||
                      activePreviewScene.selectedAsset.previewUrl
                    }
                    alt={activePreviewScene.selectedAsset.title}
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                )
              ) : null}

              <div className="relative z-10 flex h-full w-full flex-col justify-between bg-gradient-to-b from-[#090F1D]/75 via-[#090F1D]/25 to-[#090F1D]/85 p-3.5 text-white">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="rounded-full bg-[#2563EB]/80 px-2.5 py-0.5 font-semibold text-white">
                      {activeCategory.name}
                    </span>
                    <span className="font-mono text-slate-200">{scriptDuration}s</span>
                  </div>

                  <div className="rounded-xl border border-white/15 bg-[#0B1120]/75 p-2.5 backdrop-blur-xs">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#38BDF8]">
                      {activePreviewScene
                        ? `Scene #${activePreviewScene.sceneNumber} (${activePreviewScene.duration}s)`
                        : "Topic Preview"}
                    </div>
                    <p className="mt-1 line-clamp-3 text-xs font-medium leading-snug text-white">
                      {activePreviewScene?.narration ??
                        (topic.trim() ||
                          "Generate a script to inspect scene narration and matched media.")}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                    <div className="rounded-lg border border-white/15 bg-[#080B14]/75 px-2 py-1.5">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        <Mic className="h-3 w-3 text-[#38BDF8]" aria-hidden="true" />
                        {selectedVoiceId}
                      </span>
                    </div>
                    <div className="rounded-lg border border-white/15 bg-[#080B14]/75 px-2 py-1.5">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        <Subtitles className="h-3 w-3 text-[#C4B5FD]" aria-hidden="true" />
                        {activeCaption.name}
                      </span>
                    </div>
                  </div>

                  <div className="bg-transparent p-1">
                    {(() => {
                      const segs = phase06Live.segments;
                      const t = phase06Live.currentTimeSeconds;
                      const activeSeg =
                        segs.find((s) => t >= s.startSeconds && t <= s.endSeconds) ??
                        segs[0] ??
                        null;
                      const activeWordIdx = activeSeg
                        ? activeSeg.words.findIndex(
                            (w) => t >= w.startSeconds && t <= w.endSeconds + 0.08
                          )
                        : -1;
                      return (
                        <CaptionPreviewRenderer
                          styleId={selectedCaptionId}
                          words={previewCaptionWords}
                          segment={activeSeg}
                          activeWordIndex={activeWordIdx}
                          animationPreset={phase06Live.captionSettings?.animationPreset}
                          animationSpeed={phase06Live.captionSettings?.animationSpeed}
                          animationIntensity={phase06Live.captionSettings?.animationIntensity}
                          fontSizePx={phase06Live.captionSettings?.fontSizePx}
                          uppercase={phase06Live.captionSettings?.uppercase}
                          direction={activeSeg?.direction}
                          outlineStrength={phase06Live.captionSettings?.outlineStrength}
                          glowStrength={phase06Live.captionSettings?.glowStrength}
                          shadowStrength={phase06Live.captionSettings?.shadowStrength}
                          compact={!activeSeg}
                          animate={captionDemoPlaying || phase06Live.isPlaying}
                        />
                      );
                    })()}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Real Generation Job Status */}
          <div className="ss-card space-y-3 rounded-2xl p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[#111827]">
                <Cpu className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                Generation Job Status
              </h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                  jobState.status === "completed"
                    ? "bg-emerald-50 text-[#059669]"
                    : jobState.status === "processing"
                      ? "bg-[#DCEEFF] text-[#2563EB]"
                      : jobState.status === "failed"
                        ? "bg-red-50 text-[#DC2626]"
                        : "bg-slate-100 text-[#475569]"
                }`}
              >
                {jobState.status}
              </span>
            </div>

            <p className="text-xs text-[#475569]">
              {jobState.message ??
                "Ready. Click Generate AI Script to start a real Supabase-tracked generation job."}
            </p>

            <dl className="space-y-1.5 border-t border-slate-200/80 pt-3 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-[#64748B]">Provider / Model</dt>
                <dd className="font-mono font-semibold text-[#111827]">
                  {jobState.provider
                    ? `${jobState.provider} (${jobState.model})${jobState.fallbackUsed ? " • Fallback" : ""}`
                    : "Gemini → Groq"}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#64748B]">Matched Scenes</dt>
                <dd className="font-semibold text-[#111827]">
                  {matchedSceneCount} / {scenes.length}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#64748B]">Credits Remaining</dt>
                <dd className="font-semibold text-[#111827]">
                  {availableCredits ?? "Verified Free Plan"}
                </dd>
              </div>
            </dl>
          </div>

          {/* STEP 9 — Final Save & Next Links (Zero Fake Download) */}
          <div className="ss-card space-y-3 rounded-2xl p-5">
            <button
              type="button"
              disabled={!activeVideoId || saveBusy}
              onClick={handleSaveAndApprove}
              className="ss-gradient-bg ss-pill-glow inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {saveBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{approvedAt ? "9. Approved & Saved in Supabase" : "9. Save & Approve Short Project"}</span>
            </button>

            <div className="flex flex-wrap gap-2">
              <Link
                href="/my-videos"
                className="inline-flex min-h-[38px] flex-1 items-center justify-center rounded-full border border-slate-200 bg-[#F8FBFF] px-3 text-xs font-semibold text-[#111827] hover:border-[#2563EB]"
              >
                Open My Videos
              </Link>
              <Link
                href="/settings"
                className="inline-flex min-h-[38px] flex-1 items-center justify-center rounded-full border border-slate-200 bg-[#F8FBFF] px-3 text-xs font-semibold text-[#111827] hover:border-[#2563EB]"
              >
                BYOK Keys
              </Link>
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile Bottom Quick Action (auto-hides once Step 9 project is approved so Step 10 voice player stays unobstructed) */}
      {!approvedAt ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/98 px-4 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] shadow-[0_-10px_28px_-12px_rgba(17,24,39,0.14)] lg:hidden">
          <button
            type="button"
            disabled={jobState.status === "processing"}
            onClick={activeVideoId && completeScript ? handleSaveAndApprove : handleGenerateScript}
            className="ss-gradient-bg ss-pill-glow inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-65"
          >
            {jobState.status === "processing" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Wand2 className="h-4 w-4" aria-hidden="true" />
            )}
            {jobState.status === "processing"
              ? "Generating Script..."
              : activeVideoId && completeScript
                ? "Save & Approve Short Project"
                : "Generate AI Script & Scenes"}
          </button>
        </div>
      ) : null}

      {/* Interactive Stock Media Picker Modal */}
      {activeVideoId && mediaModalScene ? (
        <StudioMediaBrowserModal
          key={`${mediaModalScene.sceneNumber}-${mediaModalScene.visualSearchTerms[0] ?? ""}`}
          open={Boolean(mediaModalScene)}
          sceneNumber={mediaModalScene.sceneNumber}
          initialQuery={
            mediaModalScene.visualSearchTerms[0] ??
            mediaModalScene.alternativeSearchTerms[0] ??
            activeCategory.name
          }
          preferredMediaType={mediaModalScene.preferredMediaType}
          videoId={activeVideoId}
          assignedKeysOtherScenes={assignedKeysExcludingScene(mediaModalScene.sceneNumber)}
          onClose={() => setMediaModalScene(null)}
          onSelected={(sceneNum, asset) => {
            setScenes((prev) =>
              prev.map((sc) =>
                sc.sceneNumber === sceneNum ? { ...sc, selectedAsset: asset } : sc
              )
            );
            setActivePreviewSceneNumber(sceneNum);
            setStudioNotice(`Saved ${asset.provider} ${asset.mediaType} for Scene #${sceneNum}.`);
          }}
        />
      ) : null}
    </div>
  );
}
