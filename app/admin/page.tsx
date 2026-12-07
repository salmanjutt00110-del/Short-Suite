import Link from "next/link";
import { ShieldAlert, ArrowLeft } from "lucide-react";
import {
  AdminPanelClient,
  type AdminCreatorQuotaRow,
} from "@/components/AdminPanelClient";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { fetchMyDailyQuotaSnapshot, isAdminUser } from "@/lib/auth/admin";
import { getFastDiagnosticOverview } from "@/lib/diagnostics/infra";
import { requireAuthenticatedPage } from "@/lib/auth/session";
import { createPageMetadata } from "@/lib/metadata";

export const dynamic = "force-dynamic";

export const metadata = createPageMetadata(
  "Admin Quota Panel",
  "Founder admin control center for managing daily Free Pilot video limits across ShortSuite creator accounts.",
  "/admin"
);

export default async function AdminPage() {
  const { user, supabase } = await requireAuthenticatedPage("/admin");
  const [adminAllowed, quota] = await Promise.all([
    isAdminUser(supabase, user),
    fetchMyDailyQuotaSnapshot(supabase, user),
  ]);

  if (!adminAllowed) {
    return (
      <WorkspaceShell
        badge="Restricted"
        title="Admin Access Required"
        subtitle="Only authorized ShortSuite founders/administrators can view or adjust creator daily video quotas."
        sessionEmail={user.email ?? null}
        isAdmin={false}
        dailyQuota={quota}
      >
        <div className="ss-glass-panel mx-auto max-w-lg rounded-2xl p-6 text-center sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-[#0F172A]">Access Denied</h2>
          <p className="mt-2 text-sm text-[#475569]">
            Signed in as <strong>{user.email}</strong>. This account does not have admin privileges.
          </p>
          <Link
            href="/dashboard"
            className="ss-gradient-bg ss-pill-glow mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold text-white"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Dashboard
          </Link>
        </div>
      </WorkspaceShell>
    );
  }

  const { data: usersData } = await supabase.rpc("admin_list_creator_quotas", {
    p_search: "",
  });

  return (
    <WorkspaceShell
      badge="Founder Control Center"
      title="Creator Daily Quotas"
      subtitle="Search any registered Gmail account and set custom daily Shorts limits (10, 12, or any value)."
      sessionEmail={user.email ?? null}
      isAdmin
      dailyQuota={quota}
    >
      <AdminPanelClient
        initialUsers={(usersData ?? []) as AdminCreatorQuotaRow[]}
        initialDiagnostics={getFastDiagnosticOverview()}
        adminEmail={user.email ?? null}
      />
    </WorkspaceShell>
  );
}
