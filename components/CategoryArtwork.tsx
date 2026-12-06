import { Flame, Lightbulb, Orbit, Gauge, Mic } from "lucide-react";

interface CategoryVisualProps {
  categoryId: string;
  compact?: boolean;
}

export function CategoryIcon({ categoryId, className = "h-4 w-4" }: { categoryId: string; className?: string }) {
  if (categoryId === "motivational-cinematic") return <Flame className={className} aria-hidden="true" />;
  if (categoryId === "mind-blowing-facts") return <Lightbulb className={className} aria-hidden="true" />;
  if (categoryId === "space-documentary") return <Orbit className={className} aria-hidden="true" />;
  if (categoryId === "luxury-cars") return <Gauge className={className} aria-hidden="true" />;
  return <Mic className={className} aria-hidden="true" />;
}

/**
 * Distinct lightweight visual preview banner for each of the 5 MVP categories.
 */
export function CategoryArtwork({ categoryId, compact = false }: CategoryVisualProps) {
  const heightClass = compact ? "h-12" : "h-24";

  if (categoryId === "motivational-cinematic") {
    return (
      <div
        className={`relative ${heightClass} w-full overflow-hidden rounded-xl bg-gradient-to-br from-[#0F172A] via-[#1E3A8A] to-[#4C1D95] p-3 text-white`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 240 96"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full opacity-75"
        >
          <path d="M0 96 L52 44 L96 72 L156 20 L240 82 L240 96 Z" fill="#1E293B" fillOpacity="0.65" />
          <circle cx="156" cy="22" r="24" fill="#38BDF8" fillOpacity="0.24" />
        </svg>
        <div className="relative z-10 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold text-white">
            <CategoryIcon categoryId={categoryId} className="h-3 w-3 text-[#38BDF8]" />
            Discipline &amp; Peak
          </span>
        </div>
      </div>
    );
  }

  if (categoryId === "mind-blowing-facts") {
    return (
      <div
        className={`relative ${heightClass} w-full overflow-hidden rounded-xl bg-gradient-to-br from-[#0C4A6E] via-[#0284C7] to-[#2563EB] p-3 text-white`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 240 96"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full opacity-55"
        >
          <circle cx="195" cy="24" r="32" fill="#FDE047" fillOpacity="0.26" />
          <polygon points="150,82 182,22 214,82" fill="none" stroke="#BAE6FD" strokeWidth="2" />
          <circle cx="72" cy="64" r="14" stroke="#E0F2FE" strokeWidth="1.5" fill="none" />
        </svg>
        <div className="relative z-10 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold text-white">
            <CategoryIcon categoryId={categoryId} className="h-3 w-3 text-[#FDE047]" />
            Rapid Discovery
          </span>
        </div>
      </div>
    );
  }

  if (categoryId === "space-documentary") {
    return (
      <div
        className={`relative ${heightClass} w-full overflow-hidden rounded-xl bg-gradient-to-br from-[#020617] via-[#0F172A] to-[#1E3A8A] p-3 text-white`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 240 96"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full opacity-85"
        >
          <circle cx="38" cy="22" r="1.5" fill="#F8FAFC" />
          <circle cx="96" cy="40" r="1.2" fill="#BAE6FD" />
          <circle cx="130" cy="18" r="1.8" fill="#F8FAFC" />
          <circle cx="215" cy="70" r="1.4" fill="#C4B5FD" />
          <circle cx="184" cy="48" r="22" fill="#3B82F6" fillOpacity="0.55" />
          <ellipse
            cx="184"
            cy="48"
            rx="38"
            ry="10"
            transform="rotate(-18 184 48)"
            fill="none"
            stroke="#93C5FD"
            strokeWidth="2"
          />
        </svg>
        <div className="relative z-10 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold text-white">
            <CategoryIcon categoryId={categoryId} className="h-3 w-3 text-[#93C5FD]" />
            Cosmic Scale
          </span>
        </div>
      </div>
    );
  }

  if (categoryId === "luxury-cars") {
    return (
      <div
        className={`relative ${heightClass} w-full overflow-hidden rounded-xl bg-gradient-to-br from-[#111827] via-[#1E1B4B] to-[#5B21B6] p-3 text-white`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 240 96"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full opacity-75"
        >
          <path d="M10 74 Q95 36 226 56" stroke="#38BDF8" strokeWidth="2.5" fill="none" />
          <path d="M36 82 Q125 52 232 68" stroke="#C4B5FD" strokeWidth="1.5" fill="none" />
          <circle cx="204" cy="56" r="16" fill="#8B5CF6" fillOpacity="0.3" />
        </svg>
        <div className="relative z-10 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold text-white">
            <CategoryIcon categoryId={categoryId} className="h-3 w-3 text-[#C4B5FD]" />
            Supercar Rolling 4K
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative ${heightClass} w-full overflow-hidden rounded-xl bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#2563EB] p-3 text-white`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 240 96"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full opacity-75"
      >
        <rect x="148" y="38" width="5" height="24" rx="2.5" fill="#38BDF8" />
        <rect x="158" y="26" width="5" height="46" rx="2.5" fill="#60A5FA" />
        <rect x="168" y="18" width="5" height="60" rx="2.5" fill="#FFFFFF" />
        <rect x="178" y="30" width="5" height="36" rx="2.5" fill="#93C5FD" />
        <rect x="188" y="22" width="5" height="52" rx="2.5" fill="#C4B5FD" />
        <rect x="198" y="34" width="5" height="28" rx="2.5" fill="#38BDF8" />
      </svg>
      <div className="relative z-10 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold text-white">
          <CategoryIcon categoryId={categoryId} className="h-3 w-3 text-[#38BDF8]" />
          Voice-First Insight
        </span>
      </div>
    </div>
  );
}
