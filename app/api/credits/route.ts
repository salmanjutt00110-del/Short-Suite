import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { sanitizeLogMessage } from "@/lib/security/redaction";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const [creditsResult, subscriptionResult, quotaResult] = await Promise.all([
    auth.supabase
      .from("usage_credits")
      .select(
        "id, user_id, available_credits, used_credits, daily_limit, daily_used, daily_reset_date, updated_at"
      )
      .eq("user_id", auth.user.id)
      .maybeSingle(),
    auth.supabase
      .from("subscriptions")
      .select(
        "id, user_id, plan, status, monthly_video_limit, billing_period_start, billing_period_end, created_at"
      )
      .eq("user_id", auth.user.id)
      .maybeSingle(),
    auth.supabase.rpc("get_my_daily_quota"),
  ]);

  if (creditsResult.error || subscriptionResult.error) {
    const errMsg =
      creditsResult.error?.message ?? subscriptionResult.error?.message ?? "Unknown error";
    console.error("[api/credits GET]", sanitizeLogMessage(errMsg));
    return NextResponse.json(
      { error: "Failed to load usage credits and subscription." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      credits: creditsResult.data,
      subscription: subscriptionResult.data,
      quota: quotaResult.data ?? null,
    },
    { status: 200 }
  );
}
