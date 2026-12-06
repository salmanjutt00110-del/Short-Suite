"use client";

import Image from "next/image";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { ArrowLeft, AudioWaveform, CheckCircle2, Film, ShieldCheck, Sparkles } from "lucide-react";
import { BRAND } from "@/config/brand";
import type { AuthMode } from "@/components/AuthFormClient";

interface AuthExperienceLayoutProps {
  mode: AuthMode;
  children: React.ReactNode;
}

export function AuthExperienceLayout({ mode, children }: AuthExperienceLayoutProps) {
  const showShowcase = mode === "login" || mode === "signup";
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip bg-[#F8FBFF] text-[#111827]">
      {/* Restrained 80-85% light backdrop with subtle sky-blue & soft lavender layered glass motion */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div
          className="ss-parallax-slow absolute -left-28 -top-24 h-80 w-80 rounded-full bg-[#DCEEFF]/80 blur-3xl sm:h-[420px] sm:w-[420px]"
        />
        <div
          className="ss-ambient-orb absolute -right-24 top-1/4 h-72 w-72 rounded-full bg-[#C4B5FD]/35 blur-3xl sm:h-[380px] sm:w-[380px]"
        />
        <div
          className="ss-float-gentle absolute bottom-10 left-1/3 h-64 w-96 rounded-full bg-[#38BDF8]/14 blur-3xl"
        />
      </div>

      {/* Compact Top Navigation Bar */}
      <header className="relative z-10 w-full">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:h-[72px] sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <Link
              href="/"
              aria-label="ShortSuite Home"
              className="group inline-flex min-h-[40px] items-center gap-2 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2563EB]"
            >
              <Image
                src={BRAND.assets.webIconPath}
                alt="ShortSuite icon"
                width={34}
                height={34}
                priority
                sizes="34px"
                className="ss-logo-reveal h-8 w-8 shrink-0 object-contain transition-transform duration-200 group-hover:scale-105 sm:h-9 sm:w-9"
              />
              <span className="truncate text-base font-extrabold tracking-tight sm:text-lg">
                <span className="text-[#111827]">Short</span>
                <span className="ss-gradient-text">Suite</span>
              </span>
            </Link>

            <Link
              href="/"
              className="hidden min-h-[36px] items-center gap-1.5 rounded-full border border-slate-200/90 bg-white/80 px-3 text-xs font-semibold text-[#475569] backdrop-blur-sm transition hover:border-[#2563EB]/40 hover:text-[#2563EB] sm:inline-flex"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Home</span>
            </Link>
          </div>

          {/* Smooth Login / Signup pill navigation */}
          <nav aria-label="Authentication mode" className="flex shrink-0 items-center">
            <div className="ss-glass-subtle inline-flex items-center rounded-full p-1">
              <Link
                href="/login"
                className={`min-h-[34px] rounded-full px-3 py-1.5 text-xs font-semibold transition-all sm:px-4 ${
                  mode === "login"
                    ? "bg-[#111827] text-white shadow-xs"
                    : "text-[#475569] hover:text-[#111827]"
                }`}
              >
                Sign In
              </Link>
              <Link
                href="/signup"
                className={`min-h-[34px] rounded-full px-3 py-1.5 text-xs font-semibold transition-all sm:px-4 ${
                  mode === "signup"
                    ? "ss-gradient-bg text-white shadow-xs"
                    : "text-[#475569] hover:text-[#111827]"
                }`}
              >
                Sign Up
              </Link>
            </div>
          </nav>
        </div>
      </header>

      {/* Main Content Area — mobile-first 1-column form, desktop balanced 2-column showcase */}
      <main className="relative z-10 flex flex-1 items-center py-4 sm:py-8 lg:py-10">
        <div
          className={`mx-auto w-full px-4 sm:px-6 lg:px-8 ${
            showShowcase ? "max-w-6xl" : "max-w-lg"
          }`}
        >
          {showShowcase ? (
            <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="mx-auto w-full max-w-[440px] lg:col-span-6 lg:max-w-[460px]">
                {children}
              </div>

              {/* Floating AI Studio Showcase Panel (Desktop) */}
              <motion.aside
                aria-label="ShortSuite AI Studio Preview"
                initial={prefersReducedMotion ? false : { opacity: 0, x: 24, scale: 0.98 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                transition={{ duration: 0.48, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                className="relative hidden flex-col justify-center lg:col-span-6 lg:flex"
              >
                <div className="ss-glass-panel relative mx-auto w-full max-w-[460px] rounded-[32px] p-7">
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2563EB]/20 bg-[#EFF6FF] px-3 py-1 text-[11px] font-bold text-[#2563EB]">
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      AI Faceless Shorts Generator
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-[#059669]">
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      Data Encrypted
                    </span>
                  </div>

                  <h2 className="mt-4 text-2xl font-extrabold leading-tight tracking-tight text-[#0F172A]">
                    Topic to viral{" "}
                    <span className="ss-gradient-text">9:16 Short in seconds.</span>
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#334155]">
                    Topic → Script → Clips → Ready Video. Natural AI voiceovers, ducked music, and
                    animated captions synced cleanly in one workspace.
                  </p>

                  {/* Floating Mini Studio Mockup Stage */}
                  <div className="ss-float-gentle mt-6 rounded-2xl border border-white/80 bg-white/70 p-4 shadow-md backdrop-blur-xl">
                    <div className="flex items-center gap-3.5">
                      <div className="relative flex h-24 w-16 shrink-0 flex-col justify-between overflow-hidden rounded-xl bg-gradient-to-b from-[#0F172A] via-[#1E3A8A] to-[#6D28D9] p-2 text-white shadow-inner">
                        <span className="self-end rounded bg-white/15 px-1 py-0.5 font-mono text-[8px] font-bold">
                          9:16
                        </span>
                        <div className="space-y-1 text-center">
                          <span className="inline-block rounded bg-[#DC2626] px-1.5 py-0.5 text-[7px] font-extrabold uppercase tracking-wider text-white">
                            DAILY FOCUS
                          </span>
                        </div>
                      </div>

                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-[#0F172A]">
                            Automated Workflow
                          </span>
                          <span className="font-mono text-[10px] font-semibold text-[#2563EB]">
                            30 Presets
                          </span>
                        </div>

                        <div className="space-y-1.5 text-[11px] text-[#334155]">
                          <div className="flex items-center gap-2 rounded-lg bg-white/95 px-2.5 py-1.5 shadow-2xs">
                            <Film className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
                            <span className="truncate font-medium">
                              AI Script, Hook &amp; Licensed Stock Clips
                            </span>
                          </div>
                          <div className="flex items-center gap-2 rounded-lg bg-white/95 px-2.5 py-1.5 shadow-2xs">
                            <AudioWaveform className="h-3.5 w-3.5 shrink-0 text-[#7C3AED]" aria-hidden="true" />
                            <span className="truncate font-medium">
                              Kokoro &amp; Edge Voice + Word Captions
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 grid grid-cols-3 gap-2 border-t border-slate-200/70 pt-4 text-center">
                    {[
                      { k: "30 Styles", v: "Kinetic Captions" },
                      { k: "7 Langs", v: "Neural Voices" },
                      { k: "Free", v: "3 Shorts / day" },
                    ].map((stat) => (
                      <div key={stat.k} className="rounded-xl bg-white/80 px-2 py-2">
                        <div className="text-xs font-extrabold text-[#0F172A]">{stat.k}</div>
                        <div className="text-[10px] font-medium text-[#475569]">{stat.v}</div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 flex items-center justify-center gap-2 text-[11px] font-medium text-[#475569]">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#059669]" aria-hidden="true" />
                    <span>HttpOnly SSR cookies &amp; PostgreSQL Row-Level Security</span>
                  </div>
                </div>
              </motion.aside>
            </div>
          ) : (
            <div className="mx-auto w-full max-w-[440px]">{children}</div>
          )}
        </div>
      </main>

      {/* Lightweight, Non-Intrusive Bottom Bar (Never interferes with mobile forms or keyboard) */}
      <footer className="relative z-10 mt-auto py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 text-center text-[11px] text-[#64748B] sm:justify-between">
          <span>© 2026 ShortSuite AI Video Studio</span>
          <div className="flex items-center gap-4">
            <Link href="/privacy" className="hover:text-[#2563EB] hover:underline">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-[#2563EB] hover:underline">
              Terms
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
