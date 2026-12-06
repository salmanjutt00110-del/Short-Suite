import { NextResponse, type NextRequest } from "next/server";
import { SFX_CATEGORIES, STUDIO_SFX_CATALOG } from "@/config/sfx";
import { requireApiAuth } from "@/lib/auth/session";
import type { AudioAssetRow } from "@/types/database";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { data } = await auth.supabase
    .from("audio_assets")
    .select("*")
    .eq("asset_type", "sfx")
    .eq("status", "verified")
    .order("asset_key", { ascending: true });

  const dbRows = (data ?? []) as AudioAssetRow[];
  const byKey = new Map(dbRows.filter((r) => r.asset_key).map((r) => [r.asset_key!, r]));

  const effects = STUDIO_SFX_CATALOG.map((item) => {
    const dbMatch = byKey.get(item.key);
    return {
      ...item,
      assetId: dbMatch?.id ?? null,
    };
  });

  return NextResponse.json(
    {
      categories: SFX_CATEGORIES,
      totalCount: effects.length,
      effects,
    },
    { status: 200 }
  );
}
