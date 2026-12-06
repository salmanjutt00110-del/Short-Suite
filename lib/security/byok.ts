import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { getByokEncryptionKeyBuffer, isByokEncryptionConfigured } from "@/lib/supabase/env";
import { maskApiKeyHint } from "@/lib/security/redaction";
import type { DbByokProvider } from "@/types/database";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const KEY_VERSION = 1;

export class ByokConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ByokConfigError";
  }
}

export class ByokValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ByokValidationError";
  }
}

export interface EncryptedByokPayload {
  provider: DbByokProvider;
  encryptedKey: string;
  iv: string;
  authTag: string;
  keyVersion: number;
  keyHint: string;
}

/**
 * Validates provider API key shape before encryption without logging or storing plaintext.
 */
export function validateProviderKeyFormat(provider: DbByokProvider, rawKey: string): string {
  const trimmed = rawKey.trim();

  if (!trimmed || trimmed.length < 20 || trimmed.length > 256 || /\s/.test(trimmed)) {
    throw new ByokValidationError(
      `Enter a valid ${provider === "gemini" ? "Gemini" : "Groq"} API key (20–256 non-whitespace characters).`
    );
  }

  if (provider === "gemini" && !trimmed.startsWith("AIza") && !trimmed.startsWith("AQ.")) {
    throw new ByokValidationError(
      "Gemini API keys should begin with 'AIza' or 'AQ.'."
    );
  }

  if (provider === "groq" && !trimmed.startsWith("gsk_")) {
    throw new ByokValidationError("Groq API keys should begin with 'gsk_'.");
  }

  return trimmed;
}

/**
 * Encrypts a creator's Gemini or Groq key with AES-256-GCM using the server-side encryption key.
 * Refuses to store anything if BYOK_ENCRYPTION_KEY is missing or malformed.
 */
export function encryptByokSecret(
  provider: DbByokProvider,
  rawKey: string
): EncryptedByokPayload {
  if (typeof window !== "undefined") {
    throw new ByokConfigError("BYOK encryption must only execute on the server.");
  }

  const keyBuffer = getByokEncryptionKeyBuffer();
  if (!keyBuffer) {
    throw new ByokConfigError(
      "Server BYOK encryption is disabled because BYOK_ENCRYPTION_KEY is not configured with a valid 256-bit key."
    );
  }

  const validated = validateProviderKeyFormat(provider, rawKey);
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, keyBuffer, iv);
  cipher.setAAD(Buffer.from(`shortsuite:${provider}:v${KEY_VERSION}`, "utf8"));

  const encrypted = Buffer.concat([cipher.update(validated, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    provider,
    encryptedKey: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    keyVersion: KEY_VERSION,
    keyHint: maskApiKeyHint(validated),
  };
}

/**
 * Decrypts a stored AES-256-GCM BYOK key strictly on the server for internal worker dispatch.
 */
export function decryptByokSecret(payload: {
  provider: DbByokProvider;
  encryptedKey: string;
  iv: string;
  authTag: string;
  keyVersion: number;
}): string {
  if (typeof window !== "undefined") {
    throw new ByokConfigError("BYOK decryption must only execute on the server.");
  }

  const keyBuffer = getByokEncryptionKeyBuffer();
  if (!keyBuffer) {
    throw new ByokConfigError(
      "Server BYOK decryption unavailable because BYOK_ENCRYPTION_KEY is missing or invalid."
    );
  }

  const iv = Buffer.from(payload.iv, "base64");
  const authTag = Buffer.from(payload.authTag, "base64");
  const ciphertext = Buffer.from(payload.encryptedKey, "base64");

  const decipher = createDecipheriv(ALGORITHM, keyBuffer, iv);
  decipher.setAAD(Buffer.from(`shortsuite:${payload.provider}:v${payload.keyVersion}`, "utf8"));
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

export { isByokEncryptionConfigured };
