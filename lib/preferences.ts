import { useSyncExternalStore } from "react";
import { CAPTION_STYLES, LEGACY_CAPTION_ALIAS } from "@/config/captions";
import { ALL_MUSIC_MOODS } from "@/config/music";
import { VOICE_CATALOG } from "@/config/voices";
import type {
  CaptionStyleId,
  CreatorPreferences,
  DurationTarget,
  MusicMood,
} from "@/types/shortsuite";

const PREFS_STORAGE_KEY = "shortsuite_creator_prefs_v1";
const PREFS_EVENT = "shortsuite:prefs-updated";

export const DEFAULT_CREATOR_PREFERENCES: CreatorPreferences = {
  defaultLanguage: "English",
  defaultVoiceId: "am_michael",
  defaultCaptionStyleId: "kinetic-pro",
  defaultMusicMood: "Epic",
  defaultDurationTarget: "35-50s",
};

const VALID_LANGUAGES = new Set([
  "English",
  "Spanish",
  "Arabic",
  "French",
  "German",
  "Hindi",
  "Urdu",
]);

const VALID_MOODS = new Set<MusicMood>(ALL_MUSIC_MOODS);
const VALID_DURATIONS = new Set<DurationTarget>(["35-50s", "30-60s"]);
const VALID_CAPTIONS = new Set<CaptionStyleId>([
  ...CAPTION_STYLES.map((c) => c.id),
  ...Object.keys(LEGACY_CAPTION_ALIAS),
] as CaptionStyleId[]);
const VALID_VOICES = new Set<string>([
  ...VOICE_CATALOG.map((v) => v.id),
  "natural-podcast",
]);

let cachedRaw: string | null = null;
let cachedSnapshot: CreatorPreferences = DEFAULT_CREATOR_PREFERENCES;

function parsePreferences(raw: string | null): CreatorPreferences {
  if (!raw) return DEFAULT_CREATOR_PREFERENCES;
  try {
    const parsed = JSON.parse(raw) as Partial<CreatorPreferences>;
    return {
      defaultLanguage:
        parsed.defaultLanguage && VALID_LANGUAGES.has(parsed.defaultLanguage)
          ? parsed.defaultLanguage
          : DEFAULT_CREATOR_PREFERENCES.defaultLanguage,
      defaultVoiceId:
        parsed.defaultVoiceId && VALID_VOICES.has(parsed.defaultVoiceId)
          ? parsed.defaultVoiceId
          : DEFAULT_CREATOR_PREFERENCES.defaultVoiceId,
      defaultCaptionStyleId:
        parsed.defaultCaptionStyleId && VALID_CAPTIONS.has(parsed.defaultCaptionStyleId)
          ? parsed.defaultCaptionStyleId
          : DEFAULT_CREATOR_PREFERENCES.defaultCaptionStyleId,
      defaultMusicMood:
        parsed.defaultMusicMood && VALID_MOODS.has(parsed.defaultMusicMood)
          ? parsed.defaultMusicMood
          : DEFAULT_CREATOR_PREFERENCES.defaultMusicMood,
      defaultDurationTarget:
        parsed.defaultDurationTarget && VALID_DURATIONS.has(parsed.defaultDurationTarget)
          ? parsed.defaultDurationTarget
          : DEFAULT_CREATOR_PREFERENCES.defaultDurationTarget,
    };
  } catch {
    return DEFAULT_CREATOR_PREFERENCES;
  }
}

export function loadCreatorPreferences(): CreatorPreferences {
  if (typeof window === "undefined") {
    return DEFAULT_CREATOR_PREFERENCES;
  }
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedSnapshot;
    }
    cachedRaw = raw;
    cachedSnapshot = parsePreferences(raw);
    return cachedSnapshot;
  } catch {
    return DEFAULT_CREATOR_PREFERENCES;
  }
}

function getServerSnapshot(): CreatorPreferences {
  return DEFAULT_CREATOR_PREFERENCES;
}

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const handler = () => {
    cachedRaw = null;
    callback();
  };
  window.addEventListener("storage", handler);
  window.addEventListener(PREFS_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(PREFS_EVENT, handler);
  };
}

export function useCreatorPreferences(): CreatorPreferences {
  return useSyncExternalStore(subscribe, loadCreatorPreferences, getServerSnapshot);
}

export function saveCreatorPreferences(prefs: CreatorPreferences): boolean {
  if (typeof window === "undefined") return false;
  try {
    const serialized = JSON.stringify(prefs);
    window.localStorage.setItem(PREFS_STORAGE_KEY, serialized);
    cachedRaw = serialized;
    cachedSnapshot = prefs;
    window.dispatchEvent(new Event(PREFS_EVENT));
    return true;
  } catch {
    return false;
  }
}

export function resetCreatorPreferences(): CreatorPreferences {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(PREFS_STORAGE_KEY);
      cachedRaw = null;
      cachedSnapshot = DEFAULT_CREATOR_PREFERENCES;
      window.dispatchEvent(new Event(PREFS_EVENT));
    } catch {
      // Ignore storage removal errors in restricted browsing modes
    }
  }
  return DEFAULT_CREATOR_PREFERENCES;
}
