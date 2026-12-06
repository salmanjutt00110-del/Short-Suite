import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Checks public client-side Supabase configuration presence without reading or exposing secret keys.
 */
export function isSupabaseClientConfigured(): boolean {
  return isSupabaseConfigured();
}
