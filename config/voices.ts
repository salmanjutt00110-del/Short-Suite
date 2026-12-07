export type VoiceProviderId = "kokoro" | "edge_tts" | "google_tts";

export type VoiceLanguage =
  | "English"
  | "Hindi"
  | "Urdu"
  | "Spanish"
  | "Arabic"
  | "French"
  | "German";

export interface VoiceCatalogEntry {
  id: string;
  voiceId: string;
  name: string;
  displayName: string;
  label: string;
  engine: string;
  provider: VoiceProviderId;
  providerLabel: string;
  language: VoiceLanguage;
  locale: string;
  gender: "Male" | "Female";
  tone: string;
  accent: string;
  bestFor: string;
  sampleLine: string;
  supportedControls: {
    speed: boolean;
    minRate: number;
    maxRate: number;
    defaultRate: number;
    pitch: boolean;
  };
  availabilityStatus: "available" | "unavailable";
  previewSupported: boolean;
  isDefaultForLanguage?: boolean;
  isPrimaryLanguage?: boolean;
}

/**
 * Single centralized catalog of live-verified TTS voices for ShortSuite.
 * Only voices tested and verified against Kokoro-82M or Microsoft Edge TTS are
 * marked "available". Optional Google Cloud TTS remains inactive unless
 * server-side credentials are configured.
 */
const RAW_VOICE_CATALOG: Array<
  Omit<VoiceCatalogEntry, "label" | "engine" | "isPrimaryLanguage">
> = [
  // Primary English — Kokoro-82M (Self-Hosted CPU/GPU ONNX)
  {
    id: "am_michael",
    voiceId: "am_michael",
    name: "Michael",
    displayName: "Michael (Deep Narrator)",
    provider: "kokoro",
    providerLabel: "Kokoro-82M Neural",
    language: "English",
    locale: "en-US",
    gender: "Male",
    tone: "Deep Cinematic",
    accent: "American English",
    bestFor: "Motivation, Luxury Cars, Space Documentary",
    sampleLine:
      "Most creators spend three hours editing every short. Watch how one workflow builds a complete reel fast.",
    supportedControls: {
      speed: true,
      minRate: 0.7,
      maxRate: 1.4,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
    isDefaultForLanguage: true,
  },
  {
    id: "af_bella",
    voiceId: "af_bella",
    name: "Bella",
    displayName: "Bella (Crisp Storyteller)",
    provider: "kokoro",
    providerLabel: "Kokoro-82M Neural",
    language: "English",
    locale: "en-US",
    gender: "Female",
    tone: "Warm Storyteller",
    accent: "American English",
    bestFor: "Mind-Blowing Facts, Psychology, Daily Habits",
    sampleLine:
      "Your brain forgets seventy percent of routine days, yet remembers one vivid visual hook for years.",
    supportedControls: {
      speed: true,
      minRate: 0.7,
      maxRate: 1.4,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
  },
  {
    id: "bf_emma",
    voiceId: "bf_emma",
    name: "Emma",
    displayName: "Emma (Editorial British)",
    provider: "kokoro",
    providerLabel: "Kokoro-82M Neural",
    language: "English",
    locale: "en-GB",
    gender: "Female",
    tone: "Refined Analytical",
    accent: "British English",
    bestFor: "Science Explainers, Quiet Luxury, Documentary",
    sampleLine:
      "A single teaspoon of neutron star matter weighs more than every mountain range on Earth.",
    supportedControls: {
      speed: true,
      minRate: 0.7,
      maxRate: 1.4,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
  },

  // English Backup & Expressive Voices — Microsoft Edge Neural TTS
  {
    id: "en-US-AndrewNeural",
    voiceId: "en-US-AndrewNeural",
    name: "Andrew",
    displayName: "Andrew (Edge Deep Male)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "English",
    locale: "en-US",
    gender: "Male",
    tone: "Confident Warm Narration",
    accent: "American English",
    bestFor: "Documentaries, Motivation, Facts (Cloud Fallback)",
    sampleLine:
      "Most creators spend three hours editing every short. Watch how one workflow builds a complete reel fast.",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.4,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
  },
  {
    id: "en-US-AriaNeural",
    voiceId: "en-US-AriaNeural",
    name: "Aria",
    displayName: "Aria (Edge Crisp Female)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "English",
    locale: "en-US",
    gender: "Female",
    tone: "Dynamic Storyteller",
    accent: "American English",
    bestFor: "Mind-Blowing Facts, Psychology, Explain-It Reels",
    sampleLine:
      "Your brain forgets seventy percent of routine days, yet remembers one vivid visual hook for years.",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.4,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
  },
  {
    id: "en-GB-SoniaNeural",
    voiceId: "en-GB-SoniaNeural",
    name: "Sonia",
    displayName: "Sonia (Edge British Female)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "English",
    locale: "en-GB",
    gender: "Female",
    tone: "Editorial Documentary",
    accent: "British English",
    bestFor: "Quiet Luxury, Science Explainers, History",
    sampleLine:
      "A single teaspoon of neutron star matter weighs more than every mountain range on Earth.",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.4,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
  },

  // Hindi — Microsoft Edge Neural TTS
  {
    id: "hi-IN-SwaraNeural",
    voiceId: "hi-IN-SwaraNeural",
    name: "Swara",
    displayName: "Swara (Hindi Natural)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "Hindi",
    locale: "hi-IN",
    gender: "Female",
    tone: "Expressive Clear",
    accent: "Hindi (India)",
    bestFor: "Motivational Reels, Facts, Educational Shorts",
    sampleLine: "सफलता हर दिन किए गए छोटे प्रयासों का नतीजा होती है।",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.35,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
    isDefaultForLanguage: true,
  },
  {
    id: "hi-IN-MadhurNeural",
    voiceId: "hi-IN-MadhurNeural",
    name: "Madhur",
    displayName: "Madhur (Hindi Documentary)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "Hindi",
    locale: "hi-IN",
    gender: "Male",
    tone: "Measured Deep",
    accent: "Hindi (India)",
    bestFor: "Space Facts, Automotive, History Shorts",
    sampleLine: "अंतरिक्ष के तीन अद्भुत रहस्य जो आपको चौंका देंगे।",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.35,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
  },

  // Urdu — Microsoft Edge Neural TTS
  {
    id: "ur-PK-AsadNeural",
    voiceId: "ur-PK-AsadNeural",
    name: "Asad",
    displayName: "Asad (Urdu Narrator)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "Urdu",
    locale: "ur-PK",
    gender: "Male",
    tone: "Authoritative Calm",
    accent: "Urdu (Pakistan)",
    bestFor: "Motivational Stories, Documentary, Trivia",
    sampleLine: "زندگی میں کامیابی چھوٹے مگر مسلسل قدموں سے ملتی ہے۔",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.35,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
    isDefaultForLanguage: true,
  },
  {
    id: "ur-PK-UzmaNeural",
    voiceId: "ur-PK-UzmaNeural",
    name: "Uzma",
    displayName: "Uzma (Urdu Storyteller)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "Urdu",
    locale: "ur-PK",
    gender: "Female",
    tone: "Warm Articulated",
    accent: "Urdu (Pakistan)",
    bestFor: "Everyday Insights, Science & Facts",
    sampleLine: "آج ہم کائنات کے تین حیرت انگیز راز جانیں گے۔",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.35,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
  },

  // Spanish — Microsoft Edge Neural TTS
  {
    id: "es-ES-AlvaroNeural",
    voiceId: "es-ES-AlvaroNeural",
    name: "Alvaro",
    displayName: "Alvaro (Spanish Narrator)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "Spanish",
    locale: "es-ES",
    gender: "Male",
    tone: "Crisp Documentary",
    accent: "Spanish (Spain)",
    bestFor: "Motivation, Tech, Fact Reels",
    sampleLine: "La disciplina diaria construye resultados extraordinarios.",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.35,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
    isDefaultForLanguage: true,
  },
  {
    id: "es-ES-ElviraNeural",
    voiceId: "es-ES-ElviraNeural",
    name: "Elvira",
    displayName: "Elvira (Spanish Clear)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "Spanish",
    locale: "es-ES",
    gender: "Female",
    tone: "Warm Editorial",
    accent: "Spanish (Spain)",
    bestFor: "Lifestyle, Education, Viral Hooks",
    sampleLine: "Cada pequeño paso diario construye el éxito.",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.35,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
  },

  // Arabic — Microsoft Edge Neural TTS
  {
    id: "ar-SA-HamedNeural",
    voiceId: "ar-SA-HamedNeural",
    name: "Hamed",
    displayName: "Hamed (Arabic Deep)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "Arabic",
    locale: "ar-SA",
    gender: "Male",
    tone: "Resonant Documentary",
    accent: "Arabic (Saudi Arabia)",
    bestFor: "Documentary, Philosophy, Space",
    sampleLine: "النجاح يبدأ بخطوة صغيرة كل يوم.",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.35,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
    isDefaultForLanguage: true,
  },
  {
    id: "ar-SA-ZariyahNeural",
    voiceId: "ar-SA-ZariyahNeural",
    name: "Zariyah",
    displayName: "Zariyah (Arabic Story)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "Arabic",
    locale: "ar-SA",
    gender: "Female",
    tone: "Smooth Storyteller",
    accent: "Arabic (Saudi Arabia)",
    bestFor: "Insights, Science, Daily Mindset",
    sampleLine: "كل فكرة عظيمة تبدأ بخطوة واحدة.",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.35,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
  },

  // French — Microsoft Edge Neural TTS
  {
    id: "fr-FR-YvetteNeural",
    voiceId: "fr-FR-YvetteNeural",
    name: "Yvette",
    displayName: "Yvette (French Editorial)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "French",
    locale: "fr-FR",
    gender: "Female",
    tone: "Refined Narration",
    accent: "French (France)",
    bestFor: "Quiet Luxury, Storytelling, Lifestyle",
    sampleLine: "La régularité transforme chaque petite idée en succès.",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.35,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
    isDefaultForLanguage: true,
  },
  {
    id: "fr-FR-YvesNeural",
    voiceId: "fr-FR-YvesNeural",
    name: "Yves",
    displayName: "Yves (French Documentary)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "French",
    locale: "fr-FR",
    gender: "Male",
    tone: "Calm Documentary",
    accent: "French (France)",
    bestFor: "History, Science, Cinema Facts",
    sampleLine: "Chaque grande histoire commence par une phrase.",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.35,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
  },

  // German — Microsoft Edge Neural TTS
  {
    id: "de-DE-TanjaNeural",
    voiceId: "de-DE-TanjaNeural",
    name: "Tanja",
    displayName: "Tanja (German Analytical)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "German",
    locale: "de-DE",
    gender: "Female",
    tone: "Crisp Precision",
    accent: "German (Germany)",
    bestFor: "Tech Explainers, Space, Fact Lists",
    sampleLine: "Konstanz schlägt Talent auf lange Sicht.",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.35,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
    isDefaultForLanguage: true,
  },
  {
    id: "de-DE-ChristophNeural",
    voiceId: "de-DE-ChristophNeural",
    name: "Christoph",
    displayName: "Christoph (German Narrator)",
    provider: "edge_tts",
    providerLabel: "Edge Neural TTS",
    language: "German",
    locale: "de-DE",
    gender: "Male",
    tone: "Deep Measured",
    accent: "German (Germany)",
    bestFor: "Engineering, Automotive, Mindset",
    sampleLine: "Kleine Schritte führen zu großen Ergebnissen.",
    supportedControls: {
      speed: true,
      minRate: 0.75,
      maxRate: 1.35,
      defaultRate: 1.0,
      pitch: false,
    },
    availabilityStatus: "available",
    previewSupported: true,
  },
];

export const VOICE_CATALOG: VoiceCatalogEntry[] = RAW_VOICE_CATALOG.map((item) => ({
  ...item,
  label: `${item.id} (${item.name} • ${item.gender})`,
  engine: `${item.providerLabel} — ${item.accent}`,
  isPrimaryLanguage: item.language === "English",
}));

const LEGACY_VOICE_ALIAS: Record<string, string> = {
  "natural-podcast": "am_michael",
  "es-neural": "es-ES-AlvaroNeural",
  "ar-neural": "ar-SA-HamedNeural",
  "fr-neural": "fr-FR-YvetteNeural",
  "de-neural": "de-DE-TanjaNeural",
};

export const VOICE_LANGUAGES: VoiceLanguage[] = [
  "English",
  "Hindi",
  "Urdu",
  "Spanish",
  "Arabic",
  "French",
  "German",
];

export function getVoiceById(id: string): VoiceCatalogEntry | null {
  const mappedId = LEGACY_VOICE_ALIAS[id] ?? id;
  return (
    VOICE_CATALOG.find(
      (v) => (v.id === mappedId || v.voiceId === mappedId) && v.availabilityStatus === "available"
    ) ?? null
  );
}

export function getDefaultVoiceForLanguage(language?: string | null): VoiceCatalogEntry {
  const langMatch = VOICE_CATALOG.find(
    (v) =>
      v.language.toLowerCase() === (language || "").trim().toLowerCase() &&
      v.availabilityStatus === "available" &&
      v.isDefaultForLanguage
  );
  if (langMatch) return langMatch;

  const anyInLang = VOICE_CATALOG.find(
    (v) =>
      v.language.toLowerCase() === (language || "").trim().toLowerCase() &&
      v.availabilityStatus === "available"
  );
  if (anyInLang) return anyInLang;

  return VOICE_CATALOG[0]!;
}

export function getAvailableVoices(language?: string | null): VoiceCatalogEntry[] {
  const available = VOICE_CATALOG.filter((v) => v.availabilityStatus === "available");
  if (!language || language === "All") return available;
  return available.filter((v) => v.language.toLowerCase() === language.toLowerCase());
}

const GOOGLE_TTS_FALLBACK_MAP: Record<string, { voiceId: string; locale: string; gender: "Male" | "Female" }> = {
  English: { voiceId: "en-US-Neural2-D", locale: "en-US", gender: "Male" },
  "English-Female": { voiceId: "en-US-Neural2-F", locale: "en-US", gender: "Female" },
  "English-GB": { voiceId: "en-GB-Neural2-A", locale: "en-GB", gender: "Female" },
  Hindi: { voiceId: "hi-IN-Wavenet-A", locale: "hi-IN", gender: "Female" },
  Spanish: { voiceId: "es-ES-Neural2-A", locale: "es-ES", gender: "Female" },
  Arabic: { voiceId: "ar-XA-Wavenet-B", locale: "ar-XA", gender: "Male" },
  French: { voiceId: "fr-FR-Neural2-A", locale: "fr-FR", gender: "Female" },
  German: { voiceId: "de-DE-Neural2-F", locale: "de-DE", gender: "Female" },
};

/**
 * Returns an ordered fallback synthesis chain for a requested voice:
 * 1) Exact requested voice
 * 2) Matching language/accent Edge TTS voice(s) when Kokoro or primary voice fails
 * 3) Optional Google Cloud TTS entry when GOOGLE_TTS_API_KEY is configured
 */
export function getFallbackVoiceChain(
  primaryVoice: VoiceCatalogEntry,
  options?: { includeGoogleTts?: boolean }
): VoiceCatalogEntry[] {
  const chain: VoiceCatalogEntry[] = [primaryVoice];
  const seenIds = new Set<string>([primaryVoice.id]);

  const edgeCandidates = VOICE_CATALOG.filter(
    (v) =>
      v.provider === "edge_tts" &&
      v.availabilityStatus === "available" &&
      v.language === primaryVoice.language &&
      !seenIds.has(v.id)
  ).sort((a, b) => {
    const scoreA =
      (a.locale === primaryVoice.locale ? 2 : 0) + (a.gender === primaryVoice.gender ? 1 : 0);
    const scoreB =
      (b.locale === primaryVoice.locale ? 2 : 0) + (b.gender === primaryVoice.gender ? 1 : 0);
    return scoreB - scoreA;
  });

  for (const cand of edgeCandidates) {
    seenIds.add(cand.id);
    chain.push(cand);
  }

  if (options?.includeGoogleTts) {
    const mapKey =
      primaryVoice.locale === "en-GB"
        ? "English-GB"
        : primaryVoice.language === "English" && primaryVoice.gender === "Female"
          ? "English-Female"
          : primaryVoice.language;
    const g = GOOGLE_TTS_FALLBACK_MAP[mapKey];
    if (g && !seenIds.has(g.voiceId)) {
      chain.push({
        id: g.voiceId,
        voiceId: g.voiceId,
        name: g.voiceId,
        displayName: `${primaryVoice.language} Neural (Google Cloud TTS)`,
        label: `${g.voiceId} (Google Cloud TTS)`,
        engine: `Google Cloud TTS — ${g.locale}`,
        provider: "google_tts",
        providerLabel: "Google Cloud TTS",
        language: primaryVoice.language,
        locale: g.locale,
        gender: g.gender,
        tone: primaryVoice.tone,
        accent: primaryVoice.accent,
        bestFor: primaryVoice.bestFor,
        sampleLine: primaryVoice.sampleLine,
        supportedControls: {
          speed: true,
          minRate: 0.7,
          maxRate: 1.5,
          defaultRate: 1.0,
          pitch: false,
        },
        availabilityStatus: "available",
        previewSupported: true,
        isPrimaryLanguage: primaryVoice.language === "English",
      });
    }
  }

  return chain;
}

/** Compatibility alias preserved for Phase 01-04 imports */
export const VOICE_PRESETS = VOICE_CATALOG;
