-- ============================================================================
-- ShortSuite Phase 05 — AI Voice Generation, Storage & Word-Level Alignment
-- ============================================================================
-- Reversible additive migration preserving all existing tables, triggers,
-- FORCE ROW LEVEL SECURITY, and cross-user isolation policies.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Private Storage Bucket & Owner-Only RLS for Voice Audio + Timing Artifacts
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'voice-assets',
  'voice-assets',
  false,
  26214400,
  array['audio/wav', 'audio/mpeg', 'audio/mp3', 'application/json']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "storage_voice_assets_select_own" on storage.objects;
create policy "storage_voice_assets_select_own"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'voice-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "storage_voice_assets_insert_own" on storage.objects;
create policy "storage_voice_assets_insert_own"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'voice-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "storage_voice_assets_update_own" on storage.objects;
create policy "storage_voice_assets_update_own"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'voice-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'voice-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "storage_voice_assets_delete_own" on storage.objects;
create policy "storage_voice_assets_delete_own"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'voice-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ----------------------------------------------------------------------------
-- 2. Extend public.generation_jobs constraints for voice & alignment states
-- ----------------------------------------------------------------------------
alter table public.generation_jobs drop constraint if exists generation_jobs_status_check;
alter table public.generation_jobs
  add constraint generation_jobs_status_check check (
    status in ('pending', 'queued', 'processing', 'aligning', 'completed', 'failed', 'cancelled')
  );

alter table public.generation_jobs drop constraint if exists generation_jobs_provider_check;
alter table public.generation_jobs
  add constraint generation_jobs_provider_check check (
    provider is null or provider in ('gemini', 'groq', 'kokoro', 'edge_tts', 'google_tts')
  );

alter table public.generation_jobs drop constraint if exists generation_jobs_job_type_check;
alter table public.generation_jobs
  add constraint generation_jobs_job_type_check check (
    job_type in ('script_generation', 'scene_breakdown', 'media_matching', 'voice_generation', 'voice_preview')
  );

-- ----------------------------------------------------------------------------
-- 3. Create public.voice_generations table (private audio metadata + timing)
-- ----------------------------------------------------------------------------
create table if not exists public.voice_generations (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  job_id uuid references public.generation_jobs(id) on delete set null,
  provider text not null check (provider in ('kokoro', 'edge_tts', 'google_tts')),
  voice_id text not null check (char_length(trim(voice_id)) between 1 and 100),
  voice_name text not null check (char_length(trim(voice_name)) between 1 and 120),
  language text not null check (char_length(trim(language)) between 1 and 60),
  locale text not null check (char_length(trim(locale)) between 2 and 24),
  speech_rate numeric(4, 2) not null default 1.00 check (speech_rate >= 0.50 and speech_rate <= 2.00),
  original_script text not null,
  normalized_script text not null,
  chunk_count integer not null default 1 check (chunk_count >= 1 and chunk_count <= 50),
  storage_bucket text not null default 'voice-assets',
  audio_storage_path text,
  alignment_storage_path text,
  audio_format text not null check (audio_format in ('wav', 'mp3')),
  mime_type text not null,
  duration_seconds numeric(8, 3) check (duration_seconds is null or duration_seconds > 0),
  sample_rate integer check (sample_rate is null or sample_rate > 0),
  file_size_bytes bigint check (file_size_bytes is null or file_size_bytes >= 0),
  alignment_status text not null default 'pending' check (
    alignment_status in ('pending', 'aligning', 'completed', 'failed', 'review_required')
  ),
  alignment_provider text,
  word_count integer not null default 0 check (word_count >= 0),
  word_timings jsonb,
  validation_warnings text[] not null default '{}',
  error_message text,
  is_approved boolean not null default false,
  approved_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_voice_generations_user_id on public.voice_generations (user_id);
create index if not exists idx_voice_generations_video_id on public.voice_generations (video_id, created_at desc);
create index if not exists idx_voice_generations_job_id on public.voice_generations (job_id);

drop trigger if exists trg_voice_generations_updated_at on public.voice_generations;
create trigger trg_voice_generations_updated_at
before update on public.voice_generations
for each row execute function private.set_updated_at();

alter table public.voice_generations enable row level security;
alter table public.voice_generations force row level security;

revoke all on table public.voice_generations from anon, public;
grant select, insert, update, delete on table public.voice_generations to authenticated;

drop policy if exists "voice_generations_select_own" on public.voice_generations;
create policy "voice_generations_select_own"
  on public.voice_generations
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "voice_generations_insert_own" on public.voice_generations;
create policy "voice_generations_insert_own"
  on public.voice_generations
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.videos v
      where v.id = voice_generations.video_id
        and v.user_id = (select auth.uid())
    )
  );

drop policy if exists "voice_generations_update_own" on public.voice_generations;
create policy "voice_generations_update_own"
  on public.voice_generations
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.videos v
      where v.id = voice_generations.video_id
        and v.user_id = (select auth.uid())
    )
  );

drop policy if exists "voice_generations_delete_own" on public.voice_generations;
create policy "voice_generations_delete_own"
  on public.voice_generations
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- 4. Link public.videos to approved voice_generation & extend media_assets
-- ----------------------------------------------------------------------------
alter table public.videos
  add column if not exists selected_voice_generation_id uuid references public.voice_generations(id) on delete set null,
  add column if not exists voice_approved_at timestamptz;

create index if not exists idx_videos_selected_voice_generation_id
  on public.videos (selected_voice_generation_id);

grant update (
  selected_voice_generation_id,
  voice_approved_at
) on table public.videos to authenticated;

alter table public.media_assets
  add column if not exists storage_bucket text,
  add column if not exists file_size_bytes bigint,
  add column if not exists sample_rate integer;

create index if not exists idx_media_assets_video_asset_type
  on public.media_assets (video_id, asset_type);
