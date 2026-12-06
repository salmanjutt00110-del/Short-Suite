import Image from "next/image";
import Link from "next/link";
import { BRAND } from "@/config/brand";

interface BrandLogoProps {
  variant?: "navbar" | "full";
  href?: string;
  priority?: boolean;
  className?: string;
}

/**
 * Renders the official ShortSuite brand mark derived directly from G:\Short Suite\logo.png.
 */
export function BrandLogo({
  variant = "navbar",
  href = "/",
  priority = false,
  className = "",
}: BrandLogoProps) {
  const content =
    variant === "full" ? (
      <span className={`ss-logo-reveal inline-flex items-center ${className}`}>
        <Image
          src={BRAND.assets.webLogoPath}
          alt="ShortSuite — AI Video Studio official logo"
          width={200}
          height={153}
          priority={priority}
          sizes="(max-width: 640px) 156px, 184px"
          className="h-auto w-[156px] sm:w-[184px] object-contain"
        />
      </span>
    ) : (
      <span className={`ss-logo-reveal inline-flex items-center gap-2.5 shrink-0 ${className}`}>
        <Image
          src={BRAND.assets.webIconPath}
          alt="ShortSuite clapperboard S icon"
          width={38}
          height={38}
          priority={priority}
          sizes="38px"
          className="h-9 w-9 object-contain shrink-0"
        />
        <span className="flex flex-col leading-none">
          <span className="text-lg sm:text-xl font-extrabold tracking-tight">
            <span className="text-[#111827]">Short</span>
            <span className="ss-gradient-text">Suite</span>
          </span>
          <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#475569]">
            AI Video Studio
          </span>
        </span>
      </span>
    );

  if (!href) {
    return content;
  }

  return (
    <Link
      href={href}
      className="inline-flex items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2563EB]"
    >
      {content}
    </Link>
  );
}
