"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "@/lib/supabase/env";
import type { Database } from "@/types/database";

let cachedClient: SupabaseClient<Database> | null = null;

/**
 * Returns a singleton browser Supabase client when public env vars are configured,
 * or null when Supabase has not been provisioned/connected yet.
 */
export function tryCreateBrowserSupabaseClient(): SupabaseClient<Database> | null {
  const config = getSupabasePublicConfig();
  if (!config) {
    return null;
  }

  if (!cachedClient) {
    cachedClient = createBrowserClient<Database>(config.url, config.anonKey);
  }

  return cachedClient;
}

/**
 * Strict variant that throws a contextual error if public Supabase env vars are missing.
 */
export function createBrowserSupabaseClient(): SupabaseClient<Database> {
  const client = tryCreateBrowserSupabaseClient();
  if (!client) {
    throw new Error(
      "Supabase public environment variables (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY) are not configured."
    );
  }
  return client;
}
