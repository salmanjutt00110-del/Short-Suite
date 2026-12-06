"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Loader2,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import type { MediaSearchResponse, StockMediaItem } from "@/lib/media/types";

interface StudioMediaBrowserModalProps {
  open: boolean;
  sceneNumber: number;
  initialQuery: string;
  preferredMediaType: "video" | "image";
  videoId: string;
  assignedKeysOtherScenes: ReadonlySet<string>;
  onClose: () => void;
  onSelected: (sceneNumber: number, asset: StockMediaItem, savedAssetId: string) => void;
}

type BrowserTab = "pixabay-video" | "unsplash-image" | "pixabay-image";

export function StudioMediaBrowserModal({
  open,
  sceneNumber,
  initialQuery,
  preferredMediaType,
  videoId,
  assignedKeysOtherScenes,
  onClose,
  onSelected,
}: StudioMediaBrowserModalProps) {
  const defaultTab: BrowserTab =
    preferredMediaType === "image" ? "unsplash-image" : "pixabay-video";

  const [tab, setTab] = useState<BrowserTab>(defaultTab);
  const [query, setQuery] = useState(initialQuery);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(() => Boolean(open && initialQuery.trim()));
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [results, setResults] = useState<MediaSearchResponse | null>(null);

  const buildSearchEndpoint = (
    targetTab: BrowserTab,
    targetQuery: string,
    targetPage: number
  ) =>
    targetTab === "unsplash-image"
      ? `/api/media/unsplash?q=${encodeURIComponent(targetQuery)}&page=${targetPage}&perPage=9&orientation=portrait`
      : targetTab === "pixabay-image"
        ? `/api/media/pixabay?type=image&q=${encodeURIComponent(targetQuery)}&page=${targetPage}&perPage=9`
        : `/api/media/pixabay?type=video&q=${encodeURIComponent(targetQuery)}&page=${targetPage}&perPage=9`;

  const runSearch = useCallback(
    async (targetTab: BrowserTab, targetQuery: string, targetPage: number) => {
      const q = targetQuery.trim();
      if (!q) {
        setErrorMsg("Enter one or more search keywords.");
        setResults(null);
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      try {
        const response = await fetch(buildSearchEndpoint(targetTab, q, targetPage));
        const data = (await response.json()) as MediaSearchResponse & { error?: string };
        if (!response.ok) {
          setErrorMsg(data.error ?? "Unable to search stock media provider.");
          setResults(null);
          return;
        }
        setResults(data);
      } catch {
        setErrorMsg("Network error while contacting stock media endpoint.");
        setResults(null);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!open || !initialQuery.trim()) return;
    let active = true;
    fetch(buildSearchEndpoint(defaultTab, initialQuery.trim(), 1))
      .then(async (response) => {
        const data = (await response.json()) as MediaSearchResponse & { error?: string };
        if (!active) return;
        if (!response.ok) {
          setErrorMsg(data.error ?? "Unable to search stock media provider.");
          setResults(null);
        } else {
          setResults(data);
        }
      })
      .catch(() => {
        if (!active) return;
        setErrorMsg("Network error while contacting stock media endpoint.");
        setResults(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, defaultTab, initialQuery]);

  const handleSelectItem = async (item: StockMediaItem) => {
    setErrorMsg(null);
    setSelectingId(`${item.provider}:${item.providerAssetId}`);
    try {
      const response = await fetch("/api/media/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId,
          sceneNumber,
          asset: {
            provider: item.provider,
            providerAssetId: item.providerAssetId,
            mediaType: item.mediaType,
            sourceUrl: item.sourceUrl,
            previewUrl: item.previewUrl,
            pageUrl: item.pageUrl,
            width: item.width,
            height: item.height,
            durationSeconds: item.durationSeconds,
            attributionText: item.attributionText,
            authorName: item.authorName,
            authorUrl: item.authorUrl,
            licenseSummary: item.licenseSummary,
            cropStrategy: item.cropStrategy,
            motionEffectSuggestion: item.motionEffectSuggestion,
          },
        }),
      });
      const json = (await response.json()) as {
        mediaAsset?: { id: string };
        error?: string;
      };
      if (!response.ok || !json.mediaAsset) {
        setErrorMsg(json.error ?? "Unable to save selected asset.");
        return;
      }
      onSelected(sceneNumber, item, json.mediaAsset.id);
      onClose();
    } catch {
      setErrorMsg("Network error while saving selection.");
    } finally {
      setSelectingId(null);
    }
  };

  if (!open) return null;

  return (
    <AnimatePresence>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="media-browser-title"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/55 p-3 sm:p-6 backdrop-blur-xs"
      >
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12 }}
          className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h3 id="media-browser-title" className="text-base font-bold text-[#111827] sm:text-lg">
                Select Stock Media — Scene #{sceneNumber}
              </h3>
              <p className="text-xs text-[#475569]">
                Live search across Pixabay videos, Unsplash photography, and Pixabay photography.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close stock media picker"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-[#F8FBFF] text-[#475569] hover:text-[#111827]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Search Bar & Provider Tabs */}
          <div className="border-b border-slate-200 bg-[#F8FBFF] px-5 py-3.5 space-y-3">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: "pixabay-video", label: "Pixabay Videos", icon: Film },
                  { id: "unsplash-image", label: "Unsplash Images", icon: ImageIcon },
                  { id: "pixabay-image", label: "Pixabay Images", icon: Sparkles },
                ] as const
              ).map((entry) => {
                const Icon = entry.icon;
                const active = tab === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => {
                      setTab(entry.id);
                      setPage(1);
                      runSearch(entry.id, query, 1);
                    }}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all ${
                      active
                        ? "bg-[#2563EB] text-white shadow-xs"
                        : "border border-slate-200 bg-white text-[#475569] hover:text-[#111827]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {entry.label}
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPage(1);
                runSearch(tab, query, 1);
              }}
              className="flex flex-col gap-2 sm:flex-row"
            >
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Enter scene keywords (e.g. black hole, luxury car night)..."
                  aria-label="Stock media keywords"
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm text-[#111827] focus:border-[#2563EB] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="ss-gradient-bg inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-65"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-4 w-4" aria-hidden="true" />
                )}
                Search
              </button>
            </form>
          </div>

          {/* Results Area */}
          <div className="flex-1 overflow-y-auto p-5">
            {errorMsg ? (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-[#DC2626]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p>{errorMsg}</p>
                  {tab === "unsplash-image" ? (
                    <button
                      type="button"
                      onClick={() => {
                        setTab("pixabay-image");
                        setPage(1);
                        runSearch("pixabay-image", query, 1);
                      }}
                      className="mt-2 font-bold underline"
                    >
                      Search Pixabay Images Instead →
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {loading ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div key={n} className="h-56 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
                ))}
              </div>
            ) : results && results.items.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-[#F8FBFF] p-8 text-center">
                <p className="text-sm font-bold text-[#111827]">No matching stock media found</p>
                <p className="mt-1 text-xs text-[#475569]">
                  Try broader 1–2 word English keywords or switch between Pixabay Videos,
                  Unsplash Images, and Pixabay Images.
                </p>
              </div>
            ) : results ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {results.items.map((item) => {
                  const key = `${item.provider}:${item.providerAssetId}`;
                  const usedElsewhere = assignedKeysOtherScenes.has(key);
                  const busy = selectingId === key;
                  return (
                    <article
                      key={key}
                      className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-[#F8FBFF]"
                    >
                      <div className="relative aspect-video w-full overflow-hidden bg-[#0F172A]">
                        {item.mediaType === "video" ? (
                          <video
                            src={item.sourceUrl}
                            controls
                            muted
                            playsInline
                            preload="metadata"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.previewUrl || item.sourceUrl}
                            alt={item.title}
                            className="h-full w-full object-cover"
                          />
                        )}
                        <div className="pointer-events-none absolute left-2 top-2 flex gap-1">
                          <span className="rounded-full bg-[#0F172A]/80 px-2 py-0.5 text-[10px] font-semibold uppercase text-white">
                            {item.provider}
                          </span>
                          <span className="rounded-full bg-[#2563EB]/90 px-2 py-0.5 text-[10px] font-semibold text-white">
                            {item.aspectRatio}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-1 flex-col justify-between p-3 space-y-2.5">
                        <div>
                          <p className="line-clamp-1 text-xs font-bold text-[#111827]">
                            {item.title}
                          </p>
                          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[#475569]">
                            <a
                              href={item.pageUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 truncate hover:text-[#2563EB] hover:underline"
                            >
                              {item.attributionText}
                              <ExternalLink className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            </a>
                            {item.durationSeconds ? (
                              <span className="shrink-0 font-mono">{item.durationSeconds}s</span>
                            ) : null}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={usedElsewhere || busy}
                          onClick={() => handleSelectItem(item)}
                          className={`inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-all ${
                            usedElsewhere
                              ? "cursor-not-allowed border border-slate-200 bg-slate-100 text-[#64748B]"
                              : "ss-gradient-bg text-white hover:opacity-95 disabled:opacity-65"
                          }`}
                        >
                          {busy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {usedElsewhere
                            ? "Already Used in Another Scene"
                            : busy
                              ? "Saving Selection..."
                              : `Select for Scene #${sceneNumber}`}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* Pagination Footer */}
          {results && results.items.length > 0 ? (
            <div className="flex items-center justify-between border-t border-slate-200 bg-[#F8FBFF] px-5 py-3 text-xs text-[#475569]">
              <span>
                Page {results.page} of {Math.max(1, results.totalPages)} ({results.totalResults}{" "}
                matches)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1 || loading}
                  onClick={() => {
                    const next = Math.max(1, page - 1);
                    setPage(next);
                    runSearch(tab, query, next);
                  }}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 font-semibold text-[#111827] disabled:opacity-50"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={page >= results.totalPages || loading}
                  onClick={() => {
                    const next = page + 1;
                    setPage(next);
                    runSearch(tab, query, next);
                  }}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 font-semibold text-[#111827] disabled:opacity-50"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
