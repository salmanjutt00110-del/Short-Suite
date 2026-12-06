"use client";

import { Zap, ShieldCheck, Smartphone, KeyRound } from "lucide-react";
import { StaggerCard, StaggerGrid } from "@/components/MotionPrimitives";

const BENEFITS = [
  {
    title: "Zero Manual Timeline Editing",
    description:
      "Replace multi-hour scripting, voice recording, clip hunting, and subtitle alignment with one structured workflow.",
    icon: Zap,
  },
  {
    title: "Copyright-Safe Visual Sourcing",
    description:
      "Stock footage and photography come strictly from licensed APIs like Pixabay and Unsplash, avoiding risky third-party scrapes.",
    icon: ShieldCheck,
  },
  {
    title: "Engineered for Vertical Retention",
    description:
      "Every Short enforces a 0–3s hook, 2–4s visual cuts, ducked music, and safe-zone captions built for mobile feeds.",
    icon: Smartphone,
  },
  {
    title: "Creator-Controlled BYOK Architecture",
    description:
      "Designed around free-tier infrastructure and Bring Your Own Key flexibility so usage stays transparent and sustainable.",
    icon: KeyRound,
  },
] as const;

export function BenefitsSection() {
  return (
    <section className="border-b border-slate-200/80 bg-white py-10 sm:py-14">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <StaggerGrid className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {BENEFITS.map((benefit) => {
            const Icon = benefit.icon;
            return (
              <StaggerCard key={benefit.title}>
                <article className="group ss-glass-subtle h-full rounded-2xl p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB]/35 hover:shadow-md hover:shadow-[#2563EB]/10">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#DCEEFF] text-[#2563EB] transition-transform duration-200 group-hover:scale-105">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h2 className="mt-3.5 text-base font-bold text-[#111827]">{benefit.title}</h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#475569]">
                    {benefit.description}
                  </p>
                </article>
              </StaggerCard>
            );
          })}
        </StaggerGrid>
      </div>
    </section>
  );
}
