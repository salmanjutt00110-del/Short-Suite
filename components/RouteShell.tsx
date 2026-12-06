import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";

interface RouteShellProps {
  badge: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

export function RouteShell({
  badge,
  title,
  subtitle,
  children,
}: RouteShellProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-[#F8FBFF] text-[#111827]">
      <Navbar />
      <main className="flex-1 py-8 sm:py-12">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="inline-flex min-h-[40px] items-center gap-2 text-sm font-semibold text-[#475569] transition-colors hover:text-[#2563EB]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Home
          </Link>

          <div className="mt-4 space-y-2.5">
            <span className="inline-flex items-center rounded-full border border-[#2563EB]/25 bg-white px-3 py-1 text-xs font-semibold text-[#2563EB] shadow-2xs">
              {badge}
            </span>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#111827] sm:text-4xl">
              {title}
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-[#475569] sm:text-base">
              {subtitle}
            </p>
          </div>

          <div className="mt-7">{children}</div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
