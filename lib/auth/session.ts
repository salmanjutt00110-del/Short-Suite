import { redirect } from "next/navigation";
import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  tryCreateBearerSupabaseClient,
  tryCreateServerSupabaseClient,
} from "@/lib/supabase/server";
import type { Database } from "@/types/database";

export interface AuthenticatedContext {
  user: User;
  supabase: SupabaseClient<Database>;
}

/**
 * Reads the current verified user on the server without throwing when Supabase is unconfigured.
 * Uses supabase.auth.getUser() so JWT claims are always validated against Supabase Auth.
 */
export async function getServerAuthContext(): Promise<{
  supabaseConfigured: boolean;
  user: User | null;
  supabase: SupabaseClient<Database> | null;
}> {
  const supabaseConfigured = isSupabaseConfigured();
  if (!supabaseConfigured) {
    return { supabaseConfigured: false, user: null, supabase: null };
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return { supabaseConfigured: false, user: null, supabase: null };
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { supabaseConfigured: true, user: null, supabase };
  }

  return { supabaseConfigured: true, user, supabase };
}

/**
 * Protects Server Component pages by redirecting unauthenticated requests to /login.
 */
export async function requireAuthenticatedPage(
  redirectToPath: string
): Promise<AuthenticatedContext> {
  const { supabaseConfigured, user, supabase } = await getServerAuthContext();

  if (!supabaseConfigured || !user || !supabase) {
    const params = new URLSearchParams({ redirectTo: redirectToPath });
    if (!supabaseConfigured) {
      params.set("error", "supabase_not_configured");
    }
    redirect(`/login?${params.toString()}`);
  }

  return { user, supabase };
}

/**
 * Protects Route Handlers using cookie session (plus optional Bearer token fallback for API clients).
 * Fails closed with 401/503 JSON responses so unauthenticated callers never reach user data.
 */
export async function requireApiAuth(request: NextRequest): Promise<
  | { ok: true; user: User; supabase: SupabaseClient<Database> }
  | { ok: false; response: NextResponse }
> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: "Authentication required. Supabase project credentials are not configured yet.",
          code: "AUTH_REQUIRED_BACKEND_UNCONFIGURED",
        },
        { status: 401 }
      ),
    };
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Supabase client unavailable.", code: "SUPABASE_UNAVAILABLE" },
        { status: 503 }
      ),
    };
  }

  const authHeader = request.headers.get("authorization");
  const bearerToken =
    authHeader && authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : null;

  const {
    data: { user },
    error,
  } = bearerToken
    ? await supabase.auth.getUser(bearerToken)
    : await supabase.auth.getUser();

  if (error || !user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Authentication required.", code: "UNAUTHORIZED" },
        { status: 401 }
      ),
    };
  }

  if (bearerToken) {
    const tokenClient = tryCreateBearerSupabaseClient(bearerToken);
    if (!tokenClient) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Supabase client unavailable.", code: "SUPABASE_UNAVAILABLE" },
          { status: 503 }
        ),
      };
    }
    return { ok: true, user, supabase: tokenClient };
  }

  return { ok: true, user, supabase };
}
