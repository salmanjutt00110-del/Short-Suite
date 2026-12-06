const SECRET_PATTERNS: readonly RegExp[] = [
  /AIza[0-9A-Za-z\-_]{20,}/g,
  /AQ\.[0-9A-Za-z\-_]{20,}/g,
  /gsk_[0-9A-Za-z\-_]{20,}/g,
  /sb_secret_[0-9A-Za-z\-_]{16,}/g,
  /eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/g,
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
];

/**
 * Redacts API keys, JWTs, and bearer credentials before logging or returning diagnostics.
 */
export function sanitizeLogMessage(input: string): string {
  let output = input;
  for (const pattern of SECRET_PATTERNS) {
    output = output.replace(pattern, "[REDACTED_SECRET]");
  }
  return output;
}

/**
 * Produces a non-sensitive 4-character suffix hint for UI verification without exposing secrets.
 */
export function maskApiKeyHint(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 4) {
    return "****";
  }
  return `...${trimmed.slice(-4)}`;
}
