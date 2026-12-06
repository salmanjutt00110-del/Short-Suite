import crypto from "node:crypto";

interface CachedPreviewEntry {
  audioBuffer: Buffer;
  mimeType: "audio/wav" | "audio/mpeg";
  format: "wav" | "mp3";
  durationSeconds: number;
  sampleRate: number;
  createdAt: number;
}

const PREVIEW_TTL_MS = 1000 * 60 * 30;
const MAX_PREVIEW_CACHE_ITEMS = 24;

const globalPreviewStore = globalThis as typeof globalThis & {
  __shortSuiteVoicePreviewCache?: Map<string, CachedPreviewEntry>;
};

function getCache(): Map<string, CachedPreviewEntry> {
  if (!globalPreviewStore.__shortSuiteVoicePreviewCache) {
    globalPreviewStore.__shortSuiteVoicePreviewCache = new Map();
  }
  return globalPreviewStore.__shortSuiteVoicePreviewCache;
}

export function buildPreviewCacheKey(options: {
  provider: string;
  voiceId: string;
  speechRate: number;
  sampleText: string;
}): string {
  return crypto
    .createHash("sha256")
    .update(
      `${options.provider}::${options.voiceId}::${options.speechRate.toFixed(2)}::${options.sampleText}`
    )
    .digest("hex");
}

export function getCachedPreview(key: string): CachedPreviewEntry | null {
  const cache = getCache();
  const entry = cache.get(key);
  if (!entry) return null;

  if (Date.now() - entry.createdAt > PREVIEW_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return entry;
}

export function setCachedPreview(
  key: string,
  entry: Omit<CachedPreviewEntry, "createdAt">
): void {
  const cache = getCache();
  if (cache.size >= MAX_PREVIEW_CACHE_ITEMS) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(key, { ...entry, createdAt: Date.now() });
}
