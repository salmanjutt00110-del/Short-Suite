"use client";

import Link from "next/link";
import { Check, Info, ArrowRight } from "lucide-react";
import { PRICING_TIERS } from "@/config/pricing";
import { RevealBlock, StaggerCard, StaggerGrid } from "@/components/MotionPrimitives";

export function PricingSection() {
  return (
    <section
      id="pricing"
      className="border-b border-slate-200/80 bg-white py-12 sm:py-16 lg:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <RevealBlock className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#2563EB]">
            100% Free Pilot &amp; Daily Quota
          </p>
          <h2 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-4xl">
            Free to start — 3 AI Shorts every day
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-[#475569] sm:text-base">
            Every creator starts with 3 free Shorts/day right now (auto-resets daily at midnight UTC),
            with zero credit card required.
          </p>
        </RevealBlock>

        <RevealBlock delay={0.05}>
          <div
            role="note"
            className="mx-auto mt-5 flex max-w-2xl items-start gap-3 rounded-2xl border border-[#2563EB]/20 bg-[#DCEEFF]/55 px-4 py-3 text-xs text-[#1E3A8A] sm:items-center sm:text-sm"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB] sm:mt-0" aria-hidden="true" />
            <span>
              <strong className="text-[#111827]">Free Pilot Active Today:</strong> All 30 motion caption
              presets, AI SFX, and 1080 × 1920 MP4 renders are free. Future paid tiers below are not charged during pilot.
            </span>
          </div>
        </RevealBlock>

        <StaggerGrid className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {PRICING_TIERS.map((tier) => (
            <StaggerCard key={tier.id}>
              <article
                className={`flex h-full flex-col justify-between rounded-2xl p-6 transition-all duration-200 hover:-translate-y-0.5 ${
                  tier.highlighted
                    ? "ss-glass-panel border-[#2563EB]/35 ss-panel-shadow"
                    : "ss-glass-subtle"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-bold text-[#111827]">{tier.name}</h3>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        tier.highlighted
                          ? "bg-[#DCEEFF] text-[#1E40AF]"
                          : "border border-slate-200 bg-[#F8FBFF] text-[#475569]"
                      }`}
                    >
                      {tier.statusLabel}
                    </span>
                  </div>

                  <div className="mt-4 flex items-baseline gap-1.5">
                    <span className="text-4xl font-extrabold text-[#111827]">
                      ${tier.priceMonthly}
                    </span>
                    <span className="text-xs font-medium text-[#64748B]">
                      {tier.priceMonthly === 0 ? "/ free pilot" : "/ month (later)"}
                    </span>
                  </div>

                  <p className="mt-2 text-xs font-bold text-[#2563EB]">
                    {tier.videosLabel} &bull; {tier.watermark}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-[#475569]">{tier.summary}</p>

                  <ul className="mt-5 space-y-2 border-t border-slate-200/80 pt-4 text-xs text-[#111827]">
                    {tier.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563EB]"
                          aria-hidden="true"
                        />
                        <span className="text-[#334155]">{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-6">
                  <Link
                    href={tier.priceMonthly === 0 ? "/create" : "/pricing"}
                    className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-all active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                      tier.highlighted
                        ? "ss-gradient-bg ss-pill-glow text-white hover:opacity-95"
                        : "border border-slate-200 bg-[#F8FBFF] text-[#111827] hover:border-[#2563EB]/50"
                    }`}
                  >
                    {tier.id === "free"
                      ? "Start Free (3 Shorts/Day)"
                      : tier.priceMonthly === 0
                        ? "View Pilot Allowance"
                        : `Preview ${tier.name}`}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            </StaggerCard>
          ))}
        </StaggerGrid>
      </div>
    </section>
  );
}
