import { createPageMetadata } from "@/lib/metadata";
import { RouteShell } from "@/components/RouteShell";
import { BRAND } from "@/config/brand";

export const metadata = createPageMetadata(
  "Privacy Policy",
  "ShortSuite Privacy Policy covering Google authentication scope, BYOK storage rules, and 7-day export deletion.",
  "/privacy"
);

export default function PrivacyPage() {
  return (
    <RouteShell
      badge="Legal"
      title="Privacy Policy"
      subtitle="How ShortSuite handles account metadata, creator preferences, BYOK API keys, and 7-day MP4 export retention."
    >
      <div className="ss-card rounded-2xl p-6 sm:p-8 space-y-6 text-sm leading-relaxed text-[#475569]">
        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#0F172A]">
            1. Account Data &amp; Authentication
          </h2>
          <p>
            ShortSuite uses Google OAuth and encrypted session cookies via Supabase Auth rather
            than collecting plaintext passwords. User records store only basic profile details
            (name, email, plan tier, join date), project metadata, usage credits, and creative assets.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#0F172A]">
            2. Local Preferences &amp; BYOK Storage
          </h2>
          <p>
            Non-sensitive creator defaults (preferred language, voice ID, caption style, music mood,
            and duration target) are saved locally in browser{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[#0F172A]">localStorage</code>.
            Under the pilot BYOK design, creator-supplied Gemini and Groq API keys stay strictly on
            the user&apos;s device and are never stored in ShortSuite&apos;s PostgreSQL database.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#0F172A]">3. 7-Day Export Retention</h2>
          <p>
            Generated {BRAND.videoSpec.resolution} MP4 exports stored on Cloudflare R2 are subject to
            an automatic {BRAND.videoSpec.exportRetentionDays}-day retention policy and are deleted
            automatically after 7 days.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#0F172A]">4. Row-Level Isolation &amp; Non-Sale</h2>
          <p>
            Supabase Row-Level Security restricts project visibility strictly to the owning
            creator. Personal records and generated media are never sold to third parties.
          </p>
        </section>
      </div>
    </RouteShell>
  );
}
