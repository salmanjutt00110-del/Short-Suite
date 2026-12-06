import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import {
  ByokConfigError,
  ByokValidationError,
  encryptByokSecret,
  isByokEncryptionConfigured,
} from "@/lib/security/byok";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import type { ByokProviderStatus, DbByokProvider } from "@/types/database";

const SUPPORTED_PROVIDERS: readonly DbByokProvider[] = ["gemini", "groq"];

function parseProvider(value: unknown): DbByokProvider | null {
  if (value === "gemini" || value === "groq") {
    return value;
  }
  return null;
}

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const encryptionConfigured = isByokEncryptionConfigured();
  const admin = tryCreateAdminSupabaseClient();

  if (!encryptionConfigured || !admin) {
    const disabledStatuses: ByokProviderStatus[] = SUPPORTED_PROVIDERS.map((provider) => ({
      provider,
      configured: false,
      keyHint: null,
      updatedAt: null,
    }));

    return NextResponse.json(
      {
        encryptionConfigured: false,
        storageEnabled: false,
        missingConfig: !admin
          ? "SUPABASE_SERVICE_ROLE_KEY or BYOK_ENCRYPTION_KEY is missing."
          : "BYOK_ENCRYPTION_KEY is missing or invalid.",
        providers: disabledStatuses,
      },
      { status: 200 }
    );
  }

  const { data, error } = await admin
    .from("user_api_keys")
    .select("provider, key_hint, updated_at")
    .eq("user_id", auth.user.id);

  if (error) {
    console.error("[api/byok GET]", sanitizeLogMessage(error.message));
    return NextResponse.json(
      { error: "Unable to read encrypted BYOK status." },
      { status: 500 }
    );
  }

  const byProvider = new Map(data?.map((row) => [row.provider, row]) ?? []);
  const providers: ByokProviderStatus[] = SUPPORTED_PROVIDERS.map((provider) => {
    const match = byProvider.get(provider);
    return {
      provider,
      configured: Boolean(match),
      keyHint: match?.key_hint ?? null,
      updatedAt: match?.updated_at ?? null,
    };
  });

  return NextResponse.json(
    {
      encryptionConfigured: true,
      storageEnabled: true,
      providers,
    },
    { status: 200 }
  );
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const admin = tryCreateAdminSupabaseClient();
  if (!isByokEncryptionConfigured() || !admin) {
    return NextResponse.json(
      {
        error:
          "Encrypted server-side BYOK storage is currently disabled because BYOK_ENCRYPTION_KEY or SUPABASE_SERVICE_ROLE_KEY is missing.",
        code: "BYOK_ENCRYPTION_UNCONFIGURED",
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400 });
  }

  const record = body as Record<string, unknown>;
  const provider = parseProvider(record.provider);
  const apiKey = typeof record.apiKey === "string" ? record.apiKey : "";

  if (!provider) {
    return NextResponse.json(
      { error: "Provider must be 'gemini' or 'groq'." },
      { status: 400 }
    );
  }

  try {
    const encrypted = encryptByokSecret(provider, apiKey);

    const { data, error } = await admin
      .from("user_api_keys")
      .upsert(
        {
          user_id: auth.user.id,
          provider: encrypted.provider,
          encrypted_key: encrypted.encryptedKey,
          iv: encrypted.iv,
          auth_tag: encrypted.authTag,
          key_version: encrypted.keyVersion,
          key_hint: encrypted.keyHint,
        },
        { onConflict: "user_id,provider" }
      )
      .select("provider, key_hint, updated_at")
      .single();

    if (error) {
      console.error("[api/byok POST]", sanitizeLogMessage(error.message));
      return NextResponse.json(
        { error: "Unable to store encrypted API key." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        provider: data.provider,
        configured: true,
        keyHint: data.key_hint,
        updatedAt: data.updated_at,
      },
      { status: 200 }
    );
  } catch (err) {
    if (err instanceof ByokValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof ByokConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error(
      "[api/byok POST unexpected]",
      sanitizeLogMessage(err instanceof Error ? err.message : "Unknown error")
    );
    return NextResponse.json({ error: "Internal BYOK storage failure." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const admin = tryCreateAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Server-side BYOK storage is not configured." },
      { status: 503 }
    );
  }

  const provider = parseProvider(request.nextUrl.searchParams.get("provider"));
  if (!provider) {
    return NextResponse.json(
      { error: "Query parameter 'provider' must be 'gemini' or 'groq'." },
      { status: 400 }
    );
  }

  const { error } = await admin
    .from("user_api_keys")
    .delete()
    .eq("user_id", auth.user.id)
    .eq("provider", provider);

  if (error) {
    console.error("[api/byok DELETE]", sanitizeLogMessage(error.message));
    return NextResponse.json(
      { error: "Unable to remove encrypted API key." },
      { status: 500 }
    );
  }

  return NextResponse.json({ provider, configured: false }, { status: 200 });
}
