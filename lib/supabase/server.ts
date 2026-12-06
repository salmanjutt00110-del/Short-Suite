import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { getSupabasePublicConfig } from "@/lib/supabase/env";
import type { Database } from "@/types/database";

/**
 * Creates a request-scoped Supabase client authenticated with an incoming Bearer JWT
 * so PostgREST executes all RLS policies under the caller's authenticated role.
 */
export function tryCreateBearerSupabaseClient(
  accessToken: string
): SupabaseClient<Database> | null {
  const config = getSupabasePublicConfig();
  if (!config) {
    return null;
  }

  return createClient<Database>(config.url, config.anonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

/**
 * Creates a request-scoped Supabase Server Client wired to Next.js async cookies().
 * Returns null gracefully when public Supabase env vars are not configured yet.
 */
export async function tryCreateServerSupabaseClient(): Promise<SupabaseClient<Database> | null> {
  const config = getSupabasePublicConfig();
  if (!config) {
    return null;
  }

  const cookieStore = await cookies();

  return createServerClient<Database>(config.url, config.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components cannot mutate response cookies; proxy.ts handles cookie refresh.
        }
      },
    },
  });
}

export async function createServerSupabaseClient(): Promise<SupabaseClient<Database>> {
  const client = await tryCreateServerSupabaseClient();
  if (!client) {
    throw new Error(
      "Supabase server client unavailable: NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY is missing."
    );
  }
  return client;
}
