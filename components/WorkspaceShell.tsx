"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Sparkles,
  Clapperboard,
  LayoutDashboard,
  FolderOpen,
  Settings,
  Tag,
  ShieldCheck,
  Gauge,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";

const WORKSPACE_TABS = [
  { label: "Create Short", href: "/create", icon: Sparkles },
  { label: "Studio", href: "/studio", icon: Clapperboard },
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "My Videos", href: "/my-videos", icon: FolderOpen },
  { label: "Settings", href: "/settings", icon: Settings },
  { label: "Pricing", href: "/pricing", icon: Tag },
] as const;

export interface WorkspaceDailyQuota {
  dailyLimit: number;
  dailyUsed: number;
  remainingToday: number;
  isAdmin?: boolean;
}

interface WorkspaceShellProps {
  badge: string;
  title: string;
  subtitle: string;
  sessionEmail?: string | null;
  isAdmin?: boolean;
  dailyQuota?: WorkspaceDailyQuota | null;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export function WorkspaceShell({
  badge,
  title,
  subtitle,
  sessionEmail,
  isAdmin,
  dailyQuota,
  actions,
  children,
}: WorkspaceShellProps) {
  const pathname = usePathname();
  const [fetchedQuota, setFetchedQuota] = useState<WorkspaceDailyQuota | null>(null);

  useEffect(() => {
    if (dailyQuota !== undefined || !sessionEmail) return;
    let active = true;
    fetch("/api/credits", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.quota) return;
        setFetchedQuota(data.quota as WorkspaceDailyQuota);
      })
      .catch(() => {
        // Non-blocking UI badge enrichment
      });
    return () => {
      active = false;
    };
  }, [dailyQuota, sessionEmail]);

  const liveQuota = dailyQuota ?? fetchedQuota;
  const resolvedAdmin =
    typeof isAdmin === "boolean" ? isAdmin : Boolean(liveQuota?.isAdmin);

  const tabs = resolvedAdmin
    ? [
        ...WORKSPACE_TABS,
        { label: "Admin", href: "/admin", icon: ShieldCheck } as const,
      ]
    : WORKSPACE_TABS;

  return (
    <div className="flex min-h-dvh flex-col bg-[#F8FBFF] text-[#111827]">
      <Navbar sessionEmail={sessionEmail} />

      {/* Workspace Sub-Navigation Strip — horizontal swipeable single-row on mobile */}
      <div className="border-b border-slate-200/80 bg-[#DCEEFF]/45">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8">
          <div className="ss-no-scrollbar -mx-2 flex flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto px-2 py-0.5">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-semibold transition-all sm:min-h-[40px] sm:gap-2 sm:px-3.5 sm:text-sm ${
                    active
                      ? "border border-[#2563EB]/30 bg-white text-[#2563EB] shadow-xs"
                      : "border border-transparent text-[#475569] hover:bg-white/80 hover:text-[#111827]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                  <span>{tab.label}</span>
                </Link>
              );
            })}
          </div>

          {liveQuota ? (
            <div className="hidden shrink-0 items-center gap-1.5 rounded-full border border-[#2563EB]/25 bg-white px-3 py-1 text-xs font-semibold text-[#0F172A] sm:inline-flex">
              <Gauge className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
              <span>
                Today:{" "}
                <strong className={liveQuota.remainingToday > 0 ? "text-[#059669]" : "text-rose-600"}>
                  {liveQuota.remainingToday}/{liveQuota.dailyLimit}
                </strong>{" "}
                left
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <main className="flex-1 py-6 sm:py-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full border border-[#2563EB]/25 bg-white px-3 py-1 text-xs font-semibold text-[#2563EB] shadow-2xs">
                  {badge}
                </span>
                {liveQuota ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#2563EB]/20 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] sm:hidden">
                    <Gauge className="h-3 w-3 text-[#2563EB]" aria-hidden="true" />
                    Today: {liveQuota.remainingToday}/{liveQuota.dailyLimit}
                  </span>
                ) : null}
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl lg:text-4xl">
                {title}
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-[#475569] sm:text-base">
                {subtitle}
              </p>
            </div>
            {actions ? <div className="shrink-0">{actions}</div> : null}
          </div>

          <div className="mt-6 sm:mt-7">{children}</div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
