import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdminConfig } from "@/lib/supabase/env";
import type { Database } from "@/types/database";

/**
 * Creates a server-only privileged Supabase client using SUPABASE_SERVICE_ROLE_KEY.
 * Strictly blocked on the browser and returns null if service-role credentials are missing.
 */
export function tryCreateAdminSupabaseClient(): SupabaseClient<Database> | null {
  if (typeof window !== "undefined") {
    throw new Error("Admin Supabase client must never execute in browser code.");
  }

  const config = getSupabaseAdminConfig();
  if (!config) {
    return null;
  }

  return createClient<Database>(config.url, config.serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export function createAdminSupabaseClient(): SupabaseClient<Database> {
  const client = tryCreateAdminSupabaseClient();
  if (!client) {
    throw new Error(
      "Supabase service-role client unavailable: configure NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY."
    );
  }
  return client;
}
