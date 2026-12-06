import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { sanitizeRedirectPath } from "@/lib/auth/validation";
import { sanitizeLogMessage } from "@/lib/security/redaction";
import { getSupabasePublicConfig } from "@/lib/supabase/env";
import type { Database } from "@/types/database";

function buildOriginAwareRedirectUrl(request: NextRequest, pathWithQuery: string): URL {
  const { origin } = request.nextUrl;
  const forwardedHost = request.headers.get("x-forwarded-host");
  const isLocalEnv = process.env.NODE_ENV === "development";

  if (
    !isLocalEnv &&
    forwardedHost &&
    !forwardedHost.includes("..") &&
    !forwardedHost.includes("/")
  ) {
    const proto = request.headers.get("x-forwarded-proto") === "http" ? "http" : "https";
    return new URL(pathWithQuery, `${proto}://${forwardedHost}`);
  }

  return new URL(pathWithQuery, origin);
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const oauthError = searchParams.get("error");
  const next = sanitizeRedirectPath(
    searchParams.get("next") ?? searchParams.get("redirectTo"),
    "/dashboard"
  );

  // Handle explicit OAuth cancellation or provider error returned from Google / Supabase Auth
  if (oauthError) {
    const safeErrorCode =
      oauthError === "access_denied" ? "oauth_access_denied" : "oauth_provider_error";
    console.warn("[auth/callback] OAuth returned error:", sanitizeLogMessage(oauthError));
    return NextResponse.redirect(
      buildOriginAwareRedirectUrl(request, `/login?error=${safeErrorCode}`)
    );
  }

  if (!code) {
    return NextResponse.redirect(
      buildOriginAwareRedirectUrl(request, "/login?error=missing_auth_code")
    );
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return NextResponse.redirect(
      buildOriginAwareRedirectUrl(request, "/login?error=supabase_not_configured")
    );
  }

  // Bind cookie writes directly onto the redirect response so SSR auth cookies never drop.
  const redirectResponse = NextResponse.redirect(buildOriginAwareRedirectUrl(request, next));

  const supabase = createServerClient<Database>(config.url, config.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          redirectResponse.cookies.set(name, value, options);
        });
      },
    },
  });

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    console.error("[auth/callback] code exchange failed:", sanitizeLogMessage(error.message));
    return NextResponse.redirect(
      buildOriginAwareRedirectUrl(request, "/login?error=auth_callback_failed")
    );
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    console.error("[auth/callback] session validation failed after code exchange");
    return NextResponse.redirect(
      buildOriginAwareRedirectUrl(request, "/login?error=auth_callback_failed")
    );
  }

  return redirectResponse;
}
