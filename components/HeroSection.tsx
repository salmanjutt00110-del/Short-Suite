"use client";

import Link from "next/link";
import { motion } from "motion/react";
import {
  ArrowRight,
  PlayCircle,
  Sparkles,
  Check,
  Film,
  Layers,
  Zap,
  ShieldCheck,
  Star,
} from "lucide-react";
import { ProductPreviewFrame } from "@/components/ProductPreviewFrame";

const TRUST_BADGES = ["No Camera Needed", "No Editing Skills", "9:16 Export Ready"] as const;

const CREATOR_TESTIMONIALS = [
  {
    quote: "Turned a 1-line idea into a scripted, voiced, captioned Short in minutes.",
    author: "Daniel R.",
    role: "History & Facts Creator",
  },
  {
    quote: "The animated captions look clean without spending an hour in After Effects.",
    author: "Sara M.",
    role: "Mindset & Productivity Channel",
  },
  {
    quote: "Licensed visuals + auto-ducked music out of the box saves hours every week.",
    author: "Omar K.",
    role: "Space Documentary Shorts",
  },
] as const;

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

export function HeroSection() {
  return (
    <section
      id="product"
      className="ss-hero-ambient relative overflow-hidden border-b border-slate-200/80 py-8 sm:py-12 lg:py-16"
    >
      {/* Subtle Ambient Floating Shapes & Slow Parallax Depth Layers */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="ss-ambient-orb absolute -left-20 top-10 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.22)_0%,transparent_70%)] sm:h-80 sm:w-80" />
        <div className="ss-parallax-slow absolute -right-20 top-12 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(139,92,246,0.18)_0%,transparent_70%)] sm:h-96 sm:w-96" />
        <div className="ss-float-gentle absolute bottom-12 left-[42%] hidden h-24 w-24 rotate-12 rounded-3xl border border-white/70 bg-white/40 lg:block" />
      </div>

      <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Balanced 2-Column Desktop Hero, Stacked Mobile-First */}
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
          <div className="text-center lg:col-span-6 lg:text-left">
            {/* Eyebrow Pill */}
            <motion.div
              initial={{ opacity: 0.92, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: EASE_OUT }}
              className="ss-glass-subtle inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold text-[#1E3A8A]"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
              <span>AI Faceless Shorts Generator</span>
            </motion.div>

            {/* Clear Problem-First Headline */}
            <motion.h1
              initial={{ opacity: 0.92, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.36, delay: 0.04, ease: EASE_OUT }}
              className="mt-4 text-[1.75rem] font-extrabold leading-[1.14] tracking-tight text-[#0F172A] sm:text-5xl lg:text-[3.25rem]"
            >
              Faceless AI Shorts –{" "}
              <span className="relative inline-block">
                <span className="ss-gradient-text">Explained in Seconds</span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 260 14"
                  fill="none"
                  className="absolute -bottom-1.5 left-0 h-3 w-full"
                >
                  <defs>
                    <linearGradient id="viralUnderline" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#38BDF8" />
                      <stop offset="52%" stopColor="#2563EB" />
                      <stop offset="100%" stopColor="#8B5CF6" />
                    </linearGradient>
                  </defs>
                  <motion.path
                    d="M4 9C74 2.5 186 2.5 256 9"
                    stroke="url(#viralUnderline)"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    initial={{ pathLength: 0.35, opacity: 0.9 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{ duration: 0.55, delay: 0.12, ease: EASE_OUT }}
                  />
                </svg>
              </span>
            </motion.h1>

            {/* Simple Concise Value Proposition */}
            <motion.p
              initial={{ opacity: 0.92, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.36, delay: 0.08, ease: EASE_OUT }}
              className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-[#334155] sm:text-lg lg:mx-0"
            >
              Type a topic. ShortSuite writes a hook-first script, adds natural AI voiceover,
              matches licensed stock clips, and animates bold 9:16 captions automatically.
            </motion.p>

            {/* Primary & Secondary Pill CTAs */}
            <motion.div
              initial={{ opacity: 0.95, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.36, delay: 0.12, ease: EASE_OUT }}
              className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center lg:justify-start"
            >
              <Link
                href="/signup?redirectTo=/create"
                className="ss-gradient-bg ss-pill-glow inline-flex min-h-[50px] items-center justify-center gap-2 rounded-full px-7 py-3 text-base font-bold text-white transition-all hover:scale-[1.02] hover:opacity-95 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                Get Started Free
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="#how-it-works"
                className="ss-glass-subtle inline-flex min-h-[50px] items-center justify-center gap-2 rounded-full px-6 py-3 text-base font-semibold text-[#0F172A] transition-all hover:scale-[1.02] hover:border-[#2563EB]/45 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
              >
                <PlayCircle className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                See How It Works
              </Link>
            </motion.div>

            {/* 3 Trust Checkmarks */}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-semibold text-[#334155] sm:text-sm lg:justify-start">
              {TRUST_BADGES.map((badge) => (
                <span key={badge} className="inline-flex items-center gap-1.5">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#38BDF8] text-white">
                    <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden="true" />
                  </span>
                  {badge}
                </span>
              ))}
            </div>

            {/* Social Proof & Built-For Platforms Strip Near CTA */}
            <div className="ss-glass-panel mt-6 rounded-2xl p-4 text-left">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-2.5 text-xs">
                <span className="inline-flex items-center gap-1.5 font-bold text-[#0F172A]">
                  <ShieldCheck className="h-4 w-4 text-[#059669]" aria-hidden="true" />
                  Built for YouTube Shorts, TikTok &amp; Instagram Reels
                </span>
                <span role="img" aria-label="5 star creator feedback" className="inline-flex items-center gap-0.5 text-amber-500">
                  <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                </span>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {CREATOR_TESTIMONIALS.map((item) => (
                  <blockquote key={item.author} className="space-y-1">
                    <p className="text-xs leading-snug text-[#1E293B]">
                      &ldquo;{item.quote}&rdquo;
                    </p>
                    <footer className="text-[11px] font-semibold text-[#475569]">
                      {item.author} &bull; <span className="font-normal">{item.role}</span>
                    </footer>
                  </blockquote>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Interactive Frosted Product Preview Stage */}
          <div className="lg:col-span-6">
            <ProductPreviewFrame />
          </div>
        </div>

        {/* Bottom 4-Stat Frosted Spec Bar */}
        <motion.div
          initial={{ opacity: 0.94, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, delay: 0.14, ease: EASE_OUT }}
          className="ss-glass-panel mx-auto mt-8 grid max-w-4xl grid-cols-2 divide-y divide-slate-200/70 rounded-2xl px-2 py-3 sm:grid-cols-4 sm:divide-x sm:divide-y-0 sm:rounded-3xl sm:px-6 sm:py-3.5"
        >
          <div className="flex flex-col items-center justify-center px-1 py-1.5 text-center sm:px-2 sm:py-0.5">
            <Film className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
            <div className="mt-1 text-xs font-extrabold text-[#0F172A] sm:text-sm">Auto Niche</div>
            <div className="text-[11px] font-medium leading-tight text-[#475569] sm:text-xs">
              Smart Styles
            </div>
          </div>

          <div className="flex flex-col items-center justify-center px-1 py-1.5 text-center sm:px-2 sm:py-0.5">
            <Layers className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
            <div className="mt-1 text-xs font-extrabold text-[#0F172A] sm:text-sm">30</div>
            <div className="text-[11px] font-medium leading-tight text-[#475569] sm:text-xs">
              Caption Presets
            </div>
          </div>

          <div className="flex flex-col items-center justify-center px-1 py-1.5 text-center sm:px-2 sm:py-0.5">
            <span className="inline-flex items-center rounded border border-[#2563EB]/30 bg-[#DCEEFF] px-1.5 py-0.5 text-[10px] font-extrabold text-[#1E40AF]">
              HD
            </span>
            <div className="mt-1 text-xs font-extrabold text-[#0F172A] sm:text-sm">
              1080×1920
            </div>
            <div className="text-[11px] font-medium leading-tight text-[#475569] sm:text-xs">
              Vertical 9:16
            </div>
          </div>

          <div className="flex flex-col items-center justify-center px-1 py-1.5 text-center sm:px-2 sm:py-0.5">
            <Zap className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
            <div className="mt-1 text-xs font-extrabold text-[#0F172A] sm:text-sm">30–60s</div>
            <div className="text-[11px] font-medium leading-tight text-[#475569] sm:text-xs">
              Viral Pacing
            </div>
          </div>
        </motion.div>

        <p className="mt-3 text-center text-xs font-medium text-[#475569]">
          Click any stage card around the preview phone to inspect Topic → Script → Clips → Captions → Video.
        </p>
      </div>
    </section>
  );
}
