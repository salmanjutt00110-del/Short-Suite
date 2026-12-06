"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Copy,
  Download,
  Eye,
  Film,
  FolderOpen,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { MVP_CATEGORIES } from "@/config/categories";
import { BRAND } from "@/config/brand";
import type { VideoLibraryItem, VideoStatus } from "@/types/shortsuite";

const STATUS_STYLES: Record<VideoStatus, string> = {
  draft: "border-slate-200 bg-slate-50 text-[#475569]",
  pending: "border-amber-200 bg-amber-50 text-amber-800",
  queued: "border-violet-200 bg-[#EDE9FE] text-[#6D28D9]",
  completed: "border-emerald-200 bg-emerald-50 text-[#059669]",
  processing: "border-blue-200 bg-[#EEF4FF] text-[#2563EB]",
  failed: "border-red-200 bg-red-50 text-[#DC2626]",
};

interface MyVideosClientProps {
  initialVideos?: readonly VideoLibraryItem[];
  isLoading?: boolean;
  loadError?: string | null;
}

export function MyVideosClient({
  initialVideos = [],
  isLoading = false,
  loadError = null,
}: MyVideosClientProps) {
  const [videos, setVideos] = useState<readonly VideoLibraryItem[]>(initialVideos);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | VideoStatus>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [selectedVideo, setSelectedVideo] = useState<VideoLibraryItem | null>(null);
  const [previewVideo, setPreviewVideo] = useState<VideoLibraryItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(loadError);

  const filteredVideos = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return videos.filter((video) => {
      if (statusFilter !== "all" && video.status !== statusFilter) return false;
      if (categoryFilter !== "all" && video.categoryName !== categoryFilter) return false;
      if (query && !video.title.toLowerCase().includes(query)) return false;
      return true;
    });
  }, [videos, searchQuery, statusFilter, categoryFilter]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 || statusFilter !== "all" || categoryFilter !== "all";

  const resetFilters = () => {
    setSearchQuery("");
    setStatusFilter("all");
    setCategoryFilter("all");
  };

  const handleCopyMetadata = async (video: VideoLibraryItem) => {
    const text = video.suggestedDescription
      ? `${video.title}\n\n${video.suggestedDescription}`
      : video.title;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(video.id);
      setTimeout(() => setCopiedId((prev) => (prev === video.id ? null : prev)), 1800);
    } catch {
      setActionError("Clipboard copy permission blocked by browser.");
    }
  };

  const handleDeleteExportOnly = async (video: VideoLibraryItem) => {
    if (!video.renderId) return;
    setActionError(null);
    setDeletingId(video.renderId);
    try {
      const response = await fetch(`/api/render/exports/${encodeURIComponent(video.renderId)}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(data.error ?? "Unable to remove exported MP4 artifact.");
        return;
      }
      setVideos((prev) =>
        prev.map((item) =>
          item.id === video.id
            ? {
                ...item,
                status: "draft",
                renderStatus: "expired",
                exportUrl: undefined,
                thumbnailUrl: undefined,
                daysLeft: 0,
              }
            : item
        )
      );
      if (previewVideo?.id === video.id) setPreviewVideo(null);
    } catch {
      setActionError("Network error while deleting exported artifact.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteVideo = async (videoId: string) => {
    setActionError(null);
    setDeletingId(videoId);
    try {
      const response = await fetch(`/api/videos/${encodeURIComponent(videoId)}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(data.error ?? "Unable to delete video project.");
        return;
      }
      setVideos((prev) => prev.filter((item) => item.id !== videoId));
      if (selectedVideo?.id === videoId) setSelectedVideo(null);
      if (previewVideo?.id === videoId) setPreviewVideo(null);
    } catch {
      setActionError("Network error while deleting video project.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleRetryVideo = async (videoId: string) => {
    setActionError(null);
    setRetryingId(videoId);
    try {
      const response = await fetch(`/api/create-short/${encodeURIComponent(videoId)}/retry`, {
        method: "POST",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(data.error ?? "Unable to retry automated generation.");
        return;
      }
      setVideos((prev) =>
        prev.map((item) =>
          item.id === videoId
            ? {
                ...item,
                status: "processing",
                pipelineJobStatus: "preparing",
                pipelineProgress: 12,
                pipelineStepLabel: "Retrying automated production from prepared assets",
                pipelineError: null,
              }
            : item
        )
      );
    } catch {
      setActionError("Network error while retrying generation.");
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Search & Filter Controls */}
      <div className="ss-card rounded-2xl p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-6">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              aria-label="Search videos by title"
              placeholder="Search videos by title..."
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8FAFF] pl-10 pr-4 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as "all" | VideoStatus)}
              aria-label="Filter by generation status"
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8FAFF] px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="pending">Script Approved (Pending Render)</option>
              <option value="queued">Queued</option>
              <option value="processing">Processing</option>
              <option value="completed">Completed</option>
              <option value="failed">Failed</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              aria-label="Filter by category"
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8FAFF] px-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            >
              <option value="all">All Categories</option>
              {MVP_CATEGORIES.map((category) => (
                <option key={category.id} value={category.name}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {hasActiveFilters ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-3 text-xs text-[#475569]">
            <span>
              Active filters: {searchQuery.trim() ? `"${searchQuery.trim()}"` : "All titles"} &bull;{" "}
              {statusFilter} &bull; {categoryFilter}
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 font-semibold text-[#2563EB] hover:underline"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset Filters
            </button>
          </div>
        ) : null}
      </div>

      {/* Loading State */}
      {isLoading ? (
        <div
          aria-busy="true"
          aria-label="Loading video library"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {[1, 2, 3].map((slot) => (
            <div key={slot} className="ss-card rounded-2xl p-4 space-y-3 animate-pulse">
              <div className="aspect-[9/16] max-h-56 w-full rounded-xl bg-slate-100" />
              <div className="h-4 w-3/4 rounded bg-slate-100" />
              <div className="h-3 w-1/2 rounded bg-slate-100" />
            </div>
          ))}
        </div>
      ) : null}

      {/* Error State */}
      {!isLoading && actionError ? (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 p-6 flex items-start gap-3 text-sm text-[#DC2626]"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="font-bold">Library Request Error</h2>
            <p className="mt-1 text-xs">{actionError}</p>
          </div>
        </div>
      ) : null}

      {/* Empty State */}
      {!isLoading && !actionError && filteredVideos.length === 0 ? (
        <div className="ss-card rounded-2xl p-8 text-center sm:p-12">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EEF4FF] text-[#2563EB]">
            <FolderOpen className="h-7 w-7" aria-hidden="true" />
          </div>

          <h2 className="mt-5 text-xl font-bold text-[#0F172A]">
            {hasActiveFilters ? "No Videos Match Current Filters" : "No Saved Projects Yet"}
          </h2>

          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#475569]">
            {hasActiveFilters
              ? "Clear your search term or filter selections to view all available records."
              : "Create your first 9:16 Short in Studio. Verified MP4 renders and 7-day export links appear here automatically."}
          </p>

          <div className="mx-auto mt-6 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-[#F8FAFF] px-4 py-1.5 text-xs font-medium text-[#475569]">
            <Clock className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
            Your final MP4 download is available for {BRAND.videoSpec.exportRetentionDays} days.
          </div>

          <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 text-sm font-semibold text-[#0F172A] hover:border-[#2563EB]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Reset Filters
              </button>
            ) : null}
            <Link
              href="/create"
              className="ss-gradient-bg ss-pill-glow inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold text-white"
            >
              Create Your First Short
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/studio"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 text-sm font-semibold text-[#0F172A] hover:border-[#2563EB]"
            >
              Open Studio
            </Link>
          </div>
        </div>
      ) : null}

      {/* Real Database Records Grid */}
      {!isLoading && filteredVideos.length > 0 ? (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredVideos.map((video) => {
            const isExpired = video.renderStatus === "expired";
            const hasDownload = Boolean(video.exportUrl && !isExpired);
            const sizeMb = video.fileSizeBytes
              ? `${(video.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB`
              : null;

            return (
              <article key={video.id} className="ss-card flex flex-col justify-between rounded-2xl p-4">
                <div>
                  <div className="relative aspect-[9/16] max-h-64 w-full overflow-hidden rounded-xl border border-slate-200 bg-[#0B1120] flex items-center justify-center text-xs text-slate-300">
                    {video.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={video.thumbnailUrl}
                        alt={video.title}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="px-4 text-center space-y-1">
                        <Film className="mx-auto h-6 w-6 text-slate-500" aria-hidden="true" />
                        <p>
                          {isExpired
                            ? "Export Expired (Project Safe)"
                            : video.status === "draft"
                              ? "Saved Draft (No Render Yet)"
                              : "9:16 Export Preview"}
                        </p>
                      </div>
                    )}
                    {hasDownload ? (
                      <button
                        type="button"
                        onClick={() => setPreviewVideo(video)}
                        aria-label={`Preview ${video.title}`}
                        className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 transition hover:opacity-100"
                      >
                        <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-white/95 text-[#0F172A] shadow-lg">
                          <Play className="h-5 w-5 fill-current pl-0.5" />
                        </span>
                      </button>
                    ) : null}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                        STATUS_STYLES[video.status]
                      }`}
                    >
                      {isExpired ? "expired" : video.status}
                    </span>
                    <div className="flex items-center gap-2 font-mono text-[11px] text-[#64748B]">
                      {video.resolution ? <span>{video.resolution}</span> : null}
                      {video.durationSeconds ? <span>{video.durationSeconds}s</span> : null}
                      {sizeMb ? <span>{sizeMb}</span> : null}
                    </div>
                  </div>

                  <h3 className="mt-2.5 text-base font-bold text-[#0F172A]">{video.title}</h3>
                  <p className="mt-1 text-xs text-[#64748B]">
                    {video.categoryName} &bull; {video.createdAt}
                  </p>

                  {hasDownload ? (
                    <p className="mt-2 inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800">
                      <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      Available for 7 days ({video.daysLeft ?? 7}d left &bull; expires{" "}
                      {video.expiresAt ? new Date(video.expiresAt).toLocaleDateString() : "soon"})
                    </p>
                  ) : isExpired ? (
                    <p className="mt-2 text-[11px] font-medium text-amber-700">
                      7-day MP4 export expired & removed from storage.{" "}
                      {video.canRegenerate ? "Re-render from Wizard or Studio anytime." : ""}
                    </p>
                  ) : video.pipelineJobStatus === "failed" ? (
                    <p className="mt-2 rounded-md bg-red-50 px-2 py-1 text-[11px] font-medium text-[#DC2626]">
                      {video.pipelineError || "Production paused — prepared assets saved."}
                    </p>
                  ) : video.pipelineJobStatus &&
                    !["completed", "cancelled"].includes(video.pipelineJobStatus) ? (
                    <p className="mt-2 rounded-md bg-[#EEF4FF] px-2 py-1 text-[11px] font-medium text-[#1E3A8A]">
                      {video.pipelineStepLabel || "Preparing Short"} ({video.pipelineProgress ?? 10}%)
                    </p>
                  ) : null}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Link
                    href={`/create?videoId=${encodeURIComponent(video.id)}`}
                    className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-full border border-[#2563EB]/30 bg-white px-3 text-xs font-semibold text-[#2563EB] hover:bg-[#DCEEFF]/40"
                  >
                    {isExpired && video.canRegenerate ? (
                      <>
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Regenerate
                      </>
                    ) : video.pipelineJobStatus &&
                      !["completed", "cancelled", "failed"].includes(video.pipelineJobStatus) ? (
                      "Track Progress"
                    ) : (
                      "Open Wizard"
                    )}
                  </Link>

                  <Link
                    href={`/studio?videoId=${encodeURIComponent(video.id)}`}
                    className="inline-flex min-h-[42px] items-center justify-center rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-[#334155] hover:border-[#2563EB]"
                  >
                    Studio
                  </Link>

                  {video.pipelineJobStatus === "failed" || video.pipelineJobStatus === "cancelled" ? (
                    <button
                      type="button"
                      onClick={() => void handleRetryVideo(video.id)}
                      disabled={retryingId === video.id}
                      className="ss-gradient-bg inline-flex min-h-[42px] items-center justify-center gap-1 rounded-full px-3 text-xs font-semibold text-white disabled:opacity-60"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      {retryingId === video.id ? "Retrying..." : "Retry"}
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => void handleCopyMetadata(video)}
                    aria-label={`Copy title and description for ${video.title}`}
                    title="Copy title & description"
                    className="inline-flex min-h-[42px] min-w-[42px] items-center justify-center gap-1 rounded-full border border-slate-200 bg-[#F8FAFF] px-3 text-xs font-semibold text-[#0F172A] hover:border-[#2563EB]"
                  >
                    {copiedId === video.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedVideo(video)}
                    aria-label={`Details for ${video.title}`}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-full border border-slate-200 bg-[#F8FAFF] px-3 text-xs font-semibold text-[#0F172A] hover:border-[#2563EB]"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  {hasDownload ? (
                    <>
                      <a
                        href={video.exportUrl}
                        download
                        aria-label={`Download MP4 for ${video.title}`}
                        className="ss-gradient-bg inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold text-white"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        MP4
                      </a>
                      {video.renderId ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteExportOnly(video)}
                          disabled={deletingId === video.renderId}
                          aria-label={`Delete export for ${video.title}`}
                          title="Delete exported MP4 (keeps Studio project)"
                          className="inline-flex min-h-[38px] items-center justify-center rounded-full border border-slate-200 bg-white px-2.5 text-xs text-slate-600 hover:border-red-200 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleDeleteVideo(video.id)}
                      disabled={deletingId === video.id}
                      aria-label={`Delete ${video.title}`}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-full border border-red-200 bg-red-50 px-3 text-xs font-semibold text-[#DC2626] hover:bg-red-100 disabled:opacity-60"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {/* Playable MP4 Preview Modal */}
      {previewVideo && previewVideo.exportUrl ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="video-preview-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-4 backdrop-blur-xs"
        >
          <div className="ss-card-elevated w-full max-w-sm rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 id="video-preview-title" className="truncate text-sm font-bold text-[#0F172A]">
                {previewVideo.title}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewVideo(null)}
                aria-label="Close MP4 preview"
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="aspect-[9/16] w-full overflow-hidden rounded-xl bg-black">
              <video
                src={`${previewVideo.exportUrl}?preview=1`}
                poster={previewVideo.thumbnailUrl}
                controls
                autoPlay
                playsInline
                className="h-full w-full object-contain"
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[#475569]">
                Your final MP4 download is available for 7 days.
              </span>
              <a
                href={previewVideo.exportUrl}
                download
                className="ss-gradient-bg inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </a>
            </div>
          </div>
        </div>
      ) : null}

      {/* Details Modal */}
      {selectedVideo ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="video-details-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="ss-card-elevated w-full max-w-md rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h3 id="video-details-title" className="text-lg font-bold text-[#0F172A]">
                {selectedVideo.title}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedVideo(null)}
                aria-label="Close video details"
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-slate-100 hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <dl className="space-y-2 text-xs text-[#475569]">
              <div className="flex justify-between">
                <dt>Category</dt>
                <dd className="font-semibold text-[#0F172A]">{selectedVideo.categoryName}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Created</dt>
                <dd className="font-semibold text-[#0F172A]">{selectedVideo.createdAt}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Render Status</dt>
                <dd className="font-semibold capitalize text-[#0F172A]">
                  {selectedVideo.renderStatus || selectedVideo.status}
                </dd>
              </div>
              {selectedVideo.resolution ? (
                <div className="flex justify-between">
                  <dt>Format / FPS</dt>
                  <dd className="font-semibold text-[#0F172A]">
                    {selectedVideo.resolution} • {selectedVideo.fps ?? 30} FPS H.264 / AAC
                  </dd>
                </div>
              ) : null}
              {selectedVideo.fileSizeBytes ? (
                <div className="flex justify-between">
                  <dt>File Size</dt>
                  <dd className="font-semibold text-[#0F172A]">
                    {(selectedVideo.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB
                  </dd>
                </div>
              ) : null}
              {selectedVideo.expiresAt ? (
                <div className="flex justify-between">
                  <dt>Export Expiry</dt>
                  <dd className="font-semibold text-[#0F172A]">
                    {new Date(selectedVideo.expiresAt).toLocaleString()} ({selectedVideo.daysLeft ?? 0}d left)
                  </dd>
                </div>
              ) : null}
            </dl>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => void handleDeleteVideo(selectedVideo.id)}
                disabled={deletingId === selectedVideo.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Project
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
