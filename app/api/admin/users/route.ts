import { NextResponse, type NextRequest } from "next/server";
import { isAdminUser } from "@/lib/auth/admin";
import { requireApiAuth } from "@/lib/auth/session";
import { isValidUuid } from "@/lib/auth/validation";
import { sanitizeLogMessage } from "@/lib/security/redaction";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!(await isAdminUser(auth.supabase, auth.user))) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  const search = (request.nextUrl.searchParams.get("q") || "").trim().slice(0, 120);
  const { data, error } = await auth.supabase.rpc("admin_list_creator_quotas", {
    p_search: search,
  });

  if (error) {
    console.error("[api/admin/users GET]", sanitizeLogMessage(error.message));
    return NextResponse.json(
      { error: "Failed to load creator quota records." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      users: data ?? [],
      adminEmail: auth.user.email ?? null,
    },
    { status: 200 }
  );
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!(await isAdminUser(auth.supabase, auth.user))) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  let body: {
    targetUserId?: string;
    email?: string;
    dailyLimit?: number;
    resetToday?: boolean;
    adminNote?: string | null;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsedLimit = Number(body.dailyLimit);
  if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 500) {
    return NextResponse.json(
      { error: "dailyLimit must be a whole number between 1 and 500." },
      { status: 400 }
    );
  }

  let resolvedUserId =
    body.targetUserId && isValidUuid(body.targetUserId) ? body.targetUserId : null;

  if (!resolvedUserId && typeof body.email === "string" && body.email.trim()) {
    const cleanEmail = body.email.trim().toLowerCase();
    const { data: matches, error: searchErr } = await auth.supabase.rpc(
      "admin_list_creator_quotas",
      { p_search: cleanEmail }
    );
    if (searchErr) {
      console.error("[api/admin/users PATCH lookup]", sanitizeLogMessage(searchErr.message));
      return NextResponse.json({ error: "Failed looking up user by email." }, { status: 500 });
    }
    const exactMatch = (matches ?? []).find(
      (u) => (u.email || "").trim().toLowerCase() === cleanEmail
    );
    if (!exactMatch) {
      return NextResponse.json(
        { error: `No registered account found for "${cleanEmail}". Ask the user to sign up first.` },
        { status: 404 }
      );
    }
    resolvedUserId = exactMatch.user_id;
  }

  if (!resolvedUserId) {
    return NextResponse.json(
      { error: "Provide a valid targetUserId or registered Gmail address." },
      { status: 400 }
    );
  }

  const cleanNote =
    typeof body.adminNote === "string" && body.adminNote.trim().length > 0
      ? body.adminNote.trim().slice(0, 160)
      : null;

  const { data: updated, error: updateErr } = await auth.supabase.rpc(
    "admin_set_user_daily_limit",
    {
      p_target_user_id: resolvedUserId,
      p_daily_limit: parsedLimit,
      p_reset_today: Boolean(body.resetToday),
      p_admin_note: cleanNote,
    }
  );

  if (updateErr) {
    console.error("[api/admin/users PATCH]", sanitizeLogMessage(updateErr.message));
    return NextResponse.json(
      { error: updateErr.message || "Failed updating daily video quota." },
      { status: 500 }
    );
  }

  return NextResponse.json({ updated }, { status: 200 });
}
