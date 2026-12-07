import { CreateShortWizard, type InitialWizardHydration } from "@/components/CreateShortWizard";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { fetchMyDailyQuotaSnapshot, isAdminUser } from "@/lib/auth/admin";
import { isValidUuid } from "@/lib/auth/validation";
import { requireAuthenticatedPage } from "@/lib/auth/session";
import { buildCreateShortStatusPayload } from "@/lib/create-short/dispatch";
import { createPageMetadata } from "@/lib/metadata";
import type { VideoSceneRow } from "@/types/database";

export const dynamic = "force-dynamic";

export const metadata = createPageMetadata(
  "Create Your Short",
  "Guided 9:16 AI Short creation workflow: enter a topic, pick duration, preview animated captions, and let ShortSuite automate script, footage, voiceover, audio mix, and MP4 export.",
  "/create"
);

export default async function CreateShortPage(props: {
  searchParams: Promise<{ videoId?: string }>;
}) {
  const { user, supabase } = await requireAuthenticatedPage("/create");
  const [params, quota, adminFlag] = await Promise.all([
    props.searchParams,
    fetchMyDailyQuotaSnapshot(supabase, user),
    isAdminUser(supabase, user),
  ]);
  const requestedId =
    params.videoId && isValidUuid(params.videoId) ? params.videoId : null;

  let initial: InitialWizardHydration = {
    video: null,
    scenes: [],
    pipelineJob: null,
    renderJob: null,
    eta: null,
    overallStage: "draft",
    overallProgress: 0,
    blockers: {
      missingServiceRoleKey: false,
      missingR2OrStaging: false,
      missingR2Variables: [],
      missingCloudRunWorker: false,
    },
    audioMixDetails: null,
    result: null,
    recentDrafts: [],
  };

  if (requestedId) {
    const [statusPayload, scenesRes] = await Promise.all([
      buildCreateShortStatusPayload({
        supabase,
        userId: user.id,
        videoId: requestedId,
      }),
      supabase
        .from("video_scenes")
        .select("*")
        .eq("video_id", requestedId)
        .order("scene_number", { ascending: true }),
    ]);

    if (statusPayload) {
      initial = {
        video: statusPayload.video,
        scenes: (scenesRes.data ?? []) as VideoSceneRow[],
        pipelineJob: statusPayload.pipelineJob,
        renderJob: statusPayload.renderJob,
        eta: statusPayload.eta,
        overallStage: statusPayload.overallStage,
        overallProgress: statusPayload.overallProgress,
        blockers: statusPayload.blockers,
        audioMixDetails: statusPayload.audioMixDetails,
        result: statusPayload.result,
        recentDrafts: [],
      };
    }
  } else {
    const { data: drafts } = await supabase
      .from("videos")
      .select("id, title, workflow_step, production_stage, updated_at")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(5);

    initial.recentDrafts = (drafts ?? []).map((d) => ({
      id: d.id,
      title: d.title,
      workflow_step: d.workflow_step,
      production_stage: d.production_stage ?? "draft",
      updated_at: d.updated_at,
    }));
  }

  return (
    <WorkspaceShell
      badge="Guided AI Short Creator"
      title="Create Your Short"
      subtitle="Type a topic, choose duration, pick your favorite animated caption style — ShortSuite automatically handles category detection, hook optimization, stock visuals, voiceover, music, SFX, and MP4 export."
      sessionEmail={user.email ?? null}
      isAdmin={adminFlag}
      dailyQuota={quota}
    >
      <CreateShortWizard initial={initial} initialQuota={quota} isAdmin={adminFlag} />
    </WorkspaceShell>
  );
}
