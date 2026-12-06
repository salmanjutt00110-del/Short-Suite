import { NextResponse, type NextRequest } from "next/server";
import {
  CAPTION_ANIMATION_PRESETS,
  CAPTION_PRESET_GROUPS,
  CAPTION_STYLES,
} from "@/config/captions";
import { SAFE_ZONE_BOUNDS } from "@/lib/captions/manifest";
import { requireApiAuth } from "@/lib/auth/session";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  return NextResponse.json(
    {
      groups: CAPTION_PRESET_GROUPS,
      totalCount: CAPTION_STYLES.length,
      styles: CAPTION_STYLES,
      animationPresets: CAPTION_ANIMATION_PRESETS,
      displayModes: ["word_by_word", "phrase_by_phrase", "sentence_by_sentence"],
      safeZoneBounds: SAFE_ZONE_BOUNDS,
    },
    { status: 200 }
  );
}
