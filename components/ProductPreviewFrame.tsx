"use client";

import { useState } from "react";
import { motion } from "motion/react";
import {
  FileText,
  Mic,
  Image as ImageIcon,
  Music2,
  Download,
  Play,
  Volume2,
  Maximize2,
  Smartphone,
} from "lucide-react";
import { MVP_CATEGORIES } from "@/config/categories";
import { CAPTION_STYLES } from "@/config/captions";
import { CaptionPreviewRenderer } from "@/components/CaptionPreviewRenderer";
import type { CaptionStyleId } from "@/types/shortsuite";

type StageId = "script" | "voiceover" | "visuals" | "captions" | "music" | "export";

const LEFT_STAGES: readonly { id: StageId; label: string; icon: "script" | "voice" | "visuals" }[] = [
  { id: "script", label: "AI Script", icon: "script" },
  { id: "voiceover", label: "Voiceover", icon: "voice" },
  { id: "visuals", label: "Visuals", icon: "visuals" },
];

const RIGHT_STAGES: readonly { id: StageId; label: string; icon: "captions" | "music" | "export" }[] = [
  { id: "captions", label: "Captions", icon: "captions" },
  { id: "music", label: "Music & SFX", icon: "music" },
  { id: "export", label: "Export MP4", icon: "export" },
];

function StageIcon({ kind }: { kind: "script" | "voice" | "visuals" | "captions" | "music" | "export" }) {
  if (kind === "script") return <FileText className="h-4 w-4 sm:h-5 sm:w-5 text-[#2563EB]" aria-hidden="true" />;
  if (kind === "voice") return <Mic className="h-4 w-4 sm:h-5 sm:w-5 text-[#2563EB]" aria-hidden="true" />;
  if (kind === "visuals") return <ImageIcon className="h-4 w-4 sm:h-5 sm:w-5 text-[#2563EB]" aria-hidden="true" />;
  if (kind === "captions") {
    return (
      <span className="text-sm sm:text-base font-extrabold tracking-tight text-[#2563EB]" aria-hidden="true">
        Aa
      </span>
    );
  }
  if (kind === "music") return <Music2 className="h-4 w-4 sm:h-5 sm:w-5 text-[#8B5CF6]" aria-hidden="true" />;
  return <Download className="h-4 w-4 sm:h-5 sm:w-5 text-[#2563EB]" aria-hidden="true" />;
}

export function ProductPreviewFrame() {
  const [activeStage, setActiveStage] = useState<StageId>("captions");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(MVP_CATEGORIES[0]!.id);
  const [selectedCaptionId, setSelectedCaptionId] = useState<CaptionStyleId>("kinetic-pro");

  const activeCategory =
    MVP_CATEGORIES.find((c) => c.id === selectedCategoryId) ?? MVP_CATEGORIES[0]!;

  return (
    <div className="mx-auto w-full max-w-xl">
      {/* Main 3D Stage: 3 Left Pills + 3D CSS Smartphone + 3 Right Pills */}
      <div className="relative mx-auto flex max-w-full items-center justify-center gap-1.5 py-2 sm:gap-4 sm:py-3 md:gap-5">
        {/* Soft Ambient Glow Behind Device */}
        <div
          aria-hidden="true"
          className="ss-ambient-orb pointer-events-none absolute inset-x-4 top-1/2 z-0 h-56 -translate-y-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(56,189,248,0.26)_0%,rgba(139,92,246,0.16)_50%,transparent_75%)]"
        />

        {/* Left Floating Stage Cards */}
        <div className="relative z-20 flex w-[64px] shrink-0 flex-col gap-2 sm:w-[116px] sm:gap-3.5">
          {LEFT_STAGES.map((stage, idx) => {
            const active = activeStage === stage.id;
            return (
              <motion.button
                key={stage.id}
                type="button"
                initial={{ opacity: 0.94, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.28, delay: idx * 0.04 }}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => setActiveStage(stage.id)}
                aria-pressed={active}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-center transition-all sm:rounded-2xl sm:px-3 sm:py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                  active
                    ? "ss-glass-panel border-[#2563EB]/45 text-[#0F172A]"
                    : "ss-glass-subtle hover:border-[#38BDF8]/60 hover:bg-white/80"
                }`}
              >
                <StageIcon kind={stage.icon} />
                <span className="text-[10px] leading-tight font-semibold text-[#111827] sm:text-xs">
                  {stage.label}
                </span>
              </motion.button>
            );
          })}
        </div>

        {/* Center 3D CSS Smartphone + Pedestal */}
        <motion.div
          initial={{ opacity: 0.95, y: 10, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
          className="ss-perspective-stage relative z-10 flex flex-col items-center justify-center"
        >
          {/* Decorative Filmstrip Arc Behind Device */}
          <svg
            aria-hidden="true"
            viewBox="0 0 320 220"
            className="pointer-events-none absolute -inset-x-8 top-1/2 -z-10 h-auto w-[130%] -translate-y-1/2 opacity-80"
          >
            <defs>
              <linearGradient id="ssHeroRibbon" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.48" />
                <stop offset="50%" stopColor="#2563EB" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0.45" />
              </linearGradient>
            </defs>
            <ellipse
              cx="160"
              cy="110"
              rx="142"
              ry="64"
              transform="rotate(-15 160 110)"
              fill="none"
              stroke="url(#ssHeroRibbon)"
              strokeWidth="20"
            />
          </svg>

          {/* 3D Floating Smartphone Chassis */}
          <div className="ss-phone-3d relative aspect-[9/16] w-[132px] rounded-[1.5rem] border-[3px] border-white bg-gradient-to-br from-[#1E293B] via-[#0F172A] to-[#1E1B4B] p-1.5 shadow-[12px_26px_50px_-14px_rgba(37,99,235,0.42),-4px_8px_20px_-8px_rgba(15,23,42,0.22)] transition-transform duration-500 sm:w-[216px] sm:rounded-[2.1rem] sm:border-[4px] sm:p-2">
            {/* Metallic Side Depth Rim */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-1.5 inset-y-4 w-1.5 rounded-r-full bg-gradient-to-b from-[#38BDF8]/70 via-[#2563EB]/60 to-[#8B5CF6]/70 opacity-75"
            />

            <div className="relative flex h-full w-full flex-col justify-between overflow-hidden rounded-[1.35rem] bg-[#0B1120] sm:rounded-[1.65rem]">
              {/* Scenic Alpine Sunrise Vector Art Backdrop */}
              <svg
                aria-hidden="true"
                viewBox="0 0 270 480"
                preserveAspectRatio="xMidYMid slice"
                className="absolute inset-0 h-full w-full"
              >
                <defs>
                  <linearGradient id="skyGrad3d" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0284C7" />
                    <stop offset="35%" stopColor="#38BDF8" />
                    <stop offset="70%" stopColor="#BAE6FD" />
                    <stop offset="100%" stopColor="#FDE68A" />
                  </linearGradient>
                  <linearGradient id="mtnBack3d" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#FFFFFF" />
                    <stop offset="48%" stopColor="#94A3B8" />
                    <stop offset="100%" stopColor="#334155" />
                  </linearGradient>
                  <linearGradient id="mtnFront3d" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#1E3A5F" />
                    <stop offset="100%" stopColor="#0F172A" />
                  </linearGradient>
                </defs>
                <rect width="270" height="480" fill="url(#skyGrad3d)" />
                <circle cx="195" cy="145" r="46" fill="#FEF08A" fillOpacity="0.68" />
                <path
                  d="M0 285 L55 190 L118 238 L186 142 L270 250 L270 480 L0 480 Z"
                  fill="url(#mtnBack3d)"
                />
                <path
                  d="M186 142 L160 190 L185 184 L204 202 L222 186 L186 142 Z"
                  fill="#F8FAFC"
                  fillOpacity="0.94"
                />
                <path
                  d="M55 190 L38 228 L58 220 L74 236 L55 190 Z"
                  fill="#F8FAFC"
                  fillOpacity="0.9"
                />
                <ellipse cx="135" cy="308" rx="165" ry="34" fill="#F8FAFC" fillOpacity="0.55" />
                <path
                  d="M0 325 Q90 295 165 340 T270 322 L270 480 L0 480 Z"
                  fill="url(#mtnFront3d)"
                />
                <path
                  d="M0 385 Q115 352 270 398 L270 480 L0 480 Z"
                  fill="#09111E"
                />
              </svg>

              {/* Subtle Glass Screen Reflection Sheen */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[linear-gradient(125deg,rgba(255,255,255,0.22)_0%,rgba(255,255,255,0.03)_36%,transparent_54%)]"
              />

              {/* Top Inside-Phone Badges */}
              <div className="relative z-10 flex items-center justify-between gap-1 p-2 sm:p-3">
                <span className="rounded-full bg-[#0F172A]/80 px-2 py-0.5 text-[8px] font-semibold text-white sm:text-[10px]">
                  Product Preview
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#0F172A]/80 px-2 py-0.5 text-[9px] font-semibold text-white sm:text-[10px]">
                  <Smartphone className="h-2.5 w-2.5 sm:h-3 sm:w-3" aria-hidden="true" />
                  9:16
                </span>
              </div>

              {/* Dynamic Interactive Center Stage Overlay */}
              <div className="relative z-10 mx-2 my-auto sm:mx-2.5">
                {activeStage === "captions" ? (
                  <CaptionPreviewRenderer styleId={selectedCaptionId} compact animate />
                ) : activeStage === "script" ? (
                  <div className="rounded-xl border border-white/20 bg-[#080B14]/88 p-2.5 text-left text-white">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-[#38BDF8] sm:text-[10px]">
                      AI Script • 0–3s Hook
                    </div>
                    <p className="mt-1 text-[10px] leading-snug text-slate-100 sm:text-xs">
                      {activeCategory.hookRule}
                    </p>
                  </div>
                ) : activeStage === "voiceover" ? (
                  <div className="rounded-xl border border-white/20 bg-[#080B14]/88 p-2.5 text-left text-white">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-[#38BDF8] sm:text-[10px]">
                      Kokoro-82M Voice
                    </div>
                    <p className="mt-1 text-[10px] font-semibold sm:text-xs">
                      {activeCategory.defaultVoiceLabel}
                    </p>
                  </div>
                ) : activeStage === "music" ? (
                  <div className="rounded-xl border border-white/20 bg-[#080B14]/88 p-2.5 text-left text-white">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-[#C4B5FD] sm:text-[10px]">
                      Pixabay Music + SFX
                    </div>
                    <p className="mt-1 text-[10px] font-semibold sm:text-xs">
                      {activeCategory.musicMood} Bed • Auto-Ducked
                    </p>
                  </div>
                ) : activeStage === "export" ? (
                  <div className="rounded-xl border border-white/20 bg-[#080B14]/88 p-2.5 text-left text-white">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-[#34D399] sm:text-[10px]">
                      Target MP4 Spec
                    </div>
                    <p className="mt-1 font-mono text-[10px] sm:text-xs">
                      1080×1920 • 30 FPS • H.264
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-white/20 bg-[#080B14]/78 px-2.5 py-2 text-center text-white">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-[#38BDF8] sm:text-[10px]">
                      {activeCategory.name}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-200 sm:text-[11px]">
                      2–4s Licensed Stock Visuals
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom Static UI Preview Bar */}
              <div className="relative z-10 bg-gradient-to-t from-[#080B14]/92 via-[#080B14]/65 to-transparent px-2.5 pb-2.5 pt-5 text-white sm:px-3 sm:pb-3">
                <div className="flex items-center justify-between text-[9px] sm:text-[10px]">
                  <div className="flex items-center gap-1.5">
                    <Play className="h-3 w-3 fill-white" aria-hidden="true" />
                    <span className="font-mono text-slate-100">UI Preview</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-200">
                    <Volume2 className="h-3 w-3" aria-hidden="true" />
                    <Maximize2 className="h-2.5 w-2.5" aria-hidden="true" />
                  </div>
                </div>
                <div className="mt-1.5 h-1 w-full rounded-full bg-white/30">
                  <div className="h-1 w-2/5 rounded-full bg-[#38BDF8]" />
                </div>
              </div>
            </div>

            {/* Restrained Glowing Play Emblem Badge */}
            <div
              aria-hidden="true"
              className="ss-play-glow absolute -bottom-2.5 -right-2.5 z-20 flex h-10 w-10 items-center justify-center rounded-2xl border border-white/85 bg-gradient-to-br from-[#38BDF8] via-[#2563EB] to-[#8B5CF6] sm:-bottom-3 sm:-right-3 sm:h-12 sm:w-12"
            >
              <Play className="h-4 w-4 fill-white text-white sm:h-5 sm:w-5" />
            </div>
          </div>

          {/* Subtle Glass Pedestal & Floor Shadow Beneath 3D Device */}
          <div
            aria-hidden="true"
            className="mt-3 h-4 w-36 rounded-[100%] border border-white/80 bg-[radial-gradient(ellipse_at_center,rgba(220,238,255,0.95),rgba(196,181,253,0.45)_65%,transparent_100%)] shadow-[0_10px_22px_-8px_rgba(37,99,235,0.28)] sm:w-48"
          />
        </motion.div>

        {/* Right Floating Stage Cards */}
        <div className="relative z-20 flex w-[64px] shrink-0 flex-col gap-2 sm:w-[116px] sm:gap-3.5">
          {RIGHT_STAGES.map((stage, idx) => {
            const active = activeStage === stage.id;
            return (
              <motion.button
                key={stage.id}
                type="button"
                initial={{ opacity: 0.94, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.28, delay: idx * 0.04 }}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => setActiveStage(stage.id)}
                aria-pressed={active}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-center transition-all sm:rounded-2xl sm:px-3 sm:py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                  active
                    ? "ss-glass-panel border-[#2563EB]/45 text-[#0F172A]"
                    : "ss-glass-subtle hover:border-[#38BDF8]/60 hover:bg-white/80"
                }`}
              >
                <StageIcon kind={stage.icon} />
                <span className="text-[10px] leading-tight font-semibold text-[#111827] sm:text-xs">
                  {stage.label}
                </span>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Category & Caption Quick Selectors */}
      <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
        {MVP_CATEGORIES.map((category) => {
          const active = category.id === selectedCategoryId;
          return (
            <button
              key={category.id}
              type="button"
              onClick={() => {
                setSelectedCategoryId(category.id);
                setSelectedCaptionId(category.defaultCaptionStyleId);
              }}
              aria-pressed={active}
              className={`min-h-[32px] rounded-full px-3 py-1 text-[11px] font-semibold transition-all active:scale-95 ${
                active
                  ? "bg-[#2563EB] text-white shadow-xs"
                  : "border border-slate-200 bg-white text-[#475569] hover:border-[#2563EB]/45 hover:text-[#111827]"
              }`}
            >
              {category.name}
            </button>
          );
        })}
      </div>

      {activeStage === "captions" ? (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
          {CAPTION_STYLES.slice(0, 6).map((cap) => {
            const active = cap.id === selectedCaptionId;
            return (
              <button
                key={cap.id}
                type="button"
                onClick={() => setSelectedCaptionId(cap.id)}
                aria-pressed={active}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all active:scale-95 ${
                  active
                    ? "bg-[#6D28D9] text-white shadow-xs"
                    : "border border-slate-200 bg-white text-[#475569] hover:text-[#111827]"
                }`}
              >
                {cap.name}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
