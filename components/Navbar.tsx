"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Menu, X, ArrowRight, LogOut, LayoutDashboard, UserCheck } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { PRIMARY_NAV_ITEMS, WORKSPACE_NAV_ITEMS } from "@/config/pricing";
import { tryCreateBrowserSupabaseClient } from "@/lib/supabase/client";

interface NavbarProps {
  sessionEmail?: string | null;
}

export function Navbar({ sessionEmail }: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [clientEmail, setClientEmail] = useState<string | null | undefined>(sessionEmail);
  const [signingOut, setSigningOut] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  const resolvedEmail = clientEmail !== undefined ? clientEmail : sessionEmail ?? null;

  useEffect(() => {
    const supabase = tryCreateBrowserSupabaseClient();
    if (!supabase) return;

    let mounted = true;
    supabase.auth.getUser().then(({ data }) => {
      if (mounted) {
        setClientEmail(data.user?.email ?? null);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) {
        setClientEmail(session?.user?.email ?? null);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const handleSignOut = async () => {
    const supabase = tryCreateBrowserSupabaseClient();
    if (!supabase) return;
    setSigningOut(true);
    try {
      await supabase.auth.signOut();
      setClientEmail(null);
      setMenuOpen(false);
      router.replace("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <>
      <header className="ss-glass-nav sticky top-0 z-50 border-b border-white/75 shadow-[0_4px_20px_-8px_rgba(37,99,235,0.08)]">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <BrandLogo variant="navbar" priority />

          <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-7">
            {PRIMARY_NAV_ITEMS.map((item) => {
              const isActive = item.href === pathname;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2563EB] ${
                    isActive ? "text-[#2563EB]" : "text-[#475569] hover:text-[#111827]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <Link
              href="/studio"
              className={`text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2563EB] ${
                pathname === "/studio" ? "text-[#2563EB]" : "text-[#475569] hover:text-[#111827]"
              }`}
            >
              Studio
            </Link>
          </nav>

          <div className="hidden lg:flex items-center gap-3">
            {resolvedEmail ? (
              <>
                <Link
                  href="/dashboard"
                  className="inline-flex min-h-[40px] max-w-[210px] items-center gap-2 rounded-full border border-[#2563EB]/25 bg-[#F8FBFF] px-3.5 py-2 text-xs font-semibold text-[#111827] hover:border-[#2563EB]"
                >
                  <UserCheck className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
                  <span className="truncate">{resolvedEmail}</span>
                </Link>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={signingOut}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#475569] shadow-xs transition-all hover:border-red-200 hover:text-[#DC2626] disabled:opacity-60"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  {signingOut ? "Signing Out..." : "Sign Out"}
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="inline-flex min-h-[40px] items-center justify-center rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-[#111827] shadow-xs transition-all hover:border-[#2563EB]/50 hover:bg-[#F8FBFF] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
                >
                  Sign In
                </Link>
                <Link
                  href="/signup"
                  className="ss-gradient-bg ss-pill-glow inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full px-5 py-2 text-sm font-semibold text-white transition-all hover:opacity-95 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
                >
                  Get Started
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-drawer"
            aria-label="Open navigation menu"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#111827] shadow-xs transition-colors hover:border-[#2563EB]/60 active:scale-95 lg:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Fully Opaque Full-Viewport Mobile Navigation Drawer (Zero Bleed-Through) */}
      <AnimatePresence>
        {menuOpen ? (
          <motion.div
            id="mobile-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-0 z-[100] flex flex-col bg-[#FFFFFF] text-[#111827] lg:hidden"
          >
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-[#FFFFFF] px-4 sm:px-6">
              <div onClick={() => setMenuOpen(false)}>
                <BrandLogo variant="navbar" />
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-[#F8FBFF] text-[#111827] transition-colors hover:border-[#2563EB]/60 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <nav
              aria-label="Mobile navigation links"
              className="flex-1 overflow-y-auto bg-[#FFFFFF] px-4 py-5 sm:px-6"
            >
              <div className="space-y-1">
                <div className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                  Navigation
                </div>
                {PRIMARY_NAV_ITEMS.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[48px] items-center rounded-xl px-3.5 text-base font-semibold text-[#111827] transition-colors hover:bg-[#DCEEFF]/55 hover:text-[#2563EB]"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>

              <div className="mt-5 border-t border-slate-200 pt-5 space-y-1">
                <div className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                  Creator Workspace
                </div>
                {WORKSPACE_NAV_ITEMS.map((wsItem) => (
                  <Link
                    key={wsItem.href}
                    href={wsItem.href}
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[46px] items-center rounded-xl px-3.5 text-sm font-semibold text-[#475569] transition-colors hover:bg-[#DCEEFF]/55 hover:text-[#111827]"
                  >
                    {wsItem.label}
                  </Link>
                ))}
              </div>
            </nav>

            <div className="shrink-0 border-t border-slate-200 bg-[#F8FBFF] px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
              {resolvedEmail ? (
                <div className="space-y-2.5">
                  <div className="truncate rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#111827]">
                    Signed in as {resolvedEmail}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <Link
                      href="/dashboard"
                      onClick={() => setMenuOpen(false)}
                      className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 text-sm font-semibold text-[#111827]"
                    >
                      <LayoutDashboard className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                      Dashboard
                    </Link>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      disabled={signingOut}
                      className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-4 text-sm font-semibold text-[#DC2626]"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      {signingOut ? "Signing Out..." : "Sign Out"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Link
                    href="/login"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[48px] items-center justify-center rounded-full border border-slate-200 bg-white px-4 text-sm font-semibold text-[#111827] shadow-xs hover:border-[#2563EB]/60"
                  >
                    Sign In
                  </Link>
                  <Link
                    href="/signup"
                    onClick={() => setMenuOpen(false)}
                    className="ss-gradient-bg ss-pill-glow flex min-h-[48px] items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold text-white"
                  >
                    Get Started
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              )}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
