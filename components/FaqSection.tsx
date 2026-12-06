"use client";

import { ChevronDown } from "lucide-react";
import { FAQ_ITEMS } from "@/config/pricing";
import { RevealBlock } from "@/components/MotionPrimitives";

export function FaqSection() {
  return (
    <section
      id="faq"
      className="border-b border-slate-200/80 bg-[#F8FBFF] py-12 sm:py-16 lg:py-20"
    >
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <RevealBlock className="text-center">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#2563EB]">FAQ</p>
          <h2 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-4xl">
            Frequently asked questions
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-[#475569] sm:text-base">
            Direct answers on vertical formats, voice selection, publishing scope, and phase status.
          </p>
        </RevealBlock>

        <RevealBlock delay={0.06} className="mt-8 space-y-3">
          {FAQ_ITEMS.map((item) => (
            <details
              key={item.id}
              className="group ss-card rounded-2xl transition-colors open:border-[#2563EB]/45"
            >
              <summary className="flex min-h-[54px] cursor-pointer list-none items-center justify-between gap-4 px-5 py-3.5 text-left text-sm font-bold text-[#111827] select-none sm:text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] [&::-webkit-details-marker]:hidden">
                <span>{item.question}</span>
                <ChevronDown
                  className="h-5 w-5 shrink-0 text-[#475569] transition-transform duration-200 group-open:rotate-180 group-open:text-[#2563EB]"
                  aria-hidden="true"
                />
              </summary>
              <div className="border-t border-slate-200/80 px-5 py-4 text-sm leading-relaxed text-[#475569]">
                {item.answer}
              </div>
            </details>
          ))}
        </RevealBlock>
      </div>
    </section>
  );
}
