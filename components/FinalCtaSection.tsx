"use client";

import Link from "next/link";
import { ArrowRight, Clapperboard } from "lucide-react";
import { RevealBlock } from "@/components/MotionPrimitives";

export function FinalCtaSection() {
  return (
    <section className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <RevealBlock>
          <div className="ss-glass-panel ss-panel-shadow ss-section-ambient rounded-3xl px-6 py-10 text-center sm:px-12 sm:py-12">
            <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#DCEEFF] text-[#2563EB]">
              <Clapperboard className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-2xl font-extrabold tracking-tight text-[#0F172A] sm:text-4xl">
              Launch Your First Faceless Short Today
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[#334155] sm:text-base">
              Pick a topic, set duration to 30–60s, preview 30 kinetic caption presets, and export
              vertical 9:16 videos without editing software.
            </p>
            <div className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <Link
                href="/signup?redirectTo=/create"
                className="ss-gradient-bg ss-pill-glow inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-7 py-3 text-sm font-semibold text-white transition-all hover:scale-[1.02] hover:opacity-95 active:scale-[0.98]"
              >
                Get Started Free
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/pricing"
                className="ss-glass-subtle inline-flex min-h-[48px] items-center justify-center rounded-full px-7 py-3 text-sm font-semibold text-[#0F172A] transition-all hover:scale-[1.02] hover:border-[#2563EB]/50 active:scale-[0.98]"
              >
                Review Plan Tiers
              </Link>
            </div>
          </div>
        </RevealBlock>
      </div>
    </section>
  );
}
