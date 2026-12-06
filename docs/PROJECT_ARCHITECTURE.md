# ShortSuite Project Architecture

## 1. Source of Truth

All product, visual, language, pipeline, and security decisions follow `shortsuite-a-to-z-guide.pdf` (28 pages, v1.0, December 2026) at `G:\Short Suite`, updated with the Phase 02 visual direction (`#080B14`, `#3B82F6`, `#8B5CF6`).

## 2. Directory Layout

```text
G:\Short Suite\
├── logo.png                         # Original official brand logo (preserved untouched)
├── shortsuite-a-to-z-guide.pdf      # Official 28-page product guide (preserved untouched)
├── app/
│   ├── layout.tsx                   # Root fonts, #080B14 viewport, base metadata
│   ├── globals.css                  # Tailwind v4 theme + Phase 02 utility classes
│   ├── icon.png / apple-icon.png / favicon.ico
│   ├── page.tsx                     # Redesigned landing page (/)
│   ├── studio/page.tsx              # Studio workspace (/studio)
│   ├── dashboard/page.tsx           # Creator dashboard (/dashboard)
│   ├── my-videos/page.tsx           # Searchable/filterable video library (/my-videos)
│   ├── settings/page.tsx            # Local creator preferences & BYOK overview (/settings)
│   ├── pricing/page.tsx             # 4-tier informational pricing + comparison (/pricing)
│   ├── login/page.tsx               # Google OAuth foundation (/login)
│   ├── signup/page.tsx              # Onboarding foundation (/signup)
│   ├── privacy/page.tsx             # Privacy policy (/privacy)
│   └── terms/page.tsx               # Terms of service (/terms)
├── components/
│   ├── BrandLogo.tsx
│   ├── Navbar.tsx / Footer.tsx
│   ├── RouteShell.tsx / WorkspaceShell.tsx
│   ├── CaptionPreviewRenderer.tsx   # Shared 5-style caption renderer
│   ├── HeroSection.tsx / ProductPreviewFrame.tsx
│   ├── BenefitsSection.tsx / FeaturesSection.tsx / HowItWorksSection.tsx
│   ├── CategoryShowcaseSection.tsx / PricingSection.tsx / FaqSection.tsx / FinalCtaSection.tsx
│   ├── StudioFoundationPreview.tsx  # Interactive two-column Studio workspace
│   ├── MyVideosClient.tsx           # Search, filters, empty/loading/error/detail modal
│   └── SettingsClient.tsx           # Local preference persistence & BYOK format checks
├── config/                          # Typed presets, voices, captions, pricing, nav, stages
├── database/                        # Placeholder directory for Phase 03 Supabase SQL + RLS
├── docs/                            # Architecture, design system, assets, integrations
├── lib/
│   ├── metadata.ts                  # SEO & OpenGraph metadata helpers
│   ├── preferences.ts               # Browser localStorage creator preference store
│   └── supabase-status.ts           # Read-only public env check (zero secret reads)
├── public/brand/                    # Optimized web copies of official logo & extracted icon
├── styles/tokens.css                # CSS design system variables
└── types/shortsuite.ts              # Strict TypeScript domain interfaces
```

## 3. MVP vs. Future Scope

- **Phase 01**: Project foundation, original asset preservation, icon extraction, route shells.
- **Phase 02 (Current)**: Premium Dark + Blue/Violet UI/UX redesign, 6-stage interactive workflow preview, full responsive Studio configuration with local creator preference persistence, searchable/filterable library shell, 4-tier pricing comparison, and multi-viewport verification.
- **Phase 04 (Active)**: AI script & structured scene generation (Gemini Flash-Lite + Groq `gpt-oss-120b` fallback), Unsplash image & Pixabay image/video search, scene-to-media matching, and Supabase persistence under RLS.
- **Phase 05+ (Next)**: TTS voice generation, music/SFX, animated captions, Cloud Run FFmpeg rendering, and Cloudflare R2 7-day export storage.
