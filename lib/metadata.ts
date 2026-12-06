import type { Metadata } from "next";
import { BRAND } from "@/config/brand";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const baseMetadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: `${BRAND.name} — ${BRAND.tagline}`,
    template: `%s | ${BRAND.name}`,
  },
  description: BRAND.description,
  applicationName: BRAND.name,
  keywords: [
    "ShortSuite",
    "AI faceless shorts",
    "AI video studio",
    "YouTube Shorts generator",
    "TikTok vertical video",
    "Instagram Reels creator",
    "animated captions",
  ],
  openGraph: {
    type: "website",
    locale: "en_US",
    title: `${BRAND.name} — ${BRAND.tagline}`,
    description: BRAND.description,
    siteName: BRAND.name,
  },
  twitter: {
    card: "summary_large_image",
    title: `${BRAND.name} — ${BRAND.tagline}`,
    description: BRAND.description,
  },
};

export function createPageMetadata(
  title: string,
  description: string,
  path: string
): Metadata {
  return {
    title,
    description,
    alternates: {
      canonical: path,
    },
    openGraph: {
      title: `${title} | ${BRAND.name}`,
      description,
      url: path,
    },
  };
}
