"use client";

import { Type, Sliders, Cpu, Download } from "lucide-react";
import { HOW_IT_WORKS_FOUR_STEPS } from "@/config/pricing";
import { RevealBlock, StaggerCard, StaggerGrid } from "@/components/MotionPrimitives";

const STEP_ICONS = [Type, Sliders, Cpu, Download] as const;

export function HowItWorksSection() {
  return (
    <section
      id="how-it-works"
      className="border-b border-slate-200/80 bg-white py-12 sm:py-16 lg:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <RevealBlock className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#2563EB]">
            How It Works
          </p>
          <h2 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-4xl">
            Four clear steps from idea to finished MP4
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-[#475569] sm:text-base">
            Every ShortSuite export follows one predictable, creator-friendly sequence without
            manual editing.
          </p>
        </RevealBlock>

        <StaggerGrid className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {HOW_IT_WORKS_FOUR_STEPS.map((item, idx) => {
            const Icon = STEP_ICONS[idx] ?? Type;
            return (
              <StaggerCard key={item.step}>
                <article className="group ss-glass-subtle flex h-full flex-col justify-between rounded-2xl p-6 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB]/40 hover:shadow-lg hover:shadow-[#2563EB]/10">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#DCEEFF] to-[#EDE9FE] text-[#2563EB] transition-transform duration-200 group-hover:scale-105">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="font-mono text-sm font-bold text-[#8B5CF6]">
                        STEP {item.step}
                      </span>
                    </div>
                    <h3 className="mt-4 text-lg font-bold text-[#111827]">{item.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-[#475569]">
                      {item.description}
                    </p>
                  </div>
                </article>
              </StaggerCard>
            );
          })}
        </StaggerGrid>
      </div>
    </section>
  );
}
