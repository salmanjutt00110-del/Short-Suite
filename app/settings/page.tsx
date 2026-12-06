import { createPageMetadata } from "@/lib/metadata";
import { requireAuthenticatedPage } from "@/lib/auth/session";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { SettingsClient } from "@/components/SettingsClient";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { isByokEncryptionConfigured } from "@/lib/supabase/env";
import type { ByokProviderStatus } from "@/types/database";
import type {
  CaptionStyleId,
  CreatorPreferences,
  DurationTarget,
  MusicMood,
} from "@/types/shortsuite";

export const dynamic = "force-dynamic";

export const metadata = createPageMetadata(
  "Settings",
  "ShortSuite settings for creator profile, PostgreSQL voice/caption defaults, and encrypted BYOK management.",
  "/settings"
);

export default async function SettingsPage() {
  const { user, supabase } = await requireAuthenticatedPage("/settings");

  const [profileRes, settingsRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("user_settings")
      .select(
        "preferred_language, default_voice, default_music_mood, default_caption_style, default_duration"
      )
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  const initialFullName =
    profileRes.data?.full_name ||
    (user.user_metadata?.full_name as string | undefined) ||
    "";
  const accountEmail = profileRes.data?.email || user.email || "";

  const initialDbPreferences: CreatorPreferences | null = settingsRes.data
    ? {
        defaultLanguage: settingsRes.data.preferred_language,
        defaultVoiceId: settingsRes.data.default_voice,
        defaultMusicMood: settingsRes.data.default_music_mood as MusicMood,
        defaultCaptionStyleId: settingsRes.data.default_caption_style as CaptionStyleId,
        defaultDurationTarget: settingsRes.data.default_duration as DurationTarget,
      }
    : null;

  const byokEncryptionEnabled =
    isByokEncryptionConfigured() && tryCreateAdminSupabaseClient() !== null;

  let initialByokStatuses: ByokProviderStatus[] = [
    { provider: "gemini", configured: false, keyHint: null, updatedAt: null },
    { provider: "groq", configured: false, keyHint: null, updatedAt: null },
  ];

  if (byokEncryptionEnabled) {
    const admin = tryCreateAdminSupabaseClient();
    if (admin) {
      const { data } = await admin
        .from("user_api_keys")
        .select("provider, key_hint, updated_at")
        .eq("user_id", user.id);

      const map = new Map(data?.map((r) => [r.provider, r]) ?? []);
      initialByokStatuses = (["gemini", "groq"] as const).map((provider) => {
        const match = map.get(provider);
        return {
          provider,
          configured: Boolean(match),
          keyHint: match?.key_hint ?? null,
          updatedAt: match?.updated_at ?? null,
        };
      });
    }
  }

  return (
    <WorkspaceShell
      badge="Settings & Preferences"
      title="Creator Settings & Encrypted BYOK"
      subtitle="Manage your profile, save default voice & caption preferences, and configure encrypted Gemini & Groq keys."
      sessionEmail={accountEmail || null}
    >
      <SettingsClient
        initialEmail={accountEmail}
        initialFullName={initialFullName}
        initialDbPreferences={initialDbPreferences}
        byokEncryptionEnabled={byokEncryptionEnabled}
        initialByokStatuses={initialByokStatuses}
      />
    </WorkspaceShell>
  );
}
