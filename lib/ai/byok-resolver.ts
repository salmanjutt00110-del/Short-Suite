import { decryptByokSecret, isByokEncryptionConfigured } from "@/lib/security/byok";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  getServerGeminiApiKey,
  getServerGroqApiKey,
} from "@/lib/supabase/env";

export interface ResolvedAiKeys {
  geminiKey: string | null;
  geminiSource: "byok" | "server_env" | "none";
  groqKey: string | null;
  groqSource: "byok" | "server_env" | "none";
}

/**
 * Resolves AI provider credentials strictly on the server:
 * 1) User's AES-256-GCM encrypted BYOK entry in `user_api_keys` (when service role + BYOK key configured).
 * 2) Optional system-level fallback from `GEMINI_API_KEY` / `GROQ_API_KEY`.
 */
export async function resolveAiProviderKeys(userId: string): Promise<ResolvedAiKeys> {
  if (typeof window !== "undefined") {
    throw new Error("resolveAiProviderKeys cannot execute in browser code.");
  }

  let geminiKey: string | null = null;
  let geminiSource: ResolvedAiKeys["geminiSource"] = "none";
  let groqKey: string | null = null;
  let groqSource: ResolvedAiKeys["groqSource"] = "none";

  const admin = tryCreateAdminSupabaseClient();
  if (admin && isByokEncryptionConfigured()) {
    const { data, error } = await admin
      .from("user_api_keys")
      .select("provider, encrypted_key, iv, auth_tag, key_version")
      .eq("user_id", userId);

    if (error) {
      console.error("[byok-resolver]", sanitizeLogMessage(error.message));
    } else if (data) {
      for (const row of data) {
        try {
          const decrypted = decryptByokSecret({
            provider: row.provider,
            encryptedKey: row.encrypted_key,
            iv: row.iv,
            authTag: row.auth_tag,
            keyVersion: row.key_version,
          });
          if (row.provider === "gemini" && decrypted) {
            geminiKey = decrypted;
            geminiSource = "byok";
          } else if (row.provider === "groq" && decrypted) {
            groqKey = decrypted;
            groqSource = "byok";
          }
        } catch (err) {
          console.error(
            "[byok-resolver decrypt]",
            sanitizeLogMessage(err instanceof Error ? err.message : "decrypt failed")
          );
        }
      }
    }
  }

  if (!geminiKey) {
    const envGemini = getServerGeminiApiKey();
    if (envGemini) {
      geminiKey = envGemini;
      geminiSource = "server_env";
    }
  }

  if (!groqKey) {
    const envGroq = getServerGroqApiKey();
    if (envGroq) {
      groqKey = envGroq;
      groqSource = "server_env";
    }
  }

  return {
    geminiKey,
    geminiSource,
    groqKey,
    groqSource,
  };
}
