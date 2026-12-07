"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Edit3,
  Film,
  FolderOpen,
  Layers,
  Loader2,
  Mic,
  Music,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Subtitles,
  Wand2,
  XCircle,
} from "lucide-react";
import { AnimatedCaptionGallery } from "@/components/AnimatedCaptionGallery";
import { resolveCaptionStyleSpec } from "@/config/captions";
import { DEFAULT_WIZARD_OPTIONS } from "@/lib/create-short/schemas";
import type { HookValidationResult, ScriptValidationResult } from "@/lib/ai/hook-validator";
import type { RealTimeEtaEstimate } from "@/lib/render/eta";
import type { GenerationJobRow, VideoRenderRow, VideoRow, VideoSceneRow } from "@/types/database";
import type {
  CaptionDisplayMode,
  CaptionPositionZone,
  CaptionStyleId,
  CreateShortWizardOptions,
  WizardReframeMode,
} from "@/types/shortsuite";

const SAMPLE_TOPICS = [
  "Why discipline beats motivation at 5 AM.",
  "Could a black hole destroy our solar system?",
  "Why the world's fastest luxury cars are so expensive.",
  "3 psychology tricks top speakers use in silence.",
] as const;

const SURPRISE_TOPICS = [
  "Why discipline beats motivation at 5 AM.",
  "Could a black hole destroy our solar system?",
  "Why the world's fastest luxury cars are so expensive.",
  "How deep ocean creatures survive crushing darkness.",
  "The hidden routine behind Formula 1 pit stops.",
  "Why ancient Roman concrete outlasts modern concrete.",
] as const;

const DURATION_CHOICES = [
  { seconds: 30 as const, label: "30s", tagline: "Fast Hook", meta: "~75 words • 7–9 clips" },
  { seconds: 40 as const, label: "40s", tagline: "Optimal Viral Pace", meta: "~105 words • 8–10 clips", recommended: true },
  { seconds: 50 as const, label: "50s", tagline: "Story Depth", meta: "~130 words • 10–12 clips" },
  { seconds: 60 as const, label: "60s", tagline: "Mini Documentary", meta: "~155 words • 12–15 clips" },
] as const;

const REFRAME_OPTIONS: { value: WizardReframeMode; label: string; desc: string }[] = [
  { value: "auto", label: "Auto (AI Smart Selection)", desc: "Recommended — adapts framing per shot" },
  { value: "smart_tracking", label: "Smart Subject Tracking", desc: "Keeps active motion centered in 9:16" },
  { value: "center_crop", label: "Center Crop", desc: "Balanced center-weighted vertical crop" },
  { value: "preserve_framing", label: "Preserve Original Framing", desc: "Minimal cropping on wide cinematic shots" },
];

const SPOKEN_LANGUAGES: CreateShortWizardOptions["spokenLanguage"][] = [
  "Auto-detect",
  "English",
  "Spanish",
  "Arabic",
  "French",
  "German",
  "Hindi",
  "Urdu",
];

const WIZARD_STEPS_NAV = [
  { num: 1, label: "Topic" },
  { num: 2, label: "Duration" },
  { num: 3, label: "Captions" },
  { num: 4, label: "Script" },
  { num: 6, label: "Prepare" },
  { num: 7, label: "Ready" },
] as const;

interface StatusResultPayload {
  renderId: string;
  previewUrl: string;
  downloadUrl: string;
  thumbnailUrl: string | null;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number | null;
  fileSizeBytes: number | null;
  expiresAt: string | null;
  storageBackend: "r2" | "supabase_storage" | "local_qa_staging";
  title: string;
  description: string | null;
  hashtags: string[];
  suggestedTitles: string[];
  captionStyleId: string;
  highlightColor: string | null;
}

export interface AudioMixDetailsSummary {
  musicIncluded: boolean;
  sfxCountApplied: number;
  duckingApplied: boolean;
  meanVolumeDb: number | null;
  maxVolumeDb: number | null;
}

export interface InitialWizardHydration {
  video: VideoRow | null;
  scenes: VideoSceneRow[];
  pipelineJob: GenerationJobRow | null;
  renderJob: VideoRenderRow | null;
  eta: RealTimeEtaEstimate | null;
  overallStage: string;
  overallProgress: number;
  blockers: {
    missingServiceRoleKey: boolean;
    missingR2OrStaging: boolean;
    missingR2Variables?: string[];
    missingCloudRunWorker: boolean;
  };
  audioMixDetails?: AudioMixDetailsSummary | null;
  result: StatusResultPayload | null;
  recentDrafts: { id: string; title: string; workflow_step: number; production_stage: string; updated_at: string }[];
}

function parseWizardOptionsSafe(raw: unknown): CreateShortWizardOptions {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_WIZARD_OPTIONS };
  }
  return {
    ...DEFAULT_WIZARD_OPTIONS,
    ...(raw as Partial<CreateShortWizardOptions>),
  };
}

function formatCountdownMmSs(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return "Estimating remaining time…";
  }
  if (seconds <= 0) {
    return "Finalizing…";
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatElapsedMmSs(startedAtIso: string | null | undefined, tickSeconds: number): string {
  if (!startedAtIso) return "00:00";
  const startMs = new Date(startedAtIso).getTime();
  if (!Number.isFinite(startMs)) return "00:00";
  const elapsedSec = Math.max(0, Math.floor((Date.now() - startMs) / 1000) + tickSeconds * 0);
  const mins = Math.floor(elapsedSec / 60);
  const secs = Math.floor(elapsedSec % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function classifySafeProductionError(
  rawMessage: string | null,
  blockers: InitialWizardHydration["blockers"]
): { heading: string; message: string } {
  const lower = (rawMessage || "").toLowerCase();
  if (
    lower.includes("kokoro") ||
    lower.includes("edge_tts") ||
    lower.includes("edge tts") ||
    lower.includes("voice generation") ||
    lower.includes("voice pipeline") ||
    lower.includes("tts") ||
    lower.includes("alignment")
  ) {
    return {
      heading: "Voice generation problem",
      message:
        "Voice generation is temporarily unavailable. Your prepared script and footage are safely saved.",
    };
  }
  if (
    lower.includes("r2") ||
    lower.includes("storage") ||
    lower.includes("bucket") ||
    blockers.missingR2OrStaging
  ) {
    return {
      heading: "Storage configuration problem",
      message: "Video export is currently unavailable because storage is not configured.",
    };
  }
  if (
    lower.includes("worker") ||
    lower.includes("cloud run") ||
    blockers.missingCloudRunWorker
  ) {
    return {
      heading: "Cloud rendering worker unavailable",
      message:
        "The cloud video rendering worker is offline or not configured. Your prepared assets are safely saved.",
    };
  }
  return {
    heading: "Rendering failure",
    message:
      "Video rendering encountered an error. You can retry without losing your prepared assets.",
  };
}

export function CreateShortWizard({
  initial,
  initialQuota = null,
  isAdmin = false,
}: {
  initial: InitialWizardHydration;
  initialQuota?: { dailyLimit: number; dailyUsed: number; remainingToday: number } | null;
  isAdmin?: boolean;
}) {
  const initialVideo = initial.video;
  const initialStep = initial.result
    ? 7
    : initialVideo?.workflow_step && initialVideo.workflow_step >= 1
      ? Math.min(7, initialVideo.workflow_step)
      : 1;

  const [step, setStep] = useState<number>(initialStep);
  const [videoId, setVideoId] = useState<string | null>(initialVideo?.id ?? null);
  const [topic, setTopic] = useState<string>(initialVideo?.topic ?? "");
  const [customPrompt, setCustomPrompt] = useState<string>(
    parseWizardOptionsSafe(initialVideo?.wizard_options).customPrompt ?? ""
  );
  const [showCustomPrompt, setShowCustomPrompt] = useState<boolean>(
    Boolean(parseWizardOptionsSafe(initialVideo?.wizard_options).customPrompt)
  );
  const [durationSeconds, setDurationSeconds] = useState<30 | 40 | 50 | 60>(
    ([30, 40, 50, 60].includes(Number(initialVideo?.duration))
      ? Number(initialVideo?.duration)
      : 40) as 30 | 40 | 50 | 60
  );
  const [captionStyleId, setCaptionStyleId] = useState<CaptionStyleId>(
    resolveCaptionStyleSpec(initialVideo?.caption_preference ?? "kinetic-pro").id
  );
  const [highlightColor, setHighlightColor] = useState<string | null>(
    initialVideo?.highlight_color ?? null
  );
  const [wizardOptions, setWizardOptions] = useState<CreateShortWizardOptions>(
    parseWizardOptionsSafe(initialVideo?.wizard_options)
  );
  const [moreOptionsOpen, setMoreOptionsOpen] = useState<boolean>(false);

  // Step 4 state
  const [videoRecord, setVideoRecord] = useState<VideoRow | null>(initialVideo);
  const [scenes, setScenes] = useState<VideoSceneRow[]>(initial.scenes);
  const [detectedCategory, setDetectedCategory] = useState<string>(
    initialVideo?.detected_category ?? initialVideo?.category ?? ""
  );
  const [editingCategory, setEditingCategory] = useState<boolean>(false);
  const [hookValidation, setHookValidation] = useState<HookValidationResult | null>(
    (initialVideo?.hook_validation as HookValidationResult | null) ?? null
  );
  const [scriptValidation, setScriptValidation] = useState<ScriptValidationResult | null>(
    (initialVideo?.script_validation as ScriptValidationResult | null) ?? null
  );
  const [editDrawerOpen, setEditDrawerOpen] = useState<boolean>(false);
  const [draftTitle, setDraftTitle] = useState<string>(initialVideo?.title ?? "");
  const [draftHook, setDraftHook] = useState<string>(initialVideo?.hook ?? "");
  const [draftScriptText, setDraftScriptText] = useState<string>(
    initialVideo?.complete_script ?? ""
  );
  const [draftCta, setDraftCta] = useState<string>(initialVideo?.ending_cta ?? "");

  // Production / Step 5-7 state
  const [pipelineJob, setPipelineJob] = useState<GenerationJobRow | null>(initial.pipelineJob);
  const [renderJob, setRenderJob] = useState<VideoRenderRow | null>(initial.renderJob);
  const [overallStage, setOverallStage] = useState<string>(initial.overallStage);
  const [overallProgress, setOverallProgress] = useState<number>(initial.overallProgress);
  const [matchedScenesCount, setMatchedScenesCount] = useState<number>(
    initial.scenes.filter((s) => Boolean(s.selected_media_asset_id)).length
  );
  const [voiceReady, setVoiceReady] = useState<boolean>(
    Boolean(initialVideo?.selected_voice_generation_id)
  );
  const [audioMixReady, setAudioMixReady] = useState<boolean>(
    Boolean(initialVideo?.selected_audio_mix_id)
  );
  const [audioMixDetails, setAudioMixDetails] = useState<AudioMixDetailsSummary | null>(
    initial.audioMixDetails ?? null
  );
  const [captionsReady, setCaptionsReady] = useState<boolean>(
    Boolean(initialVideo?.selected_caption_track_id && initialVideo?.selected_phase06_package_id)
  );
  const [eta, setEta] = useState<RealTimeEtaEstimate | null>(initial.eta);
  const [dailyQuota, setDailyQuota] = useState(initialQuota);
  const [countdownSeconds, setCountdownSeconds] = useState<number | null>(
    initial.eta?.estimatedSecondsRemaining ?? null
  );
  const [elapsedTick, setElapsedTick] = useState(0);
  const [blockers, setBlockers] = useState(initial.blockers);
  const [result, setResult] = useState<StatusResultPayload | null>(initial.result);

  const [busyAction, setBusyAction] = useState<
    null | "starting" | "saving" | "generating_script" | "approving" | "starting_production" | "cancelling"
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const surpriseIdxRef = useRef(0);
  const countdownMinTargetRef = useRef<number | null>(null);
  const countdownRunKeyRef = useRef<string | null>(null);

  const syncUrlVideoId = useCallback((id: string) => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("videoId", id);
    window.history.replaceState({}, "", url.toString());
  }, []);

  // Strictly monotonic live countdown ticker synced to backend estimatedCompletionAt (never jumps backwards)
  useEffect(() => {
    if (step !== 6 || !eta?.estimatedCompletionAt) return;
    if (overallStage === "completed" || overallStage === "failed" || overallStage === "cancelled") {
      return;
    }

    const runKey = pipelineJob?.id ?? renderJob?.id ?? videoId ?? "active";
    if (countdownRunKeyRef.current !== runKey) {
      countdownRunKeyRef.current = runKey;
      countdownMinTargetRef.current = null;
    }

    const incomingMs = new Date(eta.estimatedCompletionAt).getTime();
    if (Number.isFinite(incomingMs)) {
      countdownMinTargetRef.current =
        countdownMinTargetRef.current === null
          ? incomingMs
          : Math.min(countdownMinTargetRef.current, incomingMs);
    }

    const recalc = () => {
      setElapsedTick((t) => t + 1);
      const targetMs = countdownMinTargetRef.current ?? incomingMs;
      if (!Number.isFinite(targetMs)) return;
      const diff = Math.max(0, Math.round((targetMs - Date.now()) / 1000));
      setCountdownSeconds((prev) => {
        if (prev === null) return diff;
        if (prev <= 0) return 0;
        return Math.min(prev, diff);
      });
    };

    recalc();
    const timer = setInterval(recalc, 1000);
    return () => clearInterval(timer);
  }, [step, eta?.estimatedCompletionAt, overallStage, pipelineJob?.id, renderJob?.id, videoId]);

  // Real database polling while Step 6 preparation/rendering runs
  const fetchProductionStatus = useCallback(async () => {
    if (!videoId) return;
    try {
      const res = await fetch(`/api/create-short/${encodeURIComponent(videoId)}/status`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json();
      setVideoRecord(data.video);
      if (Array.isArray(data.scenes)) setScenes(data.scenes);
      setMatchedScenesCount(Number(data.matchedScenesCount ?? 0));
      setVoiceReady(Boolean(data.voiceReady));
      setAudioMixReady(Boolean(data.audioMixReady));
      if (data.audioMixDetails !== undefined) {
        setAudioMixDetails(data.audioMixDetails ?? null);
      }
      setCaptionsReady(Boolean(data.captionsReady));
      setPipelineJob(data.pipelineJob ?? null);
      setRenderJob(data.renderJob ?? null);
      setOverallStage(data.overallStage ?? "preparing");
      setOverallProgress(Number(data.overallProgress ?? 0));
      if (data.eta) setEta(data.eta);
      if (data.quota) setDailyQuota(data.quota);
      if (data.blockers) setBlockers(data.blockers);
      if (data.result) {
        setResult(data.result);
        setStep(7);
      }
    } catch {
      // Transient polling network hiccup handled cleanly by next interval
    }
  }, [videoId]);

  useEffect(() => {
    if (step !== 6 || !videoId) return;
    if (overallStage === "completed" || overallStage === "failed" || overallStage === "cancelled") {
      return;
    }
    const interval = setInterval(() => {
      void fetchProductionStatus();
    }, 2500);
    return () => clearInterval(interval);
  }, [step, videoId, overallStage, fetchProductionStatus]);

  const patchSettings = useCallback(
    async (
      id: string,
      payload: Record<string, unknown>
    ): Promise<VideoRow | null> => {
      const res = await fetch(`/api/create-short/${encodeURIComponent(id)}/settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { video?: VideoRow; error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Failed saving Short settings.");
      }
      if (data.video) setVideoRecord(data.video);
      return data.video ?? null;
    },
    []
  );

  // Step 1 -> Step 2
  const handleStep1Continue = async () => {
    const cleanTopic = topic.trim();
    if (cleanTopic.length < 6) {
      setErrorMsg("Enter a topic at least 6 characters long so ShortSuite can build your script.");
      return;
    }
    setErrorMsg(null);
    setBusyAction("starting");
    try {
      const mergedOptions: CreateShortWizardOptions = {
        ...wizardOptions,
        customPrompt: customPrompt.trim() || undefined,
      };
      setWizardOptions(mergedOptions);

      if (!videoId) {
        const res = await fetch("/api/create-short/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            topic: cleanTopic,
            customPrompt: customPrompt.trim() || undefined,
            durationSeconds,
            captionStyleId,
            highlightColor,
            wizardOptions: mergedOptions,
          }),
        });
        const data = (await res.json()) as { video?: VideoRow; error?: string };
        if (!res.ok || !data.video) {
          throw new Error(data.error ?? "Unable to start Short draft.");
        }
        setVideoId(data.video.id);
        setVideoRecord(data.video);
        syncUrlVideoId(data.video.id);
      } else {
        await patchSettings(videoId, {
          topic: cleanTopic,
          workflowStep: 2,
          wizardOptions: mergedOptions,
        });
      }
      setStep(2);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed saving topic.");
    } finally {
      setBusyAction(null);
    }
  };

  // Step 2 -> Step 3
  const handleStep2Continue = async (chosenDuration = durationSeconds) => {
    if (!videoId) return;
    setErrorMsg(null);
    setBusyAction("saving");
    try {
      await patchSettings(videoId, {
        durationSeconds: chosenDuration,
        workflowStep: 3,
      });
      setStep(3);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed saving duration.");
    } finally {
      setBusyAction(null);
    }
  };

  // Step 3 -> Step 4 (Save Captions/Options + Generate AI Script & Validate Hook)
  const handleStep3GenerateScript = async () => {
    if (!videoId) return;
    setErrorMsg(null);
    setBusyAction("generating_script");
    try {
      await patchSettings(videoId, {
        captionStyleId,
        highlightColor,
        durationSeconds,
        workflowStep: 4,
        wizardOptions,
      });

      const res = await fetch(
        `/api/create-short/${encodeURIComponent(videoId)}/generate-script`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            topic: topic.trim(),
            customPrompt: customPrompt.trim() || undefined,
            durationSeconds,
            spokenLanguage: wizardOptions.spokenLanguage,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "AI script generation failed.");
      }

      setVideoRecord(data.video);
      setScenes(data.scenes ?? []);
      setDetectedCategory(
        data.video?.detected_category || data.visualBrief?.detected_category_label || "Auto"
      );
      setHookValidation(data.hookValidation ?? null);
      setScriptValidation(data.scriptValidation ?? null);
      setDraftTitle(data.video?.title ?? "");
      setDraftHook(data.video?.hook ?? "");
      setDraftScriptText(data.video?.complete_script ?? "");
      setDraftCta(data.video?.ending_cta ?? "");
      setStep(4);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Script generation failed.");
    } finally {
      setBusyAction(null);
    }
  };

  // Save Optional Script Edits (Step 4 Drawer)
  const handleSaveScriptEdits = async () => {
    if (!videoId) return;
    setErrorMsg(null);
    setBusyAction("approving");
    try {
      const res = await fetch(`/api/create-short/${encodeURIComponent(videoId)}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: draftTitle.trim() || undefined,
          hook: draftHook.trim() || undefined,
          completeScript: draftScriptText.trim() || undefined,
          endingCta: draftCta.trim() || undefined,
          detectedCategory: detectedCategory.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed saving script edits.");
      }
      setVideoRecord(data.video);
      if (data.hookValidation) setHookValidation(data.hookValidation);
      if (data.scriptValidation) setScriptValidation(data.scriptValidation);
      setEditDrawerOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to save script edits.");
    } finally {
      setBusyAction(null);
    }
  };

  // Step 4 -> Step 5/6 Automated Background Production
  const handleStartProduction = async () => {
    if (!videoId) return;
    setErrorMsg(null);
    setBusyAction("starting_production");
    try {
      // Ensure latest category/autoApprove choice and edits are committed cleanly
      const approveRes = await fetch(`/api/create-short/${encodeURIComponent(videoId)}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editDrawerOpen
            ? {
                title: draftTitle.trim() || undefined,
                hook: draftHook.trim() || undefined,
                completeScript: draftScriptText.trim() || undefined,
                endingCta: draftCta.trim() || undefined,
              }
            : {}),
          detectedCategory: detectedCategory.trim() || undefined,
        }),
      });
      const approveData = await approveRes.json();
      if (!approveRes.ok) {
        throw new Error(approveData.error ?? "Unable to approve script.");
      }

      const prodRes = await fetch(
        `/api/create-short/${encodeURIComponent(videoId)}/start-production`,
        { method: "POST" }
      );
      const prodData = await prodRes.json();
      if (!prodRes.ok) {
        throw new Error(prodData.error ?? "Unable to start automated video production.");
      }

      setPipelineJob(prodData.job ?? null);
      countdownMinTargetRef.current = null;
      if (prodData.eta) {
        setEta(prodData.eta);
        setCountdownSeconds(prodData.eta.estimatedSecondsRemaining ?? null);
      }
      setOverallStage("preparing");
      setOverallProgress(8);
      setStep(6);
      setTimeout(() => void fetchProductionStatus(), 800);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed initiating video production.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRetryProduction = async () => {
    if (!videoId) return;
    setErrorMsg(null);
    setBusyAction("starting_production");
    try {
      const res = await fetch(`/api/create-short/${encodeURIComponent(videoId)}/retry`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Retry failed to start.");
      }
      setPipelineJob(data.job ?? null);
      countdownMinTargetRef.current = null;
      if (data.eta) {
        setEta(data.eta);
        setCountdownSeconds(data.eta.estimatedSecondsRemaining ?? null);
      }
      setOverallStage("preparing");
      setOverallProgress(12);
      setTimeout(() => void fetchProductionStatus(), 800);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed retrying generation.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancelProduction = async () => {
    if (!videoId) return;
    setBusyAction("cancelling");
    try {
      const res = await fetch(`/api/create-short/${encodeURIComponent(videoId)}/cancel`, {
        method: "POST",
      });
      if (res.ok) {
        setOverallStage("cancelled");
        await fetchProductionStatus();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleSurpriseTopic = () => {
    surpriseIdxRef.current = (surpriseIdxRef.current + 1) % SURPRISE_TOPICS.length;
    const candidate = SURPRISE_TOPICS[surpriseIdxRef.current]!;
    setTopic(candidate);
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      setErrorMsg("Clipboard access denied by browser.");
    }
  };

  const selectedCaptionSpec = useMemo(
    () => resolveCaptionStyleSpec(captionStyleId),
    [captionStyleId]
  );

  const stageChecklist = useMemo(() => {
    const sCount = scenes.length;
    const isMediaDone = sCount > 0 && matchedScenesCount >= sCount;
    const isVoiceDone = voiceReady;
    const isMixDone = audioMixReady;
    const isCaptionsDone = captionsReady;
    const isRenderDone = overallStage === "completed";

    const mixDetailText = !isMixDone
      ? "Matching music & Studio SFX"
      : audioMixDetails
        ? `${audioMixDetails.musicIncluded ? "Music" : "Voice"} + ${audioMixDetails.sfxCountApplied} SFX mixed${
            audioMixDetails.meanVolumeDb !== null ? ` (${audioMixDetails.meanVolumeDb} dB)` : ""
          }`
        : "Normalized mix saved";

    return [
      {
        id: "script",
        label: "AI Script, Hook & Niche Detection",
        detail: sCount > 0 ? `${sCount} visual scenes validated` : "Analyzing topic",
        done: sCount > 0,
        active: overallStage === "analyzing" || overallStage === "script_completed",
      },
      {
        id: "media",
        label: "Stock Footage & Image Matching",
        detail: isMediaDone ? `${matchedScenesCount}/${sCount} clips matched` : "Searching Pixabay & Unsplash",
        done: isMediaDone,
        active: overallStage === "media_searching" || overallStage === "media_discovery",
      },
      {
        id: "voice",
        label: "AI Voiceover & Word-Level Timings",
        detail: isVoiceDone ? "Narration & Whisper timestamps ready" : "Edge Neural / Kokoro TTS synthesis",
        done: isVoiceDone,
        active:
          overallStage === "voice_generating" ||
          overallStage === "voice_generation" ||
          overallStage === "alignment_processing" ||
          overallStage === "aligning",
      },
      {
        id: "mix",
        label: "Background Music, SFX & Audio Mastering",
        detail: mixDetailText,
        done: isMixDone,
        active: overallStage === "audio_mixing" || overallStage === "audio_mix",
      },
      {
        id: "captions",
        label: `Animated Captions (${selectedCaptionSpec.name})`,
        detail: isCaptionsDone ? "Synchronized keyframes & manifest ready" : "Building render package",
        done: isCaptionsDone,
        active: overallStage === "caption_rendering" || overallStage === "captions_sync",
      },
      {
        id: "render",
        label: "1080×1920 MP4 Composition & FFprobe Check",
        detail: isRenderDone
          ? "Verified playable MP4 ready"
          : renderJob?.status
            ? `Render stage: ${renderJob.status.replaceAll("_", " ")} (${renderJob.progress}%)`
            : "FFmpeg compositor + cloud export",
        done: isRenderDone,
        active:
          overallStage === "video_rendering" ||
          overallStage === "video_render" ||
          overallStage === "queued" ||
          overallStage === "preparing" ||
          overallStage === "downloading_assets" ||
          overallStage === "validating_manifest" ||
          overallStage === "composing_video" ||
          overallStage === "rendering_audio" ||
          overallStage === "encoding" ||
          overallStage === "validating" ||
          overallStage === "verifying" ||
          overallStage === "uploading",
      },
    ];
  }, [
    scenes.length,
    matchedScenesCount,
    voiceReady,
    audioMixReady,
    audioMixDetails,
    captionsReady,
    overallStage,
    selectedCaptionSpec.name,
    renderJob,
  ]);

  const failureMessage =
    pipelineJob?.error_message || renderJob?.safe_error_message || null;
  const safeErrorInfo = useMemo(
    () =>
      failureMessage || overallStage === "failed"
        ? classifySafeProductionError(failureMessage, blockers)
        : null,
    [failureMessage, overallStage, blockers]
  );

  return (
    <div className="space-y-6 pb-20 sm:pb-6">
      {/* Guided Progress Bar */}
      <nav
        aria-label="Create Short workflow steps"
        className="ss-card rounded-2xl p-3 sm:p-4"
      >
        <ol className="ss-no-scrollbar -mx-1 flex flex-nowrap items-center gap-1.5 overflow-x-auto px-1 py-0.5 sm:mx-0 sm:grid sm:grid-cols-6 sm:gap-2 sm:overflow-visible sm:px-0">
          {WIZARD_STEPS_NAV.map((item, idx) => {
            const isCurrent =
              step === item.num || (item.num === 6 && step === 5);
            const isDone = step > item.num;
            const canClick =
              (item.num === 1 ||
                Boolean(videoId && (item.num <= 3 || (item.num === 4 && scenes.length > 0) || (item.num === 6 && videoRecord?.production_started_at) || (item.num === 7 && result)))) &&
              !busyAction;

            return (
              <li key={item.num} className="shrink-0 sm:shrink">
                <button
                  type="button"
                  disabled={!canClick}
                  onClick={() => canClick && setStep(item.num)}
                  className={`flex min-h-[38px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-semibold transition sm:px-2.5 ${
                    isCurrent
                      ? "ss-gradient-bg text-white shadow-xs"
                      : isDone
                        ? "border border-emerald-200 bg-emerald-50 text-[#059669]"
                        : "border border-slate-200 bg-[#F8FAFF] text-[#64748B]"
                  } ${canClick ? "cursor-pointer hover:opacity-95" : "cursor-default opacity-75"}`}
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/20 text-[11px] font-bold">
                    {isDone ? <Check className="h-3 w-3" /> : idx + 1}
                  </span>
                  <span className="truncate">{item.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Optional Resume Draft Strip on fresh /create */}
      {!videoId && initial.recentDrafts.length > 0 && step === 1 ? (
        <div className="ss-card rounded-2xl border border-[#2563EB]/20 bg-[#F4F8FF] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#1E3A8A]">
              Continue an existing Short project:
            </span>
            <div className="flex flex-wrap gap-2">
              {initial.recentDrafts.slice(0, 3).map((draft) => (
                <Link
                  key={draft.id}
                  href={`/create?videoId=${encodeURIComponent(draft.id)}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#2563EB]/25 bg-white px-3 py-1 text-xs font-semibold text-[#2563EB] hover:bg-[#EEF4FF]"
                >
                  <span className="max-w-[180px] truncate">{draft.title}</span>
                  <span className="text-[10px] text-[#64748B]">
                    (Step {draft.workflow_step})
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Global Error Feedback */}
      {errorMsg ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-[#DC2626]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">{errorMsg}</div>
        </div>
      ) : null}

      {/* ======================================================== */}
      {/* STEP 1: TOPIC SETUP                                      */}
      {/* ======================================================== */}
      {step === 1 ? (
        <section className="ss-card mx-auto max-w-3xl rounded-3xl p-5 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#2563EB]/20 bg-[#EEF4FF] px-3 py-1 text-xs font-semibold text-[#2563EB]">
              <Sparkles className="h-3.5 w-3.5" />
              Step 1 of 4 before automated AI generation
            </div>
            {dailyQuota ? (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                  dailyQuota.remainingToday > 0
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-rose-200 bg-rose-50 text-rose-700"
                }`}
              >
                {dailyQuota.remainingToday}/{dailyQuota.dailyLimit} free Shorts left today
              </span>
            ) : null}
          </div>

          <h2 className="mt-4 text-2xl font-extrabold tracking-tight text-[#0F172A] sm:text-3xl">
            What do you want to create today?
          </h2>
          <p className="mt-1.5 text-sm text-[#475569]">
            Just describe your idea. ShortSuite detects the niche, writes a scroll-stopping hook,
            finds footage, creates voiceover, mixes music + SFX, and adds animated captions.
          </p>

          <div className="mt-5">
            <label htmlFor="short-topic-input" className="sr-only">
              Short video topic
            </label>
            <textarea
              id="short-topic-input"
              rows={3}
              maxLength={500}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Why discipline beats motivation at 5 AM."
              className="w-full rounded-2xl border border-slate-200 bg-[#F8FAFF] p-4 text-base text-[#0F172A] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
              <span>{topic.trim().length} / 500 characters</span>
              <button
                type="button"
                onClick={handleSurpriseTopic}
                className="inline-flex items-center gap-1.5 font-semibold text-[#2563EB] hover:underline"
              >
                <Wand2 className="h-3.5 w-3.5" />
                Surprise me with a viral topic
              </button>
            </div>
          </div>

          {/* Sample Topic Chips */}
          <div className="mt-4">
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
              Try a viral example
            </span>
            <div className="mt-2 flex flex-wrap gap-2">
              {SAMPLE_TOPICS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => setTopic(sample)}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                    topic.trim() === sample
                      ? "border-[#2563EB] bg-[#EEF4FF] text-[#1E3A8A]"
                      : "border-slate-200 bg-white text-[#334155] hover:border-[#2563EB]/40"
                  }`}
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>

          {/* Optional Custom Prompt */}
          <div className="mt-5 border-t border-slate-200/80 pt-4">
            <button
              type="button"
              onClick={() => setShowCustomPrompt((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] hover:text-[#0F172A]"
            >
              {showCustomPrompt ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
              Add Custom Instructions (Optional)
            </button>
            {showCustomPrompt ? (
              <textarea
                rows={2}
                maxLength={600}
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder="e.g., Emphasize dark atmospheric visuals, bold punchy pacing, zero clichés."
                className="mt-2.5 w-full rounded-xl border border-slate-200 bg-[#F8FAFF] p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:bg-white focus:outline-none"
              />
            ) : null}
          </div>

          <div className="mt-6 flex items-center justify-end">
            <button
              type="button"
              onClick={() => void handleStep1Continue()}
              disabled={busyAction === "starting"}
              className="ss-gradient-bg ss-pill-glow inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full px-7 text-sm font-semibold text-white transition hover:opacity-95 disabled:opacity-60 sm:w-auto"
            >
              {busyAction === "starting" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving Topic...
                </>
              ) : (
                <>
                  Continue to Duration
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </section>
      ) : null}

      {/* ======================================================== */}
      {/* STEP 2: DURATION SELECTION                               */}
      {/* ======================================================== */}
      {step === 2 ? (
        <section className="ss-card mx-auto max-w-3xl rounded-3xl p-6 sm:p-8">
          <button
            type="button"
            onClick={() => setStep(1)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#475569] hover:text-[#0F172A]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Topic
          </button>

          <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-[#0F172A] sm:text-3xl">
            Select video duration
          </h2>
          <p className="mt-1.5 text-sm text-[#475569]">
            ShortSuite matches natural word count, hook length, and visual clip pacing to your target length.
          </p>

          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {DURATION_CHOICES.map((opt) => {
              const active = durationSeconds === opt.seconds;
              return (
                <button
                  key={opt.seconds}
                  type="button"
                  onClick={() => setDurationSeconds(opt.seconds)}
                  className={`relative flex flex-col justify-between rounded-2xl border p-5 text-left transition ${
                    active
                      ? "border-[#2563EB] bg-[#F4F8FF] ring-2 ring-[#2563EB]/20"
                      : "border-slate-200 bg-white hover:border-[#2563EB]/45"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-3xl font-extrabold text-[#0F172A]">
                      {opt.label}
                    </span>
                    {"recommended" in opt && opt.recommended ? (
                      <span className="rounded-full bg-[#EEF4FF] px-2.5 py-0.5 text-[11px] font-bold text-[#2563EB]">
                        Recommended
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-2">
                    <div className="text-sm font-bold text-[#111827]">{opt.tagline}</div>
                    <div className="mt-0.5 text-xs text-[#64748B]">{opt.meta}</div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white px-5 text-sm font-semibold text-[#334155] hover:border-[#2563EB] sm:w-auto"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </button>
            <button
              type="button"
              onClick={() => void handleStep2Continue(durationSeconds)}
              disabled={busyAction === "saving"}
              className="ss-gradient-bg ss-pill-glow inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full px-7 text-sm font-semibold text-white transition hover:opacity-95 disabled:opacity-60 sm:w-auto"
            >
              {busyAction === "saving" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  Choose Caption Style
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </section>
      ) : null}

      {/* ======================================================== */}
      {/* STEP 3: CAPTION STUDIO + MORE OPTIONS                    */}
      {/* ======================================================== */}
      {step === 3 ? (
        <section className="space-y-5">
          <div className="ss-card rounded-3xl p-5 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#475569] hover:text-[#0F172A]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Duration ({durationSeconds}s)
                </button>
                <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-[#0F172A]">
                  Preview &amp; Select Caption Style
                </h2>
                <p className="mt-1 text-sm text-[#475569]">
                  Every preset renders real kinetic typography and highlight colors on both live preview and final FFmpeg export.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-[#F8FAFF] px-4 py-2 text-xs">
                <div className="text-[#64748B]">Selected Preset</div>
                <div className="font-bold text-[#0F172A]">{selectedCaptionSpec.name}</div>
              </div>
            </div>

            <div className="mt-6">
              <AnimatedCaptionGallery
                selectedStyleId={captionStyleId}
                onSelectStyle={setCaptionStyleId}
                highlightColor={highlightColor}
                onChangeHighlightColor={setHighlightColor}
                fontSizePx={wizardOptions.captionSizePx}
                positionZone={wizardOptions.captionPosition}
                outlineStrength={wizardOptions.outlineStrength}
                glowStrength={wizardOptions.glowStrength}
                shadowStrength={wizardOptions.shadowStrength}
                animationSpeed={wizardOptions.animationSpeed}
              />
            </div>
          </div>

          {/* Single Clean Collapsible "More Options" Panel */}
          <div className="ss-card rounded-3xl p-5 sm:p-6">
            <button
              type="button"
              onClick={() => setMoreOptionsOpen((o) => !o)}
              aria-expanded={moreOptionsOpen}
              className="flex w-full items-center justify-between gap-3 text-left"
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF4FF] text-[#2563EB]">
                  <SlidersHorizontal className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-sm font-bold text-[#0F172A]">
                    More Options (AI Reframe, Spoken Language, Caption Tuning &amp; Auto Editing)
                  </div>
                  <div className="text-xs text-[#64748B]">
                    Smart defaults are active — open only if you want fine control.
                  </div>
                </div>
              </div>
              {moreOptionsOpen ? (
                <ChevronUp className="h-5 w-5 text-[#475569]" />
              ) : (
                <ChevronDown className="h-5 w-5 text-[#475569]" />
              )}
            </button>

            {moreOptionsOpen ? (
              <div className="mt-5 grid grid-cols-1 gap-5 border-t border-slate-200/80 pt-5 lg:grid-cols-2">
                {/* A. AI Reframe */}
                <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-[#F8FAFF] p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#1E3A8A]">
                    A. AI Reframe (9:16 Visual Framing)
                  </h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {REFRAME_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          setWizardOptions((prev) => ({ ...prev, reframeMode: opt.value }))
                        }
                        className={`rounded-xl border p-2.5 text-left text-xs transition ${
                          wizardOptions.reframeMode === opt.value
                            ? "border-[#2563EB] bg-white ring-1 ring-[#2563EB]/30"
                            : "border-slate-200 bg-white/70 hover:border-slate-300"
                        }`}
                      >
                        <div className="font-bold text-[#0F172A]">{opt.label}</div>
                        <div className="mt-0.5 text-[11px] text-[#64748B]">{opt.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* B. Spoken Language */}
                <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-[#F8FAFF] p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#1E3A8A]">
                    B. Spoken Language
                  </h3>
                  <p className="text-xs text-[#475569]">
                    Auto-detect picks the voice and script language automatically from your topic.
                  </p>
                  <select
                    value={wizardOptions.spokenLanguage}
                    onChange={(e) =>
                      setWizardOptions((prev) => ({
                        ...prev,
                        spokenLanguage: e.target.value as CreateShortWizardOptions["spokenLanguage"],
                      }))
                    }
                    className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                  >
                    {SPOKEN_LANGUAGES.map((lang) => (
                      <option key={lang} value={lang}>
                        {lang === "Auto-detect" ? "Auto-detect (Recommended)" : lang}
                      </option>
                    ))}
                  </select>
                </div>

                {/* C. Caption Settings */}
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-[#F8FAFF] p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#1E3A8A]">
                    C. Caption Fine-Tuning (Live Preview Synced)
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="text-[11px] font-semibold text-[#475569]">
                        Position
                      </label>
                      <select
                        value={wizardOptions.captionPosition}
                        onChange={(e) =>
                          setWizardOptions((prev) => ({
                            ...prev,
                            captionPosition: e.target.value as CaptionPositionZone,
                          }))
                        }
                        className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-[#0F172A]"
                      >
                        <option value="lower-third">Lower-Third</option>
                        <option value="center">Center Focus</option>
                        <option value="upper-mid">Upper-Mid</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[#475569]">
                        Speed
                      </label>
                      <select
                        value={wizardOptions.animationSpeed}
                        onChange={(e) =>
                          setWizardOptions((prev) => ({
                            ...prev,
                            animationSpeed: e.target.value as "slow" | "normal" | "snappy",
                          }))
                        }
                        className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-[#0F172A]"
                      >
                        <option value="normal">Normal</option>
                        <option value="snappy">Snappy</option>
                        <option value="slow">Calm / Slow</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[#475569]">
                        Display Mode
                      </label>
                      <select
                        value={wizardOptions.displayMode}
                        onChange={(e) =>
                          setWizardOptions((prev) => ({
                            ...prev,
                            displayMode: e.target.value as CaptionDisplayMode,
                          }))
                        }
                        className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-[#0F172A]"
                      >
                        <option value="word_by_word">Word-by-word</option>
                        <option value="phrase_by_phrase">Phrase-by-phrase</option>
                        <option value="sentence_by_sentence">Sentence block</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <label className="block">
                      <span className="font-semibold text-[#334155]">
                        Size: {wizardOptions.captionSizePx}px
                      </span>
                      <input
                        type="range"
                        min={36}
                        max={86}
                        value={wizardOptions.captionSizePx}
                        onChange={(e) =>
                          setWizardOptions((prev) => ({
                            ...prev,
                            captionSizePx: Number(e.target.value),
                          }))
                        }
                        className="mt-1 w-full accent-[#2563EB]"
                      />
                    </label>
                    <label className="block">
                      <span className="font-semibold text-[#334155]">
                        Glow: {wizardOptions.glowStrength.toFixed(1)}x
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={2}
                        step={0.1}
                        value={wizardOptions.glowStrength}
                        onChange={(e) =>
                          setWizardOptions((prev) => ({
                            ...prev,
                            glowStrength: Number(e.target.value),
                          }))
                        }
                        className="mt-1 w-full accent-[#2563EB]"
                      />
                    </label>
                    <label className="block">
                      <span className="font-semibold text-[#334155]">
                        Outline: {wizardOptions.outlineStrength.toFixed(1)}x
                      </span>
                      <input
                        type="range"
                        min={0.4}
                        max={2}
                        step={0.1}
                        value={wizardOptions.outlineStrength}
                        onChange={(e) =>
                          setWizardOptions((prev) => ({
                            ...prev,
                            outlineStrength: Number(e.target.value),
                          }))
                        }
                        className="mt-1 w-full accent-[#2563EB]"
                      />
                    </label>
                    <label className="block">
                      <span className="font-semibold text-[#334155]">
                        Shadow: {wizardOptions.shadowStrength.toFixed(1)}x
                      </span>
                      <input
                        type="range"
                        min={0.4}
                        max={2}
                        step={0.1}
                        value={wizardOptions.shadowStrength}
                        onChange={(e) =>
                          setWizardOptions((prev) => ({
                            ...prev,
                            shadowStrength: Number(e.target.value),
                          }))
                        }
                        className="mt-1 w-full accent-[#2563EB]"
                      />
                    </label>
                  </div>
                </div>

                {/* D. Automatic Editing */}
                <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-[#F8FAFF] p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#1E3A8A]">
                    D. Automatic Editing Pipeline
                  </h3>
                  {(
                    [
                      ["autoApproveScript", "Auto-approve strong scripts"],
                      ["autoMusic", "Auto-select & duck background music"],
                      ["autoSfx", "Auto-place scene transition SFX"],
                      ["autoTransitions", "Auto dynamic scene cuts & pacing"],
                      ["autoVisualStyle", "Auto category-aware visual color & shots"],
                    ] as const
                  ).map(([field, label]) => (
                    <label
                      key={field}
                      className="flex cursor-pointer items-center justify-between rounded-xl bg-white px-3 py-2 text-xs font-medium text-[#0F172A] border border-slate-200"
                    >
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={wizardOptions[field]}
                        onChange={(e) =>
                          setWizardOptions((prev) => ({ ...prev, [field]: e.target.checked }))
                        }
                        className="h-4 w-4 rounded accent-[#2563EB]"
                      />
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white px-5 text-sm font-semibold text-[#334155] hover:border-[#2563EB] sm:w-auto"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Duration
            </button>
            <button
              type="button"
              onClick={() => void handleStep3GenerateScript()}
              disabled={busyAction === "generating_script"}
              className="ss-gradient-bg ss-pill-glow inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full px-7 text-sm font-semibold text-white transition hover:opacity-95 disabled:opacity-60 sm:w-auto"
            >
              {busyAction === "generating_script" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Writing Script &amp; Detecting Niche...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Continue — Write AI Script &amp; Prepare
                </>
              )}
            </button>
          </div>
        </section>
      ) : null}

      {/* ======================================================== */}
      {/* STEP 4: SCRIPT, NICHE DETECTION & HOOK VALIDATION        */}
      {/* ======================================================== */}
      {step === 4 ? (
        <section className="mx-auto max-w-4xl space-y-5">
          <div className="ss-card rounded-3xl p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#475569] hover:text-[#0F172A]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Change Caption Style ({selectedCaptionSpec.name})
                </button>
                <h2 className="mt-2 text-2xl font-extrabold text-[#0F172A]">
                  AI Script &amp; Hook Validated
                </h2>
              </div>

              {/* Editable Detected Niche Badge */}
              <div className="flex items-center gap-2 rounded-2xl border border-[#2563EB]/25 bg-[#F4F8FF] px-3.5 py-2">
                <span className="text-xs font-medium text-[#475569]">Detected Niche:</span>
                {editingCategory ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={detectedCategory}
                      onChange={(e) => setDetectedCategory(e.target.value)}
                      className="w-40 rounded-lg border border-[#2563EB]/40 bg-white px-2 py-1 text-xs font-bold text-[#0F172A]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (videoId && detectedCategory.trim().length >= 2) {
                          await patchSettings(videoId, { detectedCategory: detectedCategory.trim() });
                        }
                        setEditingCategory(false);
                      }}
                      className="rounded-lg bg-[#2563EB] px-2.5 py-1 text-xs font-semibold text-white"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <>
                    <strong className="text-xs font-bold text-[#1E3A8A]">
                      {detectedCategory || "Auto"}
                    </strong>
                    <button
                      type="button"
                      onClick={() => setEditingCategory(true)}
                      className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                    >
                      Edit
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Hook Strength & Script Validation Cards */}
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                <div className="flex items-center justify-between text-xs font-bold text-[#065F46]">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4" />
                    Hook Validation: {hookValidation?.patternLabel ?? "Scroll-Stopping Hook"}
                  </span>
                  <span>{hookValidation?.score ?? 90}/100</span>
                </div>
                <p className="mt-1.5 text-xs text-[#047857]">
                  {hookValidation?.feedback ?? "Estimated ~3s opening hook builds immediate curiosity."}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-[#F8FAFF] p-4">
                <div className="flex items-center justify-between text-xs font-bold text-[#1E3A8A]">
                  <span>Pacing &amp; Visual Cut Fit</span>
                  <span>
                    {scriptValidation?.estimatedSpeechSeconds ?? durationSeconds}s /{" "}
                    {durationSeconds}s target
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-[#475569]">
                  {scriptValidation?.feedback ??
                    `${scenes.length} visual scenes prepared for dynamic 9:16 cuts.`}
                </p>
              </div>
            </div>

            {/* Highlighted Hook */}
            <div className="mt-5 rounded-2xl border border-[#2563EB]/25 bg-gradient-to-br from-[#F4F8FF] to-white p-4">
              <div className="text-[11px] font-bold uppercase tracking-wide text-[#2563EB]">
                Opening 3-Second Hook
              </div>
              <p className="mt-1 text-base font-extrabold text-[#0F172A]">
                &ldquo;{videoRecord?.hook || draftHook}&rdquo;
              </p>
            </div>

            {/* Clean Scene Summary */}
            <div className="mt-4 max-h-64 space-y-2 overflow-y-auto pr-1">
              {scenes.map((scene) => (
                <div
                  key={scene.id}
                  className="rounded-xl border border-slate-200/80 bg-[#F8FAFF] px-3.5 py-2.5 text-xs"
                >
                  <div className="flex items-center justify-between font-bold text-[#1E3A8A]">
                    <span>Scene {scene.scene_number}</span>
                    <span className="font-mono text-[#64748B]">{scene.duration}s</span>
                  </div>
                  <p className="mt-1 text-[#0F172A]">{scene.narration}</p>
                </div>
              ))}
            </div>

            {/* Optional Expandable Script Drawer + Auto-Approve Toggle */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-4">
              <button
                type="button"
                onClick={() => setEditDrawerOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#0F172A] hover:border-[#2563EB]"
              >
                <Edit3 className="h-3.5 w-3.5" />
                {editDrawerOpen ? "Close Script Editor" : "Edit Script"}
              </button>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#334155]">
                <input
                  type="checkbox"
                  checked={wizardOptions.autoApproveScript}
                  onChange={async (e) => {
                    const checked = e.target.checked;
                    const updated = { ...wizardOptions, autoApproveScript: checked };
                    setWizardOptions(updated);
                    if (videoId) {
                      await patchSettings(videoId, { wizardOptions: updated });
                    }
                  }}
                  className="h-4 w-4 rounded accent-[#2563EB]"
                />
                Auto-approve scripts in future (Recommended)
              </label>
            </div>

            {editDrawerOpen ? (
              <div className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-[#F8FAFF] p-4">
                <div>
                  <label className="text-xs font-bold text-[#334155]">Video Title</label>
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#334155]">Opening Hook</label>
                  <input
                    type="text"
                    value={draftHook}
                    onChange={(e) => setDraftHook(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#334155]">Complete Spoken Script</label>
                  <textarea
                    rows={4}
                    value={draftScriptText}
                    onChange={(e) => setDraftScriptText(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#334155]">Ending CTA</label>
                  <input
                    type="text"
                    value={draftCta}
                    onChange={(e) => setDraftCta(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveScriptEdits()}
                    disabled={busyAction === "approving"}
                    className="rounded-full bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:opacity-95"
                  >
                    {busyAction === "approving" ? "Saving..." : "Save Script Edits"}
                  </button>
                </div>
              </div>
            ) : null}

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => void handleStep3GenerateScript()}
                disabled={busyAction === "generating_script"}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 text-xs font-semibold text-[#334155] hover:border-[#2563EB] sm:w-auto"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Regenerate Script
              </button>

              <button
                type="button"
                onClick={() => void handleStartProduction()}
                disabled={busyAction === "starting_production"}
                className="ss-gradient-bg ss-pill-glow inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full px-8 text-sm font-bold text-white transition hover:opacity-95 disabled:opacity-60 sm:w-auto"
              >
                {busyAction === "starting_production" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Launching Production Pipeline...
                  </>
                ) : (
                  <>
                    Generate Video
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {/* ======================================================== */}
      {/* STEP 5 & 6: AUTOMATED PREPARATION & REAL RENDER PROGRESS */}
      {/* ======================================================== */}
      {step === 5 || step === 6 ? (
        <section className="mx-auto max-w-3xl space-y-5">
          <div className="ss-card rounded-3xl p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2563EB]/25 bg-[#EEF4FF] px-3 py-1 text-xs font-semibold text-[#2563EB]">
                  {overallStage === "failed" ? (
                    <>
                      <XCircle className="h-3.5 w-3.5 text-[#DC2626]" />
                      Needs Attention — Prepared Assets Preserved
                    </>
                  ) : overallStage === "cancelled" ? (
                    <>
                      <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                      Generation Cancelled
                    </>
                  ) : (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Automated Production Active
                    </>
                  )}
                </span>
                <h2 className="mt-3 text-2xl font-extrabold text-[#0F172A] sm:text-3xl">
                  Your ShortSuite video is being prepared.
                </h2>
                <p className="mt-1 text-sm text-[#475569]">
                  {pipelineJob?.current_step ||
                    "Running automated visual matching, voiceover synthesis, audio mastering, captions & 1080×1920 MP4 rendering."}
                </p>
              </div>

              {/* Real Persistent ETA & Elapsed Timer */}
              <div className="w-full rounded-2xl border border-slate-200 bg-[#F8FAFF] px-4 py-3 text-left sm:w-auto sm:text-right">
                <div className="flex items-center justify-start gap-1 text-[11px] font-semibold text-[#64748B] sm:justify-end">
                  <Clock className="h-3.5 w-3.5 text-[#2563EB]" />
                  Estimated time remaining
                </div>
                <div className="mt-1 font-mono text-xl font-extrabold text-[#0F172A]">
                  {overallStage === "failed" || overallStage === "cancelled"
                    ? "--:--"
                    : formatCountdownMmSs(countdownSeconds)}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[#64748B]">
                  Elapsed:{" "}
                  {formatElapsedMmSs(
                    pipelineJob?.started_at ?? videoRecord?.production_started_at,
                    elapsedTick
                  )}
                  {" • "}
                  Stage: {overallStage.replaceAll("_", " ")}
                </div>
                {eta?.measuredRenderSpeed ? (
                  <div className="text-[11px] font-medium text-[#059669]">
                    Live FFmpeg speed: {eta.measuredRenderSpeed}
                  </div>
                ) : eta && eta.queuePosition > 0 ? (
                  <div className="text-[11px] text-[#64748B]">
                    Queue position #{eta.queuePosition + 1}
                  </div>
                ) : null}
              </div>
            </div>

            {/* Unified Real Progress Bar */}
            <div className="mt-5">
              <div className="flex items-center justify-between text-xs font-semibold text-[#334155]">
                <span>Overall Progress</span>
                <span className="font-mono">{overallProgress}%</span>
              </div>
              <div className="mt-1.5 h-3 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    overallStage === "failed"
                      ? "bg-red-500"
                      : overallStage === "cancelled"
                        ? "bg-amber-500"
                        : "ss-gradient-bg"
                  }`}
                  style={{ width: `${Math.max(4, Math.min(100, overallProgress))}%` }}
                />
              </div>
            </div>

            {/* Live Pipeline Stage Checklist */}
            <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {stageChecklist.map((st) => (
                <div
                  key={st.id}
                  className={`flex items-start gap-3 rounded-2xl border p-3.5 ${
                    st.done
                      ? "border-emerald-200 bg-emerald-50/70"
                      : st.active
                        ? "border-[#2563EB]/40 bg-[#F4F8FF]"
                        : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    {st.done ? (
                      <CheckCircle2 className="h-4 w-4 text-[#059669]" />
                    ) : st.active ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
                    ) : (
                      <div className="h-4 w-4 rounded-full border-2 border-slate-300" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#0F172A]">{st.label}</div>
                    <div className="mt-0.5 text-[11px] text-[#64748B]">{st.detail}</div>
                  </div>
                </div>
              ))}
            </div>

            {/* Categorized Safe Error Box */}
            {safeErrorInfo ? (
              <div
                role="alert"
                className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950"
              >
                <div className="font-bold">{safeErrorInfo.heading}</div>
                <p className="mt-1 leading-relaxed">{safeErrorInfo.message}</p>
                {isAdmin && (failureMessage || blockers.missingCloudRunWorker || blockers.missingR2OrStaging) ? (
                  <details className="mt-2.5 rounded-xl border border-amber-200/80 bg-white/70 p-2.5 text-[11px] text-amber-950">
                    <summary className="cursor-pointer font-semibold">
                      Administrator Infrastructure Details
                    </summary>
                    {failureMessage ? (
                      <p className="mt-1.5 font-mono break-words text-[#334155]">
                        {failureMessage}
                      </p>
                    ) : null}
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[#475569]">
                      {blockers.missingCloudRunWorker ? (
                        <li>Configure CLOUD_RUN_RENDER_URL and CLOUD_RUN_API_SECRET for cloud Kokoro/Edge/FFmpeg production.</li>
                      ) : null}
                      {blockers.missingR2OrStaging ? (
                        <li>
                          Configure Cloudflare R2 credentials (
                          {blockers.missingR2Variables?.join(", ") ||
                            "R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME"}
                          ).
                        </li>
                      ) : null}
                      {blockers.missingServiceRoleKey ? (
                        <li>Set SUPABASE_SERVICE_ROLE_KEY for background worker authorization.</li>
                      ) : null}
                    </ul>
                  </details>
                ) : null}
              </div>
            ) : null}

            {/* Action Footer */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-4">
              <div className="flex flex-wrap gap-2">
                {overallStage === "failed" || overallStage === "cancelled" ? (
                  <button
                    type="button"
                    onClick={() => void handleRetryProduction()}
                    disabled={busyAction === "starting_production"}
                    className="ss-gradient-bg inline-flex min-h-[42px] items-center gap-1.5 rounded-full px-5 text-xs font-semibold text-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry Production (Keep Prepared Assets)
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleCancelProduction()}
                    disabled={busyAction === "cancelling"}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-4 text-xs font-semibold text-[#DC2626] hover:bg-red-100"
                  >
                    Cancel Generation
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void fetchProductionStatus()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 text-xs font-semibold text-[#334155] hover:border-[#2563EB]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh Status
                </button>
              </div>

              <div className="flex flex-wrap gap-2 text-xs font-semibold">
                <Link
                  href={`/studio?videoId=${encodeURIComponent(videoId || "")}`}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 text-[#0F172A] hover:border-[#2563EB]"
                >
                  Open in Studio
                </Link>
                <Link
                  href="/my-videos"
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 text-[#2563EB] hover:border-[#2563EB]"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  My Videos
                </Link>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {/* ======================================================== */}
      {/* STEP 7: FINAL READY SCREEN ("Your Short is Ready!")      */}
      {/* ======================================================== */}
      {step === 7 && result ? (
        <section className="mx-auto max-w-4xl">
          <div className="ss-card rounded-3xl p-6 sm:p-8">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-[#059669]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              FFprobe Verified 1080×1920 MP4
            </div>

            <h2 className="mt-3 text-2xl font-extrabold text-[#0F172A] sm:text-3xl">
              Your Short is Ready!
            </h2>
            <p className="mt-1 text-sm text-[#475569]">{result.title}</p>

            <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-12">
              <div className="md:col-span-5">
                <div className="aspect-[9/16] w-full overflow-hidden rounded-2xl border border-slate-200 bg-black shadow-lg">
                  <video
                    src={result.previewUrl}
                    poster={result.thumbnailUrl ?? undefined}
                    controls
                    playsInline
                    className="h-full w-full object-contain"
                  />
                </div>
              </div>

              <div className="space-y-4 md:col-span-7">
                <div className="rounded-2xl border border-slate-200 bg-[#F8FAFF] p-4 space-y-2 text-xs">
                  <div className="font-bold text-[#0F172A]">Export Specifications</div>
                  <div className="grid grid-cols-2 gap-2 text-[#475569]">
                    <div>Resolution: <strong className="text-[#0F172A]">{result.width}×{result.height}</strong></div>
                    <div>FPS: <strong className="text-[#0F172A]">{result.fps}</strong></div>
                    <div>Duration: <strong className="text-[#0F172A]">{result.durationSeconds ?? durationSeconds}s</strong></div>
                    <div>
                      File Size:{" "}
                      <strong className="text-[#0F172A]">
                        {result.fileSizeBytes
                          ? `${(result.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB`
                          : "Ready"}
                      </strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 pt-1 text-amber-800 font-medium">
                    <Clock className="h-3.5 w-3.5" />
                    Available for 7 days
                    {result.expiresAt
                      ? ` (expires ${new Date(result.expiresAt).toLocaleDateString()})`
                      : ""}
                  </div>
                </div>

                {/* Primary & Secondary Actions */}
                <div className="flex flex-wrap gap-2.5">
                  <a
                    href={result.downloadUrl}
                    download
                    className="ss-gradient-bg ss-pill-glow inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full px-6 text-sm font-bold text-white"
                  >
                    <Download className="h-4 w-4" />
                    Download MP4
                  </a>
                  <Link
                    href="/my-videos"
                    className="inline-flex min-h-[46px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-5 text-sm font-semibold text-[#0F172A] hover:border-[#2563EB]"
                  >
                    <FolderOpen className="h-4 w-4" />
                    View in My Videos
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setVideoId(null);
                      setTopic("");
                      setScenes([]);
                      setResult(null);
                      setStep(1);
                      if (typeof window !== "undefined") {
                        window.history.replaceState({}, "", "/create");
                      }
                    }}
                    className="inline-flex min-h-[46px] items-center gap-1.5 rounded-full border border-slate-200 bg-[#F8FAFF] px-5 text-sm font-semibold text-[#2563EB] hover:border-[#2563EB]"
                  >
                    <Sparkles className="h-4 w-4" />
                    Create Another Short
                  </button>
                </div>

                {/* Copy Title / Description / Hashtags */}
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#0F172A]">Social Publishing Metadata</span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(
                          "all",
                          `${result.title}\n\n${result.description ?? ""}\n\n${result.hashtags.join(" ")}`
                        )
                      }
                      className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:underline"
                    >
                      {copiedKey === "all" ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy Title, Description &amp; Hashtags
                        </>
                      )}
                    </button>
                  </div>
                  {result.description ? (
                    <p className="text-[#475569] leading-relaxed">{result.description}</p>
                  ) : null}
                  {result.hashtags.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {result.hashtags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-[#F8FAFF] border border-slate-200 px-2.5 py-0.5 text-[11px] font-medium text-[#2563EB]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {/* Reassurance summary chips */}
      <div className="flex flex-wrap items-center justify-center gap-3 pt-2 text-xs text-[#64748B]">
        <span className="inline-flex items-center gap-1">
          <Film className="h-3.5 w-3.5 text-[#2563EB]" /> Stock Visual Matching
        </span>
        <span className="inline-flex items-center gap-1">
          <Mic className="h-3.5 w-3.5 text-[#2563EB]" /> Kokoro / Edge TTS
        </span>
        <span className="inline-flex items-center gap-1">
          <Music className="h-3.5 w-3.5 text-[#2563EB]" /> Auto Ducking + 30 CC0 SFX
        </span>
        <span className="inline-flex items-center gap-1">
          <Subtitles className="h-3.5 w-3.5 text-[#2563EB]" /> 30 Animated Caption Presets
        </span>
        <span className="inline-flex items-center gap-1">
          <Palette className="h-3.5 w-3.5 text-[#2563EB]" /> Color Swatches
        </span>
        <span className="inline-flex items-center gap-1">
          <Layers className="h-3.5 w-3.5 text-[#2563EB]" /> Full 1080×1920 Export
        </span>
      </div>
    </div>
  );
}
