interface BucketEntry {
  timestamps: number[];
}

const buckets = new Map<string, BucketEntry>();
const MAX_BUCKETS = 2000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAfterSeconds: number;
}

/**
 * In-memory per-user sliding-window rate limiter for AI and stock media routes.
 */
export function checkRateLimit(
  bucketKey: string,
  limit: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  const windowStart = now - windowMs;

  if (buckets.size > MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (oldestKey) buckets.delete(oldestKey);
  }

  const entry = buckets.get(bucketKey) ?? { timestamps: [] };
  const recent = entry.timestamps.filter((ts) => ts > windowStart);

  if (recent.length >= limit) {
    const oldestInWindow = recent[0] ?? now;
    const resetAfterSeconds = Math.max(
      1,
      Math.ceil((oldestInWindow + windowMs - now) / 1000)
    );
    entry.timestamps = recent;
    buckets.set(bucketKey, entry);
    return {
      allowed: false,
      remaining: 0,
      resetAfterSeconds,
    };
  }

  recent.push(now);
  entry.timestamps = recent;
  buckets.set(bucketKey, entry);

  return {
    allowed: true,
    remaining: Math.max(0, limit - recent.length),
    resetAfterSeconds: Math.ceil(windowMs / 1000),
  };
}
