import { CAPTION_STYLES } from "@/config/captions";
import { inferCategoryAndBriefHeuristic } from "@/lib/ai/visual-intelligence";
import type { VideoSceneRow } from "@/types/database";
import type {
  CaptionAnimationPreset,
  CaptionPositionZone,
  CaptionStyleId,
} from "@/types/shortsuite";

export interface CaptionStyleRecommendation {
  recommendedStyleId: CaptionStyleId;
  alternateSuggestions: readonly CaptionStyleId[];
  recommendedAnimationPreset: CaptionAnimationPreset;
  recommendedFontSizePx: number;
  recommendedPositionZone: CaptionPositionZone;
  recommendedOutlineStrength: number;
  recommendedGlowStrength: number;
  recommendedShadowStrength: number;
  contrastOverrideApplied: boolean;
  explanation: string;
  perStyleFit: Record<string, string>;
}

const PRESET_DEFAULT_MAP: Record<
  string,
  {
    primary: CaptionStyleId;
    alternates: readonly CaptionStyleId[];
    animation: CaptionAnimationPreset;
    reason: string;
  }
> = {
  "motivational-cinematic": {
    primary: "kinetic-pro",
    alternates: ["shani-red-glow", "power-punch"],
    animation: "pop-in",
    reason: "Kinetic Pro (alternates: Shani Red Glow, Power Punch) brings bold authoritative typography and crimson power highlights over low-key cinematic visuals.",
  },
  "mind-blowing-facts": {
    primary: "yellow-punch",
    alternates: ["impact-words", "highlight-sweep"],
    animation: "keyword-highlight",
    reason: "Yellow Punch (alternates: Impact Words, Highlight Sweep) focuses retention onto numbers, reveals, and rapid factual pacing.",
  },
  "space-documentary": {
    primary: "cinematic-wordflow",
    alternates: ["minimal-white", "neon-outline"],
    animation: "fade-in",
    reason: "Cinematic Wordflow (alternates: Minimal White, Neon Outline) preserves deep cosmic atmosphere with wide editorial spacing and restrained glow.",
  },
  "luxury-cars": {
    primary: "luxe-motion",
    alternates: ["chrome-metal", "neon-purple"],
    animation: "underline-reveal",
    reason: "Luxe Motion (alternates: Chrome Metal, Neon Purple) pairs metallic/champagne editorial precision with sleek motion easing.",
  },
  "podcast-viral": {
    primary: "minimal-white",
    alternates: ["clean-shadow", "cinematic-wordflow"],
    animation: "soft-scale",
    reason: "Minimal White (alternates: Clean Shadow, Cinematic Wordflow) puts conversational clarity forward with ultra-clean transparent stroke contrast.",
  },
};

export function recommendCaptionStyleForVideo(options: {
  category: string;
  topic: string;
  language: string;
  scenes: readonly VideoSceneRow[];
}): CaptionStyleRecommendation {
  const brief = inferCategoryAndBriefHeuristic({
    topic: options.topic,
    categoryOverride: options.category,
  });

  const lowerTopic = options.topic.toLowerCase();
  let base = PRESET_DEFAULT_MAP[brief.mapped_preset_id] ?? PRESET_DEFAULT_MAP["motivational-cinematic"]!;

  if (/(ai|robot|cyber|futuristic|quantum|software|chip)/.test(lowerTopic)) {
    base = {
      primary: "neon-outline",
      alternates: ["cyber-glow", "electric-blue"],
      animation: "subtle-glow",
      reason: "Neon Outline (alternates: Cyber Glow, Electric Blue) reinforces modern futuristic technology cues with crisp luminous strokes.",
    };
  } else if (/(history|empire|philosophy|ancient|mystery|case file)/.test(lowerTopic)) {
    base = {
      primary: "editorial-serif",
      alternates: ["typewriter-cinematic", "clean-shadow"],
      animation: "fade-in",
      reason: "Editorial Serif (alternates: Typewriter Cinematic, Clean Shadow) elevates historical & investigative narration with serif editorial gravitas.",
    };
  }

  const visualText = options.scenes
    .map((s) => `${s.visual_description} ${s.visual_search_terms.join(" ")}`)
    .join(" ")
    .toLowerCase();

  const hasBrightOrBusyVisuals =
    /(white|snow|bright|daylight|sunlight|clouds|sky|beach|crowd|confetti|fireworks|glacier)/.test(
      visualText
    );

  const recommendedStyleId: CaptionStyleId =
    hasBrightOrBusyVisuals && (base.primary === "minimal-white" || base.primary === "cinematic-wordflow")
      ? "dark-shadow-pro"
      : base.primary;
  const recommendedAnimationPreset: CaptionAnimationPreset =
    hasBrightOrBusyVisuals ? "slide-up" : base.animation;
  const contrastOverrideApplied = hasBrightOrBusyVisuals;
  const recommendedOutlineStrength = hasBrightOrBusyVisuals ? 1.45 : 1.05;
  const recommendedShadowStrength = hasBrightOrBusyVisuals ? 1.4 : 1.0;
  const recommendedGlowStrength = recommendedStyleId === "cinematic-wordflow" ? 0.2 : 1.0;

  const explanation = contrastOverrideApplied
    ? `${base.reason} Bright/busy scene lighting triggered enhanced outline (1.45×) & shadow depth (1.4×) so transparent captions stay crisp without ugly subtitle boxes.`
    : base.reason;

  const isRtlScript =
    options.language === "Urdu" || options.language === "Arabic";
  const recommendedFontSizePx = isRtlScript ? 58 : 56;
  const recommendedPositionZone: CaptionPositionZone = "lower-third";

  const perStyleFit: Record<string, string> = {};
  for (const style of CAPTION_STYLES) {
    perStyleFit[style.id] =
      style.id === recommendedStyleId
        ? `AI Primary Pick (${brief.detected_category_label})`
        : base.alternates.includes(style.id)
        ? `AI Alternate Fit`
        : style.bestFor;
  }

  return {
    recommendedStyleId,
    alternateSuggestions: base.alternates,
    recommendedAnimationPreset,
    recommendedFontSizePx,
    recommendedPositionZone,
    recommendedOutlineStrength,
    recommendedGlowStrength,
    recommendedShadowStrength,
    contrastOverrideApplied,
    explanation,
    perStyleFit,
  };
}
