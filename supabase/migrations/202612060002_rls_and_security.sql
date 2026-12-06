-- ============================================================================
-- ShortSuite Phase 03 — Row-Level Security & Least-Privilege Access Controls
-- ============================================================================
-- Security guarantees:
-- 1. RLS enabled and forced on all user-owned and internal tables.
-- 2. Every policy targets TO authenticated and caches (select auth.uid()).
-- 3. Every UPDATE policy specifies both USING and WITH CHECK.
-- 4. Users cannot read or mutate another user's rows.
-- 5. Users cannot increase their own usage_credits or upgrade subscriptions.
-- 6. Users cannot forge video completion status/output_url from REST calls.
-- 7. public.user_api_keys has ZERO grants/policies for anon or authenticated.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Schema & Table Privilege Hardening
-- ----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;

revoke all on all tables in schema public from public, anon, authenticated;

-- profiles: authenticated users can read & update ONLY safe profile columns
grant select on table public.profiles to authenticated;
grant update (full_name, avatar_url) on table public.profiles to authenticated;

-- user_settings: full self-management for authenticated users
grant select, insert, update, delete on table public.user_settings to authenticated;

-- videos: users can list, draft, rename, and delete their own projects;
-- protected status/output columns remain guarded by trigger below
grant select, insert, delete on table public.videos to authenticated;
grant update (title, topic, category) on table public.videos to authenticated;

-- generation_jobs & generation_logs: strictly read-only for owner; service_role mutates
grant select on table public.generation_jobs to authenticated;
grant select on table public.generation_logs to authenticated;

-- video_scenes & media_assets: read-only for owner (pipeline workers write via service_role)
grant select on table public.video_scenes to authenticated;
grant select on table public.media_assets to authenticated;

-- usage_credits & subscriptions: strictly read-only for owner (prevent privilege escalation)
grant select on table public.usage_credits to authenticated;
grant select on table public.subscriptions to authenticated;

-- user_api_keys: ZERO privileges for anon or authenticated (service_role only)
revoke all on table public.user_api_keys from public, anon, authenticated;

-- service_role retains full access for server routes & background pipeline workers
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- ----------------------------------------------------------------------------
-- Guard against non-service-role clients setting fake completed videos
-- ----------------------------------------------------------------------------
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
    if new.status <> 'draft' or new.output_url is not null or new.thumbnail_url is not null then
      raise exception 'Client inserts on public.videos are restricted to draft rows without output URLs.'
        using errcode = '42501';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.user_id <> old.user_id
       or new.status is distinct from old.status
       or new.duration is distinct from old.duration
       or new.output_url is distinct from old.output_url
       or new.thumbnail_url is distinct from old.thumbnail_url then
      raise exception 'System-managed video fields cannot be modified directly by client sessions.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function private.enforce_video_client_invariants() from public, anon, authenticated;

drop trigger if exists trg_videos_client_invariants on public.videos;
create trigger trg_videos_client_invariants
before insert or update on public.videos
for each row execute function private.enforce_video_client_invariants();

-- ----------------------------------------------------------------------------
-- Enable & Force RLS on All 10 Tables
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.profiles force row level security;

alter table public.user_settings enable row level security;
alter table public.user_settings force row level security;

alter table public.videos enable row level security;
alter table public.videos force row level security;

alter table public.generation_jobs enable row level security;
alter table public.generation_jobs force row level security;

alter table public.video_scenes enable row level security;
alter table public.video_scenes force row level security;

alter table public.media_assets enable row level security;
alter table public.media_assets force row level security;

alter table public.usage_credits enable row level security;
alter table public.usage_credits force row level security;

alter table public.subscriptions enable row level security;
alter table public.subscriptions force row level security;

alter table public.generation_logs enable row level security;
alter table public.generation_logs force row level security;

alter table public.user_api_keys enable row level security;
alter table public.user_api_keys force row level security;

-- ----------------------------------------------------------------------------
-- RLS Policies — profiles
-- ----------------------------------------------------------------------------
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- ----------------------------------------------------------------------------
-- RLS Policies — user_settings
-- ----------------------------------------------------------------------------
drop policy if exists "user_settings_select_own" on public.user_settings;
create policy "user_settings_select_own"
  on public.user_settings
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "user_settings_insert_own" on public.user_settings;
create policy "user_settings_insert_own"
  on public.user_settings
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_settings_update_own" on public.user_settings;
create policy "user_settings_update_own"
  on public.user_settings
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_settings_delete_own" on public.user_settings;
create policy "user_settings_delete_own"
  on public.user_settings
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- RLS Policies — videos
-- ----------------------------------------------------------------------------
drop policy if exists "videos_select_own" on public.videos;
create policy "videos_select_own"
  on public.videos
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "videos_insert_own" on public.videos;
create policy "videos_insert_own"
  on public.videos
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id and status = 'draft');

drop policy if exists "videos_update_own" on public.videos;
create policy "videos_update_own"
  on public.videos
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "videos_delete_own" on public.videos;
create policy "videos_delete_own"
  on public.videos
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- RLS Policies — generation_jobs (read-only for owner)
-- ----------------------------------------------------------------------------
drop policy if exists "generation_jobs_select_own" on public.generation_jobs;
create policy "generation_jobs_select_own"
  on public.generation_jobs
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- RLS Policies — video_scenes (scoped via parent video ownership)
-- ----------------------------------------------------------------------------
drop policy if exists "video_scenes_select_own" on public.video_scenes;
create policy "video_scenes_select_own"
  on public.video_scenes
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.videos v
      where v.id = video_scenes.video_id
        and v.user_id = (select auth.uid())
    )
  );

-- ----------------------------------------------------------------------------
-- RLS Policies — media_assets (read-only for owner)
-- ----------------------------------------------------------------------------
drop policy if exists "media_assets_select_own" on public.media_assets;
create policy "media_assets_select_own"
  on public.media_assets
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- RLS Policies — usage_credits (strictly read-only for owner; no client writes)
-- ----------------------------------------------------------------------------
drop policy if exists "usage_credits_select_own" on public.usage_credits;
create policy "usage_credits_select_own"
  on public.usage_credits
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- RLS Policies — subscriptions (strictly read-only for owner; no client writes)
-- ----------------------------------------------------------------------------
drop policy if exists "subscriptions_select_own" on public.subscriptions;
create policy "subscriptions_select_own"
  on public.subscriptions
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- RLS Policies — generation_logs (strictly read-only for owner)
-- ----------------------------------------------------------------------------
drop policy if exists "generation_logs_select_own" on public.generation_logs;
create policy "generation_logs_select_own"
  on public.generation_logs
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- RLS Verification — user_api_keys has NO policies (deny-all for anon/auth)
-- ----------------------------------------------------------------------------
-- Default deny applies when RLS is enabled with zero policies and table grants
-- are revoked from anon/authenticated. Server routes access this table ONLY via
-- service_role after validating the authenticated caller's identity and decrypting
-- or masking server-side.
