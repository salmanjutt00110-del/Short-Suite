"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Volume2,
} from "lucide-react";
import {
  getDefaultVoiceForLanguage,
  getVoiceById,
  VOICE_CATALOG,
  VOICE_LANGUAGES,
  type VoiceCatalogEntry,
} from "@/config/voices";
import type { VoiceGenerationRow } from "@/types/database";

export interface ClientWordTiming {
  index: number;
  word: string;
  start: number;
  end: number;
  confidence?: number;
  source?: string;
}

interface StudioVoicePanelProps {
  videoId: string | null;
  scriptText: string;
  scriptApprovedAt: string | null;
  scriptLanguage: string;
  selectedVoiceId: string;
  onSelectVoice: (voiceId: string) => void;
  initialVoiceGeneration?: VoiceGenerationRow | null;
  initialSignedAudioUrl?: string | null;
  onVoiceStateChange?: (state: {
    voiceGeneration: VoiceGenerationRow | null;
    signedAudioUrl: string | null;
  }) => void;
}

function parseWordTimings(raw: unknown): ClientWordTiming[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is ClientWordTiming =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as ClientWordTiming).word === "string" &&
        typeof (item as ClientWordTiming).start === "number" &&
        typeof (item as ClientWordTiming).end === "number"
    )
    .map((item, idx) => ({
      index: typeof item.index === "number" ? item.index : idx,
      word: item.word,
      start: item.start,
      end: item.end,
      confidence: item.confidence,
      source: item.source,
    }));
}

export function StudioVoicePanel({
  videoId,
  scriptText,
  scriptApprovedAt,
  scriptLanguage,
  selectedVoiceId,
  onSelectVoice,
  initialVoiceGeneration = null,
  initialSignedAudioUrl = null,
  onVoiceStateChange,
}: StudioVoicePanelProps) {
  const [languageFilterOverride, setLanguageFilterOverride] = useState<string | null>(null);
  const languageFilter = languageFilterOverride ?? (scriptLanguage || "English");
  const [speechRate, setSpeechRate] = useState<number>(
    initialVoiceGeneration?.speech_rate
      ? Number(initialVoiceGeneration.speech_rate)
      : 1.0
  );
  const [voiceGeneration, setVoiceGeneration] = useState<VoiceGenerationRow | null>(
    initialVoiceGeneration
  );
  const [signedAudioUrl, setSignedAudioUrl] = useState<string | null>(
    initialSignedAudioUrl
  );

  // Preview audio state
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [previewPlayingId, setPreviewPlayingId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewObjectUrlRef = useRef<string | null>(null);

  // Full voiceover playback + active word sync
  const mainAudioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlayingMain, setIsPlayingMain] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);

  // Generation / approval busy & status states
  const [generateBusy, setGenerateBusy] = useState(false);
  const [approveBusy, setApproveBusy] = useState(false);
  const [jobStageLabel, setJobStageLabel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      if (previewObjectUrlRef.current) {
        URL.revokeObjectURL(previewObjectUrlRef.current);
      }
    };
  }, []);

  const availableVoices = useMemo(
    () => VOICE_CATALOG.filter((v) => v.availabilityStatus === "available"),
    []
  );

  const visibleVoices = useMemo(() => {
    if (languageFilter === "All") return availableVoices;
    return availableVoices.filter(
      (v) => v.language.toLowerCase() === languageFilter.toLowerCase()
    );
  }, [availableVoices, languageFilter]);

  const activeVoice: VoiceCatalogEntry =
    getVoiceById(selectedVoiceId) ?? getDefaultVoiceForLanguage(scriptLanguage);

  const clampedRate = Number(
    Math.max(
      activeVoice.supportedControls.minRate,
      Math.min(activeVoice.supportedControls.maxRate, speechRate)
    ).toFixed(2)
  );

  const wordTimings = useMemo(
    () => parseWordTimings(voiceGeneration?.word_timings),
    [voiceGeneration?.word_timings]
  );

  const activeWordIndex = useMemo(() => {
    if (!wordTimings.length) return -1;
    const found = wordTimings.findIndex(
      (w) => currentTimeSec >= w.start && currentTimeSec <= w.end + 0.04
    );
    if (found !== -1) return found;
    // If inside a short pause between words, keep previous word subtle? Return -1 for crispness
    return -1;
  }, [currentTimeSec, wordTimings]);

  const isRtl =
    (voiceGeneration?.language ?? activeVoice.language) === "Urdu" ||
    (voiceGeneration?.language ?? activeVoice.language) === "Arabic";

  const canGenerate = Boolean(videoId && scriptText.trim().length >= 15);

  const stopPreviewAudio = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
    }
    setPreviewPlayingId(null);
  };

  const handlePreviewVoice = async (voice: VoiceCatalogEntry) => {
    setErrorMsg(null);
    if (previewPlayingId === voice.id) {
      stopPreviewAudio();
      return;
    }

    stopPreviewAudio();
    setPreviewLoadingId(voice.id);

    try {
      const rateForVoice = Number(
        Math.max(
          voice.supportedControls.minRate,
          Math.min(voice.supportedControls.maxRate, speechRate)
        ).toFixed(2)
      );
      const response = await fetch("/api/voice/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          voiceId: voice.id,
          speechRate: rateForVoice,
          sampleText: voice.sampleLine,
        }),
      });

      if (!response.ok) {
        const errJson = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errJson?.error ?? "Unable to preview this voice right now.");
      }

      const blob = await response.blob();
      if (previewObjectUrlRef.current) {
        URL.revokeObjectURL(previewObjectUrlRef.current);
      }
      const url = URL.createObjectURL(blob);
      previewObjectUrlRef.current = url;

      const audio = new Audio(url);
      previewAudioRef.current = audio;
      setPreviewPlayingId(voice.id);
      audio.onended = () => setPreviewPlayingId(null);
      audio.onerror = () => {
        setPreviewPlayingId(null);
        setErrorMsg("Browser failed to decode preview audio.");
      };
      await audio.play();
    } catch (err) {
      setPreviewPlayingId(null);
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to play voice preview sample."
      );
    } finally {
      setPreviewLoadingId(null);
    }
  };

  const handleGenerateVoiceover = async (isRegenerate: boolean) => {
    if (!videoId || scriptText.trim().length < 15) {
      setErrorMsg("Generate or enter a complete script (15+ characters) first.");
      return;
    }

    stopPreviewAudio();
    if (mainAudioRef.current) {
      mainAudioRef.current.pause();
      setIsPlayingMain(false);
    }

    setGenerateBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    setJobStageLabel(
      `Synthesizing ${activeVoice.displayName} (${clampedRate.toFixed(2)}x) & extracting word timestamps...`
    );

    try {
      const endpoint = isRegenerate ? "/api/voice/regenerate" : "/api/voice/generate";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId,
          voiceId: activeVoice.id,
          speechRate: clampedRate,
          scriptOverride: scriptText.trim(),
        }),
      });

      const json = (await response.json()) as {
        error?: string;
        voiceGeneration?: VoiceGenerationRow;
        signedAudioUrl?: string;
        metrics?: {
          durationSeconds: number;
          wordCount: number;
          alignmentProvider: string;
        };
      };

      if (!response.ok || !json.voiceGeneration || !json.signedAudioUrl) {
        throw new Error(json.error ?? "Voiceover synthesis failed.");
      }

      setVoiceGeneration(json.voiceGeneration);
      setSignedAudioUrl(json.signedAudioUrl);
      setCurrentTimeSec(0);
      onVoiceStateChange?.({
        voiceGeneration: json.voiceGeneration,
        signedAudioUrl: json.signedAudioUrl,
      });

      setNoticeMsg(
        `Voiceover generated (${json.metrics?.durationSeconds.toFixed(2)}s, ${json.metrics?.wordCount} aligned words via ${json.metrics?.alignmentProvider}) and saved to private storage.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to synthesize AI voiceover."
      );
    } finally {
      setGenerateBusy(false);
      setJobStageLabel(null);
    }
  };

  const handleToggleApproveVoice = async () => {
    if (!voiceGeneration) return;
    setApproveBusy(true);
    setErrorMsg(null);
    try {
      const nextApprove = !voiceGeneration.is_approved;
      const response = await fetch(`/api/voice/assets/${voiceGeneration.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approve: nextApprove }),
      });

      const json = (await response.json()) as {
        error?: string;
        voiceGeneration?: VoiceGenerationRow;
        signedAudioUrl?: string | null;
      };

      if (!response.ok || !json.voiceGeneration) {
        throw new Error(json.error ?? "Unable to update voiceover approval.");
      }

      setVoiceGeneration(json.voiceGeneration);
      if (json.signedAudioUrl) {
        setSignedAudioUrl(json.signedAudioUrl);
      }
      onVoiceStateChange?.({
        voiceGeneration: json.voiceGeneration,
        signedAudioUrl: json.signedAudioUrl ?? signedAudioUrl,
      });
      setNoticeMsg(
        nextApprove
          ? "Voiceover and word-level timing approved and locked in Supabase."
          : "Voiceover approval cleared so you can regenerate."
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Unable to approve voiceover."
      );
    } finally {
      setApproveBusy(false);
    }
  };

  const handleRefreshSignedUrl = async () => {
    if (!voiceGeneration) return;
    try {
      const res = await fetch(`/api/voice/assets/${voiceGeneration.id}`);
      const json = (await res.json()) as { signedAudioUrl?: string };
      if (res.ok && json.signedAudioUrl) {
        setSignedAudioUrl(json.signedAudioUrl);
      }
    } catch {
      // ignore transient error
    }
  };

  const seekToWord = (startSeconds: number) => {
    const audio = mainAudioRef.current;
    if (!audio) return;
    audio.currentTime = startSeconds;
    setCurrentTimeSec(startSeconds);
    void audio.play();
    setIsPlayingMain(true);
  };

  const toggleMainPlayback = async () => {
    const audio = mainAudioRef.current;
    if (!audio) return;
    if (isPlayingMain) {
      audio.pause();
      setIsPlayingMain(false);
    } else {
      await audio.play().catch(async () => {
        await handleRefreshSignedUrl();
      });
      setIsPlayingMain(true);
    }
  };

  return (
    <section
      id="voice-generation-panel"
      className="ss-card rounded-2xl p-5 sm:p-6"
      aria-labelledby="voice-step-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-6 items-center gap-1 rounded-full bg-[#EFF6FF] px-2.5 text-[11px] font-bold text-[#2563EB]">
              <Mic className="h-3 w-3" aria-hidden="true" />
              Step 10 — AI Voice & Timing Engine
            </span>
            {scriptApprovedAt ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-[#059669]">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Script Approved
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                Approve script (Step 9) or generate directly from current draft
              </span>
            )}
          </div>
          <h2 id="voice-step-heading" className="mt-2 text-lg font-bold text-[#111827]">
            AI Voiceover & Real Word-Level Alignment
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Kokoro-82M Neural handles primary English narration; Microsoft Edge Neural TTS handles
            Hindi, Urdu, Spanish, Arabic, French, and German with real acoustic word timestamps.
          </p>
        </div>

        {voiceGeneration?.is_approved ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white shadow-sm">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Voiceover Approved
          </span>
        ) : null}
      </div>

      {/* Feedback Alerts */}
      {errorMsg ? (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-[#B91C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {noticeMsg ? (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-[#065F46]">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{noticeMsg}</span>
        </div>
      ) : null}

      {/* Language Filter Tabs */}
      <div className="mt-4 flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Voice language filter">
        {["All", ...VOICE_LANGUAGES].map((lang) => {
          const active = languageFilter.toLowerCase() === lang.toLowerCase();
          return (
            <button
              key={lang}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setLanguageFilterOverride(lang)}
              className={`min-h-[34px] rounded-full px-3 text-xs font-semibold transition ${
                active
                  ? "bg-[#2563EB] text-white shadow-sm"
                  : "border border-slate-200 bg-[#F8FBFF] text-[#475569] hover:border-[#2563EB] hover:text-[#111827]"
              }`}
            >
              {lang}
            </button>
          );
        })}
      </div>

      {/* Verified Voice Cards Grid */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {visibleVoices.map((voice) => {
          const isSelected = activeVoice.id === voice.id;
          const isPreviewing = previewPlayingId === voice.id;
          const isLoadingPreview = previewLoadingId === voice.id;

          return (
            <div
              key={voice.id}
              onClick={() => onSelectVoice(voice.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectVoice(voice.id);
                }
              }}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              className={`group flex cursor-pointer flex-col justify-between rounded-xl border p-3.5 text-left transition ${
                isSelected
                  ? "border-[#2563EB] bg-[#EFF6FF]/65 ring-2 ring-[#2563EB]/20"
                  : "border-slate-200 bg-white hover:border-[#38BDF8]"
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-[#111827]">
                        {voice.displayName}
                      </span>
                      {isSelected ? (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[#2563EB] px-2 py-0.5 text-[10px] font-bold text-white">
                          <Check className="h-2.5 w-2.5" aria-hidden="true" />
                          Selected
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-[11px] font-medium text-[#64748B]">
                      {voice.accent} • {voice.gender} • {voice.tone}
                    </p>
                  </div>

                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      voice.provider === "kokoro"
                        ? "bg-violet-50 text-[#6D28D9]"
                        : "bg-sky-50 text-[#0369A1]"
                    }`}
                  >
                    {voice.provider === "kokoro" ? "Kokoro-82M" : "Edge Neural"}
                  </span>
                </div>

                <p className="mt-2 line-clamp-2 text-[11px] text-[#475569]">
                  Best for: {voice.bestFor}
                </p>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5">
                <span className="font-mono text-[10px] text-[#64748B]">{voice.voiceId}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectVoice(voice.id);
                    void handlePreviewVoice(voice);
                  }}
                  disabled={isLoadingPreview}
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-[11px] font-semibold text-[#111827] hover:border-[#2563EB] hover:text-[#2563EB] disabled:opacity-60"
                >
                  {isLoadingPreview ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : isPreviewing ? (
                    <Pause className="h-3 w-3 text-[#2563EB]" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-3 w-3 text-[#2563EB]" aria-hidden="true" />
                  )}
                  <span>{isLoadingPreview ? "Loading..." : isPreviewing ? "Stop" : "Preview"}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Speech Speed Slider + Generate / Regenerate CTA */}
      <div className="mt-5 grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-[#F8FBFF] p-4 sm:grid-cols-12 sm:items-center">
        <div className="sm:col-span-6">
          <div className="flex items-center justify-between text-xs">
            <label
              htmlFor="voice-speed-slider"
              className="inline-flex items-center gap-1.5 font-semibold text-[#111827]"
            >
              <Sliders className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
              Speaking Pace
            </label>
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-[#2563EB] shadow-xs">
                {clampedRate.toFixed(2)}x
              </span>
              {clampedRate !== 1.0 ? (
                <button
                  type="button"
                  onClick={() => setSpeechRate(1.0)}
                  className="text-[11px] font-semibold text-[#64748B] hover:text-[#2563EB]"
                >
                  Reset
                </button>
              ) : null}
            </div>
          </div>
          <input
            id="voice-speed-slider"
            type="range"
            min={activeVoice.supportedControls.minRate}
            max={activeVoice.supportedControls.maxRate}
            step={0.05}
            value={clampedRate}
            onChange={(e) => setSpeechRate(Number(e.target.value))}
            className="mt-2 h-2 w-full cursor-pointer accent-[#2563EB]"
          />
          <div className="mt-1 flex justify-between text-[10px] text-[#64748B]">
            <span>{activeVoice.supportedControls.minRate}x Slower</span>
            <span>1.00x Natural</span>
            <span>{activeVoice.supportedControls.maxRate}x Fast</span>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:col-span-6 sm:items-end">
          <button
            type="button"
            disabled={!canGenerate || generateBusy}
            onClick={() => void handleGenerateVoiceover(Boolean(voiceGeneration))}
            className="ss-gradient-bg ss-pill-glow inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-55 sm:w-auto"
          >
            {generateBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : voiceGeneration ? (
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {generateBusy
                ? "Synthesizing Voiceover..."
                : voiceGeneration
                  ? "Regenerate Voiceover"
                  : "Generate AI Voiceover"}
            </span>
          </button>
          {!canGenerate ? (
            <span className="text-[11px] text-[#64748B]">
              Generate an AI script first to unlock full voiceover synthesis.
            </span>
          ) : null}
        </div>
      </div>

      {generateBusy && jobStageLabel ? (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs font-medium text-[#1D4ED8]">
          <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
          <span>{jobStageLabel}</span>
        </div>
      ) : null}

      {/* Generated Voiceover Result + Word-Timing Synchronized Playback */}
      {voiceGeneration ? (
        <div className="mt-5 space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-[#111827]">
                <Mic className="h-3 w-3 text-[#2563EB]" aria-hidden="true" />
                {voiceGeneration.voice_name}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-[#475569]">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {voiceGeneration.duration_seconds
                  ? `${Number(voiceGeneration.duration_seconds).toFixed(2)}s`
                  : "Pending"}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 font-mono text-[10px] font-semibold text-[#475569]">
                {voiceGeneration.sample_rate ?? 24000} Hz •{" "}
                {voiceGeneration.file_size_bytes
                  ? `${Math.round(voiceGeneration.file_size_bytes / 1024)} KB`
                  : "0 KB"}{" "}
                • {voiceGeneration.audio_format.toUpperCase()}
              </span>
              <span
                className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
                  voiceGeneration.alignment_status === "completed"
                    ? "bg-emerald-50 text-[#059669]"
                    : voiceGeneration.alignment_status === "review_required"
                      ? "bg-amber-50 text-amber-800"
                      : voiceGeneration.alignment_status === "failed"
                        ? "bg-red-50 text-[#DC2626]"
                        : "bg-slate-100 text-[#475569]"
                }`}
              >
                Alignment: {voiceGeneration.alignment_status} ({voiceGeneration.word_count} words)
              </span>
            </div>

            {voiceGeneration.alignment_provider ? (
              <span className="font-mono text-[10px] text-[#64748B]">
                Aligned by {voiceGeneration.alignment_provider}
              </span>
            ) : null}
          </div>

          {voiceGeneration.validation_warnings.length > 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900">
              {voiceGeneration.validation_warnings.join(" • ")}
            </div>
          ) : null}

          {signedAudioUrl ? (
            <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-[#F8FBFF] p-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => void toggleMainPlayback()}
                className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#2563EB] px-4 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                {isPlayingMain ? (
                  <>
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Play Sync</span>
                  </>
                )}
              </button>

              <audio
                ref={mainAudioRef}
                controls
                preload="metadata"
                src={signedAudioUrl}
                onPlay={() => setIsPlayingMain(true)}
                onPause={() => setIsPlayingMain(false)}
                onEnded={() => {
                  setIsPlayingMain(false);
                  setCurrentTimeSec(0);
                }}
                onTimeUpdate={(e) => setCurrentTimeSec(e.currentTarget.currentTime)}
                onError={() => void handleRefreshSignedUrl()}
                className="h-10 w-full"
              />
            </div>
          ) : null}

          {/* Synchronized Word-Timing Interactive Transcript */}
          {wordTimings.length > 0 ? (
            <div>
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                  Synchronized Word-Level Timestamps (click any word to jump)
                </p>
                <span className="font-mono text-[11px] text-[#475569]">
                  {currentTimeSec.toFixed(2)}s /{" "}
                  {Number(voiceGeneration.duration_seconds ?? 0).toFixed(2)}s
                </span>
              </div>
              <div
                dir={isRtl ? "rtl" : "ltr"}
                className="mt-2 flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-[#F8FBFF] p-3 text-sm leading-relaxed"
              >
                {wordTimings.map((wt, idx) => {
                  const isActive = idx === activeWordIndex;
                  const isSpoken = currentTimeSec > wt.end && activeWordIndex !== -1;
                  return (
                    <button
                      key={`${wt.index}-${wt.start}`}
                      type="button"
                      title={`${wt.start.toFixed(2)}s → ${wt.end.toFixed(2)}s`}
                      onClick={() => seekToWord(wt.start)}
                      className={`rounded-md px-1.5 py-0.5 text-left transition ${
                        isActive
                          ? "bg-gradient-to-r from-[#2563EB] to-[#8B5CF6] font-bold text-white shadow-xs"
                          : isSpoken
                            ? "bg-blue-100/70 text-[#1E3A8A]"
                            : "bg-white text-[#111827] hover:bg-blue-50"
                      }`}
                    >
                      {wt.word}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Voiceover Approval Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <p className="text-xs text-[#64748B]">
              {voiceGeneration.is_approved && voiceGeneration.approved_at
                ? `Approved on ${new Date(voiceGeneration.approved_at).toLocaleString()}. Ready for audio mix & animated captions.`
                : "Listen to the synchronized voiceover above, then approve it to lock audio timings."}
            </p>

            <button
              type="button"
              disabled={approveBusy || voiceGeneration.alignment_status === "failed"}
              onClick={() => void handleToggleApproveVoice()}
              className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full px-5 text-xs font-bold transition ${
                voiceGeneration.is_approved
                  ? "border border-emerald-300 bg-emerald-50 text-[#047857] hover:bg-emerald-100"
                  : "bg-[#059669] text-white hover:bg-[#047857]"
              } disabled:opacity-55`}
            >
              {approveBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {voiceGeneration.is_approved ? "Approved (Click to Unlock)" : "Approve Voiceover"}
              </span>
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
