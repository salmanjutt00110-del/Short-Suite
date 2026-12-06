-- ============================================================================
-- ShortSuite Phase 07 — Final Video Rendering, Cloud Run Worker & 7-Day R2 Exports
-- ============================================================================
-- Reversible additive migration preserving all Phase 01–06.1 tables, RLS,
-- FORCE ROW LEVEL SECURITY, triggers, and existing user data.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extend public.generation_jobs constraints for Phase 07 lifecycle states
-- ----------------------------------------------------------------------------
alter table public.generation_jobs drop constraint if exists generation_jobs_status_check;
alter table public.generation_jobs
  add constraint generation_jobs_status_check check (
    status in (
      'pending',
      'queued',
      'preparing',
      'downloading_assets',
      'validating_manifest',
      'composing_video',
      'rendering_audio',
      'encoding',
      'verifying',
      'uploading',
      'processing',
      'aligning',
      'analyzing',
      'selecting_music',
      'preparing_sfx',
      'mixing_audio',
      'generating_captions',
      'validating',
      'completed',
      'failed',
      'cancelled',
      'expired'
    )
  );

alter table public.generation_jobs drop constraint if exists generation_jobs_provider_check;
alter table public.generation_jobs
  add constraint generation_jobs_provider_check check (
    provider is null or provider in (
      'gemini',
      'groq',
      'kokoro',
      'edge_tts',
      'google_tts',
      'ffmpeg_audio',
      'ffmpeg_render',
      'cloud_run'
    )
  );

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
      'video_render'
    )
  );

-- ----------------------------------------------------------------------------
-- 2. Add integrity checksum column onto public.phase06_render_packages
-- ----------------------------------------------------------------------------
alter table public.phase06_render_packages
  add column if not exists manifest_checksum text;

-- ----------------------------------------------------------------------------
-- 3. public.video_renders (Durable Phase 07 Render Jobs & R2 Export Metadata)
-- ----------------------------------------------------------------------------
create table if not exists public.video_renders (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  package_id uuid not null references public.phase06_render_packages(id) on delete restrict,
  render_job_id uuid not null unique references public.generation_jobs(id) on delete cascade,
  manifest_version integer not null check (manifest_version >= 1),
  manifest_checksum text not null check (char_length(manifest_checksum) >= 16),
  idempotency_key text not null check (char_length(trim(idempotency_key)) between 4 and 160),
  status text not null default 'queued' check (
    status in (
      'pending',
      'queued',
      'preparing',
      'downloading_assets',
      'validating_manifest',
      'composing_video',
      'rendering_audio',
      'encoding',
      'verifying',
      'uploading',
      'completed',
      'failed',
      'cancelled',
      'expired'
    )
  ),
  stage_step integer not null default 1 check (stage_step between 1 and 9),
  progress integer not null default 0 check (progress between 0 and 100),
  render_profile text not null default 'vertical-1080p-30fps',
  encoder_used text,
  hardware_accelerated boolean not null default false,
  output_width integer not null default 1080 check (output_width = 1080),
  output_height integer not null default 1920 check (output_height = 1920),
  fps numeric(6, 2) not null default 30 check (fps >= 24 and fps <= 60),
  video_codec text not null default 'h264',
  audio_codec text not null default 'aac',
  duration_seconds numeric(8, 3) check (duration_seconds is null or duration_seconds > 0),
  file_size_bytes bigint check (file_size_bytes is null or file_size_bytes >= 0),
  storage_backend text not null default 'r2' check (storage_backend in ('r2', 'local_qa_staging')),
  r2_bucket text,
  r2_object_key text,
  checksum text,
  thumbnail_object_key text,
  ffprobe_report jsonb not null default '{}'::jsonb,
  telemetry jsonb not null default '{}'::jsonb,
  quota_reserved boolean not null default false,
  quota_refunded boolean not null default false,
  verification_status text not null default 'pending' check (
    verification_status in ('pending', 'passed', 'failed')
  ),
  error_code text,
  safe_error_message text,
  retry_count integer not null default 0 check (retry_count >= 0),
  max_retries integer not null default 2 check (max_retries >= 0),
  locked_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz,
  expired_cleaned_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_video_renders_idempotency unique (user_id, video_id, idempotency_key)
);

-- Prevent simultaneous active duplicate render jobs for the exact same package version
create unique index if not exists uq_video_renders_active_package
  on public.video_renders (video_id, package_id)
  where status in (
    'pending',
    'queued',
    'preparing',
    'downloading_assets',
    'validating_manifest',
    'composing_video',
    'rendering_audio',
    'encoding',
    'verifying',
    'uploading'
  );

create index if not exists idx_video_renders_user_created_at
  on public.video_renders (user_id, created_at desc);

create index if not exists idx_video_renders_video_id
  on public.video_renders (video_id, created_at desc);

create index if not exists idx_video_renders_expiry
  on public.video_renders (status, expires_at)
  where status = 'completed' and expired_cleaned_at is null;

drop trigger if exists trg_video_renders_updated_at on public.video_renders;
create trigger trg_video_renders_updated_at
before update on public.video_renders
for each row execute function private.set_updated_at();

alter table public.video_renders enable row level security;
alter table public.video_renders force row level security;

-- Authenticated owners can read their own render history; only service_role mutates render rows
revoke all on table public.video_renders from anon, public, authenticated;
grant select on table public.video_renders to authenticated;
grant all on table public.video_renders to service_role;

drop policy if exists "video_renders_select_own" on public.video_renders;
create policy "video_renders_select_own"
  on public.video_renders
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- 4. Link final verified exports safely onto public.videos
-- ----------------------------------------------------------------------------
alter table public.videos
  add column if not exists latest_render_id uuid references public.video_renders(id) on delete set null,
  add column if not exists export_expires_at timestamptz,
  add column if not exists r2_object_key text,
  add column if not exists r2_thumbnail_key text;

create or replace function private.enforce_video_client_invariants()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('role', true) = 'service_role' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'pending')
       or new.output_url is not null
       or new.thumbnail_url is not null
       or new.latest_render_id is not null
       or new.r2_object_key is not null then
      raise exception 'Client inserts on public.videos are restricted to draft or pending rows without export pointers.'
        using errcode = '42501';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.user_id <> old.user_id
       or (new.status is distinct from old.status and new.status not in ('draft', 'pending', 'processing', 'failed'))
       or new.output_url is distinct from old.output_url
       or new.thumbnail_url is distinct from old.thumbnail_url
       or new.latest_render_id is distinct from old.latest_render_id
       or new.export_expires_at is distinct from old.export_expires_at
       or new.r2_object_key is distinct from old.r2_object_key
       or new.r2_thumbnail_key is distinct from old.r2_thumbnail_key then
      raise exception 'System-managed video and export fields cannot be modified directly by client sessions.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function private.enforce_video_client_invariants() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Atomic Quota Reservation & Refund Helpers (service_role only)
-- ----------------------------------------------------------------------------
create or replace function public.reserve_render_credit(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_id uuid;
begin
  if current_setting('role', true) <> 'service_role' then
    raise exception 'Only service_role may reserve render credits.' using errcode = '42501';
  end if;

  update public.usage_credits
  set available_credits = available_credits - 1,
      used_credits = used_credits + 1
  where user_id = p_user_id
    and available_credits >= 1
  returning id into updated_id;

  return updated_id is not null;
end;
$$;

create or replace function public.refund_render_credit(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_id uuid;
begin
  if current_setting('role', true) <> 'service_role' then
    raise exception 'Only service_role may refund render credits.' using errcode = '42501';
  end if;

  update public.usage_credits
  set available_credits = available_credits + 1,
      used_credits = greatest(0, used_credits - 1)
  where user_id = p_user_id
  returning id into updated_id;

  return updated_id is not null;
end;
$$;

revoke all on function public.reserve_render_credit(uuid) from public, anon, authenticated;
revoke all on function public.refund_render_credit(uuid) from public, anon, authenticated;
grant execute on function public.reserve_render_credit(uuid) to service_role;
grant execute on function public.refund_render_credit(uuid) to service_role;
