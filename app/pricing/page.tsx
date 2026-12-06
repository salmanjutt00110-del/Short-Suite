import Link from "next/link";
import { Check, Info, ArrowRight } from "lucide-react";
import { createPageMetadata } from "@/lib/metadata";
import { RouteShell } from "@/components/RouteShell";
import { PRICING_TIERS } from "@/config/pricing";

export const metadata = createPageMetadata(
  "Pricing",
  "ShortSuite Free Launch Pilot ($0 — 3 Shorts/day included free, resets daily at midnight UTC) plus post-pilot roadmap tiers.",
  "/pricing"
);

const COMPARISON_ROWS = [
  {
    feature: "Daily Video Allowance",
    free: "3 videos / day (Free)",
    starter: "10–12+ / day (Admin Boost)",
    pro: "100 / month (Planned)",
    business: "Team volume (Planned)",
  },
  {
    feature: "Cost Right Now",
    free: "$0 (100% Free Pilot)",
    starter: "$0 (Request via Admin)",
    pro: "Not charged during pilot",
    business: "Not charged during pilot",
  },
  {
    feature: "Caption Styles & SFX",
    free: "All 30 motion presets",
    starter: "All 30 motion presets",
    pro: "Full style library",
    business: "Full library + custom",
  },
  {
    feature: "Export Format",
    free: "1080 × 1920 H.264 MP4",
    starter: "1080 × 1920 H.264 MP4",
    pro: "Priority cloud queue",
    business: "Dedicated priority",
  },
  {
    feature: "Export Retention (R2)",
    free: "7 days",
    starter: "7 days",
    pro: "7 days",
    business: "7+ days (planned)",
  },
  {
    feature: "Pilot Billing Status",
    free: "Active Free Now",
    starter: "Free Admin Boost",
    pro: "Coming Post-Pilot",
    business: "Future Plan",
  },
] as const;

export default function PricingPage() {
  return (
    <RouteShell
      badge="100% Free Launch Pilot"
      title="Free Pilot Pricing — 3 Shorts Every Day"
      subtitle="Right now all core ShortSuite creation tools are free with a 3 videos/day daily limit (resets automatically at midnight UTC). Custom 10–12+ daily allowances are managed by the Founder Admin panel."
    >
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {PRICING_TIERS.map((tier) => (
          <article
            key={tier.id}
            className={`flex flex-col justify-between rounded-2xl p-6 transition-transform duration-200 hover:-translate-y-0.5 ${
              tier.highlighted ? "ss-card-elevated ss-panel-shadow" : "ss-card"
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-[#111827]">{tier.name}</h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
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
              <p className="mt-2 text-sm text-[#475569]">{tier.summary}</p>
              <ul className="mt-5 space-y-2 border-t border-slate-200/80 pt-4 text-xs text-[#111827]">
                {tier.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2">
                    <Check
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563EB]"
                      aria-hidden="true"
                    />
                    <span className="text-[#334155]">{feature}</span>
                  </li>
                ))}
              </ul>
            </div>

            {tier.priceMonthly === 0 ? (
              <Link
                href="/create"
                className={`mt-6 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition ${
                  tier.highlighted
                    ? "ss-gradient-bg ss-pill-glow text-white hover:opacity-95"
                    : "border border-slate-200 bg-[#F8FBFF] text-[#111827] hover:border-[#2563EB]"
                }`}
              >
                Start Creating Free
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : (
              <div className="mt-6 rounded-full border border-slate-200 bg-[#F8FBFF] px-3 py-2.5 text-center text-xs font-semibold text-[#475569]">
                Future post-pilot plan
              </div>
            )}
          </article>
        ))}
      </div>

      {/* Responsive Plan Comparison */}
      <section className="ss-card mt-8 overflow-hidden rounded-2xl">
        <div className="border-b border-slate-200/80 px-5 py-4">
          <h2 className="text-base font-bold text-[#111827]">Daily &amp; Roadmap Comparison</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs sm:text-sm">
            <thead className="border-b border-slate-200/80 bg-[#F8FBFF] text-[#475569]">
              <tr>
                <th className="px-4 py-3 font-bold">Feature</th>
                <th className="px-4 py-3 font-bold text-[#111827]">Free Pilot ($0)</th>
                <th className="px-4 py-3 font-bold text-[#2563EB]">Admin Boost ($0 Pilot)</th>
                <th className="px-4 py-3 font-bold text-[#8B5CF6]">Pro (Planned)</th>
                <th className="px-4 py-3 font-bold text-[#111827]">Business (Planned)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.feature} className="hover:bg-[#F8FBFF]">
                  <td className="px-4 py-3 font-semibold text-[#111827]">{row.feature}</td>
                  <td className="px-4 py-3 font-medium text-[#0F172A]">{row.free}</td>
                  <td className="px-4 py-3 font-medium text-[#111827]">{row.starter}</td>
                  <td className="px-4 py-3 text-[#475569]">{row.pro}</td>
                  <td className="px-4 py-3 text-[#475569]">{row.business}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="ss-card mt-8 flex flex-col items-start justify-between gap-4 rounded-2xl p-6 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#2563EB]" aria-hidden="true" />
          <p className="text-sm text-[#475569]">
            Ready to generate your next 9:16 Short right now? Start in the guided{" "}
            <strong className="text-[#111827]">Create Short</strong> flow or{" "}
            <strong className="text-[#111827]">Studio</strong> workspace using your free daily credits.
          </p>
        </div>
        <Link
          href="/create"
          className="ss-gradient-bg ss-pill-glow inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold text-white sm:w-auto"
        >
          Create Short Free
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </RouteShell>
  );
}
