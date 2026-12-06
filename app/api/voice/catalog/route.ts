import { NextResponse, type NextRequest } from "next/server";
import {
  getAvailableVoices,
  VOICE_LANGUAGES,
  type VoiceCatalogEntry,
} from "@/config/voices";
import { isGoogleCloudTtsConfigured } from "@/lib/voice/google-tts";

export async function GET(request: NextRequest) {
  const language = request.nextUrl.searchParams.get("language");
  const voices = getAvailableVoices(language);

  const byLanguage = VOICE_LANGUAGES.reduce<Record<string, VoiceCatalogEntry[]>>(
    (acc, lang) => {
      acc[lang] = voices.filter((v) => v.language === lang);
      return acc;
    },
    {}
  );

  return NextResponse.json(
    {
      voices,
      byLanguage,
      languages: VOICE_LANGUAGES,
      providers: {
        kokoro: {
          id: "kokoro",
          label: "Kokoro-82M Neural",
          status: "active",
          languages: ["English"],
        },
        edge_tts: {
          id: "edge_tts",
          label: "Microsoft Edge Neural TTS",
          status: "active",
          languages: ["Hindi", "Urdu", "Spanish", "Arabic", "French", "German"],
        },
        google_tts: {
          id: "google_tts",
          label: "Google Cloud Text-to-Speech",
          status: isGoogleCloudTtsConfigured() ? "active" : "inactive",
          languages: [],
        },
      },
    },
    { status: 200 }
  );
}
