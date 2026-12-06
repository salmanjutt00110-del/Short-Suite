import { NextResponse, type NextRequest } from "next/server";
import { ALL_MUSIC_MOODS, MUSIC_MOOD_SPECS } from "@/config/music";
import { listVerifiedMusicTracks } from "@/lib/audio/music-engine";
import { requireApiAuth } from "@/lib/auth/session";
import { sanitizeLogMessage } from "@/lib/security/redaction";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const mood = searchParams.get("mood");
  const category = searchParams.get("category");

  try {
    const tracks = await listVerifiedMusicTracks({
      supabase: auth.supabase,
      mood,
      category,
      includeSignedUrls: true,
    });

    return NextResponse.json(
      {
        moods: ALL_MUSIC_MOODS,
        moodSpecs: MUSIC_MOOD_SPECS,
        tracks,
        libraryEmpty: tracks.length === 0,
        emptyLibraryReason:
          tracks.length === 0
            ? "No verified licensed music tracks exist in the ShortSuite library yet. Import a royalty-free commercial-use cleared MP3/WAV/OGG track or mix Voice + SFX without music."
            : null,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("[api/audio/music GET]", sanitizeLogMessage(String(err)));
    return NextResponse.json(
      { error: "Unable to load verified music catalog." },
      { status: 500 }
    );
  }
}
