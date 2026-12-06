import { CAPTION_STYLES } from "@/config/captions";
import { MVP_CATEGORIES } from "@/config/categories";
import { VOICE_CATALOG } from "@/config/voices";
import type { CaptionStyleId, DurationTarget, MusicMood } from "@/types/shortsuite";

const VALID_LANGUAGES = new Set([
  "English",
  "Spanish",
  "Arabic",
  "French",
  "German",
  "Hindi",
  "Urdu",
]);

const VALID_MOODS = new Set<MusicMood>([
  "Epic",
  "Calm",
  "Hype",
  "Dark",
  "Luxury",
  "Documentary",
  "Cinematic",
  "Emotional",
  "Inspirational",
]);
const VALID_DURATIONS = new Set<DurationTarget>(["35-50s", "30-60s"]);
const VALID_CAPTIONS = new Set<CaptionStyleId>([
  ...CAPTION_STYLES.map((c) => c.id),
  "bold-black-box" as CaptionStyleId,
]);
const VALID_CATEGORIES = new Set(MVP_CATEGORIES.map((c) => c.id));
const VALID_VOICES = new Set<string>([
  ...VOICE_CATALOG.map((v) => v.id),
  "natural-podcast",
]);

export const PROTECTED_APP_ROUTES = [
  "/create",
  "/dashboard",
  "/studio",
  "/my-videos",
  "/settings",
  "/admin",
] as const;

export const AUTH_ENTRY_ROUTES = ["/login", "/signup"] as const;

export function isProtectedRoutePath(pathname: string): boolean {
  return PROTECTED_APP_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
}

export function isAuthEntryPath(pathname: string): boolean {
  return AUTH_ENTRY_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
}

/**
 * Prevents open-redirect vulnerabilities by accepting only same-origin relative paths.
 */
export function sanitizeRedirectPath(
  candidate: string | null | undefined,
  fallback = "/dashboard"
): string {
  if (!candidate) return fallback;
  const trimmed = candidate.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  return trimmed;
}

export function validateEmail(email: string): string | null {
  const normalized = email.trim().toLowerCase();
  if (!normalized || normalized.length > 254) {
    return "Enter a valid email address.";
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return "Enter a valid email address.";
  }
  return null;
}

export function validatePasswordForSignup(password: string): string | null {
  if (password.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  if (password.length > 128) {
    return "Password must be 128 characters or fewer.";
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return "Password must include at least one letter and one number.";
  }
  return null;
}

export interface PasswordStrengthAssessment {
  score: 0 | 1 | 2 | 3 | 4;
  label: "Empty" | "Weak" | "Fair" | "Good" | "Strong";
  hasMinLength: boolean;
  hasLetterAndNumber: boolean;
  hasMixedCaseOrSymbol: boolean;
  isLongEnoughBonus: boolean;
}

export function evaluatePasswordStrength(password: string): PasswordStrengthAssessment {
  if (!password) {
    return {
      score: 0,
      label: "Empty",
      hasMinLength: false,
      hasLetterAndNumber: false,
      hasMixedCaseOrSymbol: false,
      isLongEnoughBonus: false,
    };
  }

  const hasMinLength = password.length >= 8;
  const hasLetterAndNumber = /[a-zA-Z]/.test(password) && /[0-9]/.test(password);
  const hasMixedCaseOrSymbol =
    (/[a-z]/.test(password) && /[A-Z]/.test(password)) ||
    /[^a-zA-Z0-9\s]/.test(password);
  const isLongEnoughBonus = password.length >= 12;

  let points = 0;
  if (hasMinLength) points += 1;
  if (hasLetterAndNumber) points += 1;
  if (hasMixedCaseOrSymbol) points += 1;
  if (isLongEnoughBonus && hasMinLength && hasLetterAndNumber) points += 1;

  if (!hasMinLength) {
    return {
      score: 1,
      label: "Weak",
      hasMinLength,
      hasLetterAndNumber,
      hasMixedCaseOrSymbol,
      isLongEnoughBonus,
    };
  }

  const score = Math.min(4, Math.max(1, points)) as 1 | 2 | 3 | 4;
  const labels: Record<1 | 2 | 3 | 4, "Weak" | "Fair" | "Good" | "Strong"> = {
    1: "Weak",
    2: "Fair",
    3: "Good",
    4: "Strong",
  };

  return {
    score,
    label: labels[score],
    hasMinLength,
    hasLetterAndNumber,
    hasMixedCaseOrSymbol,
    isLongEnoughBonus,
  };
}

export function validatePasswordForLogin(password: string): string | null {
  if (!password || password.length < 1) {
    return "Enter your password.";
  }
  return null;
}

export function validateFullName(fullName: string): string | null {
  const trimmed = fullName.trim();
  if (trimmed.length < 2 || trimmed.length > 80) {
    return "Full name must be between 2 and 80 characters.";
  }
  return null;
}

export function isValidUuid(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    id.trim()
  );
}

export function validateProfilePatch(payload: unknown): {
  fullName?: string;
  avatarUrl?: string | null;
  error?: string;
} {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { error: "Request body must be a JSON object." };
  }

  const record = payload as Record<string, unknown>;
  const result: { fullName?: string; avatarUrl?: string | null } = {};

  if ("fullName" in record) {
    if (typeof record.fullName !== "string") {
      return { error: "fullName must be a string." };
    }
    const err = validateFullName(record.fullName);
    if (err) return { error: err };
    result.fullName = record.fullName.trim();
  }

  if ("avatarUrl" in record) {
    if (record.avatarUrl === null || record.avatarUrl === "") {
      result.avatarUrl = null;
    } else if (typeof record.avatarUrl === "string") {
      try {
        const parsed = new URL(record.avatarUrl.trim());
        if (parsed.protocol !== "https:") {
          return { error: "avatarUrl must use HTTPS." };
        }
        result.avatarUrl = parsed.toString();
      } catch {
        return { error: "avatarUrl must be a valid URL." };
      }
    } else {
      return { error: "avatarUrl must be a URL string or null." };
    }
  }

  if (!("fullName" in result) && !("avatarUrl" in result)) {
    return { error: "Provide fullName or avatarUrl to update." };
  }

  return result;
}

export function validateUserSettingsPatch(payload: unknown): {
  data?: {
    preferred_language?: string;
    default_voice?: string;
    default_music_mood?: MusicMood;
    default_caption_style?: CaptionStyleId;
    default_duration?: DurationTarget;
  };
  error?: string;
} {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { error: "Request body must be a JSON object." };
  }

  const record = payload as Record<string, unknown>;
  const update: {
    preferred_language?: string;
    default_voice?: string;
    default_music_mood?: MusicMood;
    default_caption_style?: CaptionStyleId;
    default_duration?: DurationTarget;
  } = {};

  const lang = record.preferredLanguage ?? record.preferred_language ?? record.defaultLanguage;
  if (lang !== undefined) {
    if (typeof lang !== "string" || !VALID_LANGUAGES.has(lang)) {
      return { error: "Unsupported preferred language value." };
    }
    update.preferred_language = lang;
  }

  const voice = record.defaultVoice ?? record.default_voice ?? record.defaultVoiceId;
  if (voice !== undefined) {
    if (typeof voice !== "string" || !VALID_VOICES.has(voice)) {
      return { error: "Unsupported default voice identifier." };
    }
    update.default_voice = voice;
  }

  const mood = record.defaultMusicMood ?? record.default_music_mood;
  if (mood !== undefined) {
    if (typeof mood !== "string" || !VALID_MOODS.has(mood as MusicMood)) {
      return { error: "Unsupported default music mood." };
    }
    update.default_music_mood = mood as MusicMood;
  }

  const caption =
    record.defaultCaptionStyle ?? record.default_caption_style ?? record.defaultCaptionStyleId;
  if (caption !== undefined) {
    if (typeof caption !== "string" || !VALID_CAPTIONS.has(caption as CaptionStyleId)) {
      return { error: "Unsupported default caption style." };
    }
    update.default_caption_style = caption as CaptionStyleId;
  }

  const duration =
    record.defaultDuration ?? record.default_duration ?? record.defaultDurationTarget;
  if (duration !== undefined) {
    if (typeof duration !== "string" || !VALID_DURATIONS.has(duration as DurationTarget)) {
      return { error: "Unsupported default duration target." };
    }
    update.default_duration = duration as DurationTarget;
  }

  if (Object.keys(update).length === 0) {
    return { error: "No valid settings fields were provided." };
  }

  return { data: update };
}

export function validateCreateVideoDraft(payload: unknown): {
  data?: {
    title: string;
    topic: string;
    category: string;
  };
  error?: string;
} {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { error: "Request body must be a JSON object." };
  }

  const record = payload as Record<string, unknown>;
  const rawTopic = typeof record.topic === "string" ? record.topic.trim() : "";
  const rawCategory = typeof record.category === "string" ? record.category.trim() : "";
  const rawTitle =
    typeof record.title === "string" && record.title.trim().length > 0
      ? record.title.trim()
      : rawTopic.slice(0, 80);

  if (rawTopic.length < 6 || rawTopic.length > 500) {
    return { error: "Topic must be between 6 and 500 characters." };
  }
  if (rawTitle.length < 1 || rawTitle.length > 200) {
    return { error: "Title must be between 1 and 200 characters." };
  }
  if (!VALID_CATEGORIES.has(rawCategory)) {
    return { error: "Category must be one of the 5 supported MVP categories." };
  }

  return {
    data: {
      title: rawTitle,
      topic: rawTopic,
      category: rawCategory,
    },
  };
}
