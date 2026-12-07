"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Film,
  Loader2,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import { resolveCaptionStyleSpec } from "@/config/captions";
import type { VideoRenderRow, VoiceGenerationRow } from "@/types/database";
import type { CaptionStyleId, MusicMood } from "@/types/shortsuite";

const RENDER_STAGES = [
  { step: 1, label: "1. Validating Project" },
  { step: 2, label: "2. Preparing Media" },
  { step: 3, label: "3. Preparing Audio" },
  { step: 4, label: "4. Composing Scenes" },
  { step: 5, label: "5. Rendering Captions" },
  { step: 6, label: "6. Encoding Video" },
  { step: 7, label: "7. Verifying Output" },
  { step: 8, label: "8. Uploading Export" },
  { step: 9, label: "9. Completed" },
] as const;

interface StudioExportPanelProps {
  videoId: string | null;
  title: string;
  clipCount: number;
  selectedCaptionId: CaptionStyleId;
  selectedMood: MusicMood;
  voiceGeneration: VoiceGenerationRow | null;
  packageVersion: number | null;
  initialLatestRender?: VideoRenderRow | null;
}

export function StudioExportPanel({
  videoId,
  title,
  clipCount,
  selectedCaptionId,
  selectedMood,
  voiceGeneration,
  packageVersion,
  initialLatestRender = null,
}: StudioExportPanelProps) {
  const [renderRow, setRenderRow] = useState<VideoRenderRow | null>(initialLatestRender);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [daysRemaining, setDaysRemaining] = useState<number>(7);
  const [expired, setExpired] = useState<boolean>(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const captionSpec = resolveCaptionStyleSpec(selectedCaptionId);
  const durationSec = Number(voiceGeneration?.duration_seconds || 40);
  const estimatedSizeMb = ((durationSec * 440) / 1024).toFixed(1);

  const isActive =
    renderRow !== null &&
    !["completed", "failed", "cancelled", "expired"].includes(renderRow.status);

  // Sync initial completed render URLs cleanly if hydrated
  useEffect(() => {
    if (!initialLatestRender?.id) return;
    let active = true;
    const hydrate = async () => {
      try {
        const res = await fetch(`/api/render/jobs/${encodeURIComponent(initialLatestRender.id)}`);
        if (!res.ok) return;
        const json = (await res.json()) as {
          render?: VideoRenderRow;
          downloadUrl?: string | null;
          previewUrl?: string | null;
          thumbnailUrl?: string | null;
          daysRemaining?: number;
          expired?: boolean;
        };
        if (!active || !json.render) return;
        setRenderRow(json.render);
        setDownloadUrl(json.downloadUrl ?? null);
        setPreviewUrl(json.previewUrl ?? null);
        setThumbnailUrl(json.thumbnailUrl ?? null);
        setDaysRemaining(json.daysRemaining ?? 7);
        setExpired(Boolean(json.expired));
      } catch {
        // Ignore transient hydration poll errors
      }
    };
    void hydrate();
    return () => {
      active = false;
    };
  }, [initialLatestRender?.id]);

  // Poll live worker status when a render job is active
  useEffect(() => {
    if (!renderRow?.id || !isActive) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/render/jobs/${encodeURIComponent(renderRow.id)}`);
        if (!res.ok) return;
        const json = (await res.json()) as {
          render?: VideoRenderRow;
          downloadUrl?: string | null;
          previewUrl?: string | null;
          thumbnailUrl?: string | null;
          daysRemaining?: number;
          expired?: boolean;
        };
        if (cancelled || !json.render) return;
        setRenderRow(json.render);
        setDownloadUrl(json.downloadUrl ?? null);
        setPreviewUrl(json.previewUrl ?? null);
        setThumbnailUrl(json.thumbnailUrl ?? null);
        setDaysRemaining(json.daysRemaining ?? 7);
        setExpired(Boolean(json.expired));
      } catch {
        // Keep polling on transient hiccup
      }
    };
    const timer = setInterval(() => void poll(), 1800);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [renderRow?.id, isActive]);

  const handleStartRender = async () => {
    if (!videoId || !packageVersion) return;
    setBusy(true);
    setErrorMsg(null);
    setDownloadUrl(null);
    setPreviewUrl(null);
    try {
      const res = await fetch("/api/render/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId }),
      });
      const json = (await res.json()) as {
        render?: VideoRenderRow;
        error?: string;
        errorCode?: string;
      };
      if (!res.ok || !json.render) {
        throw new Error(json.error || "Unable to enqueue video render.");
      }
      setRenderRow(json.render);
      setExpired(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to start video rendering.");
    } finally {
      setBusy(false);
    }
  };

  const handleCancelRender = async () => {
    if (!renderRow?.id) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/render/jobs/${encodeURIComponent(renderRow.id)}/cancel`, {
        method: "POST",
      });
      const json = (await res.json()) as { render?: VideoRenderRow; error?: string };
      if (!res.ok || !json.render) {
        throw new Error(json.error || "Unable to cancel active render.");
      }
      setRenderRow(json.render);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Cancel request failed.");
    } finally {
      setBusy(false);
    }
  };

  const telemetry =
    renderRow?.telemetry &&
    typeof renderRow.telemetry === "object" &&
    !Array.isArray(renderRow.telemetry)
      ? (renderRow.telemetry as Record<string, unknown>)
      : null;

  return (
    <section
      id="phase07-final-render"
      className="ss-card ss-panel-shadow space-y-5 rounded-2xl p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#4A6CF7]/25 bg-[#EEF2FF] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#3730A3]">
            <Film className="h-3.5 w-3.5" aria-hidden="true" />
            Step 13 • Final MP4 Rendering &amp; Cloud Export
          </div>
          <h2 className="mt-2 text-lg font-extrabold tracking-tight text-[#111827] sm:text-xl">
            Render 1080×1920 Master MP4
          </h2>
          <p className="mt-0.5 text-xs text-[#475569] sm:text-sm">
            Composes your approved stock clips, ducked master audio, and kinetic captions into an FFprobe-verified vertical MP4.
          </p>
        </div>

        <Link
          href="/my-videos"
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-[#F8FBFF] px-3.5 py-2 text-xs font-semibold text-[#111827] hover:border-[#2563EB]"
        >
          Open My Videos
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {/* Pre-render Manifest Summary */}
      <dl className="grid gap-3 rounded-xl border border-slate-200 bg-[#F8FBFF] p-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-[#64748B]">Project &amp; Duration</dt>
          <dd className="mt-0.5 truncate font-bold text-[#111827]">
            {title || "Untitled Short"} • {durationSec.toFixed(1)}s
          </dd>
        </div>
        <div>
          <dt className="text-[#64748B]">Approved Package &amp; Clips</dt>
          <dd className="mt-0.5 font-bold text-[#111827]">
            {packageVersion ? `Package v${packageVersion}` : "Approval Required"} • {clipCount} clips
          </dd>
        </div>
        <div>
          <dt className="text-[#64748B]">Voice, Music &amp; Captions</dt>
          <dd className="mt-0.5 truncate font-bold text-[#111827]">
            {voiceGeneration?.voice_name || "Pending"} • {selectedMood} • {captionSpec.name}
          </dd>
        </div>
        <div>
          <dt className="text-[#64748B]">Export Profile &amp; Est. Size</dt>
          <dd className="mt-0.5 font-bold text-[#111827]">
            1080×1920 • 30 FPS H.264/AAC (~{estimatedSizeMb} MB)
          </dd>
        </div>
      </dl>

      {/* Action Controls */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!videoId || !packageVersion || busy || isActive}
          onClick={() => void handleStartRender()}
          className="ss-gradient-bg ss-pill-glow inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-55"
        >
          {isActive || busy ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          )}
          {isActive
            ? "Rendering Master MP4..."
            : renderRow?.status === "completed"
              ? "Re-Render Master MP4"
              : "Generate Final MP4"}
        </button>

        {isActive ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCancelRender()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-4 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            <XCircle className="h-4 w-4" aria-hidden="true" />
            Cancel Render
          </button>
        ) : null}

        {!packageVersion ? (
          <span className="text-xs font-medium text-amber-700">
            Approve your Step 11–12 Audio &amp; Caption Package above before generating the final MP4.
          </span>
        ) : null}
      </div>

      {/* Live Error Notice */}
      {errorMsg || renderRow?.status === "failed" ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-bold">
              {renderRow?.error_code ? `Render Failed (${renderRow.error_code})` : "Render Error"}
            </p>
            <p className="mt-0.5">
              {errorMsg || renderRow?.safe_error_message || "Render verification did not pass."}
            </p>
            {renderRow?.quota_refunded ? (
              <p className="mt-1 font-semibold text-emerald-700">
                Your render credit was automatically refunded.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* 9-Stage Progress Tracker */}
      {renderRow ? (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#111827]">
              Status:{" "}
              <span className="capitalize text-[#2563EB]">
                {renderRow.status.replace(/_/g, " ")}
              </span>
              {telemetry?.fps ? ` • ${String(telemetry.fps)} fps (${String(telemetry.speed ?? "")})` : ""}
            </span>
            <span className="font-mono text-xs font-bold text-[#111827]">
              {renderRow.progress}%
            </span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full transition-all duration-500 ${
                renderRow.status === "failed" || renderRow.status === "cancelled"
                  ? "bg-red-500"
                  : renderRow.status === "completed"
                    ? "bg-emerald-500"
                    : "ss-gradient-bg"
              }`}
              style={{ width: `${Math.max(2, Math.min(100, renderRow.progress))}%` }}
            />
          </div>

          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-9">
            {RENDER_STAGES.map((st) => {
              const reached = renderRow.stage_step >= st.step;
              const current = renderRow.stage_step === st.step && isActive;
              return (
                <div
                  key={st.step}
                  className={`rounded-lg border px-2 py-1.5 text-[10px] font-semibold leading-tight ${
                    current
                      ? "border-[#2563EB] bg-[#EFF6FF] text-[#1E40AF]"
                      : reached
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-slate-100 bg-slate-50 text-slate-400"
                  }`}
                >
                  {st.label}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Verified Final MP4 Result & 7-Day Export Retention */}
      {renderRow?.status === "completed" &&
      renderRow.verification_status === "passed" &&
      !expired &&
      downloadUrl ? (
        <div className="grid gap-5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 md:grid-cols-12">
          <div className="flex justify-center md:col-span-5">
            <div className="aspect-[9/16] w-full max-w-[230px] overflow-hidden rounded-2xl border border-slate-200 bg-black shadow-md">
              {previewUrl ? (
                <video
                  src={previewUrl}
                  poster={thumbnailUrl ?? undefined}
                  controls
                  playsInline
                  className="h-full w-full object-cover"
                />
              ) : null}
            </div>
          </div>

          <div className="flex flex-col justify-between space-y-4 md:col-span-7">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                FFprobe Verified 1080×1920 MP4 Ready
              </div>

              <p className="text-xs text-[#334155]">
                <strong>Specs:</strong> {renderRow.output_width}×{renderRow.output_height} •{" "}
                {renderRow.fps} FPS • {renderRow.video_codec.toUpperCase()} /{" "}
                {renderRow.audio_codec.toUpperCase()} •{" "}
                {Number(renderRow.duration_seconds || 0).toFixed(2)}s •{" "}
                {((renderRow.file_size_bytes ?? 0) / (1024 * 1024)).toFixed(2)} MB
              </p>

              {renderRow.checksum ? (
                <p className="truncate font-mono text-[11px] text-[#64748B]">
                  SHA-256: {renderRow.checksum}
                </p>
              ) : null}

              <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <Clock className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>
                  Your final MP4 download is available for 7 days ({daysRemaining}d remaining •
                  expires{" "}
                  {renderRow.expires_at
                    ? new Date(renderRow.expires_at).toLocaleDateString()
                    : "in 7 days"}
                  ).
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <a
                href={downloadUrl}
                download
                className="ss-gradient-bg ss-pill-glow inline-flex min-h-[42px] items-center gap-2 rounded-full px-5 text-xs font-bold text-white hover:opacity-95"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download Final MP4
              </a>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {renderRow.storage_backend === "r2"
                  ? "Stored on Cloudflare R2"
                  : renderRow.storage_backend === "supabase_storage"
                    ? "Stored on Private Cloud Storage"
                    : "Verified Local Export Staging"}
              </span>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
