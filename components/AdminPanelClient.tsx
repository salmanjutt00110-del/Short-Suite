"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mail,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
} from "lucide-react";

export interface AdminInfraDiagnostic {
  id:
    | "supabase"
    | "gemini"
    | "groq"
    | "unsplash"
    | "pixabay"
    | "tts"
    | "ffmpeg"
    | "worker"
    | "r2";
  label: string;
  status: "healthy" | "degraded" | "unconfigured" | "failed";
  configured: boolean;
  latencyMs: number | null;
  detail: string;
  checkedAt: string;
  lastSuccessAt: string | null;
  lastError: string | null;
}

export interface AdminCreatorQuotaRow {
  user_id: string;
  email: string;
  full_name: string | null;
  role: string;
  daily_limit: number;
  daily_used: number;
  remaining_today: number;
  daily_reset_date: string;
  total_videos: number;
  completed_videos: number;
  admin_note: string | null;
  created_at: string;
}

const PRESET_LIMITS = [3, 10, 12, 25] as const;

export function AdminPanelClient({
  initialUsers,
  initialDiagnostics = [],
  adminEmail,
}: {
  initialUsers: AdminCreatorQuotaRow[];
  initialDiagnostics?: AdminInfraDiagnostic[];
  adminEmail: string | null;
}) {
  const [users, setUsers] = useState<AdminCreatorQuotaRow[]>(initialUsers);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(false);

  // Quick update by Gmail form
  const [quickEmail, setQuickEmail] = useState("");
  const [quickLimit, setQuickLimit] = useState<number>(12);
  const [quickResetToday, setQuickResetToday] = useState(false);
  const [quickNote, setQuickNote] = useState("");
  const [quickSaving, setQuickSaving] = useState(false);

  // Per-row drafts
  const [limitDrafts, setLimitDrafts] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const u of initialUsers) map[u.user_id] = u.daily_limit;
    return map;
  });
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const u of initialUsers) map[u.user_id] = u.admin_note ?? "";
    return map;
  });
  const [savingRowId, setSavingRowId] = useState<string | null>(null);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Admin Infrastructure Diagnostics
  const [diagnostics, setDiagnostics] = useState<AdminInfraDiagnostic[]>(initialDiagnostics);
  const [diagRunningTarget, setDiagRunningTarget] = useState<string | null>(null);

  async function runDiagnosticProbe(target: "all" | AdminInfraDiagnostic["id"]) {
    setDiagRunningTarget(target);
    try {
      const res = await fetch("/api/admin/diagnostics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target }),
      });
      const json = (await res.json()) as { allOverview?: AdminInfraDiagnostic[]; error?: string };
      if (!res.ok) {
        setErrorMessage(json.error || "Diagnostics check failed.");
        return;
      }
      if (Array.isArray(json.allOverview)) {
        setDiagnostics(json.allOverview);
      }
    } catch {
      setErrorMessage("Network error running diagnostics probe.");
    } finally {
      setDiagRunningTarget(null);
    }
  }

  const loadUsers = useCallback(async (query: string) => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const url = query.trim()
        ? `/api/admin/users?q=${encodeURIComponent(query.trim())}`
        : "/api/admin/users";
      const res = await fetch(url, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "Could not load users.");
        return;
      }
      const rows = (data.users ?? []) as AdminCreatorQuotaRow[];
      setUsers(rows);
      setLimitDrafts((prev) => {
        const next = { ...prev };
        for (const r of rows) next[r.user_id] = r.daily_limit;
        return next;
      });
      setNoteDrafts((prev) => {
        const next = { ...prev };
        for (const r of rows) next[r.user_id] = r.admin_note ?? "";
        return next;
      });
    } catch {
      setErrorMessage("Network error while fetching creator quota list.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadUsers(searchQuery);
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery, loadUsers]);

  async function handleQuickGrant(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const trimmedEmail = quickEmail.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setErrorMessage("Enter a valid creator Gmail address.");
      return;
    }

    setQuickSaving(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          dailyLimit: quickLimit,
          resetToday: quickResetToday,
          adminNote: quickNote.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "Failed updating creator limit.");
        return;
      }

      setStatusMessage(
        `Updated ${trimmedEmail} to ${quickLimit} videos/day${
          quickResetToday ? " (today's counter reset to 0)" : ""
        }.`
      );
      setQuickEmail("");
      setQuickNote("");
      setQuickResetToday(false);
      await loadUsers(searchQuery);
    } catch {
      setErrorMessage("Network error updating creator daily quota.");
    } finally {
      setQuickSaving(false);
    }
  }

  async function saveRowLimit(userRow: AdminCreatorQuotaRow, options?: { limit?: number; resetToday?: boolean }) {
    setErrorMessage(null);
    setStatusMessage(null);
    const desiredLimit = options?.limit ?? limitDrafts[userRow.user_id] ?? userRow.daily_limit;
    const note = (noteDrafts[userRow.user_id] ?? "").trim() || null;

    setSavingRowId(userRow.user_id);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUserId: userRow.user_id,
          dailyLimit: desiredLimit,
          resetToday: Boolean(options?.resetToday),
          adminNote: note,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "Could not update user limit.");
        return;
      }
      setStatusMessage(
        `Saved ${userRow.email}: ${desiredLimit} videos/day${
          options?.resetToday ? " + reset today's count to 0" : ""
        }.`
      );
      await loadUsers(searchQuery);
    } catch {
      setErrorMessage("Network error saving row quota.");
    } finally {
      setSavingRowId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <div className="ss-glass-panel rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
            <span>Admin Session</span>
            <ShieldCheck className="h-4 w-4 text-[#059669]" aria-hidden="true" />
          </div>
          <p className="mt-2 truncate text-sm font-bold text-[#0F172A] sm:text-base">
            {adminEmail || "Admin Verified"}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">DB-backed RLS &amp; Security Definer RPC control</p>
        </div>

        <div className="ss-glass-panel rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
            <span>Registered Creators</span>
            <Users className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-xl font-extrabold text-[#0F172A]">{users.length}</p>
          <p className="mt-1 text-xs text-[#64748B]">Default Free Pilot limit: 3 Shorts/day</p>
        </div>

        <div className="ss-glass-panel rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
            <span>Upgraded Daily Limits</span>
            <Sparkles className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-xl font-extrabold text-[#0F172A]">
            {users.filter((u) => u.daily_limit > 3).length}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Accounts granted custom 10–12+ videos/day</p>
        </div>
      </div>

      {/* Quick Grant Form by Gmail */}
      <section className="ss-glass-panel rounded-2xl p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#DCEEFF] text-[#2563EB]">
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#0F172A] sm:text-lg">
                Set Custom Daily Limit by Gmail
              </h2>
              <p className="text-xs text-[#475569]">
                Upgrade any creator from 3/day to 10, 12, or custom daily Shorts allowance.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleQuickGrant} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-12">
            <div className="md:col-span-5">
              <label
                htmlFor="quick-grant-email"
                className="mb-1.5 block text-xs font-semibold text-[#0F172A]"
              >
                Creator Gmail Address
              </label>
              <div className="relative">
                <Mail
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  id="quick-grant-email"
                  type="email"
                  required
                  value={quickEmail}
                  onChange={(e) => setQuickEmail(e.target.value)}
                  placeholder="creator@gmail.com"
                  className="ss-input h-11 w-full rounded-xl py-2 pr-3.5 pl-10 text-sm text-[#0F172A]"
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="quick-grant-limit"
                className="mb-1.5 block text-xs font-semibold text-[#0F172A]"
              >
                Daily Video Limit (1–500)
              </label>
              <input
                id="quick-grant-limit"
                type="number"
                min={1}
                max={500}
                required
                value={quickLimit}
                onChange={(e) => setQuickLimit(Math.max(1, Math.min(500, Number(e.target.value) || 3)))}
                className="ss-input h-11 w-full rounded-xl px-3.5 text-sm font-bold text-[#0F172A]"
              />
            </div>

            <div className="md:col-span-4">
              <label
                htmlFor="quick-grant-note"
                className="mb-1.5 block text-xs font-semibold text-[#0F172A]"
              >
                Admin Note (Optional)
              </label>
              <input
                id="quick-grant-note"
                type="text"
                maxLength={160}
                value={quickNote}
                onChange={(e) => setQuickNote(e.target.value)}
                placeholder="e.g. Approved 12/day VIP creator"
                className="ss-input h-11 w-full rounded-xl px-3.5 text-sm text-[#0F172A]"
              />
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#475569]">Quick presets:</span>
              {PRESET_LIMITS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setQuickLimit(preset)}
                  className={`min-h-[36px] rounded-full border px-3 text-xs font-bold transition ${
                    quickLimit === preset
                      ? "border-[#2563EB] bg-[#2563EB] text-white"
                      : "border-slate-200 bg-white text-[#334155] hover:border-[#2563EB]"
                  }`}
                >
                  {preset} / day
                </button>
              ))}
              <label className="ml-1 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#334155]">
                <input
                  type="checkbox"
                  checked={quickResetToday}
                  onChange={(e) => setQuickResetToday(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
                />
                Reset today&apos;s used count to 0
              </label>
            </div>

            <button
              type="submit"
              disabled={quickSaving}
              className="ss-gradient-bg ss-pill-glow inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold text-white transition hover:opacity-95 disabled:opacity-60 sm:w-auto"
            >
              {quickSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              )}
              Apply Daily Limit
            </button>
          </div>
        </form>

        {statusMessage ? (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 sm:text-sm"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>{statusMessage}</span>
          </div>
        ) : null}

        {errorMessage ? (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700 sm:text-sm"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        ) : null}
      </section>

      {/* Creator Quota Directory */}
      <section className="ss-glass-panel overflow-hidden rounded-2xl">
        <div className="flex flex-col gap-3 border-b border-slate-200/80 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div>
            <h2 className="text-base font-bold text-[#0F172A] sm:text-lg">
              Creator Quotas &amp; Daily Usage
            </h2>
            <p className="text-xs text-[#475569]">
              Resets automatically every day at midnight UTC.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-72">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Gmail or name..."
                aria-label="Search creator by email or name"
                className="ss-input h-10 w-full rounded-xl py-1.5 pr-3 pl-9 text-sm text-[#0F172A]"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadUsers(searchQuery)}
              disabled={loading}
              aria-label="Refresh user quotas"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#475569] transition hover:border-[#2563EB] hover:text-[#2563EB]"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* Mobile Card View (< md) */}
        <div className="divide-y divide-slate-200/75 md:hidden">
          {users.length === 0 ? (
            <p className="p-6 text-center text-sm text-[#64748B]">No matching creator accounts.</p>
          ) : (
            users.map((u) => {
              const isSaving = savingRowId === u.user_id;
              return (
                <div key={u.user_id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#0F172A]">{u.email}</p>
                      <p className="text-xs text-[#64748B]">
                        {u.full_name || "Creator"} &bull; {u.completed_videos}/{u.total_videos} Shorts
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        u.role === "admin"
                          ? "bg-[#DCEEFF] text-[#1D4ED8]"
                          : "bg-slate-100 text-[#475569]"
                      }`}
                    >
                      {u.role}
                    </span>
                  </div>

                  <div className="flex items-center justify-between rounded-xl bg-[#F8FBFF] px-3 py-2 text-xs">
                    <span className="font-medium text-[#475569]">Today&apos;s Usage:</span>
                    <span className="font-bold text-[#0F172A]">
                      {u.daily_used} used / {u.daily_limit} limit ({u.remaining_today} left)
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {[3, 10, 12].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={isSaving}
                        onClick={() => void saveRowLimit(u, { limit: preset })}
                        className={`min-h-[36px] flex-1 rounded-lg border px-2.5 text-xs font-bold ${
                          u.daily_limit === preset
                            ? "border-[#2563EB] bg-[#DCEEFF] text-[#1D4ED8]"
                            : "border-slate-200 bg-white text-[#334155]"
                        }`}
                      >
                        Set {preset}/d
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={limitDrafts[u.user_id] ?? u.daily_limit}
                      onChange={(e) =>
                        setLimitDrafts((p) => ({
                          ...p,
                          [u.user_id]: Math.max(1, Math.min(500, Number(e.target.value) || 3)),
                        }))
                      }
                      aria-label={`Daily limit for ${u.email}`}
                      className="ss-input h-10 w-20 rounded-xl px-2.5 text-center text-sm font-bold"
                    />
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void saveRowLimit(u)}
                      className="ss-gradient-bg inline-flex min-h-[40px] flex-1 items-center justify-center rounded-xl px-4 text-xs font-bold text-white disabled:opacity-60"
                    >
                      {isSaving ? "Saving…" : "Save Limit"}
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void saveRowLimit(u, { resetToday: true })}
                      title="Reset today's count to 0"
                      className="inline-flex h-10 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-[#334155]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table View (>= md) */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200/80 bg-[#F8FBFF] text-xs font-bold uppercase tracking-wider text-[#475569]">
              <tr>
                <th className="px-4 py-3">Creator Gmail</th>
                <th className="px-4 py-3">Today</th>
                <th className="px-4 py-3">Quick Set</th>
                <th className="px-4 py-3">Custom Limit &amp; Note</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70">
              {users.map((u) => {
                const isSaving = savingRowId === u.user_id;
                return (
                  <tr key={u.user_id} className="hover:bg-[#F8FBFF]/80">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#0F172A]">{u.email}</span>
                        {u.role === "admin" ? (
                          <span className="rounded-full bg-[#DCEEFF] px-2 py-0.5 text-[10px] font-bold uppercase text-[#1D4ED8]">
                            Admin
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs text-[#64748B]">
                        {u.full_name || "Creator"} &bull; {u.completed_videos} completed / {u.total_videos} total
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-[#0F172A]">
                        {u.daily_used} / {u.daily_limit}
                      </div>
                      <div className="text-xs text-[#059669]">
                        {u.remaining_today} remaining
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        {PRESET_LIMITS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            disabled={isSaving}
                            onClick={() => void saveRowLimit(u, { limit: preset })}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                              u.daily_limit === preset
                                ? "border-[#2563EB] bg-[#DCEEFF] text-[#1D4ED8]"
                                : "border-slate-200 bg-white text-[#334155] hover:border-[#2563EB]"
                            }`}
                          >
                            {preset}/d
                          </button>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={500}
                          value={limitDrafts[u.user_id] ?? u.daily_limit}
                          onChange={(e) =>
                            setLimitDrafts((p) => ({
                              ...p,
                              [u.user_id]: Math.max(1, Math.min(500, Number(e.target.value) || 3)),
                            }))
                          }
                          aria-label={`Custom limit for ${u.email}`}
                          className="ss-input h-9 w-20 rounded-lg px-2 text-center text-xs font-bold"
                        />
                        <input
                          type="text"
                          maxLength={160}
                          value={noteDrafts[u.user_id] ?? ""}
                          onChange={(e) =>
                            setNoteDrafts((p) => ({ ...p, [u.user_id]: e.target.value }))
                          }
                          placeholder="Optional note"
                          aria-label={`Admin note for ${u.email}`}
                          className="ss-input h-9 w-40 rounded-lg px-2.5 text-xs"
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void saveRowLimit(u)}
                          className="ss-gradient-bg inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-bold text-white disabled:opacity-60"
                        >
                          {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                          Save
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void saveRowLimit(u, { resetToday: true })}
                          title="Reset today's used count to 0"
                          className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#334155] hover:border-[#2563EB]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Reset
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Infrastructure Diagnostics & Live Provider Probes */}
      <section className="ss-glass-panel rounded-2xl p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF4FF] text-[#2563EB]">
              <Server className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#0F172A] sm:text-lg">
                Infrastructure Diagnostics (Live Connectivity Tests)
              </h2>
              <p className="text-xs text-[#475569]">
                Admin-only live probes for AI, media, TTS, FFmpeg, Cloud Run worker &amp; Cloudflare R2 (keys never shown).
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={diagRunningTarget !== null}
            onClick={() => void runDiagnosticProbe("all")}
            className="ss-gradient-bg inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-xs font-bold text-white disabled:opacity-60"
          >
            {diagRunningTarget === "all" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Activity className="h-3.5 w-3.5" />
            )}
            Run All Live Tests
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {diagnostics.map((d) => {
            const badgeStyle =
              d.status === "healthy"
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : d.status === "degraded"
                  ? "bg-amber-50 text-amber-800 border-amber-200"
                  : d.status === "unconfigured"
                    ? "bg-slate-100 text-slate-700 border-slate-200"
                    : "bg-red-50 text-red-700 border-red-200";
            return (
              <div
                key={d.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white/80 p-3.5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-bold text-[#0F172A]">{d.label}</div>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${badgeStyle}`}
                    >
                      {d.status}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-[#475569]">{d.detail}</p>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[10px] text-[#64748B]">
                  <div>
                    {d.latencyMs !== null ? `${d.latencyMs}ms` : "Not probed"}
                    {d.lastSuccessAt
                      ? ` • OK ${new Date(d.lastSuccessAt).toLocaleTimeString()}`
                      : ""}
                  </div>
                  <button
                    type="button"
                    disabled={diagRunningTarget !== null}
                    onClick={() => void runDiagnosticProbe(d.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#2563EB] hover:border-[#2563EB] disabled:opacity-50"
                  >
                    {diagRunningTarget === d.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Play className="h-3 w-3" />
                    )}
                    Test
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
