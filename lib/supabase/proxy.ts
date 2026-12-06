import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicConfig } from "@/lib/supabase/env";
import {
  isAuthEntryPath,
  isProtectedRoutePath,
  sanitizeRedirectPath,
} from "@/lib/auth/validation";
import type { Database } from "@/types/database";

/**
 * Refreshes cookie-backed Supabase sessions on incoming requests and enforces
 * fail-closed route protection for authenticated creator pages.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  const isProtected = isProtectedRoutePath(pathname);
  const isAuthPage = isAuthEntryPath(pathname);
  const config = getSupabasePublicConfig();

  // Fail closed for protected creator routes even if Supabase env credentials are not connected yet.
  if (!config) {
    if (isProtected) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      loginUrl.search = "";
      loginUrl.searchParams.set("redirectTo", `${pathname}${search}`);
      loginUrl.searchParams.set("error", "supabase_not_configured");
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient<Database>(config.url, config.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });
        Object.entries(headers).forEach(([key, value]) => {
          supabaseResponse.headers.set(key, value);
        });
      },
    },
  });

  // Verify session against Supabase Auth (and fall back cleanly if user was deleted/revoked).
  const hasSbCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith("sb-"));

  let verifiedUser = null;
  if (hasSbCookie) {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (!error && user) {
      verifiedUser = user;
    } else {
      // Clear stale Supabase auth cookies so deleted/revoked sessions never cause redirect loops.
      request.cookies.getAll().forEach((cookie) => {
        if (cookie.name.startsWith("sb-")) {
          supabaseResponse.cookies.delete(cookie.name);
        }
      });
    }
  }

  if (isProtected && !verifiedUser) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    loginUrl.searchParams.set("redirectTo", `${pathname}${search}`);
    const redirectResponse = NextResponse.redirect(loginUrl);
    supabaseResponse.cookies.getAll().forEach((c) => {
      redirectResponse.cookies.set(c);
    });
    request.cookies.getAll().forEach((c) => {
      if (c.name.startsWith("sb-")) {
        redirectResponse.cookies.delete(c.name);
      }
    });
    return redirectResponse;
  }

  if (isAuthPage && verifiedUser) {
    const targetPath = sanitizeRedirectPath(
      request.nextUrl.searchParams.get("redirectTo"),
      "/dashboard"
    );
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = targetPath;
    redirectUrl.search = "";
    return NextResponse.redirect(redirectUrl);
  }

  return supabaseResponse;
}
