"use client";

import { useState } from "react";
import {
  FileText,
  Mic,
  Film,
  Subtitles,
  Scissors,
  Music,
  Smartphone,
  Hash,
  Globe2,
  Play,
  Pause,
} from "lucide-react";
import { BRAND } from "@/config/brand";
import { CAPTION_STYLES } from "@/config/captions";
import { VOICE_CATALOG } from "@/config/voices";
import { CaptionPreviewRenderer } from "@/components/CaptionPreviewRenderer";
import { RevealBlock, StaggerCard, StaggerGrid } from "@/components/MotionPrimitives";

const CORE_FEATURES = [
  {
    code: "01",
    title: "AI Script Generation",
    description:
      "Crafts 30–60s scripts (75–150 words) with a mandatory 0–3s hook using Gemini Flash-Lite and Groq backup.",
    status: "AI Ready",
    icon: FileText,
  },
  {
    code: "02",
    title: "AI Voiceovers",
    description:
      "English-first Kokoro-82M voices (am_michael, af_bella, bf_emma) plus Edge TTS multi-language neural support.",
    status: "AI Ready",
    icon: Mic,
  },
  {
    code: "03",
    title: "Cinematic Stock Visuals",
    description:
      "Sources Pixabay stock videos and Unsplash photography prepared for 9:16 framing with quality filtering and zero clip repeats.",
    status: "AI Ready",
    icon: Film,
  },
  {
    code: "04",
    title: "Animated Captions",
    description:
      "Word-by-word synced captions in 5 AE-inspired styles including Shani Red Glow inside safe viewing zones.",
    status: "Auto Editing",
    icon: Subtitles,
  },
  {
    code: "05",
    title: "Smart Scene Editing",
    description:
      "Automated 2–4s visual cuts, punch highlights, and smooth scene transitions without manual editing software.",
    status: "AI Ready",
    icon: Scissors,
  },
  {
    code: "06",
    title: "Background Music and SFX",
    description:
      "Mood-matched Pixabay Music tracks that duck cleanly under voice narration with subtle whoosh and ding accents.",
    status: "AI Ready",
    icon: Music,
  },
  {
    code: "07",
    title: "Vertical 9:16 Video Export",
    description:
      "Standardized 1080 × 1920 H.264 MP4 rendering at 30 FPS via Cloud Run FFmpeg with 7-day R2 retention.",
    status: "AI Ready",
    icon: Smartphone,
  },
  {
    code: "08",
    title: "Titles and Hashtags",
    description:
      "Generates 5 curated viral title options, short video descriptions, and 8–12 copy-ready hashtags per Short.",
    status: "AI Ready",
    icon: Hash,
  },
] as const;

export function FeaturesSection() {
  const [animateCaptions, setAnimateCaptions] = useState(true);

  return (
    <section
      id="features"
      className="border-b border-slate-200/80 bg-[#F8FBFF] py-12 sm:py-16 lg:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <RevealBlock className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#2563EB]">
            Core Features
          </p>
          <h2 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-4xl">
            Eight integrated stages built for faceless Shorts
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-[#475569] sm:text-base">
            Every stage works together seamlessly—from hook-first AI scripting to verified 1080×1920 MP4 output.
          </p>
        </RevealBlock>

        <StaggerGrid className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CORE_FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <StaggerCard key={feature.title}>
                <article className="group ss-glass-panel flex h-full flex-col justify-between rounded-2xl p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB]/40 hover:shadow-lg hover:shadow-[#2563EB]/12">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#DCEEFF] to-[#EDE9FE] text-[#2563EB] transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-105">
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="font-mono text-xs font-bold text-[#64748B]">
                          {feature.code}
                        </span>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          feature.status === "Auto Editing"
                            ? "border border-[#2563EB]/25 bg-[#DCEEFF]/70 text-[#1E40AF]"
                            : "border border-slate-200 bg-[#F8FBFF] text-[#475569]"
                        }`}
                      >
                        {feature.status}
                      </span>
                    </div>
                    <h3 className="mt-4 text-base font-bold text-[#111827]">{feature.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#475569]">
                      {feature.description}
                    </p>
                  </div>
                </article>
              </StaggerCard>
            );
          })}
        </StaggerGrid>

        {/* 5 Signature Caption Styles + Voice/Language Policy */}
        <RevealBlock className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12" delay={0.08}>
          <div className="ss-card rounded-2xl p-5 sm:p-6 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#111827] sm:text-lg">
                  Five Official Caption Styles
                </h3>
                <p className="text-xs font-medium text-[#475569]">
                  Controlled word-by-word highlight preview across every preset.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAnimateCaptions((prev) => !prev)}
                aria-pressed={animateCaptions}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#2563EB]/25 bg-[#DCEEFF]/60 px-3.5 text-xs font-semibold text-[#1E40AF] transition-colors hover:bg-[#DCEEFF]"
              >
                {animateCaptions ? (
                  <>
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    Pause Word Demo
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    Play Word Demo
                  </>
                )}
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {CAPTION_STYLES.slice(0, 6).map((style) => (
                <div
                  key={style.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-[#F8FBFF] p-3.5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#111827]">{style.name}</span>
                      {style.badge ? (
                        <span className="rounded-full bg-[#DCEEFF] px-2 py-0.5 text-[10px] font-semibold text-[#2563EB]">
                          {style.id === "kinetic-pro" ? "Signature" : style.badge || "V2 Style"}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#475569]">
                      {style.bestFor}
                    </p>
                  </div>
                  <div className="mt-3 rounded-xl bg-[#0B1120] p-2">
                    <CaptionPreviewRenderer
                      styleId={style.id}
                      compact
                      animate={animateCaptions}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="ss-card-elevated flex flex-col justify-between rounded-2xl p-5 sm:p-6 lg:col-span-4">
            <div>
              <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#2563EB]">
                <Globe2 className="h-4 w-4" aria-hidden="true" />
                Language &amp; Voice Architecture
              </span>
              <h3 className="mt-3 text-lg font-bold text-[#111827]">
                English-First Product, Multi-Language Voices
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#475569]">
                Primary interface and English Kokoro-82M voices stay front and center, with{" "}
                <span className="font-semibold text-[#111827]">
                  {BRAND.futureVoiceLanguages.join(", ")}
                </span>{" "}
                supported across future Edge TTS profiles.
              </p>
            </div>

            <div className="mt-5 space-y-2">
              {VOICE_CATALOG.slice(0, 3).map((voice) => (
                <div
                  key={voice.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-[#F8FBFF] px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-[#111827]">{voice.label}</span>
                    <span className="ml-2 text-[#475569]">{voice.tone}</span>
                  </div>
                  <span className="text-[10px] font-bold text-[#2563EB]">{voice.engine}</span>
                </div>
              ))}
            </div>
          </div>
        </RevealBlock>
      </div>
    </section>
  );
}
