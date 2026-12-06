-- ============================================================================
-- ShortSuite Phase 07.1 — Guided Create Your First Short Workflow & Persistent ETA
-- ============================================================================
-- Additive, RLS-safe migration preserving all Phase 01–07 tables and triggers.
-- ============================================================================

alter table public.videos
  add column if not exists workflow_step integer not null default 1 check (workflow_step between 1 and 7),
  add column if not exists highlight_color text check (highlight_color is null or highlight_color ~ '^#[0-9A-Fa-f]{6}$'),
  add column if not exists wizard_options jsonb not null default '{}'::jsonb,
  add column if not exists hook_validation jsonb,
  add column if not exists script_validation jsonb,
  add column if not exists production_stage text,
  add column if not exists production_started_at timestamptz,
  add column if not exists estimated_completion_at timestamptz;

grant update (
  workflow_step,
  highlight_color,
  wizard_options,
  hook_validation,
  script_validation,
  production_stage,
  production_started_at,
  estimated_completion_at
) on table public.videos to authenticated;

alter table public.generation_jobs drop constraint if exists generation_jobs_job_type_check;
alter table public.generation_jobs
  add constraint generation_jobs_job_type_check check (
    job_type in (
      'script_generation',
      'scene_breakdown',
      'media_matching',
      'voice_generation',
      'voice_preview',
      'audio_mix',
      'caption_generation',
      'phase06_package',
      'video_render',
      'create_short_pipeline'
    )
  );

alter table public.generation_jobs
  add column if not exists estimated_completion_at timestamptz,
  add column if not exists stage_telemetry jsonb not null default '{}'::jsonb;

create index if not exists idx_videos_user_workflow_step
  on public.videos (user_id, workflow_step, updated_at desc);
