"use client";

import Link from "next/link";
import { ArrowRight, Sparkles, Clock } from "lucide-react";
import { MVP_CATEGORIES, FUTURE_CATEGORIES } from "@/config/categories";
import { CAPTION_STYLES } from "@/config/captions";
import { CategoryArtwork } from "@/components/CategoryArtwork";
import { RevealBlock, StaggerCard, StaggerGrid } from "@/components/MotionPrimitives";

export function CategoryShowcaseSection() {
  return (
    <section
      id="styles"
      className="border-b border-slate-200/80 bg-[#F8FBFF] py-12 sm:py-16 lg:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <RevealBlock className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#2563EB]">
              MVP Categories
            </p>
            <h2 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-4xl">
              Five launch categories, calibrated end-to-end
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-[#475569] sm:text-base">
              Pick a category and ShortSuite pre-configures script pacing, default voice, music
              mood, and caption styling automatically.
            </p>
          </div>
          <Link
            href="/studio"
            className="inline-flex min-h-[42px] w-fit items-center gap-2 rounded-full border border-[#2563EB]/30 bg-white px-5 py-2 text-xs font-semibold text-[#111827] shadow-xs transition-all hover:border-[#2563EB] active:scale-95"
          >
            Open in Studio
            <ArrowRight className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
          </Link>
        </RevealBlock>

        <StaggerGrid className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {MVP_CATEGORIES.map((category, index) => {
            const caption = CAPTION_STYLES.find(
              (c) => c.id === category.defaultCaptionStyleId
            );
            return (
              <StaggerCard key={category.id}>
                <article className="group ss-card flex h-full flex-col justify-between rounded-2xl p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB]/45 hover:shadow-lg hover:shadow-[#2563EB]/12">
                  <div>
                    <CategoryArtwork categoryId={category.id} />

                    <div className="mt-4 flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[#2563EB]">
                        MVP 0{index + 1}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#DCEEFF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1E40AF]">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        MVP Ready
                      </span>
                    </div>

                    <h3 className="mt-2.5 text-xl font-bold text-[#111827]">{category.name}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#475569]">
                      {category.shortDescription}
                    </p>
                  </div>

                  <div className="mt-4 space-y-4">
                    <dl className="space-y-2 border-t border-slate-200/80 pt-3.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <dt className="font-medium text-[#64748B]">Default Voice</dt>
                        <dd className="font-semibold text-[#111827]">
                          {category.defaultVoiceLabel}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="font-medium text-[#64748B]">Caption Style</dt>
                        <dd className="font-semibold text-[#7C3AED]">
                          {caption?.name ?? category.defaultCaptionStyleId}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="font-medium text-[#64748B]">Music Mood</dt>
                        <dd className="font-semibold text-[#2563EB]">{category.musicMood}</dd>
                      </div>
                    </dl>

                    <Link
                      href={`/studio?category=${category.id}`}
                      className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-[#F8FBFF] px-3 text-xs font-semibold text-[#111827] transition-all hover:border-[#2563EB] hover:bg-[#DCEEFF]/70 active:scale-[0.98]"
                    >
                      Configure {category.name}
                      <ArrowRight className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              </StaggerCard>
            );
          })}
        </StaggerGrid>

        {/* Clean Expandable Future Categories Panel */}
        <RevealBlock delay={0.08}>
          <details className="ss-card mt-7 rounded-2xl p-5 sm:p-6">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-left select-none [&::-webkit-details-marker]:hidden">
              <div>
                <h3 className="text-sm font-bold text-[#111827] sm:text-base">
                  Expanded Style Library ({FUTURE_CATEGORIES.length} Additional Categories)
                </h3>
                <p className="mt-0.5 text-xs text-[#475569]">
                  Additional vertical storytelling styles supported automatically through topic analysis.
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-[#F8FBFF] px-3 py-1 text-xs font-semibold text-[#475569]">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                View Roadmap
              </span>
            </summary>

            <ul className="mt-5 grid grid-cols-1 gap-2 border-t border-slate-200/80 pt-5 sm:grid-cols-2 lg:grid-cols-4">
              {FUTURE_CATEGORIES.map((name) => (
                <li
                  key={name}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-[#F8FBFF] px-3 py-2 text-xs text-[#475569]"
                >
                  <span className="truncate font-semibold text-[#111827]">{name}</span>
                  <span className="shrink-0 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#475569]">
                    Auto
                  </span>
                </li>
              ))}
            </ul>
          </details>
        </RevealBlock>
      </div>
    </section>
  );
}
