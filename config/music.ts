import type { MusicMood } from "@/types/shortsuite";

export interface MusicMoodSpec {
  mood: MusicMood;
  label: string;
  energyLevel: "low" | "medium" | "high" | "dynamic";
  bpmRange: readonly [number, number];
  description: string;
  idealCategories: readonly string[];
  recommendedDuckingIntensity: "subtle" | "balanced" | "strong";
  recommendedMusicVolume: number;
}

export interface CategoryMusicGuidance {
  categoryId: string;
  categoryName: string;
  primaryMood: MusicMood;
  secondaryMoods: readonly MusicMood[];
  targetBpmRange: readonly [number, number];
  defaultMusicVolume: number;
  defaultDuckingIntensity: "subtle" | "balanced" | "strong";
  fadeInSeconds: number;
  fadeOutSeconds: number;
  rationale: string;
}

export const ALL_MUSIC_MOODS: readonly MusicMood[] = [
  "Epic",
  "Calm",
  "Hype",
  "Dark",
  "Luxury",
  "Documentary",
  "Cinematic",
  "Emotional",
  "Inspirational",
] as const;

export const MUSIC_MOOD_SPECS: readonly MusicMoodSpec[] = [
  {
    mood: "Epic",
    label: "Epic Orchestral",
    energyLevel: "dynamic",
    bpmRange: [95, 130],
    description: "Rising strings, brass swells, and wide cinematic tension.",
    idealCategories: ["Motivational Cinematic", "Space Documentary"],
    recommendedDuckingIntensity: "balanced",
    recommendedMusicVolume: 0.28,
  },
  {
    mood: "Calm",
    label: "Calm Ambient",
    energyLevel: "low",
    bpmRange: [65, 92],
    description: "Warm minimal pads and gentle acoustic space under narration.",
    idealCategories: ["Podcast Viral", "Space Documentary"],
    recommendedDuckingIntensity: "strong",
    recommendedMusicVolume: 0.18,
  },
  {
    mood: "Hype",
    label: "Hype Kinetic",
    energyLevel: "high",
    bpmRange: [118, 145],
    description: "Punchy synth drive and crisp percussion for fast retention hooks.",
    idealCategories: ["Mind-Blowing Facts", "Luxury Cars"],
    recommendedDuckingIntensity: "strong",
    recommendedMusicVolume: 0.24,
  },
  {
    mood: "Dark",
    label: "Dark Suspense",
    energyLevel: "medium",
    bpmRange: [80, 110],
    description: "Deep sub drones and moody analog pulse for mystery and drama.",
    idealCategories: ["Space Documentary", "Luxury Cars", "Mind-Blowing Facts"],
    recommendedDuckingIntensity: "balanced",
    recommendedMusicVolume: 0.25,
  },
  {
    mood: "Luxury",
    label: "Luxury Sleek",
    energyLevel: "medium",
    bpmRange: [96, 122],
    description: "Clean modern basslines and glossy minimal groove for wealth and design.",
    idealCategories: ["Luxury Cars"],
    recommendedDuckingIntensity: "balanced",
    recommendedMusicVolume: 0.26,
  },
  {
    mood: "Documentary",
    label: "Documentary Pulse",
    energyLevel: "medium",
    bpmRange: [85, 114],
    description: "Curious rhythmic marimbas and subtle tension beds for investigative storytelling.",
    idealCategories: ["Space Documentary", "Mind-Blowing Facts"],
    recommendedDuckingIntensity: "strong",
    recommendedMusicVolume: 0.22,
  },
  {
    mood: "Cinematic",
    label: "Cinematic Wide",
    energyLevel: "dynamic",
    bpmRange: [88, 124],
    description: "Atmospheric synth textures and emotional piano-to-strings builds.",
    idealCategories: ["Motivational Cinematic", "Space Documentary"],
    recommendedDuckingIntensity: "balanced",
    recommendedMusicVolume: 0.26,
  },
  {
    mood: "Emotional",
    label: "Emotional Piano",
    energyLevel: "low",
    bpmRange: [68, 96],
    description: "Expressive felt piano and delicate string sustains for personal reflection.",
    idealCategories: ["Motivational Cinematic", "Podcast Viral"],
    recommendedDuckingIntensity: "strong",
    recommendedMusicVolume: 0.22,
  },
  {
    mood: "Inspirational",
    label: "Inspirational Lift",
    energyLevel: "dynamic",
    bpmRange: [100, 128],
    description: "Uplifting arpeggios and bright resolves built around breakthrough moments.",
    idealCategories: ["Motivational Cinematic", "Podcast Viral"],
    recommendedDuckingIntensity: "balanced",
    recommendedMusicVolume: 0.26,
  },
] as const;

export const CATEGORY_MUSIC_GUIDANCE: Record<string, CategoryMusicGuidance> = {
  "Motivational Cinematic": {
    categoryId: "Motivational Cinematic",
    categoryName: "Motivational Cinematic",
    primaryMood: "Epic",
    secondaryMoods: ["Inspirational", "Cinematic", "Emotional"],
    targetBpmRange: [92, 128],
    defaultMusicVolume: 0.28,
    defaultDuckingIntensity: "balanced",
    fadeInSeconds: 0.6,
    fadeOutSeconds: 1.4,
    rationale: "Builds emotional tension during the hook and lifts gently under motivational resolves while preserving vocal clarity.",
  },
  "Mind-Blowing Facts": {
    categoryId: "Mind-Blowing Facts",
    categoryName: "Mind-Blowing Facts",
    primaryMood: "Hype",
    secondaryMoods: ["Documentary", "Dark", "Cinematic"],
    targetBpmRange: [108, 138],
    defaultMusicVolume: 0.24,
    defaultDuckingIntensity: "strong",
    fadeInSeconds: 0.35,
    fadeOutSeconds: 1.0,
    rationale: "Keeps fast-paced factual narration crisp via strong speech-priority ducking and energetic background pulse.",
  },
  "Space Documentary": {
    categoryId: "Space Documentary",
    categoryName: "Space Documentary",
    primaryMood: "Documentary",
    secondaryMoods: ["Dark", "Cinematic", "Epic"],
    targetBpmRange: [78, 112],
    defaultMusicVolume: 0.26,
    defaultDuckingIntensity: "balanced",
    fadeInSeconds: 0.9,
    fadeOutSeconds: 1.8,
    rationale: "Deep atmospheric textures create cosmic scale without masking mid-range documentary narration.",
  },
  "Luxury Cars": {
    categoryId: "Luxury Cars",
    categoryName: "Luxury Cars",
    primaryMood: "Luxury",
    secondaryMoods: ["Dark", "Hype", "Cinematic"],
    targetBpmRange: [96, 124],
    defaultMusicVolume: 0.27,
    defaultDuckingIntensity: "balanced",
    fadeInSeconds: 0.45,
    fadeOutSeconds: 1.2,
    rationale: "Modern sub-bass and sleek rhythmic percussion match high-contrast automotive visuals.",
  },
  "Podcast Viral": {
    categoryId: "Podcast Viral",
    categoryName: "Podcast Viral",
    primaryMood: "Calm",
    secondaryMoods: ["Inspirational", "Emotional", "Hype"],
    targetBpmRange: [74, 108],
    defaultMusicVolume: 0.18,
    defaultDuckingIntensity: "strong",
    fadeInSeconds: 0.5,
    fadeOutSeconds: 1.2,
    rationale: "Keeps conversational voice presence front-and-center with restrained low-profile bed energy.",
  },
};

export function getCategoryMusicGuidance(category: string, fallbackMood?: MusicMood): CategoryMusicGuidance {
  const found = CATEGORY_MUSIC_GUIDANCE[category];
  if (found) return found;
  const mood: MusicMood = fallbackMood && ALL_MUSIC_MOODS.includes(fallbackMood) ? fallbackMood : "Cinematic";
  return {
    categoryId: category,
    categoryName: category,
    primaryMood: mood,
    secondaryMoods: ["Epic", "Documentary", "Calm"],
    targetBpmRange: [88, 120],
    defaultMusicVolume: 0.24,
    defaultDuckingIntensity: "balanced",
    fadeInSeconds: 0.6,
    fadeOutSeconds: 1.2,
    rationale: "Balanced vocal-first music bed with automatic ducking beneath narration.",
  };
}
