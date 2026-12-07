export interface SupabasePublicConfig {
  url: string;
  anonKey: string;
}

export interface SupabaseAdminConfig {
  url: string;
  serviceRoleKey: string;
}

export interface BackendEnvDiagnostic {
  supabasePublicConfigured: boolean;
  supabaseServiceRoleConfigured: boolean;
  byokEncryptionConfigured: boolean;
  googleOAuthEnabled: boolean;
  geminiConfigured: boolean;
  groqConfigured: boolean;
  unsplashConfigured: boolean;
  pixabayConfigured: boolean;
  googleTtsConfigured: boolean;
  voiceWorkerConfigured: boolean;
  cloudRunWorkerConfigured: boolean;
  r2Configured: boolean;
  missingVariables: string[];
}

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  const normalized = value.trim();
  if (!normalized) return true;
  return (
    normalized.includes("your-project-ref") ||
    normalized.includes("your-supabase-anon-key") ||
    normalized.includes("your-supabase-service-role-key") ||
    normalized.includes("replace-with-") ||
    normalized.includes("example")
  );
}

function isValidHttpUrl(value: string | undefined): value is string {
  if (!value || isPlaceholder(value)) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Reads and validates public Supabase configuration for browser/server SSR clients.
 * Supports NEXT_PUBLIC_SUPABASE_ANON_KEY (primary) and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (fallback).
 */
export function getSupabasePublicConfig(): SupabasePublicConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!isValidHttpUrl(url) || !anonKey || isPlaceholder(anonKey)) {
    return null;
  }

  return { url, anonKey };
}

export function isSupabaseConfigured(): boolean {
  return getSupabasePublicConfig() !== null;
}

export interface GoogleOAuthStatus {
  enabled: boolean;
  envFlagEnabled: boolean;
  supabaseProviderEnabled: boolean;
  supabaseCallbackUrl: string | null;
  reason: string;
}

export function isGoogleOAuthConfigured(): boolean {
  return (
    isSupabaseConfigured() &&
    process.env.NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED?.trim().toLowerCase() === "true"
  );
}

/**
 * Inspects live Supabase GoTrue /auth/v1/settings so the UI activates Google Sign-In
 * cleanly as soon as the Google provider is configured and enabled in Supabase Auth
 * (unless explicitly force-disabled via NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED=disabled).
 */
export async function getGoogleOAuthStatus(): Promise<GoogleOAuthStatus> {
  const publicConfig = getSupabasePublicConfig();
  const rawFlag = process.env.NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED?.trim().toLowerCase();
  const envFlagEnabled = rawFlag === "true";
  const forceDisabled = rawFlag === "disabled" || rawFlag === "off";

  if (!publicConfig) {
    return {
      enabled: false,
      envFlagEnabled,
      supabaseProviderEnabled: false,
      supabaseCallbackUrl: null,
      reason: "Supabase project URL and anon key are not configured.",
    };
  }

  const supabaseCallbackUrl = `${publicConfig.url.replace(/\/+$/, "")}/auth/v1/callback`;
  let supabaseProviderEnabled = false;

  try {
    const res = await fetch(`${publicConfig.url.replace(/\/+$/, "")}/auth/v1/settings`, {
      method: "GET",
      headers: { apikey: publicConfig.anonKey },
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const data = (await res.json()) as { external?: { google?: boolean } };
      supabaseProviderEnabled = data?.external?.google === true;
    }
  } catch {
    supabaseProviderEnabled = false;
  }

  if (forceDisabled) {
    return {
      enabled: false,
      envFlagEnabled,
      supabaseProviderEnabled,
      supabaseCallbackUrl,
      reason: "Google OAuth is explicitly disabled via NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED.",
    };
  }

  if (!supabaseProviderEnabled) {
    return {
      enabled: false,
      envFlagEnabled,
      supabaseProviderEnabled,
      supabaseCallbackUrl,
      reason:
        "Google OAuth provider is disabled in Supabase Auth (external.google = false). Create a Google Cloud OAuth Web Client (ID + Secret) and enable Google under Supabase Dashboard -> Authentication -> Providers.",
    };
  }

  return {
    enabled: true,
    envFlagEnabled: true,
    supabaseProviderEnabled: true,
    supabaseCallbackUrl,
    reason: "Google OAuth is enabled and active.",
  };
}

/**
 * Validates server-side Supabase service role credentials without ever exposing them to client code.
 */
export function getSupabaseAdminConfig(): SupabaseAdminConfig | null {
  if (typeof window !== "undefined") {
    throw new Error("Supabase service-role configuration cannot be accessed in browser code.");
  }

  const publicConfig = getSupabasePublicConfig();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!publicConfig || !serviceRoleKey || isPlaceholder(serviceRoleKey)) {
    return null;
  }

  return {
    url: publicConfig.url,
    serviceRoleKey,
  };
}

/**
 * Parses and validates a 256-bit AES key from BYOK_ENCRYPTION_KEY (64 hex chars or 32-byte base64).
 */
export function getByokEncryptionKeyBuffer(): Buffer | null {
  if (typeof window !== "undefined") {
    throw new Error("BYOK encryption key cannot be read in browser code.");
  }

  const raw = process.env.BYOK_ENCRYPTION_KEY?.trim();
  if (!raw || isPlaceholder(raw)) {
    return null;
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }

  try {
    const decoded = Buffer.from(raw, "base64");
    if (decoded.length === 32) {
      return decoded;
    }
  } catch {
    return null;
  }

  return null;
}

export function isByokEncryptionConfigured(): boolean {
  return getByokEncryptionKeyBuffer() !== null;
}

export function getServerGeminiApiKey(): string | null {
  if (typeof window !== "undefined") {
    throw new Error("GEMINI_API_KEY cannot be accessed in browser code.");
  }
  const value = process.env.GEMINI_API_KEY?.trim();
  return !value || isPlaceholder(value) ? null : value;
}

export function getServerGroqApiKey(): string | null {
  if (typeof window !== "undefined") {
    throw new Error("GROQ_API_KEY cannot be accessed in browser code.");
  }
  const value = process.env.GROQ_API_KEY?.trim();
  return !value || isPlaceholder(value) ? null : value;
}

export function getUnsplashAccessKey(): string | null {
  if (typeof window !== "undefined") {
    throw new Error("UNSPLASH_ACCESS_KEY cannot be accessed in browser code.");
  }
  const value = process.env.UNSPLASH_ACCESS_KEY?.trim();
  return !value || isPlaceholder(value) ? null : value;
}

export function getPixabayApiKey(): string | null {
  if (typeof window !== "undefined") {
    throw new Error("PIXABAY_API_KEY cannot be accessed in browser code.");
  }
  const value = process.env.PIXABAY_API_KEY?.trim();
  return !value || isPlaceholder(value) ? null : value;
}

export function getGoogleTtsApiKey(): string | null {
  if (typeof window !== "undefined") {
    throw new Error("Google Cloud TTS API key cannot be accessed in browser code.");
  }
  const value = process.env.GOOGLE_TTS_API_KEY?.trim();
  return value && !isPlaceholder(value) ? value : null;
}

export function getVoiceWorkerConfig(): { url: string; token: string | null } | null {
  if (typeof window !== "undefined") {
    throw new Error("Voice worker configuration cannot be accessed in browser code.");
  }
  const voiceUrl = process.env.VOICE_WORKER_URL?.trim();
  if (isValidHttpUrl(voiceUrl)) {
    const token = process.env.VOICE_WORKER_TOKEN?.trim() || null;
    return { url: voiceUrl.replace(/\/+$/, ""), token };
  }

  // Fallback seamlessly to the unified Cloud Run TTS + Render worker if configured
  const cloudRunUrl = process.env.CLOUD_RUN_RENDER_URL?.trim();
  const cloudRunSecret = process.env.CLOUD_RUN_API_SECRET?.trim();
  if (
    isValidHttpUrl(cloudRunUrl) &&
    !cloudRunUrl.includes("your-render-worker") &&
    cloudRunSecret &&
    !cloudRunSecret.includes("your-render-worker") &&
    !isPlaceholder(cloudRunSecret)
  ) {
    return { url: cloudRunUrl.replace(/\/+$/, ""), token: cloudRunSecret };
  }

  return null;
}

export function getPublicSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured && isValidHttpUrl(configured)) {
    return configured.replace(/\/+$/, "");
  }
  return "http://localhost:3000";
}

/**
 * Returns non-secret server diagnostic status for health checks & setup banners.
 */
export function getBackendEnvDiagnostic(): BackendEnvDiagnostic {
  const supabasePublicConfigured = getSupabasePublicConfig() !== null;
  const supabaseServiceRoleConfigured =
    typeof window === "undefined" ? getSupabaseAdminConfig() !== null : false;
  const byokEncryptionConfigured =
    typeof window === "undefined" ? isByokEncryptionConfigured() : false;
  const geminiConfigured =
    typeof window === "undefined" ? getServerGeminiApiKey() !== null : false;
  const groqConfigured =
    typeof window === "undefined" ? getServerGroqApiKey() !== null : false;
  const unsplashConfigured =
    typeof window === "undefined" ? getUnsplashAccessKey() !== null : false;
  const pixabayConfigured =
    typeof window === "undefined" ? getPixabayApiKey() !== null : false;
  const googleTtsConfigured =
    typeof window === "undefined" ? getGoogleTtsApiKey() !== null : false;
  const voiceWorkerConfigured =
    typeof window === "undefined" ? getVoiceWorkerConfig() !== null : false;
  const cloudRunWorkerConfigured =
    typeof window === "undefined"
      ? Boolean(
          isValidHttpUrl(process.env.CLOUD_RUN_RENDER_URL) &&
            !process.env.CLOUD_RUN_RENDER_URL?.includes("your-render-worker") &&
            process.env.CLOUD_RUN_API_SECRET?.trim() &&
            !isPlaceholder(process.env.CLOUD_RUN_API_SECRET)
        )
      : false;
  const r2Configured =
    typeof window === "undefined"
      ? Boolean(
          !isPlaceholder(process.env.R2_ACCOUNT_ID) &&
            !isPlaceholder(process.env.R2_ACCESS_KEY_ID) &&
            !isPlaceholder(process.env.R2_SECRET_ACCESS_KEY) &&
            !isPlaceholder(process.env.R2_BUCKET_NAME) &&
            !process.env.R2_ACCOUNT_ID?.includes("your-cloudflare") &&
            !process.env.R2_ACCESS_KEY_ID?.includes("your-r2-")
        )
      : false;

  const missingVariables: string[] = [];
  if (!isValidHttpUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)) {
    missingVariables.push("NEXT_PUBLIC_SUPABASE_URL");
  }
  const hasAnonKey =
    !isPlaceholder(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
    !isPlaceholder(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  if (!hasAnonKey) {
    missingVariables.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  }
  if (typeof window === "undefined") {
    if (isPlaceholder(process.env.SUPABASE_SERVICE_ROLE_KEY)) {
      missingVariables.push("SUPABASE_SERVICE_ROLE_KEY");
    }
    if (!byokEncryptionConfigured) {
      missingVariables.push("BYOK_ENCRYPTION_KEY");
    }
    if (!geminiConfigured) missingVariables.push("GEMINI_API_KEY");
    if (!groqConfigured) missingVariables.push("GROQ_API_KEY");
    if (!unsplashConfigured) missingVariables.push("UNSPLASH_ACCESS_KEY");
    if (!pixabayConfigured) missingVariables.push("PIXABAY_API_KEY");
  }

  return {
    supabasePublicConfigured,
    supabaseServiceRoleConfigured,
    byokEncryptionConfigured,
    googleOAuthEnabled: isGoogleOAuthConfigured(),
    geminiConfigured,
    groqConfigured,
    unsplashConfigured,
    pixabayConfigured,
    googleTtsConfigured,
    voiceWorkerConfigured,
    cloudRunWorkerConfigured,
    r2Configured,
    missingVariables,
  };
}
