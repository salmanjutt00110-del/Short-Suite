import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";
import { BRAND } from "@/config/brand";
import { PRIMARY_NAV_ITEMS, WORKSPACE_NAV_ITEMS } from "@/config/pricing";

export function Footer() {
  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-14">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          <div className="space-y-4 md:col-span-5">
            <BrandLogo variant="full" />
            <p className="max-w-sm text-sm leading-relaxed text-[#475569]">
              {BRAND.tagline} AI-powered faceless short-video studio engineered exclusively for{" "}
              {BRAND.videoSpec.resolution} ({BRAND.videoSpec.aspectRatio}) vertical Shorts.
            </p>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#2563EB]/25 bg-[#DCEEFF]/60 px-3 py-1 text-xs font-semibold text-[#1E3A8A]">
              <span className="h-2 w-2 rounded-full bg-[#2563EB]" aria-hidden="true" />
              9:16 AI Faceless Shorts • English Primary
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[#111827]">
                Product
              </h2>
              <ul className="mt-3 space-y-1.5 text-sm font-medium text-[#475569]">
                {PRIMARY_NAV_ITEMS.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="inline-flex min-h-[36px] items-center transition-colors hover:text-[#2563EB]"
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
                <li>
                  <Link
                    href="/#styles"
                    className="inline-flex min-h-[36px] items-center transition-colors hover:text-[#2563EB]"
                  >
                    Categories
                  </Link>
                </li>
                <li>
                  <Link
                    href="/#faq"
                    className="inline-flex min-h-[36px] items-center transition-colors hover:text-[#2563EB]"
                  >
                    FAQ
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[#111827]">
                Workspace
              </h2>
              <ul className="mt-3 space-y-1.5 text-sm font-medium text-[#475569]">
                {WORKSPACE_NAV_ITEMS.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="inline-flex min-h-[36px] items-center transition-colors hover:text-[#2563EB]"
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div className="col-span-2 sm:col-span-1">
              <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[#111827]">
                Legal &amp; Access
              </h2>
              <ul className="mt-3 space-y-1.5 text-sm font-medium text-[#475569]">
                <li>
                  <Link
                    href="/privacy"
                    className="inline-flex min-h-[36px] items-center hover:text-[#2563EB]"
                  >
                    Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link
                    href="/terms"
                    className="inline-flex min-h-[36px] items-center hover:text-[#2563EB]"
                  >
                    Terms of Service
                  </Link>
                </li>
                <li>
                  <Link
                    href="/login"
                    className="inline-flex min-h-[36px] items-center hover:text-[#2563EB]"
                  >
                    Sign In
                  </Link>
                </li>
                <li>
                  <Link
                    href="/signup"
                    className="inline-flex min-h-[36px] items-center hover:text-[#2563EB]"
                  >
                    Get Started
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-slate-200 pt-6 text-xs font-medium text-[#475569] sm:flex-row sm:items-center sm:justify-between">
          <p>&copy; {new Date().getFullYear()} {BRAND.name}. All rights reserved.</p>
          <p>
            Automated 9:16 AI video workflows • Target export:{" "}
            {BRAND.videoSpec.format} ({BRAND.videoSpec.resolution}).
          </p>
        </div>
      </div>
    </footer>
  );
}
