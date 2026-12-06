-- ============================================================================
-- ShortSuite Phase 04 — AI Script Generation & Stock Media Persistence
-- ============================================================================
-- Reversible additive migration preserving all existing tables, triggers,
-- FORCE ROW LEVEL SECURITY, and cross-user isolation policies.
-- Replaces legacy 'pexels' media source allowance with 'unsplash' + 'pixabay'.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extend public.videos for script drafts & creative preferences
-- ----------------------------------------------------------------------------
alter table public.videos
  add column if not exists language text not null default 'English',
  add column if not exists voice_preference text not null default 'am_michael',
  add column if not exists caption_preference text not null default 'shani-red-glow',
  add column if not exists music_mood text not null default 'Epic',
  add column if not exists hook text,
  add column if not exists complete_script text,
  add column if not exists estimated_word_count integer,
  add column if not exists ending_cta text,
  add column if not exists suggested_titles text[] not null default '{}',
  add column if not exists suggested_description text,
  add column if not exists suggested_hashtags text[] not null default '{}',
  add column if not exists approved_at timestamptz;

alter table public.videos drop constraint if exists videos_status_check;
alter table public.videos
  add constraint videos_status_check check (
    status in ('draft', 'pending', 'queued', 'processing', 'completed', 'failed')
  );

alter table public.videos drop constraint if exists videos_language_check;
alter table public.videos
  add constraint videos_language_check check (
    language in ('English', 'Spanish', 'Arabic', 'French', 'German', 'Hindi', 'Urdu')
  );

alter table public.videos drop constraint if exists videos_word_count_check;
alter table public.videos
  add constraint videos_word_count_check check (
    estimated_word_count is null or estimated_word_count >= 0
  );

-- Update client invariants so authenticated users can edit script fields/drafts
-- while remaining blocked from forging 'completed' exports or modifying user_id.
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
    if new.status not in ('draft', 'pending') or new.output_url is not null or new.thumbnail_url is not null then
      raise exception 'Client inserts on public.videos are restricted to draft or pending rows without output URLs.'
        using errcode = '42501';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.user_id <> old.user_id
       or (new.status is distinct from old.status and new.status not in ('draft', 'pending', 'processing', 'failed'))
       or new.output_url is distinct from old.output_url
       or new.thumbnail_url is distinct from old.thumbnail_url then
      raise exception 'System-managed video fields cannot be modified directly by client sessions.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

grant update (
  title,
  topic,
  category,
  language,
  voice_preference,
  caption_preference,
  music_mood,
  duration,
  hook,
  complete_script,
  estimated_word_count,
  ending_cta,
  suggested_titles,
  suggested_description,
  suggested_hashtags,
  approved_at,
  status
) on table public.videos to authenticated;

drop policy if exists "videos_insert_own" on public.videos;
create policy "videos_insert_own"
  on public.videos
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id and status in ('draft', 'pending'));

-- ----------------------------------------------------------------------------
-- 2. Extend public.generation_jobs for provider/model metadata & Phase 04 states
-- ----------------------------------------------------------------------------
alter table public.generation_jobs
  add column if not exists provider text,
  add column if not exists model text,
  add column if not exists job_type text not null default 'script_generation';

alter table public.generation_jobs drop constraint if exists generation_jobs_status_check;
alter table public.generation_jobs
  add constraint generation_jobs_status_check check (
    status in ('pending', 'queued', 'processing', 'completed', 'failed', 'cancelled')
  );

alter table public.generation_jobs drop constraint if exists generation_jobs_provider_check;
alter table public.generation_jobs
  add constraint generation_jobs_provider_check check (
    provider is null or provider in ('gemini', 'groq')
  );

alter table public.generation_jobs drop constraint if exists generation_jobs_job_type_check;
alter table public.generation_jobs
  add constraint generation_jobs_job_type_check check (
    job_type in ('script_generation', 'scene_breakdown', 'media_matching')
  );

grant insert, update on table public.generation_jobs to authenticated;

drop policy if exists "generation_jobs_insert_own" on public.generation_jobs;
create policy "generation_jobs_insert_own"
  on public.generation_jobs
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "generation_jobs_update_own" on public.generation_jobs;
create policy "generation_jobs_update_own"
  on public.generation_jobs
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- 3. Extend public.media_assets for Unsplash + Pixabay stock metadata (remove Pexels)
-- ----------------------------------------------------------------------------
alter table public.media_assets
  add column if not exists provider_asset_id text,
  add column if not exists preview_url text,
  add column if not exists page_url text,
  add column if not exists scene_number integer,
  add column if not exists width integer,
  add column if not exists height integer,
  add column if not exists duration_seconds numeric(6, 2),
  add column if not exists attribution_text text,
  add column if not exists motion_effect text;

alter table public.media_assets drop constraint if exists media_assets_asset_type_check;
alter table public.media_assets
  add constraint media_assets_asset_type_check check (
    asset_type in ('image', 'video_clip', 'audio_voiceover', 'music_track', 'sfx', 'thumbnail', 'final_export')
  );

alter table public.media_assets drop constraint if exists media_assets_source_check;
alter table public.media_assets
  add constraint media_assets_source_check check (
    source in ('unsplash', 'pixabay', 'kokoro', 'edge_tts', 'google_tts', 'ffmpeg_render', 'r2_storage')
  );

create index if not exists idx_media_assets_video_scene
  on public.media_assets (video_id, scene_number);

grant insert, update, delete on table public.media_assets to authenticated;

drop policy if exists "media_assets_insert_own" on public.media_assets;
create policy "media_assets_insert_own"
  on public.media_assets
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "media_assets_update_own" on public.media_assets;
create policy "media_assets_update_own"
  on public.media_assets
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "media_assets_delete_own" on public.media_assets;
create policy "media_assets_delete_own"
  on public.media_assets
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- 4. Extend public.video_scenes for visual plans, highlights & selected media FK
-- ----------------------------------------------------------------------------
alter table public.video_scenes
  add column if not exists visual_description text not null default '',
  add column if not exists alternative_search_terms text[] not null default '{}',
  add column if not exists preferred_media_type text not null default 'video',
  add column if not exists caption_highlight_words text[] not null default '{}',
  add column if not exists transition_suggestion text,
  add column if not exists selected_media_asset_id uuid references public.media_assets(id) on delete set null;

alter table public.video_scenes drop constraint if exists video_scenes_preferred_media_type_check;
alter table public.video_scenes
  add constraint video_scenes_preferred_media_type_check check (
    preferred_media_type in ('video', 'image')
  );

create index if not exists idx_video_scenes_selected_media_asset_id
  on public.video_scenes (selected_media_asset_id);

grant insert, update, delete on table public.video_scenes to authenticated;

drop policy if exists "video_scenes_insert_own" on public.video_scenes;
create policy "video_scenes_insert_own"
  on public.video_scenes
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.videos v
      where v.id = video_scenes.video_id
        and v.user_id = (select auth.uid())
    )
  );

drop policy if exists "video_scenes_update_own" on public.video_scenes;
create policy "video_scenes_update_own"
  on public.video_scenes
  for update
  to authenticated
  using (
    exists (
      select 1 from public.videos v
      where v.id = video_scenes.video_id
        and v.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.videos v
      where v.id = video_scenes.video_id
        and v.user_id = (select auth.uid())
    )
  );

drop policy if exists "video_scenes_delete_own" on public.video_scenes;
create policy "video_scenes_delete_own"
  on public.video_scenes
  for delete
  to authenticated
  using (
    exists (
      select 1 from public.videos v
      where v.id = video_scenes.video_id
        and v.user_id = (select auth.uid())
    )
  );

-- ----------------------------------------------------------------------------
-- 5. Allow owner inserts on generation_logs for sanitized API execution traces
-- ----------------------------------------------------------------------------
grant insert on table public.generation_logs to authenticated;

drop policy if exists "generation_logs_insert_own" on public.generation_logs;
create policy "generation_logs_insert_own"
  on public.generation_logs
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);
