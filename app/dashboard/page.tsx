import Link from "next/link";
import { PlusCircle, ShieldCheck, Gauge, Cpu, ArrowRight, Film, Sparkles, Clock } from "lucide-react";
import { createPageMetadata } from "@/lib/metadata";
import { fetchMyDailyQuotaSnapshot, isAdminUser } from "@/lib/auth/admin";
import { requireAuthenticatedPage } from "@/lib/auth/session";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { CategoryArtwork, CategoryIcon } from "@/components/CategoryArtwork";
import { BRAND } from "@/config/brand";
import { MVP_CATEGORIES } from "@/config/categories";

export const dynamic = "force-dynamic";

export const metadata = createPageMetadata(
  "Dashboard",
  "ShortSuite creator dashboard for Studio access, credits, subscription plan, and video projects.",
  "/dashboard"
);

export default async function DashboardPage() {
  const { user, supabase } = await requireAuthenticatedPage("/dashboard");

  const [profileRes, subRes, videosRes, activeJobsRes, quota, adminFlag] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("subscriptions")
      .select("plan, status, monthly_video_limit")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("videos")
      .select(
        "id, title, category, detected_category, status, duration, workflow_step, production_stage, estimated_completion_at, created_at"
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(6),
    supabase
      .from("generation_jobs")
      .select("id, video_id, status, progress, current_step, estimated_completion_at, error_message, created_at")
      .eq("user_id", user.id)
      .eq("job_type", "create_short_pipeline")
      .order("created_at", { ascending: false })
      .limit(6),
    fetchMyDailyQuotaSnapshot(supabase, user),
    isAdminUser(supabase, user),
  ]);

  const profile = profileRes.data;
  const subscription = subRes.data;
  const recentVideos = videosRes.data ?? [];
  const latestJobByVideo = new Map<
    string,
    NonNullable<typeof activeJobsRes.data>[number]
  >();
  for (const job of activeJobsRes.data ?? []) {
    if (job.video_id && !latestJobByVideo.has(job.video_id)) {
      latestJobByVideo.set(job.video_id, job);
    }
  }

  const displayName =
    profile?.full_name ||
    (user.user_metadata?.full_name as string | undefined) ||
    user.email ||
    "Creator";

  return (
    <WorkspaceShell
      badge="Creator Workspace"
      title={`Welcome, ${displayName}`}
      subtitle="Create automated 9:16 Shorts in seconds, inspect your daily quota and plan, or launch Studio."
      sessionEmail={user.email ?? profile?.email ?? null}
      isAdmin={adminFlag}
      dailyQuota={quota}
      actions={
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/create"
            className="ss-gradient-bg ss-pill-glow inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold text-white transition-all hover:opacity-95 active:scale-[0.98]"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Create Short Free
          </Link>
          <Link
            href="/studio"
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 text-sm font-semibold text-[#0F172A] transition hover:border-[#2563EB]"
          >
            <PlusCircle className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
            Advanced Studio
          </Link>
          {adminFlag ? (
            <Link
              href="/admin"
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full border border-[#2563EB]/30 bg-[#DCEEFF]/70 px-5 text-sm font-semibold text-[#1D4ED8] transition hover:bg-[#DCEEFF]"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Admin Quotas
            </Link>
          ) : null}
        </div>
      }
    >
      {/* Status Grid (Real Supabase Records) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <article className="ss-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
            <span>Account Session</span>
            <ShieldCheck className="h-4 w-4 text-[#059669]" aria-hidden="true" />
          </div>
          <div className="mt-3 text-lg font-bold text-[#111827] truncate">
            {user.email ?? profile?.email ?? "Authenticated"}
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-[#475569]">
            Verified via Supabase cookie SSR authentication and PostgreSQL Row-Level Security.
          </p>
          <Link
            href="/settings"
            className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
          >
            Profile &amp; BYOK Settings
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </article>

        <article className="ss-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
            <span>Daily Free Pilot Quota</span>
            <Gauge className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
          </div>
          <div className="mt-3 text-lg font-bold text-[#111827]">
            {quota.remainingToday} of {quota.dailyLimit} Remaining Today
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-[#475569]">
            Plan:{" "}
            <strong className="capitalize text-[#111827]">
              Free Pilot ({subscription?.plan ?? "free"})
            </strong>{" "}
            &bull; Used Today: {quota.dailyUsed}/{quota.dailyLimit} &bull; Resets daily 00:00 UTC
          </p>
        </article>

        <article className="ss-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
            <span>Generation Pipeline</span>
            <Cpu className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
          </div>
          <div className="mt-3 text-lg font-bold text-[#111827]">Guided Short Creator</div>
          <p className="mt-1.5 text-xs leading-relaxed text-[#475569]">
            Topic + duration + animated captions automatically drive AI script, footage,
            voiceover, audio mix, and FFmpeg MP4 rendering.
          </p>
        </article>
      </div>

      {/* Recent Videos (Real Database Records or Honest Empty State) */}
      <section className="ss-card mt-6 rounded-2xl p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-4">
          <h2 className="text-base font-bold text-[#111827] sm:text-lg">Recent Projects</h2>
          <Link href="/my-videos" className="text-xs font-semibold text-[#2563EB] hover:underline">
            Open My Videos Library
          </Link>
        </div>

        {recentVideos.length === 0 ? (
          <div className="py-9 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#DCEEFF] text-[#2563EB]">
              <Film className="h-6 w-6" aria-hidden="true" />
            </div>
            <h3 className="mt-4 text-base font-bold text-[#111827]">No Projects Saved Yet</h3>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-[#475569]">
              Your saved 9:16 drafts, generation statuses, and{" "}
              {BRAND.videoSpec.exportRetentionDays}-day Cloudflare R2 export links (once media
              rendering is added) appear here.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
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
                Open Studio Workspace
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {recentVideos.map((video) => {
              const job = latestJobByVideo.get(video.id);
              const isJobActive =
                job && !["completed", "failed", "cancelled"].includes(job.status);

              return (
                <article
                  key={video.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-[#F8FBFF] p-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full border border-[#2563EB]/25 bg-white px-2.5 py-0.5 text-[11px] font-semibold capitalize text-[#2563EB]">
                        {job ? `${job.status} (${job.progress}%)` : video.status}
                      </span>
                      <span className="font-mono text-[11px] text-[#64748B]">
                        {new Date(video.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <h3 className="mt-3 line-clamp-2 text-sm font-bold text-[#111827]">
                      {video.title}
                    </h3>
                    <p className="mt-1 text-xs text-[#475569]">
                      {video.detected_category || video.category} &bull; {video.duration}s
                    </p>
                    {isJobActive && job.current_step ? (
                      <p className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-[#2563EB]">
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{job.current_step}</span>
                      </p>
                    ) : null}
                  </div>
                  <div className="mt-3 flex items-center gap-2 pt-2">
                    <Link
                      href={`/create?videoId=${encodeURIComponent(video.id)}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
                    >
                      {isJobActive ? "Track Progress" : "Resume Wizard"}
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </Link>
                    <span className="text-slate-300">&bull;</span>
                    <Link
                      href={`/studio?videoId=${encodeURIComponent(video.id)}`}
                      className="text-xs font-medium text-[#475569] hover:text-[#0F172A]"
                    >
                      Studio
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Quick Studio Presets */}
      <section className="mt-6">
        <h2 className="text-base font-bold text-[#111827] sm:text-lg">
          Quick Launch by MVP Category
        </h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {MVP_CATEGORIES.map((category) => (
            <Link
              key={category.id}
              href={`/studio?category=${category.id}`}
              className="group ss-card flex flex-col justify-between rounded-2xl p-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB]/45 hover:shadow-md"
            >
              <div>
                <CategoryArtwork categoryId={category.id} compact />
                <div className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-[#111827]">
                  <CategoryIcon categoryId={category.id} className="h-4 w-4 text-[#2563EB]" />
                  {category.name}
                </div>
                <div className="mt-1 text-xs text-[#475569]">{category.defaultVoiceLabel}</div>
              </div>
              <div className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB]">
                Open Preset
                <ArrowRight
                  className="h-3 w-3 transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </div>
            </Link>
          ))}
        </div>
      </section>
    </WorkspaceShell>
  );
}
