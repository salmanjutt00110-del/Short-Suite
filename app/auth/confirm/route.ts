import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { sanitizeRedirectPath } from "@/lib/auth/validation";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "recovery",
  "invite",
  "magiclink",
  "email_change",
  "email",
]);

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const typeParam = searchParams.get("type") as EmailOtpType | null;
  const defaultDestination = typeParam === "recovery" ? "/reset-password" : "/dashboard";
  const next = sanitizeRedirectPath(searchParams.get("next"), defaultDestination);

  if (!tokenHash || !typeParam || !ALLOWED_OTP_TYPES.has(typeParam)) {
    return NextResponse.redirect(
      new URL(`/login?error=invalid_verification_link`, origin)
    );
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.redirect(
      new URL(`/login?error=supabase_not_configured`, origin)
    );
  }

  const { error } = await supabase.auth.verifyOtp({
    type: typeParam,
    token_hash: tokenHash,
  });

  if (error) {
    console.error("[auth/confirm]", sanitizeLogMessage(error.message));
    return NextResponse.redirect(
      new URL(`/login?error=verification_failed`, origin)
    );
  }

  return NextResponse.redirect(new URL(next, origin));
}
