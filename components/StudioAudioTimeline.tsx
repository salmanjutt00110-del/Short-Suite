"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { SFX_CATEGORIES, STUDIO_SFX_CATALOG, type SfxKey } from "@/config/sfx";
import type { GeneratedSfxCue } from "@/lib/audio/sfx-automation";
import type { CaptionSegment } from "@/types/shortsuite";

interface SceneSpan {
  sceneNumber: number;
  durationSeconds: number;
}

interface StudioAudioTimelineProps {
  audioSrc: string | null;
  totalDurationSeconds: number;
  currentTimeSeconds: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onSeek: (seconds: number) => void;
  scenes?: readonly SceneSpan[];
  segments?: readonly CaptionSegment[];
  sfxCues: readonly GeneratedSfxCue[];
  musicMuted: boolean;
  onToggleMusicMute: () => void;
  sfxMuted: boolean;
  onToggleSfxMute: () => void;
  onAuditionSfx: (sfxKey: SfxKey) => void;
  onUpdateSfxCue: (index: number, patch: Partial<GeneratedSfxCue>) => void;
  onRemoveSfxCue: (index: number) => void;
  onRestoreAiSfx: () => void;
  hasMusicSelected: boolean;
}

const BAR_COUNT = 84;

export function StudioAudioTimeline({
  audioSrc,
  totalDurationSeconds,
  currentTimeSeconds,
  isPlaying,
  onTogglePlay,
  onSeek,
  scenes = [],
  segments = [],
  sfxCues,
  musicMuted,
  onToggleMusicMute,
  sfxMuted,
  onToggleSfxMute,
  onAuditionSfx,
  onUpdateSfxCue,
  onRemoveSfxCue,
  onRestoreAiSfx,
  hasMusicSelected,
}: StudioAudioTimelineProps) {
  const [zoom, setZoom] = useState<1 | 2 | 4>(1);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [waveformStatus, setWaveformStatus] = useState<"idle" | "decoding" | "ready" | "unavailable">("idle");
  const [selectedCueIdx, setSelectedCueIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!audioSrc) {
      return;
    }

    let cancelled = false;
    const AudioCtx =
      typeof window !== "undefined"
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;

    if (!AudioCtx) {
      return;
    }

    Promise.resolve().then(() => {
      if (!cancelled) setWaveformStatus("decoding");
    });

    fetch(audioSrc)
      .then((res) => {
        if (!res.ok) throw new Error("fetch failed");
        return res.arrayBuffer();
      })
      .then((arrayBuffer) => {
        const ctx = new AudioCtx();
        return ctx
          .decodeAudioData(arrayBuffer)
          .then((decoded) => {
            const channel = decoded.getChannelData(0);
            const blockSize = Math.max(1, Math.floor(channel.length / BAR_COUNT));
            const peaks: number[] = [];
            let globalMax = 0.01;
            for (let b = 0; b < BAR_COUNT; b++) {
              const start = b * blockSize;
              const end = Math.min(channel.length, start + blockSize);
              let sumSq = 0;
              for (let i = start; i < end; i++) {
                const v = channel[i] ?? 0;
                sumSq += v * v;
              }
              const rms = Math.sqrt(sumSq / Math.max(1, end - start));
              if (rms > globalMax) globalMax = rms;
              peaks.push(rms);
            }
            const normalized = peaks.map((p) =>
              Number(Math.max(0.08, Math.min(1, p / globalMax)).toFixed(3))
            );
            if (!cancelled) {
              setWaveformPeaks(normalized);
              setWaveformStatus("ready");
            }
          })
          .finally(() => {
            void ctx.close().catch(() => {});
          });
      })
      .catch(() => {
        if (!cancelled) {
          setWaveformPeaks([]);
          setWaveformStatus("unavailable");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [audioSrc]);

  const safeDur = Math.max(1, totalDurationSeconds);
  const playheadPct = Math.max(0, Math.min(100, (currentTimeSeconds / safeDur) * 100));

  const timedScenes = useMemo(() => {
    if (scenes.length === 0) return [];
    const totalDecl = scenes.reduce((a, s) => a + Math.max(0.5, s.durationSeconds), 0);
    let cursor = 0;
    return scenes.map((sc, idx) => {
      const span = (Math.max(0.5, sc.durationSeconds) / Math.max(1, totalDecl)) * safeDur;
      const start = cursor;
      const end = idx === scenes.length - 1 ? safeDur : Math.min(safeDur, cursor + span);
      cursor = end;
      return {
        sceneNumber: sc.sceneNumber,
        leftPct: (start / safeDur) * 100,
        widthPct: Math.max(2, ((end - start) / safeDur) * 100),
      };
    });
  }, [scenes, safeDur]);

  const selectedCue =
    selectedCueIdx !== null && sfxCues[selectedCueIdx] ? sfxCues[selectedCueIdx]! : null;

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-[#F8FBFF] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!audioSrc}
            onClick={onTogglePlay}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#4A6CF7] text-white shadow-sm disabled:opacity-40"
            aria-label={isPlaying ? "Pause timeline" : "Play timeline"}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>
          <span className="font-mono text-xs font-bold text-[#111827]">
            {currentTimeSeconds.toFixed(2)}s / {safeDur.toFixed(2)}s
          </span>
          <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold text-[#475569] border border-slate-200">
            {waveformStatus === "ready"
              ? `Real PCM Waveform (${waveformPeaks.length} RMS bands)`
              : waveformStatus === "decoding"
              ? "Decoding audio waveform..."
              : "Audio Waveform Standby"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleMusicMute}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
              musicMuted
                ? "border-slate-200 bg-white text-slate-500"
                : "border-emerald-200 bg-emerald-50 text-emerald-700"
            }`}
          >
            {musicMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
            {musicMuted ? "Music Muted" : "Music On"}
          </button>
          <button
            type="button"
            onClick={onToggleSfxMute}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
              sfxMuted
                ? "border-slate-200 bg-white text-slate-500"
                : "border-[#7C3AED]/30 bg-[#F5F3FF] text-[#6D28D9]"
            }`}
          >
            {sfxMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
            {sfxMuted ? "SFX Muted" : "SFX On"}
          </button>
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setZoom((z) => (z === 4 ? 2 : 1))}
              className="p-1 text-slate-600 hover:text-[#111827]"
              title="Zoom out timeline"
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <span className="px-1.5 font-mono font-bold text-[#111827]">{zoom}×</span>
            <button
              type="button"
              onClick={() => setZoom((z) => (z === 1 ? 2 : 4))}
              className="p-1 text-slate-600 hover:text-[#111827]"
              title="Zoom in timeline"
            >
              <ZoomIn className="h-3 w-3" />
            </button>
          </div>
          <button
            type="button"
            onClick={onRestoreAiSfx}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#334155] hover:border-[#4A6CF7]"
          >
            <RotateCcw className="h-3 w-3" />
            Restore AI Cues
          </button>
        </div>
      </div>

      {/* Scrollable multi-track timeline container */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-3">
        <div
          style={{ width: `${zoom * 100}%`, minWidth: "100%" }}
          className="relative space-y-2 select-none"
        >
          {/* Playhead line */}
          <div
            style={{ left: `${playheadPct}%` }}
            className="pointer-events-none absolute top-0 bottom-0 z-20 w-0.5 bg-[#EF4444]"
          />

          {/* Track 1: Click-to-seek Real Voiceover Waveform */}
          <div>
            <div className="mb-0.5 flex items-center justify-between text-[10px] font-semibold text-[#475569]">
              <span>Track 1 — Approved Voiceover Audio</span>
              <span>Click anywhere on waveform to seek</span>
            </div>
            <div
              role="slider"
              tabIndex={0}
              aria-label="Seek timeline waveform"
              aria-valuemin={0}
              aria-valuemax={safeDur}
              aria-valuenow={Number(currentTimeSeconds.toFixed(2))}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                onSeek(Number((pct * safeDur).toFixed(2)));
              }}
              className="flex h-11 cursor-pointer items-center gap-[2px] rounded-lg border border-slate-200 bg-[#0F172A] px-1.5"
            >
              {waveformPeaks.length > 0 ? (
                waveformPeaks.map((amp, idx) => {
                  const pctPos = ((idx + 0.5) / waveformPeaks.length) * 100;
                  const passed = pctPos <= playheadPct;
                  return (
                    <div
                      key={idx}
                      style={{ height: `${Math.round(amp * 82)}%` }}
                      className={`flex-1 rounded-full transition-colors ${
                        passed ? "bg-[#38BDF8]" : "bg-[#64748B]/75"
                      }`}
                    />
                  );
                })
              ) : (
                <div className="flex w-full items-center justify-center text-[10px] font-medium text-slate-400">
                  {audioSrc
                    ? "Generate voiceover or load signed mix to display decoded PCM amplitude."
                    : "Awaiting voiceover stream."}
                </div>
              )}
            </div>
          </div>

          {/* Track 2: Scene Boundaries */}
          {timedScenes.length > 0 ? (
            <div>
              <div className="mb-0.5 text-[10px] font-semibold text-[#475569]">
                Track 2 — Visual Scene Boundaries ({timedScenes.length} cuts)
              </div>
              <div className="relative h-6 rounded-md bg-slate-100">
                {timedScenes.map((sc) => (
                  <button
                    key={sc.sceneNumber}
                    type="button"
                    onClick={() => onSeek(Number(((sc.leftPct / 100) * safeDur).toFixed(2)))}
                    style={{ left: `${sc.leftPct}%`, width: `${sc.widthPct}%` }}
                    className="absolute top-0.5 bottom-0.5 overflow-hidden truncate rounded border border-[#2563EB]/30 bg-[#DCEEFF] px-1 text-[10px] font-bold text-[#1E40AF] hover:bg-[#BFDBFE]"
                  >
                    S{sc.sceneNumber}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Track 3: Synced Caption Blocks */}
          {segments.length > 0 ? (
            <div>
              <div className="mb-0.5 text-[10px] font-semibold text-[#475569]">
                Track 3 — Caption Word/Segment Timing ({segments.length} segments)
              </div>
              <div className="relative h-6 rounded-md bg-slate-100">
                {segments.map((seg) => {
                  const leftPct = (seg.startSeconds / safeDur) * 100;
                  const widthPct = Math.max(
                    1.5,
                    ((seg.endSeconds - seg.startSeconds) / safeDur) * 100
                  );
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => onSeek(seg.startSeconds)}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      title={`${seg.text} (${seg.startSeconds.toFixed(2)}s–${seg.endSeconds.toFixed(2)}s)`}
                      className="absolute top-0.5 bottom-0.5 overflow-hidden truncate rounded border border-violet-300 bg-violet-100 px-1 text-[9px] font-semibold text-violet-900 hover:bg-violet-200"
                    >
                      {seg.text}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Track 4: Background Music Bed */}
          <div>
            <div className="mb-0.5 text-[10px] font-semibold text-[#475569]">
              Track 4 — Background Music ({hasMusicSelected && !musicMuted ? "Dynamic Ducking Active" : "Muted / None"})
            </div>
            <div
              className={`flex h-5 items-center rounded-md px-2 text-[10px] font-semibold ${
                hasMusicSelected && !musicMuted
                  ? "border border-emerald-300 bg-emerald-50 text-emerald-800"
                  : "border border-dashed border-slate-200 bg-slate-50 text-slate-400"
              }`}
            >
              {hasMusicSelected && !musicMuted
                ? "Verified music track ducked dynamically under speech intervals"
                : "No active music bed"}
            </div>
          </div>

          {/* Track 5: Interactive SFX Cue Pins */}
          <div>
            <div className="mb-0.5 text-[10px] font-semibold text-[#475569]">
              Track 5 — Context-Aware SFX Cues ({sfxCues.length})
            </div>
            <div className="relative h-7 rounded-md border border-slate-200 bg-slate-50">
              {sfxCues.map((cue, idx) => {
                const leftPct = (cue.startSeconds / safeDur) * 100;
                const widthPct = Math.max(
                  3.2,
                  ((cue.endSeconds - cue.startSeconds) / safeDur) * 100
                );
                const selected = selectedCueIdx === idx;
                return (
                  <button
                    key={`${cue.sfxKey}-${cue.startSeconds}-${idx}`}
                    type="button"
                    onClick={() => {
                      setSelectedCueIdx(idx);
                      onSeek(cue.startSeconds);
                      onAuditionSfx(cue.sfxKey);
                    }}
                    style={{ left: `${Math.min(96, leftPct)}%`, width: `${Math.min(18, widthPct)}%` }}
                    title={`${cue.sfxKey} at ${cue.startSeconds.toFixed(2)}s — ${cue.reason}`}
                    className={`absolute top-0.5 bottom-0.5 overflow-hidden truncate rounded px-1.5 text-[10px] font-bold transition ${
                      selected
                        ? "bg-[#7C3AED] text-white ring-2 ring-[#7C3AED]/30"
                        : sfxMuted
                        ? "bg-slate-200 text-slate-500"
                        : "border border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200"
                    }`}
                  >
                    {cue.sfxKey}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Selected Cue Inspector */}
      {selectedCue && selectedCueIdx !== null ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#7C3AED]/25 bg-white px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-[#6D28D9]">Editing Cue @ {selectedCue.startSeconds.toFixed(2)}s:</span>
            <select
              aria-label="Swap SFX cue sound"
              value={selectedCue.sfxKey}
              onChange={(e) => {
                const next = e.target.value as SfxKey;
                onUpdateSfxCue(selectedCueIdx, { sfxKey: next });
                onAuditionSfx(next);
              }}
              className="rounded border border-slate-200 px-2 py-1 text-xs font-semibold text-[#111827]"
            >
              {SFX_CATEGORIES.map((cat) => (
                <optgroup key={cat.id} label={cat.label}>
                  {STUDIO_SFX_CATALOG.filter((s) => s.category === cat.id).map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.name} ({s.durationSeconds}s)
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                onUpdateSfxCue(selectedCueIdx, {
                  startSeconds: Math.max(0, Number((selectedCue.startSeconds - 0.1).toFixed(2))),
                })
              }
              className="rounded border border-slate-200 px-2 py-0.5 font-mono text-[11px] hover:bg-slate-50"
            >
              -0.1s
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateSfxCue(selectedCueIdx, {
                  startSeconds: Math.min(safeDur - 0.1, Number((selectedCue.startSeconds + 0.1).toFixed(2))),
                })
              }
              className="rounded border border-slate-200 px-2 py-0.5 font-mono text-[11px] hover:bg-slate-50"
            >
              +0.1s
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-[#475569]">Vol {Math.round(selectedCue.volume * 100)}%</span>
            <input
              type="range"
              aria-label="Cue volume"
              min={0.08}
              max={0.75}
              step={0.02}
              value={selectedCue.volume}
              onChange={(e) => onUpdateSfxCue(selectedCueIdx, { volume: Number(e.target.value) })}
              className="w-20 accent-[#7C3AED]"
            />
            <button
              type="button"
              onClick={() => {
                onRemoveSfxCue(selectedCueIdx);
                setSelectedCueIdx(null);
              }}
              className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700"
            >
              <Trash2 className="inline h-3 w-3 mr-0.5" />
              Remove
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
