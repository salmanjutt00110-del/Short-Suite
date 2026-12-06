"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Columns2, Palette, Pause, Play, Sparkles } from "lucide-react";
import { CaptionPreviewRenderer } from "@/components/CaptionPreviewRenderer";
import {
  CAPTION_PRESET_GROUPS,
  CAPTION_STYLES,
  resolveCaptionStyleSpec,
} from "@/config/captions";
import type {
  CaptionPositionZone,
  CaptionPresetGroupId,
  CaptionSegment,
  CaptionStyleId,
} from "@/types/shortsuite";

export const HIGHLIGHT_COLOR_SWATCHES = [
  { id: "default", label: "Style default", hex: null },
  { id: "yellow", label: "Yellow", hex: "#FACC15" },
  { id: "green", label: "Green", hex: "#22C55E" },
  { id: "cyan", label: "Cyan", hex: "#06B6D4" },
  { id: "purple", label: "Purple", hex: "#A855F7" },
  { id: "pink", label: "Pink", hex: "#EC4899" },
  { id: "red", label: "Red", hex: "#EF4444" },
  { id: "white", label: "White", hex: "#FFFFFF" },
] as const;

const NEW_PRESET_IDS = new Set<CaptionStyleId>([
  "aurora-gradient",
  "laser-highlight",
  "pop-burst",
  "highlight-sweep",
  "cinematic-wordflow",
  "luxe-motion",
  "3d-extrude",
  "chrome-metal",
  "liquid-reveal",
  "typewriter-cinematic",
  "mask-reveal-pro",
  "split-motion",
]);

const SAMPLE_SEGMENT: CaptionSegment = {
  id: "sample-discipline",
  index: 0,
  startSeconds: 0,
  endSeconds: 2.35,
  text: "DISCIPLINE BEATS MOTIVATION",
  direction: "ltr",
  words: [
    { word: "DISCIPLINE", startSeconds: 0.0, endSeconds: 0.65, isHighlight: false },
    { word: "BEATS", startSeconds: 0.65, endSeconds: 1.25, isHighlight: false },
    { word: "MOTIVATION", startSeconds: 1.25, endSeconds: 2.25, isHighlight: true },
  ],
  highlightIndices: [2],
};

function AnimatedCardThumb({
  styleId,
  highlightColor,
  globalPlaying,
  activeWordIndex,
  loopKey,
  fontSizePx,
  outlineStrength,
  glowStrength,
  shadowStrength,
}: {
  styleId: CaptionStyleId;
  highlightColor: string | null;
  globalPlaying: boolean;
  activeWordIndex: number;
  loopKey: number;
  fontSizePx: number;
  outlineStrength: number;
  glowStrength: number;
  shadowStrength: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      ([entry]) => setVisible(Boolean(entry?.isIntersecting)),
      { threshold: 0.1 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const animateNow = globalPlaying && visible;

  return (
    <div
      ref={ref}
      className="relative flex min-h-[78px] items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#090D16] px-2.5 py-3 shadow-inner"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(56,189,248,0.12),transparent_65%)]" />
      <CaptionPreviewRenderer
        key={`${styleId}-${animateNow ? loopKey : "paused"}`}
        styleId={styleId}
        segment={SAMPLE_SEGMENT}
        activeWordIndex={animateNow ? activeWordIndex : 2}
        highlightColorOverride={highlightColor}
        fontSizePx={fontSizePx}
        outlineStrength={outlineStrength}
        glowStrength={glowStrength}
        shadowStrength={shadowStrength}
        compact
        animate={animateNow}
      />
    </div>
  );
}

interface AnimatedCaptionGalleryProps {
  selectedStyleId: CaptionStyleId;
  onSelectStyle: (styleId: CaptionStyleId) => void;
  highlightColor: string | null;
  onChangeHighlightColor: (hex: string | null) => void;
  fontSizePx?: number;
  positionZone?: CaptionPositionZone;
  outlineStrength?: number;
  glowStrength?: number;
  shadowStrength?: number;
  animationSpeed?: "slow" | "normal" | "snappy";
}

export function AnimatedCaptionGallery({
  selectedStyleId,
  onSelectStyle,
  highlightColor,
  onChangeHighlightColor,
  fontSizePx = 56,
  positionZone = "lower-third",
  outlineStrength = 1.0,
  glowStrength = 1.0,
  shadowStrength = 1.0,
  animationSpeed = "normal",
}: AnimatedCaptionGalleryProps) {
  const [groupFilter, setGroupFilter] = useState<"all" | CaptionPresetGroupId>("all");
  const [showAll30, setShowAll30] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [compareMode, setCompareMode] = useState(false);
  const [compareStyleId, setCompareStyleId] = useState<CaptionStyleId>("chrome-metal");

  // Synchronized timing loop (DISCIPLINE -> BEATS -> MOTIVATION -> reset every ~2.6s)
  const [tickIndex, setTickIndex] = useState(0);
  useEffect(() => {
    if (!isPlaying) return;
    const speedMs = animationSpeed === "snappy" ? 450 : animationSpeed === "slow" ? 850 : 620;
    const timer = setInterval(() => {
      setTickIndex((t) => t + 1);
    }, speedMs);
    return () => clearInterval(timer);
  }, [isPlaying, animationSpeed]);

  const activeWordIndex = tickIndex % 4 === 3 ? -1 : tickIndex % 4;
  const loopCycle = Math.floor(tickIndex / 4);

  const curSpec = resolveCaptionStyleSpec(selectedStyleId);

  const visibleStyles = useMemo(() => {
    const filtered =
      groupFilter === "all"
        ? CAPTION_STYLES
        : CAPTION_STYLES.filter((s) => s.groupId === groupFilter);
    if (showAll30 || groupFilter !== "all") return filtered;
    // Show first 12 diverse styles cleanly initially, always keeping selected style visible
    const top12 = filtered.slice(0, 12);
    if (!top12.some((s) => s.id === selectedStyleId)) {
      const sel = filtered.find((s) => s.id === selectedStyleId);
      if (sel) return [...top12.slice(0, 11), sel];
    }
    return top12;
  }, [groupFilter, showAll30, selectedStyleId]);

  const isCustomHex =
    Boolean(highlightColor) &&
    !HIGHLIGHT_COLOR_SWATCHES.some((s) => s.hex?.toLowerCase() === highlightColor?.toLowerCase());

  return (
    <div className="space-y-5">
      {/* Live Stage Full Preview (Single or Compare Side-by-Side) */}
      <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 lg:grid-cols-12">
        <div className="flex flex-col justify-between space-y-3 lg:col-span-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-[11px] font-bold text-[#3730A3]">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Live Transparent Stage
              </span>
              <span className="rounded-full border border-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-[#475569]">
                {curSpec.groupLabel}
              </span>
            </div>
            <h3 className="mt-2 text-lg font-extrabold text-[#111827]">{curSpec.name}</h3>
            <p className="mt-1 text-xs leading-relaxed text-[#475569]">{curSpec.lookSummary}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-slate-200 bg-[#F8FBFF] px-3.5 text-xs font-semibold text-[#111827] hover:border-[#2563EB]"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {isPlaying ? "Pause Preview" : "Play Preview"}
            </button>
            <button
              type="button"
              onClick={() => setCompareMode((m) => !m)}
              aria-pressed={compareMode}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition ${
                compareMode
                  ? "border-[#7C3AED] bg-[#F5F3FF] text-[#6D28D9]"
                  : "border-slate-200 bg-white text-[#334155] hover:border-[#7C3AED]/40"
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
              {compareMode ? "Hide Comparison" : "Compare Styles"}
            </button>
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className={compareMode ? "grid grid-cols-1 gap-3 sm:grid-cols-2" : "flex justify-center"}>
            {(compareMode ? ([selectedStyleId, compareStyleId] as const) : ([selectedStyleId] as const)).map(
              (pid, idx) => {
                const pSpec = resolveCaptionStyleSpec(pid);
                return (
                  <div
                    key={`${pid}-${idx}`}
                    className={`relative flex aspect-[16/10] w-full flex-col justify-between overflow-hidden rounded-2xl border-2 bg-gradient-to-b from-[#0F172A] via-[#1E293B] to-[#0B1120] p-4 shadow-md ${
                      idx === 1 ? "border-[#7C3AED]/60" : "max-w-md border-[#2563EB]/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-slate-300">
                      <span>{compareMode ? (idx === 0 ? `SELECTED: ${pSpec.name}` : `COMPARE: ${pSpec.name}`) : `9:16 OVERLAY • ${pSpec.name.toUpperCase()}`}</span>
                      {compareMode && idx === 1 ? (
                        <button
                          type="button"
                          onClick={() => onSelectStyle(pid)}
                          className="rounded-full bg-[#7C3AED] px-2 py-0.5 text-[10px] text-white"
                        >
                          Use This
                        </button>
                      ) : null}
                    </div>
                    <div
                      className={`flex flex-1 flex-col items-center px-2 ${
                        positionZone === "upper-mid"
                          ? "justify-start pt-3"
                          : positionZone === "center"
                          ? "justify-center"
                          : "justify-end pb-3"
                      }`}
                    >
                      <CaptionPreviewRenderer
                        key={`stage-${idx}-${pid}-${isPlaying ? loopCycle : "p"}`}
                        styleId={pid}
                        segment={SAMPLE_SEGMENT}
                        activeWordIndex={isPlaying ? activeWordIndex : 2}
                        highlightColorOverride={highlightColor}
                        fontSizePx={fontSizePx}
                        outlineStrength={outlineStrength}
                        glowStrength={glowStrength}
                        shadowStrength={shadowStrength}
                        animationSpeed={animationSpeed}
                        liveStage
                        animate={isPlaying}
                      />
                    </div>
                  </div>
                );
              }
            )}
          </div>
        </div>
      </div>

      {/* Group Filter Pills + Show All 30 / Fewer Toggle */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="ss-no-scrollbar -mx-1 flex flex-nowrap items-center gap-1.5 overflow-x-auto px-1 pb-0.5 sm:mx-0 sm:flex-wrap sm:px-0">
          <button
            type="button"
            onClick={() => setGroupFilter("all")}
            className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-semibold transition ${
              groupFilter === "all"
                ? "bg-[#2563EB] text-white shadow-xs"
                : "border border-slate-200 bg-white text-[#475569] hover:border-[#2563EB]/40"
            }`}
          >
            Featured ({CAPTION_STYLES.length})
          </button>
          {CAPTION_PRESET_GROUPS.map((grp) => (
            <button
              key={grp.id}
              type="button"
              onClick={() => setGroupFilter(grp.id)}
              className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                groupFilter === grp.id
                  ? "bg-[#2563EB] text-white shadow-xs"
                  : "border border-slate-200 bg-white text-[#475569] hover:border-[#2563EB]/40"
              }`}
            >
              {grp.label}
            </button>
          ))}
        </div>

        {groupFilter === "all" ? (
          <button
            type="button"
            onClick={() => setShowAll30((prev) => !prev)}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#2563EB]/30 bg-[#EFF6FF] px-3.5 text-xs font-bold text-[#1E40AF] hover:bg-[#DBEAFE]"
          >
            {showAll30 ? "Show fewer styles" : `Show all ${CAPTION_STYLES.length} styles`}
          </button>
        ) : null}
      </div>

      {/* 3-Column Animated Caption Thumbnails Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visibleStyles.map((style) => {
          const isSelected = selectedStyleId === style.id;
          const isNew = NEW_PRESET_IDS.has(style.id);
          return (
            <div
              key={style.id}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              onClick={() => onSelectStyle(style.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectStyle(style.id);
                }
              }}
              className={`group flex cursor-pointer flex-col justify-between rounded-2xl border p-3 text-left transition-all ${
                isSelected
                  ? "border-[#2563EB] bg-white shadow-md ring-2 ring-[#2563EB]/25"
                  : "border-slate-200 bg-white hover:border-[#2563EB]/45 hover:shadow-xs"
              }`}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-xs font-bold text-[#111827]">{style.name}</span>
                  {isNew ? (
                    <span className="rounded bg-gradient-to-r from-[#2563EB] to-[#7C3AED] px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-white">
                      NEW
                    </span>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {compareMode && !isSelected ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCompareStyleId(style.id);
                      }}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        compareStyleId === style.id
                          ? "bg-[#7C3AED] text-white"
                          : "border border-slate-200 bg-slate-50 text-[#475569]"
                      }`}
                    >
                      {compareStyleId === style.id ? "Comparing" : "Compare"}
                    </button>
                  ) : null}
                  {isSelected ? (
                    <span className="inline-flex h-5 items-center gap-0.5 rounded-full bg-[#2563EB] px-2 text-[10px] font-bold text-white">
                      <Check className="h-3 w-3" aria-hidden="true" />
                      Selected
                    </span>
                  ) : null}
                </div>
              </div>

              <AnimatedCardThumb
                styleId={style.id}
                highlightColor={highlightColor}
                globalPlaying={isPlaying}
                activeWordIndex={activeWordIndex}
                loopKey={loopCycle}
                fontSizePx={fontSizePx}
                outlineStrength={outlineStrength}
                glowStrength={glowStrength}
                shadowStrength={shadowStrength}
              />

              <p className="mt-2 line-clamp-1 text-[11px] text-[#64748B]">{style.lookSummary}</p>
            </div>
          );
        })}
      </div>

      {/* Highlight Colour Palette Controls */}
      <div className="rounded-2xl border border-slate-200 bg-[#F8FBFF] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#111827]">
            <Palette className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
            Highlight Colour
          </div>
          <span className="text-[11px] text-[#475569]">
            Preserves active preset stroke, glow, shadow, and kinetic timing
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {HIGHLIGHT_COLOR_SWATCHES.map((swatch) => {
            const active =
              swatch.hex === null
                ? !highlightColor
                : highlightColor?.toLowerCase() === swatch.hex.toLowerCase();
            return (
              <button
                key={swatch.id}
                type="button"
                onClick={() => onChangeHighlightColor(swatch.hex)}
                aria-pressed={active}
                className={`inline-flex min-h-[36px] items-center gap-2 rounded-full border px-3 text-xs font-semibold transition ${
                  active
                    ? "border-[#2563EB] bg-white text-[#111827] ring-2 ring-[#2563EB]/20"
                    : "border-slate-200 bg-white/80 text-[#475569] hover:border-slate-300"
                }`}
              >
                <span
                  className="h-3.5 w-3.5 rounded-full border border-slate-300"
                  style={{
                    background: swatch.hex ?? curSpec.highlightColor,
                  }}
                />
                {swatch.label}
              </button>
            );
          })}

          <label
            className={`inline-flex min-h-[36px] cursor-pointer items-center gap-2 rounded-full border px-3 text-xs font-semibold transition ${
              isCustomHex
                ? "border-[#2563EB] bg-white text-[#111827] ring-2 ring-[#2563EB]/20"
                : "border-slate-200 bg-white/80 text-[#475569] hover:border-slate-300"
            }`}
          >
            <input
              type="color"
              aria-label="Custom highlight colour"
              value={highlightColor ?? curSpec.highlightColor}
              onChange={(e) => onChangeHighlightColor(e.target.value.toUpperCase())}
              className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
            />
            Custom {isCustomHex && highlightColor ? `(${highlightColor})` : ""}
          </label>
        </div>
      </div>
    </div>
  );
}
