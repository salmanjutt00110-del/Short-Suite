import { createPageMetadata } from "@/lib/metadata";
import { RouteShell } from "@/components/RouteShell";
import { BRAND } from "@/config/brand";

export const metadata = createPageMetadata(
  "Terms of Service",
  "ShortSuite Terms of Service covering product scope, copyright-safe sourcing, BYOK responsibility, and pre-launch status.",
  "/terms"
);

export default function TermsPage() {
  return (
    <RouteShell
      badge="Legal"
      title="Terms of Service"
      subtitle="Usage terms and scope boundaries for the ShortSuite AI faceless short-video platform."
    >
      <div className="ss-card rounded-2xl p-6 sm:p-8 space-y-6 text-sm leading-relaxed text-[#475569]">
        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#0F172A]">1. Service Scope</h2>
          <p>
            ShortSuite is dedicated exclusively to automated {BRAND.videoSpec.aspectRatio}{" "}
            short-form videos ({BRAND.videoSpec.resolution}, {BRAND.videoSpec.durationRange})
            for vertical Shorts, Reels, and TikTok creators.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#0F172A]">2. Copyright &amp; Media Sourcing</h2>
          <p>
            Automated media sourcing is restricted to licensed free sources (Pixabay, Unsplash, and
            authorized free media catalogs). Unauthorized scraping from third-party
            platforms or unverified downloads is strictly prohibited.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#0F172A]">3. BYOK &amp; Third-Party Quotas</h2>
          <p>
            When Bring Your Own Key (BYOK) integrations run, creators remain
            responsible for adhering to the terms and quota rules of their chosen API providers
            (Google Gemini, Groq, Unsplash, and Pixabay).
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#0F172A]">
            4. Export Retention &amp; Informational Pricing
          </h2>
          <p>
            Completed exports are retained for {BRAND.videoSpec.exportRetentionDays} days before
            automatic deletion. Plans displayed on Pricing reflect upcoming subscription tiers.
          </p>
        </section>
      </div>
    </RouteShell>
  );
}
