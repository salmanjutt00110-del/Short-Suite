import type { User, SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export interface DailyQuotaSnapshot {
  dailyLimit: number;
  dailyUsed: number;
  remainingToday: number;
  resetDate: string;
  isAdmin: boolean;
}

export function getAdminEmailSet(): Set<string> {
  const raw = process.env.ADMIN_EMAILS || "salmanjutt00110@gmail.com";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export async function isAdminUser(
  supabase: SupabaseClient<Database>,
  user: User | null | undefined
): Promise<boolean> {
  if (!user) return false;
  const { data } = await supabase
    .from("profiles")
    .select("role, email")
    .eq("id", user.id)
    .maybeSingle();

  if (data?.role === "admin") {
    return true;
  }

  const email = (user.email || data?.email || "").trim().toLowerCase();
  return Boolean(email && getAdminEmailSet().has(email));
}

export async function fetchMyDailyQuotaSnapshot(
  supabase: SupabaseClient<Database>,
  user?: User | null
): Promise<DailyQuotaSnapshot> {
  try {
    const { data } = await supabase.rpc("get_my_daily_quota");
    if (data && typeof data === "object" && !Array.isArray(data)) {
      const rec = data as Record<string, unknown>;
      return {
        dailyLimit: Number(rec.dailyLimit ?? 3),
        dailyUsed: Number(rec.dailyUsed ?? 0),
        remainingToday: Number(rec.remainingToday ?? 3),
        resetDate: String(rec.resetDate ?? new Date().toISOString().slice(0, 10)),
        isAdmin:
          Boolean(rec.isAdmin) ||
          Boolean(user?.email && getAdminEmailSet().has(user.email.trim().toLowerCase())),
      };
    }
  } catch {
    // Fallback below
  }

  const fallbackAdmin = Boolean(
    user?.email && getAdminEmailSet().has(user.email.trim().toLowerCase())
  );
  return {
    dailyLimit: 3,
    dailyUsed: 0,
    remainingToday: 3,
    resetDate: new Date().toISOString().slice(0, 10),
    isAdmin: fallbackAdmin,
  };
}
