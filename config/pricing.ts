import type { FaqItem, NavItem, PricingTier } from "@/types/shortsuite";

export const PRIMARY_NAV_ITEMS: readonly NavItem[] = [
  { label: "Home", href: "/" },
  { label: "Features", href: "/#features" },
  { label: "How It Works", href: "/#how-it-works" },
  { label: "Pricing", href: "/pricing" },
] as const;

export const WORKSPACE_NAV_ITEMS: readonly NavItem[] = [
  { label: "Studio", href: "/studio" },
  { label: "Dashboard", href: "/dashboard" },
  { label: "My Videos", href: "/my-videos" },
  { label: "Settings", href: "/settings" },
  { label: "Pricing", href: "/pricing" },
] as const;

export const PRICING_TIERS: readonly PricingTier[] = [
  {
    id: "free",
    name: "Free Pilot",
    priceMonthly: 0,
    videosLabel: "3 videos / day",
    videosPerMonth: 90,
    watermark: "Full 1080×1920 MP4",
    summary:
      "Everything in ShortSuite is 100% free right now during our creator launch pilot — generate up to 3 vertical Shorts every day.",
    features: [
      "3 vertical Shorts per day (resets daily at UTC 00:00)",
      "All 30 animated motion-graphics caption presets",
      "Auto AI script, voiceover, ducked music & SFX cues",
      "1080 × 1920 H.264 MP4 export with 7-day download",
      "Admin-adjustable custom limits (10–12+ / day on request)",
    ],
    highlighted: true,
    statusLabel: "Active Free Pilot",
  },
  {
    id: "starter",
    name: "Creator Growth",
    priceMonthly: 0,
    videosLabel: "Custom Admin Boost",
    videosPerMonth: null,
    watermark: "Full Studio Access",
    summary:
      "Need 10–12+ Shorts per day during the free pilot? Approved creator Gmail accounts are boosted directly from the Founder Admin panel.",
    features: [
      "10 to 12+ Shorts per day (free during pilot)",
      "Same instant AI creation & FFmpeg render pipeline",
      "Expanded style & multi-language voice options",
      "Viral title, description & hashtag packs",
      "No credit card required during pilot",
    ],
    statusLabel: "Free Pilot Boost",
  },
  {
    id: "pro",
    name: "Pro (Planned)",
    priceMonthly: 25,
    videosLabel: "100 videos / month",
    videosPerMonth: 100,
    watermark: "No watermark",
    summary:
      "Post-pilot commercial subscription planned after our free launch window closes.",
    features: [
      "Future high-volume monthly allocation",
      "Priority cloud rendering queue",
      "Custom prompt mode & all voice options",
      "Dedicated Cloudflare R2 export retention",
    ],
    statusLabel: "Coming Post-Pilot",
  },
  {
    id: "business",
    name: "Business (Planned)",
    priceMonthly: 49,
    videosLabel: "Team & Agency Scale",
    videosPerMonth: null,
    watermark: "Team Workspace",
    summary:
      "Future team and multi-channel agency plan reserved for post-pilot international scale.",
    features: [
      "Shared team workspaces (Upcoming)",
      "Custom volume quotas per seat (Upcoming)",
      "Managed cloud API credits (Upcoming)",
      "Priority founder support",
    ],
    statusLabel: "Future Roadmap",
  },
] as const;

export const HOW_IT_WORKS_FOUR_STEPS = [
  {
    step: "01",
    title: "1. Topic",
    description:
      "Type any idea in plain words. ShortSuite detects the niche and plans a 0–3s hook.",
  },
  {
    step: "02",
    title: "2. Script",
    description:
      "AI drafts your timed narration, scene breakdown, and bold highlight keywords automatically.",
  },
  {
    step: "03",
    title: "3. Clips & Voice",
    description:
      "Licensed stock visuals, lifelike voiceover, ducked music, SFX, and animated captions align together.",
  },
  {
    step: "04",
    title: "4. Ready Video",
    description:
      "Export a crisp 1080 × 1920 MP4 (9:16, 30 FPS) with copy-ready title and hashtag metadata.",
  },
] as const;

export const WORKFLOW_STAGES = [
  {
    id: "topic",
    stepNumber: 1,
    label: "Topic",
    tool: "Topic or Custom Prompt",
    summary: "User enters a single-line idea or creative brief inside Studio.",
  },
  {
    id: "script",
    stepNumber: 2,
    label: "AI Script",
    tool: "Gemini Flash-Lite / Groq",
    summary: "Generates a 30–60s vertical script (75–150 words) with a strict 0–3s hook.",
  },
  {
    id: "voiceover",
    stepNumber: 3,
    label: "Voiceover",
    tool: "Kokoro-82M / Edge TTS",
    summary: "Produces crisp narration plus word-level timing maps for caption sync.",
  },
  {
    id: "visuals",
    stepNumber: 4,
    label: "Visual Scenes",
    tool: "Unsplash & Pixabay APIs",
    summary: "Selects copyright-safe clips, smart-cropped to 9:16 with 2–4s visual pacing.",
  },
  {
    id: "captions",
    stepNumber: 5,
    label: "Captions",
    tool: "5 Preset Styles + SFX",
    summary: "Burns word-by-word animated captions inside safe zones alongside ducked music.",
  },
  {
    id: "final",
    stepNumber: 6,
    label: "Final Short",
    tool: "FFmpeg + Cloudflare R2",
    summary: "Exports 1080 × 1920 H.264 MP4 retained for 7 days plus 5 viral title packs.",
  },
] as const;

export const FAQ_ITEMS: readonly FaqItem[] = [
  {
    id: "what-is-shortsuite",
    question: "What is ShortSuite?",
    answer:
      "ShortSuite is an AI-powered faceless short-video platform designed around one automated workflow: enter a topic, select a preset, and create a ready-to-upload 9:16 Short complete with hook-first scripting, voiceover, licensed clips, music, SFX, and animated captions.",
  },
  {
    id: "how-does-it-work",
    question: "How does it work?",
    answer:
      "You enter a topic or custom prompt, choose duration and caption style, and ShortSuite automatically handles category detection, script, visuals, voiceover, music, SFX, and 1080 × 1920 MP4 rendering.",
  },
  {
    id: "video-formats",
    question: "Which video formats are supported?",
    answer:
      "ShortSuite exports strictly vertical 9:16 MP4 (H.264) videos at 1080 × 1920 pixels, 30 FPS, and 30–60 seconds duration (35–50 seconds ideal), compatible with YouTube Shorts, TikTok, Instagram Reels, and Facebook Reels. Long-form horizontal video is excluded.",
  },
  {
    id: "supported-languages",
    question: "Which languages are supported?",
    answer:
      "English is the primary language across the interface, brand identity, and default Kokoro-82M voices. Future multi-language voice options via Edge TTS cover Spanish, Arabic, French, German, plus Hindi and Urdu as optional voice selections.",
  },
  {
    id: "choose-voice",
    question: "Can I choose my voice?",
    answer:
      "Yes. Each category preset selects a calibrated default voice (such as am_michael, af_bella, or bf_emma), and creators can customize their preferred voice profile in Studio or save defaults in Settings.",
  },
  {
    id: "auto-publishing",
    question: "Is automatic publishing available?",
    answer:
      "No. Creators download their exported 1080 × 1920 MP4 file and upload it manually to YouTube Shorts, TikTok, or Instagram Reels.",
  },
  {
    id: "subscriptions-active",
    question: "Is ShortSuite free to use right now?",
    answer:
      "Yes. During our Free Launch Pilot, every account starts completely free with 3 Shorts per day (resetting daily at midnight UTC), including all 30 animated caption styles, voiceover, AI SFX, and 1080 × 1920 MP4 exports. Custom higher daily allowances (10–12+/day) can be granted by the founder admin.",
  },
] as const;
