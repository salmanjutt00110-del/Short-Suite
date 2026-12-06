-- ============================================================================
-- ShortSuite Phase 03 — Initial PostgreSQL Schema
-- ============================================================================
-- Follows ShortSuite A-to-Z specification and Supabase Postgres best practices:
-- - UUID primary keys (gen_random_uuid)
-- - Strict foreign key cascades & NOT NULL / CHECK constraints
-- - Explicit B-tree indexes on all FK columns and RLS ownership keys
-- - Private non-exposed helper schema for triggers & onboarding functions
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;

revoke all on schema private from public;
revoke all on schema private from anon;
revoke all on schema private from authenticated;

-- ----------------------------------------------------------------------------
-- Shared updated_at trigger function (non-exposed schema)
-- ----------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

revoke execute on function private.set_updated_at() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1. profiles (1:1 with auth.users)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  avatar_url text,
  email text not null check (position('@' in email) > 1),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger trg_profiles_updated_at
before update on public.profiles
for each row execute function private.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. user_settings (creator Studio & voice/caption defaults)
-- ----------------------------------------------------------------------------
create table if not exists public.user_settings (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  preferred_language text not null default 'English' check (
    preferred_language in ('English', 'Spanish', 'Arabic', 'French', 'German', 'Hindi', 'Urdu')
  ),
  default_voice text not null default 'am_michael' check (char_length(trim(default_voice)) between 1 and 80),
  default_music_mood text not null default 'Epic' check (
    default_music_mood in ('Epic', 'Calm', 'Hype', 'Dark', 'Luxury')
  ),
  default_caption_style text not null default 'shani-red-glow' check (
    default_caption_style in ('shani-red-glow', 'neon-purple', 'yellow-punch', 'minimal-white', 'bold-black-box')
  ),
  default_duration text not null default '35-50s' check (
    default_duration in ('35-50s', '30-60s')
  ),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_user_settings_user_id on public.user_settings (user_id);

create trigger trg_user_settings_updated_at
before update on public.user_settings
for each row execute function private.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. videos (9:16 short projects & export metadata)
-- ----------------------------------------------------------------------------
create table if not exists public.videos (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 200),
  topic text not null check (char_length(trim(topic)) between 6 and 500),
  category text not null check (
    category in (
      'motivational-cinematic',
      'mind-blowing-facts',
      'space-documentary',
      'luxury-cars',
      'podcast-viral'
    )
  ),
  status text not null default 'draft' check (
    status in ('draft', 'queued', 'processing', 'completed', 'failed')
  ),
  duration integer check (duration is null or (duration >= 1 and duration <= 120)),
  output_url text,
  thumbnail_url text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_videos_user_created_at
  on public.videos (user_id, created_at desc);

create index if not exists idx_videos_user_status
  on public.videos (user_id, status);

create trigger trg_videos_updated_at
before update on public.videos
for each row execute function private.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. generation_jobs (async pipeline tracking)
-- ----------------------------------------------------------------------------
create table if not exists public.generation_jobs (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  status text not null default 'queued' check (
    status in ('queued', 'processing', 'completed', 'failed', 'cancelled')
  ),
  progress integer not null default 0 check (progress >= 0 and progress <= 100),
  current_step text not null default 'queued',
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  constraint chk_generation_jobs_completed_after_start check (
    completed_at is null or started_at is null or completed_at >= started_at
  )
);

create index if not exists idx_generation_jobs_user_created_at
  on public.generation_jobs (user_id, created_at desc);

create index if not exists idx_generation_jobs_video_id
  on public.generation_jobs (video_id);

-- ----------------------------------------------------------------------------
-- 5. video_scenes (script & visual search plan per scene)
-- ----------------------------------------------------------------------------
create table if not exists public.video_scenes (
  id uuid primary key default extensions.gen_random_uuid(),
  video_id uuid not null references public.videos(id) on delete cascade,
  scene_number integer not null check (scene_number >= 1),
  narration text not null check (char_length(trim(narration)) >= 1),
  visual_search_terms text[] not null default '{}',
  duration numeric(6, 2) not null check (duration > 0 and duration <= 60),
  created_at timestamptz not null default timezone('utc', now()),
  constraint uq_video_scenes_video_scene_num unique (video_id, scene_number)
);

create index if not exists idx_video_scenes_video_id
  on public.video_scenes (video_id);

-- ----------------------------------------------------------------------------
-- 6. media_assets (licensed footage, TTS audio, R2 exports)
-- ----------------------------------------------------------------------------
create table if not exists public.media_assets (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id uuid references public.videos(id) on delete cascade,
  asset_type text not null check (
    asset_type in ('video_clip', 'audio_voiceover', 'music_track', 'sfx', 'thumbnail', 'final_export')
  ),
  source text not null check (
    source in ('pexels', 'pixabay', 'kokoro', 'edge_tts', 'google_tts', 'ffmpeg_render', 'r2_storage')
  ),
  source_url text,
  storage_path text,
  license_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_media_assets_user_id on public.media_assets (user_id);
create index if not exists idx_media_assets_video_id on public.media_assets (video_id);

-- ----------------------------------------------------------------------------
-- 7. usage_credits (server-managed monthly credit tracking)
-- ----------------------------------------------------------------------------
create table if not exists public.usage_credits (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  available_credits integer not null default 3 check (available_credits >= 0),
  used_credits integer not null default 0 check (used_credits >= 0),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_usage_credits_user_id on public.usage_credits (user_id);

create trigger trg_usage_credits_updated_at
before update on public.usage_credits
for each row execute function private.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. subscriptions (server-managed plan entitlements)
-- ----------------------------------------------------------------------------
create table if not exists public.subscriptions (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'starter', 'pro', 'business')),
  status text not null default 'active' check (
    status in ('active', 'trialing', 'past_due', 'canceled', 'inactive')
  ),
  monthly_video_limit integer not null default 3 check (monthly_video_limit >= 0),
  billing_period_start timestamptz not null default timezone('utc', now()),
  billing_period_end timestamptz not null default (timezone('utc', now()) + interval '30 days'),
  created_at timestamptz not null default timezone('utc', now()),
  constraint chk_subscriptions_period_valid check (billing_period_end >= billing_period_start)
);

create index if not exists idx_subscriptions_user_id on public.subscriptions (user_id);

-- ----------------------------------------------------------------------------
-- 9. generation_logs (structured execution audit trail)
-- ----------------------------------------------------------------------------
create table if not exists public.generation_logs (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  job_id uuid not null references public.generation_jobs(id) on delete cascade,
  log_level text not null default 'info' check (log_level in ('debug', 'info', 'warn', 'error')),
  message text not null check (char_length(trim(message)) >= 1),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_generation_logs_user_id on public.generation_logs (user_id);
create index if not exists idx_generation_logs_job_created_at
  on public.generation_logs (job_id, created_at asc);

-- ----------------------------------------------------------------------------
-- 10. user_api_keys (server-only AES-256-GCM encrypted BYOK credentials)
-- ----------------------------------------------------------------------------
-- Stored exclusively via server-side encrypted API routes using service_role.
-- Zero policies and zero grants are given to anon/authenticated roles so keys
-- can never be read through any browser-readable database query.
create table if not exists public.user_api_keys (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('gemini', 'groq')),
  encrypted_key text not null,
  iv text not null,
  auth_tag text not null,
  key_version integer not null default 1 check (key_version >= 1),
  key_hint text not null check (char_length(key_hint) <= 16),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_user_api_keys_user_provider unique (user_id, provider)
);

create index if not exists idx_user_api_keys_user_id on public.user_api_keys (user_id);

create trigger trg_user_api_keys_updated_at
before update on public.user_api_keys
for each row execute function private.set_updated_at();

-- ----------------------------------------------------------------------------
-- Automatic user provisioning trigger on auth.users insert
-- ----------------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  resolved_name text;
  resolved_avatar text;
  resolved_email text;
begin
  resolved_email := coalesce(new.email, '');
  resolved_name := coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'name', '')), ''),
    split_part(resolved_email, '@', 1),
    'Creator'
  );
  resolved_avatar := nullif(trim(coalesce(new.raw_user_meta_data ->> 'avatar_url', '')), '');

  insert into public.profiles (id, full_name, avatar_url, email)
  values (new.id, resolved_name, resolved_avatar, resolved_email)
  on conflict (id) do nothing;

  insert into public.user_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.usage_credits (user_id, available_credits, used_credits)
  values (new.id, 3, 0)
  on conflict (user_id) do nothing;

  insert into public.subscriptions (user_id, plan, status, monthly_video_limit)
  values (new.id, 'free', 'active', 3)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

revoke execute on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function private.handle_new_user();
