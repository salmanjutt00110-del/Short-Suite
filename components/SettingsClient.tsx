"use client";

import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Trash2,
  UserCircle2,
} from "lucide-react";
import { CAPTION_STYLES } from "@/config/captions";
import { VOICE_CATALOG } from "@/config/voices";
import { CaptionPreviewRenderer } from "@/components/CaptionPreviewRenderer";
import {
  resetCreatorPreferences,
  saveCreatorPreferences,
  useCreatorPreferences,
} from "@/lib/preferences";
import type { ByokProviderStatus, DbByokProvider } from "@/types/database";
import type {
  CaptionStyleId,
  CreatorPreferences,
  DurationTarget,
  MusicMood,
} from "@/types/shortsuite";

const MUSIC_MOODS: readonly MusicMood[] = [
  "Epic",
  "Calm",
  "Hype",
  "Dark",
  "Luxury",
  "Documentary",
  "Cinematic",
  "Emotional",
  "Inspirational",
];

interface SettingsClientProps {
  initialEmail?: string;
  initialFullName?: string;
  initialDbPreferences?: CreatorPreferences | null;
  byokEncryptionEnabled?: boolean;
  initialByokStatuses?: ByokProviderStatus[];
}

export function SettingsClient({
  initialEmail = "",
  initialFullName = "",
  initialDbPreferences = null,
  byokEncryptionEnabled = false,
  initialByokStatuses = [
    { provider: "gemini", configured: false, keyHint: null, updatedAt: null },
    { provider: "groq", configured: false, keyHint: null, updatedAt: null },
  ],
}: SettingsClientProps) {
  const savedLocalPrefs = useCreatorPreferences();
  const basePrefs = initialDbPreferences ?? savedLocalPrefs;

  const [fullName, setFullName] = useState(initialFullName);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [draftOverrides, setDraftOverrides] = useState<Partial<CreatorPreferences> | null>(null);
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsNotice, setPrefsNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const prefs: CreatorPreferences = draftOverrides
    ? { ...basePrefs, ...draftOverrides }
    : basePrefs;

  const [byokStatuses, setByokStatuses] = useState<ByokProviderStatus[]>(initialByokStatuses);
  const [geminiDraft, setGeminiDraft] = useState("");
  const [groqDraft, setGroqDraft] = useState("");
  const [showGemini, setShowGemini] = useState(false);
  const [showGroq, setShowGroq] = useState(false);
  const [byokBusy, setByokBusy] = useState<DbByokProvider | null>(null);
  const [providerFeedback, setProviderFeedback] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);

  const updateDraft = (patch: Partial<CreatorPreferences>) => {
    setDraftOverrides((prev) => ({ ...(prev ?? {}), ...patch }));
    setPrefsNotice(null);
  };

  const handleSaveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    setProfileFeedback(null);
    const trimmed = fullName.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      setProfileFeedback({
        type: "error",
        message: "Full name must be between 2 and 80 characters.",
      });
      return;
    }

    setProfileSaving(true);
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: trimmed }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setProfileFeedback({
          type: "error",
          message: result.error ?? "Unable to update profile.",
        });
        return;
      }
      setProfileFeedback({
        type: "success",
        message: "Profile updated in Supabase PostgreSQL.",
      });
    } catch {
      setProfileFeedback({
        type: "error",
        message: "Network error while saving profile.",
      });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleSavePreferences = async (event: React.FormEvent) => {
    event.preventDefault();
    setPrefsNotice(null);
    setPrefsSaving(true);

    try {
      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferredLanguage: prefs.defaultLanguage,
          defaultVoice: prefs.defaultVoiceId,
          defaultMusicMood: prefs.defaultMusicMood,
          defaultCaptionStyle: prefs.defaultCaptionStyleId,
          defaultDuration: prefs.defaultDurationTarget,
        }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setPrefsNotice({
          type: "error",
          message: result.error ?? "Unable to persist preferences to Supabase.",
        });
        return;
      }

      saveCreatorPreferences(prefs);
      setDraftOverrides(null);
      setPrefsNotice({
        type: "success",
        message:
          "Preferences saved to Supabase PostgreSQL and synced to Studio defaults.",
      });
    } catch {
      setPrefsNotice({
        type: "error",
        message: "Network error while saving preferences.",
      });
    } finally {
      setPrefsSaving(false);
    }
  };

  const handleResetPreferences = () => {
    const defaults = resetCreatorPreferences();
    setDraftOverrides(defaults);
    setPrefsNotice({
      type: "success",
      message: "Draft reset to official ShortSuite defaults. Click Save Preferences to persist.",
    });
  };

  const handleSaveByokKey = async (provider: DbByokProvider, value: string) => {
    setProviderFeedback(null);

    if (!byokEncryptionEnabled) {
      setProviderFeedback({
        type: "info",
        message:
          "Server-side BYOK storage is currently disabled because BYOK_ENCRYPTION_KEY or SUPABASE_SERVICE_ROLE_KEY is missing.",
      });
      return;
    }

    const trimmed = value.trim();
    if (!trimmed || trimmed.length < 20 || /\s/.test(trimmed)) {
      setProviderFeedback({
        type: "error",
        message: `Enter a valid ${provider === "gemini" ? "Gemini (AIza...)" : "Groq (gsk_...)"} API key before saving.`,
      });
      return;
    }

    setByokBusy(provider);
    try {
      const response = await fetch("/api/byok", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, apiKey: trimmed }),
      });
      const result = (await response.json()) as {
        error?: string;
        keyHint?: string;
        updatedAt?: string;
      };
      if (!response.ok) {
        setProviderFeedback({
          type: "error",
          message: result.error ?? "Unable to save encrypted key.",
        });
        return;
      }

      setByokStatuses((prev) =>
        prev.map((item) =>
          item.provider === provider
            ? {
                provider,
                configured: true,
                keyHint: result.keyHint ?? null,
                updatedAt: result.updatedAt ?? new Date().toISOString(),
              }
            : item
        )
      );

      if (provider === "gemini") setGeminiDraft("");
      else setGroqDraft("");

      setProviderFeedback({
        type: "success",
        message: `${provider === "gemini" ? "Gemini" : "Groq"} API key encrypted with AES-256-GCM and stored server-side (${result.keyHint ?? "masked"}).`,
      });
    } catch {
      setProviderFeedback({
        type: "error",
        message: "Network error while saving encrypted API key.",
      });
    } finally {
      setByokBusy(null);
    }
  };

  const handleDeleteByokKey = async (provider: DbByokProvider) => {
    setProviderFeedback(null);
    setByokBusy(provider);
    try {
      const response = await fetch(`/api/byok?provider=${provider}`, {
        method: "DELETE",
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setProviderFeedback({
          type: "error",
          message: result.error ?? "Unable to delete stored API key.",
        });
        return;
      }

      setByokStatuses((prev) =>
        prev.map((item) =>
          item.provider === provider
            ? { provider, configured: false, keyHint: null, updatedAt: null }
            : item
        )
      );
      setProviderFeedback({
        type: "success",
        message: `${provider === "gemini" ? "Gemini" : "Groq"} key removed from encrypted storage.`,
      });
    } catch {
      setProviderFeedback({
        type: "error",
        message: "Network error while deleting stored key.",
      });
    } finally {
      setByokBusy(null);
    }
  };

  const geminiStatus = byokStatuses.find((s) => s.provider === "gemini");
  const groqStatus = byokStatuses.find((s) => s.provider === "groq");

  return (
    <div className="space-y-6">
      {/* Account & Profile Form */}
      <form onSubmit={handleSaveProfile} className="ss-card rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col gap-3 border-b border-slate-200/80 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EEF4FF] text-[#2563EB]">
              <UserCircle2 className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">
                Account &amp; Profile Information
              </h2>
              <p className="mt-1 text-xs text-[#475569] sm:text-sm">
                Signed in as <strong className="text-[#0F172A]">{initialEmail}</strong>
              </p>
            </div>
          </div>
          <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-[#059669]">
            Verified Session
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="profile-fullname" className="block text-xs font-semibold text-[#475569]">
              Creator Display Name
            </label>
            <input
              id="profile-fullname"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8FAFF] px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="profile-email" className="block text-xs font-semibold text-[#475569]">
              Registered Email
            </label>
            <input
              id="profile-email"
              type="email"
              value={initialEmail}
              disabled
              className="mt-1.5 min-h-[44px] w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-[#64748B]"
            />
          </div>
        </div>

        {profileFeedback ? (
          <div
            role={profileFeedback.type === "error" ? "alert" : "status"}
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              profileFeedback.type === "error"
                ? "border-red-200 bg-red-50 text-[#DC2626]"
                : "border-emerald-200 bg-emerald-50 text-[#059669]"
            }`}
          >
            {profileFeedback.type === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{profileFeedback.message}</span>
          </div>
        ) : null}

        <button
          type="submit"
          disabled={profileSaving}
          className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 text-xs font-semibold text-[#0F172A] hover:border-[#2563EB] disabled:opacity-60"
        >
          {profileSaving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
          )}
          {profileSaving ? "Saving Profile..." : "Update Profile"}
        </button>
      </form>

      {/* Creator Defaults Form (Persisted to Supabase user_settings) */}
      <form onSubmit={handleSavePreferences} className="ss-card rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-[#0F172A]">
              <Sliders className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
              Voice, Caption &amp; Language Preferences
            </h2>
            <p className="mt-1 text-xs text-[#475569]">
              Stored in Supabase <code className="font-mono">user_settings</code> under Row-Level
              Security and loaded automatically in Studio.
            </p>
          </div>
          <span className="rounded-full border border-[#2563EB]/25 bg-[#EEF4FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#2563EB]">
            PostgreSQL Synced
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="pref-language" className="block text-xs font-semibold text-[#475569]">
              Default Language
            </label>
            <select
              id="pref-language"
              value={prefs.defaultLanguage}
              onChange={(event) => updateDraft({ defaultLanguage: event.target.value })}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8FAFF] px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            >
              <option value="English">English (Primary)</option>
              <option value="Spanish">Spanish</option>
              <option value="Arabic">Arabic</option>
              <option value="French">French</option>
              <option value="German">German</option>
              <option value="Hindi">Hindi (Optional Voice)</option>
              <option value="Urdu">Urdu (Optional Voice)</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-voice" className="block text-xs font-semibold text-[#475569]">
              Default Voice Profile
            </label>
            <select
              id="pref-voice"
              value={prefs.defaultVoiceId}
              onChange={(event) => updateDraft({ defaultVoiceId: event.target.value })}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8FAFF] px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            >
              {VOICE_CATALOG.map((voice) => (
                <option key={voice.id} value={voice.id}>
                  {voice.label} ({voice.engine})
                </option>
              ))}
              <option value="natural-podcast">natural-podcast (Male / Female)</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-mood" className="block text-xs font-semibold text-[#475569]">
              Default Music Mood
            </label>
            <select
              id="pref-mood"
              value={prefs.defaultMusicMood}
              onChange={(event) =>
                updateDraft({ defaultMusicMood: event.target.value as MusicMood })
              }
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8FAFF] px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            >
              {MUSIC_MOODS.map((mood) => (
                <option key={mood} value={mood}>
                  {mood}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="pref-caption" className="block text-xs font-semibold text-[#475569]">
              Default Caption Style
            </label>
            <select
              id="pref-caption"
              value={prefs.defaultCaptionStyleId}
              onChange={(event) =>
                updateDraft({ defaultCaptionStyleId: event.target.value as CaptionStyleId })
              }
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8FAFF] px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            >
              {CAPTION_STYLES.map((cap) => (
                <option key={cap.id} value={cap.id}>
                  {cap.name}
                </option>
              ))}
            </select>

            <div className="mt-3">
              <label htmlFor="pref-duration" className="block text-xs font-semibold text-[#475569]">
                Preferred Duration Window
              </label>
              <select
                id="pref-duration"
                value={prefs.defaultDurationTarget}
                onChange={(event) =>
                  updateDraft({ defaultDurationTarget: event.target.value as DurationTarget })
                }
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8FAFF] px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:bg-white focus:outline-none"
              >
                <option value="35-50s">35–50 seconds (Ideal)</option>
                <option value="30-60s">30–60 seconds (Full Range)</option>
              </select>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-[#0B1120] p-4">
            <span className="block text-xs font-semibold text-slate-300">
              Selected Caption Style Preview (Animated)
            </span>
            <div className="mt-3">
              <CaptionPreviewRenderer styleId={prefs.defaultCaptionStyleId} animate />
            </div>
          </div>
        </div>

        {prefsNotice ? (
          <div
            role={prefsNotice.type === "error" ? "alert" : "status"}
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              prefsNotice.type === "error"
                ? "border-red-200 bg-red-50 text-[#DC2626]"
                : "border-emerald-200 bg-emerald-50 text-[#059669]"
            }`}
          >
            {prefsNotice.type === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{prefsNotice.message}</span>
          </div>
        ) : null}

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <button
            type="submit"
            disabled={prefsSaving}
            className="ss-gradient-bg ss-pill-glow inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-65"
          >
            {prefsSaving ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            {prefsSaving ? "Saving..." : "Save Preferences"}
          </button>
          <button
            type="button"
            onClick={handleResetPreferences}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 text-sm font-semibold text-[#0F172A] hover:border-[#2563EB]"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Reset Defaults
          </button>
        </div>
      </form>

      {/* AI Provider & Server-Encrypted BYOK Vault */}
      <section className="ss-card rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="border-b border-slate-200/80 pb-4">
          <h2 className="flex items-center gap-2 text-base font-bold text-[#0F172A]">
            <KeyRound className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
            AI Provider &amp; Encrypted BYOK Storage
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#475569] sm:text-sm">
            Gemini and Groq BYOK keys are encrypted strictly on the server with{" "}
            <code className="font-mono">AES-256-GCM</code> (<code className="font-mono">BYOK_ENCRYPTION_KEY</code>) inside an
            isolated table with zero browser-readable database policies. Plaintext keys are never
            returned in responses or logs.
          </p>
        </div>

        {!byokEncryptionEnabled ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              <strong>Key Storage Disabled:</strong> Server environment variable{" "}
              <code className="font-mono">BYOK_ENCRYPTION_KEY</code> or{" "}
              <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> is missing. Saving
              BYOK keys remains disabled until secure server encryption is configured.
            </span>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Gemini Card */}
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFF] p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">Gemini API (Flash-Lite)</h3>
                <p className="text-xs text-[#475569]">Primary script &amp; hook engine</p>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  geminiStatus?.configured
                    ? "border-emerald-200 bg-emerald-50 text-[#059669]"
                    : "border-slate-200 bg-white text-[#64748B]"
                }`}
              >
                {geminiStatus?.configured
                  ? `Encrypted (${geminiStatus.keyHint ?? "stored"})`
                  : "Not Stored"}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type={showGemini ? "text" : "password"}
                  value={geminiDraft}
                  onChange={(e) => setGeminiDraft(e.target.value)}
                  disabled={!byokEncryptionEnabled}
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Gemini API key input"
                  placeholder={
                    byokEncryptionEnabled
                      ? "AIza... (encrypted before storage)"
                      : "Disabled until BYOK_ENCRYPTION_KEY is set"
                  }
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white pl-3 pr-10 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowGemini((p) => !p)}
                  aria-label={showGemini ? "Hide Gemini key" : "Show Gemini key"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A]"
                >
                  {showGemini ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              <button
                type="button"
                disabled={!byokEncryptionEnabled || byokBusy === "gemini"}
                onClick={() => handleSaveByokKey("gemini", geminiDraft)}
                className="min-h-[42px] shrink-0 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-[#0F172A] hover:border-[#2563EB] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {byokBusy === "gemini" ? "Saving..." : "Save Encrypted"}
              </button>
              {geminiStatus?.configured ? (
                <button
                  type="button"
                  disabled={byokBusy === "gemini"}
                  onClick={() => handleDeleteByokKey("gemini")}
                  aria-label="Remove stored Gemini key"
                  className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-red-200 bg-red-50 px-2.5 text-[#DC2626] hover:bg-red-100"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
            >
              Get Free Gemini Key (Google AI Studio)
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>

          {/* Groq Card */}
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFF] p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">Groq API (gpt-oss-120b)</h3>
                <p className="text-xs text-[#475569]">Backup script generation engine</p>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  groqStatus?.configured
                    ? "border-emerald-200 bg-emerald-50 text-[#059669]"
                    : "border-slate-200 bg-white text-[#64748B]"
                }`}
              >
                {groqStatus?.configured
                  ? `Encrypted (${groqStatus.keyHint ?? "stored"})`
                  : "Not Stored"}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type={showGroq ? "text" : "password"}
                  value={groqDraft}
                  onChange={(e) => setGroqDraft(e.target.value)}
                  disabled={!byokEncryptionEnabled}
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Groq API key input"
                  placeholder={
                    byokEncryptionEnabled
                      ? "gsk_... (encrypted before storage)"
                      : "Disabled until BYOK_ENCRYPTION_KEY is set"
                  }
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white pl-3 pr-10 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowGroq((p) => !p)}
                  aria-label={showGroq ? "Hide Groq key" : "Show Groq key"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A]"
                >
                  {showGroq ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              <button
                type="button"
                disabled={!byokEncryptionEnabled || byokBusy === "groq"}
                onClick={() => handleSaveByokKey("groq", groqDraft)}
                className="min-h-[42px] shrink-0 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-[#0F172A] hover:border-[#2563EB] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {byokBusy === "groq" ? "Saving..." : "Save Encrypted"}
              </button>
              {groqStatus?.configured ? (
                <button
                  type="button"
                  disabled={byokBusy === "groq"}
                  onClick={() => handleDeleteByokKey("groq")}
                  aria-label="Remove stored Groq key"
                  className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-red-200 bg-red-50 px-2.5 text-[#DC2626] hover:bg-red-100"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <a
              href="https://console.groq.com/keys"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
            >
              Get Free Groq Key (Groq Console)
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
        </div>

        {providerFeedback ? (
          <div
            role={providerFeedback.type === "error" ? "alert" : "status"}
            className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-relaxed ${
              providerFeedback.type === "error"
                ? "border-red-200 bg-red-50 font-medium text-[#DC2626]"
                : providerFeedback.type === "success"
                  ? "border-emerald-200 bg-emerald-50 font-medium text-[#059669]"
                  : "border-[#2563EB]/25 bg-[#EEF4FF] text-[#334155]"
            }`}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-current" aria-hidden="true" />
            <span>{providerFeedback.message}</span>
          </div>
        ) : null}

        <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-[#F8FAFF] px-4 py-3 text-xs text-[#475569]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
          <span>
            <strong className="text-[#0F172A]">Security guarantee:</strong> No plaintext BYOK secret
            is ever stored in <code className="font-mono">profiles</code>, returned by browser SQL
            queries, or printed in server logs.
          </span>
        </div>
      </section>
    </div>
  );
}
