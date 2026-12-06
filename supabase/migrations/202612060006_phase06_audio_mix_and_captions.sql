-- ============================================================================
-- ShortSuite Phase 06 — Audio Mixing, Curated Music/SFX, Animated Captions & Manifests
-- ============================================================================
-- Reversible additive migration preserving all Phase 01–05 tables, triggers,
-- FORCE ROW LEVEL SECURITY, and cross-user isolation policies.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Private Storage Bucket & Owner-Only RLS for Audio Mixes & Imported Tracks
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'audio-assets',
  'audio-assets',
  false,
  52428800,
  array['audio/wav', 'audio/mpeg', 'audio/mp3', 'audio/ogg', 'application/json', 'text/plain']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "storage_audio_assets_select_own" on storage.objects;
create policy "storage_audio_assets_select_own"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'audio-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "storage_audio_assets_insert_own" on storage.objects;
create policy "storage_audio_assets_insert_own"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'audio-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "storage_audio_assets_update_own" on storage.objects;
create policy "storage_audio_assets_update_own"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'audio-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'audio-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "storage_audio_assets_delete_own" on storage.objects;
create policy "storage_audio_assets_delete_own"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'audio-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ----------------------------------------------------------------------------
-- 2. Extend public.generation_jobs checks for Phase 06 truthful states
-- ----------------------------------------------------------------------------
alter table public.generation_jobs drop constraint if exists generation_jobs_status_check;
alter table public.generation_jobs
  add constraint generation_jobs_status_check check (
    status in (
      'pending',
      'queued',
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
      'cancelled'
    )
  );

alter table public.generation_jobs drop constraint if exists generation_jobs_provider_check;
alter table public.generation_jobs
  add constraint generation_jobs_provider_check check (
    provider is null or provider in ('gemini', 'groq', 'kokoro', 'edge_tts', 'google_tts', 'ffmpeg_audio')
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
      'phase06_package'
    )
  );

-- ----------------------------------------------------------------------------
-- 3. Expand allowed music moods cleanly on user_settings & videos
-- ----------------------------------------------------------------------------
alter table public.user_settings drop constraint if exists user_settings_default_music_mood_check;
alter table public.user_settings
  add constraint user_settings_default_music_mood_check check (
    default_music_mood in (
      'Epic', 'Calm', 'Hype', 'Dark', 'Luxury',
      'Documentary', 'Cinematic', 'Emotional', 'Inspirational'
    )
  );

alter table public.videos drop constraint if exists videos_music_mood_check;
alter table public.videos
  add constraint videos_music_mood_check check (
    music_mood in (
      'Epic', 'Calm', 'Hype', 'Dark', 'Luxury',
      'Documentary', 'Cinematic', 'Emotional', 'Inspirational'
    )
  );

-- ----------------------------------------------------------------------------
-- 4. public.audio_assets (Curated Verified Music & SFX Catalog + User Imports)
-- ----------------------------------------------------------------------------
create table if not exists public.audio_assets (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  asset_key text,
  asset_type text not null check (asset_type in ('music', 'sfx')),
  title text not null check (char_length(trim(title)) between 2 and 160),
  creator text not null check (char_length(trim(creator)) between 1 and 120),
  storage_bucket text,
  storage_path text,
  local_asset_path text,
  duration_seconds numeric(8, 3) not null check (duration_seconds > 0),
  format text not null check (format in ('wav', 'mp3', 'ogg')),
  sample_rate integer not null check (sample_rate > 0),
  bpm integer check (bpm is null or (bpm >= 40 and bpm <= 240)),
  mood text,
  category_tags text[] not null default '{}',
  source_provider text not null,
  source_url text,
  license_name text not null,
  license_url text,
  attribution_required boolean not null default false,
  attribution_text text,
  commercial_use_cleared boolean not null default false,
  license_verified_at timestamptz,
  checksum text not null check (char_length(checksum) >= 16),
  status text not null default 'verified' check (status in ('verified', 'pending', 'rejected', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists uq_audio_assets_system_key
  on public.audio_assets (asset_key)
  where user_id is null and asset_key is not null;
create index if not exists idx_audio_assets_type_status
  on public.audio_assets (asset_type, status);
create index if not exists idx_audio_assets_user_id
  on public.audio_assets (user_id);

drop trigger if exists trg_audio_assets_updated_at on public.audio_assets;
create trigger trg_audio_assets_updated_at
before update on public.audio_assets
for each row execute function private.set_updated_at();

alter table public.audio_assets enable row level security;
alter table public.audio_assets force row level security;

revoke all on table public.audio_assets from anon, public;
grant select, insert, update, delete on table public.audio_assets to authenticated;

drop policy if exists "audio_assets_select_verified_or_own" on public.audio_assets;
create policy "audio_assets_select_verified_or_own"
  on public.audio_assets
  for select
  to authenticated
  using (
    (user_id is null and status = 'verified')
    or (select auth.uid()) = user_id
  );

drop policy if exists "audio_assets_insert_own" on public.audio_assets;
create policy "audio_assets_insert_own"
  on public.audio_assets
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "audio_assets_update_own" on public.audio_assets;
create policy "audio_assets_update_own"
  on public.audio_assets
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "audio_assets_delete_own" on public.audio_assets;
create policy "audio_assets_delete_own"
  on public.audio_assets
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- 5. public.video_audio_mix (Mixed Master Audio + Ducking Settings + Loudness)
-- ----------------------------------------------------------------------------
create table if not exists public.video_audio_mix (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  voice_generation_id uuid not null references public.voice_generations(id) on delete cascade,
  music_asset_id uuid references public.audio_assets(id) on delete set null,
  version integer not null default 1 check (version >= 1),
  mix_settings jsonb not null default '{}'::jsonb,
  music_timeline jsonb,
  speech_intervals jsonb not null default '[]'::jsonb,
  duration_seconds numeric(8, 3) check (duration_seconds is null or duration_seconds > 0),
  storage_bucket text not null default 'audio-assets',
  output_storage_path text,
  validation_metadata jsonb not null default '{}'::jsonb,
  approval_status text not null default 'draft' check (
    approval_status in ('draft', 'approved', 'superseded', 'failed')
  ),
  approved_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_video_audio_mix_video_id
  on public.video_audio_mix (video_id, version desc);
create index if not exists idx_video_audio_mix_user_id
  on public.video_audio_mix (user_id);

drop trigger if exists trg_video_audio_mix_updated_at on public.video_audio_mix;
create trigger trg_video_audio_mix_updated_at
before update on public.video_audio_mix
for each row execute function private.set_updated_at();

alter table public.video_audio_mix enable row level security;
alter table public.video_audio_mix force row level security;

revoke all on table public.video_audio_mix from anon, public;
grant select, insert, update, delete on table public.video_audio_mix to authenticated;

drop policy if exists "video_audio_mix_select_own" on public.video_audio_mix;
create policy "video_audio_mix_select_own"
  on public.video_audio_mix
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "video_audio_mix_insert_own" on public.video_audio_mix;
create policy "video_audio_mix_insert_own"
  on public.video_audio_mix
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.videos v
      where v.id = video_audio_mix.video_id and v.user_id = (select auth.uid())
    )
  );

drop policy if exists "video_audio_mix_update_own" on public.video_audio_mix;
create policy "video_audio_mix_update_own"
  on public.video_audio_mix
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "video_audio_mix_delete_own" on public.video_audio_mix;
create policy "video_audio_mix_delete_own"
  on public.video_audio_mix
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- 6. public.video_sfx_cues (Scene-Synced Sound Effect Cues)
-- ----------------------------------------------------------------------------
create table if not exists public.video_sfx_cues (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  scene_id uuid references public.video_scenes(id) on delete set null,
  scene_number integer,
  asset_id uuid references public.audio_assets(id) on delete set null,
  sfx_key text not null,
  start_seconds numeric(8, 3) not null check (start_seconds >= 0),
  end_seconds numeric(8, 3) not null check (end_seconds > start_seconds),
  volume numeric(4, 2) not null default 0.35 check (volume >= 0.0 and volume <= 1.0),
  fade_in_ms integer not null default 20 check (fade_in_ms >= 0 and fade_in_ms <= 1000),
  fade_out_ms integer not null default 80 check (fade_out_ms >= 0 and fade_out_ms <= 1500),
  cue_type text not null,
  target_event text not null,
  priority integer not null default 5 check (priority >= 1 and priority <= 10),
  reason text not null default '',
  approval_status text not null default 'suggested' check (
    approval_status in ('suggested', 'approved', 'removed')
  ),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_video_sfx_cues_video_id
  on public.video_sfx_cues (video_id, start_seconds asc);
create index if not exists idx_video_sfx_cues_user_id
  on public.video_sfx_cues (user_id);

alter table public.video_sfx_cues enable row level security;
alter table public.video_sfx_cues force row level security;

revoke all on table public.video_sfx_cues from anon, public;
grant select, insert, update, delete on table public.video_sfx_cues to authenticated;

drop policy if exists "video_sfx_cues_select_own" on public.video_sfx_cues;
create policy "video_sfx_cues_select_own"
  on public.video_sfx_cues
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "video_sfx_cues_insert_own" on public.video_sfx_cues;
create policy "video_sfx_cues_insert_own"
  on public.video_sfx_cues
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.videos v
      where v.id = video_sfx_cues.video_id and v.user_id = (select auth.uid())
    )
  );

drop policy if exists "video_sfx_cues_update_own" on public.video_sfx_cues;
create policy "video_sfx_cues_update_own"
  on public.video_sfx_cues
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "video_sfx_cues_delete_own" on public.video_sfx_cues;
create policy "video_sfx_cues_delete_own"
  on public.video_sfx_cues
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- 7. public.video_caption_tracks (Synchronized Captions + Safe-Zone Settings)
-- ----------------------------------------------------------------------------
create table if not exists public.video_caption_tracks (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  voice_generation_id uuid not null references public.voice_generations(id) on delete cascade,
  version integer not null default 1 check (version >= 1),
  style_id text not null check (
    style_id in ('shani-red-glow', 'neon-purple', 'yellow-punch', 'minimal-white', 'bold-black-box')
  ),
  language text not null,
  direction text not null default 'ltr' check (direction in ('ltr', 'rtl')),
  word_timings jsonb not null,
  segments jsonb not null,
  caption_settings jsonb not null default '{}'::jsonb,
  subtitle_manifest_path text,
  approval_status text not null default 'draft' check (
    approval_status in ('draft', 'approved', 'superseded')
  ),
  approved_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_video_caption_tracks_video_id
  on public.video_caption_tracks (video_id, version desc);
create index if not exists idx_video_caption_tracks_user_id
  on public.video_caption_tracks (user_id);

drop trigger if exists trg_video_caption_tracks_updated_at on public.video_caption_tracks;
create trigger trg_video_caption_tracks_updated_at
before update on public.video_caption_tracks
for each row execute function private.set_updated_at();

alter table public.video_caption_tracks enable row level security;
alter table public.video_caption_tracks force row level security;

revoke all on table public.video_caption_tracks from anon, public;
grant select, insert, update, delete on table public.video_caption_tracks to authenticated;

drop policy if exists "video_caption_tracks_select_own" on public.video_caption_tracks;
create policy "video_caption_tracks_select_own"
  on public.video_caption_tracks
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "video_caption_tracks_insert_own" on public.video_caption_tracks;
create policy "video_caption_tracks_insert_own"
  on public.video_caption_tracks
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.videos v
      where v.id = video_caption_tracks.video_id and v.user_id = (select auth.uid())
    )
  );

drop policy if exists "video_caption_tracks_update_own" on public.video_caption_tracks;
create policy "video_caption_tracks_update_own"
  on public.video_caption_tracks
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "video_caption_tracks_delete_own" on public.video_caption_tracks;
create policy "video_caption_tracks_delete_own"
  on public.video_caption_tracks
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- 8. public.phase06_render_packages (Versioned Immutable Phase 07 Manifest)
-- ----------------------------------------------------------------------------
create table if not exists public.phase06_render_packages (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  version integer not null check (version >= 1),
  voice_generation_id uuid not null references public.voice_generations(id) on delete cascade,
  audio_mix_id uuid not null references public.video_audio_mix(id) on delete cascade,
  caption_track_id uuid not null references public.video_caption_tracks(id) on delete cascade,
  manifest jsonb not null,
  manifest_storage_path text,
  status text not null default 'approved' check (status in ('approved', 'superseded')),
  approved_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  constraint uq_phase06_render_packages_version unique (video_id, version)
);

create index if not exists idx_phase06_render_packages_video_id
  on public.phase06_render_packages (video_id, version desc);
create index if not exists idx_phase06_render_packages_user_id
  on public.phase06_render_packages (user_id);

alter table public.phase06_render_packages enable row level security;
alter table public.phase06_render_packages force row level security;

revoke all on table public.phase06_render_packages from anon, public;
grant select, insert, update, delete on table public.phase06_render_packages to authenticated;

drop policy if exists "phase06_render_packages_select_own" on public.phase06_render_packages;
create policy "phase06_render_packages_select_own"
  on public.phase06_render_packages
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "phase06_render_packages_insert_own" on public.phase06_render_packages;
create policy "phase06_render_packages_insert_own"
  on public.phase06_render_packages
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.videos v
      where v.id = phase06_render_packages.video_id and v.user_id = (select auth.uid())
    )
  );

drop policy if exists "phase06_render_packages_update_own" on public.phase06_render_packages;
create policy "phase06_render_packages_update_own"
  on public.phase06_render_packages
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "phase06_render_packages_delete_own" on public.phase06_render_packages;
create policy "phase06_render_packages_delete_own"
  on public.phase06_render_packages
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- 9. Link Phase 06 packages onto public.videos cleanly
-- ----------------------------------------------------------------------------
alter table public.videos
  add column if not exists selected_audio_mix_id uuid references public.video_audio_mix(id) on delete set null,
  add column if not exists selected_caption_track_id uuid references public.video_caption_tracks(id) on delete set null,
  add column if not exists selected_phase06_package_id uuid references public.phase06_render_packages(id) on delete set null,
  add column if not exists phase06_approved_at timestamptz;

grant update (
  selected_audio_mix_id,
  selected_caption_track_id,
  selected_phase06_package_id,
  phase06_approved_at
) on table public.videos to authenticated;

-- ----------------------------------------------------------------------------
-- 10. Seed Verified Original ShortSuite CC0 SFX Assets (System Library)
-- ----------------------------------------------------------------------------
insert into public.audio_assets (
  user_id,
  asset_key,
  asset_type,
  title,
  creator,
  local_asset_path,
  duration_seconds,
  format,
  sample_rate,
  mood,
  category_tags,
  source_provider,
  license_name,
  license_url,
  attribution_required,
  commercial_use_cleared,
  license_verified_at,
  checksum,
  status
)
values
  (null, 'whoosh', 'sfx', 'Whoosh', 'ShortSuite Studio DSP', 'public/audio/sfx/whoosh.wav', 0.480, 'wav', 48000, null, array['Motivational Cinematic', 'Mind-Blowing Facts', 'Luxury Cars', 'Podcast Viral'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '849545ff4ecf38243c8aa7917da0f08dd6a2f5968265ec9b0187860d3f01b074', 'verified'),
  (null, 'pop', 'sfx', 'Pop', 'ShortSuite Studio DSP', 'public/audio/sfx/pop.wav', 0.160, 'wav', 48000, null, array['Mind-Blowing Facts', 'Podcast Viral', 'Motivational Cinematic'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '6dbeb09e31190beda8ad2ee924af885fefa2dcee5cb1da1f25110d798893d7d4', 'verified'),
  (null, 'ding', 'sfx', 'Ding', 'ShortSuite Studio DSP', 'public/audio/sfx/ding.wav', 0.720, 'wav', 48000, null, array['Mind-Blowing Facts', 'Space Documentary', 'Motivational Cinematic'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '73d18c16d806ef241b938a49de13cc023f39cc0832fc6b9aa597af597e95475e', 'verified'),
  (null, 'riser', 'sfx', 'Riser', 'ShortSuite Studio DSP', 'public/audio/sfx/riser.wav', 1.150, 'wav', 48000, null, array['Space Documentary', 'Motivational Cinematic', 'Luxury Cars'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), 'e6fa6355d3b4e20e4f0fc43345755846a98ecaeeae482945d2f5047084637a66', 'verified'),
  (null, 'impact', 'sfx', 'Impact', 'ShortSuite Studio DSP', 'public/audio/sfx/impact.wav', 0.640, 'wav', 48000, null, array['Motivational Cinematic', 'Luxury Cars', 'Mind-Blowing Facts'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '04f68892cd489f475c7a47999e237d4c969518d1c0d06f3c600c5d1356584077', 'verified'),
  (null, 'bass-drop', 'sfx', 'Bass Drop', 'ShortSuite Studio DSP', 'public/audio/sfx/bass-drop.wav', 0.950, 'wav', 48000, null, array['Luxury Cars', 'Motivational Cinematic', 'Podcast Viral'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '770e78a885eb95afbafcc3b5faae40ee0d52f356eb3e4e68237d8caa5beba8fa', 'verified'),
  (null, 'soft-click', 'sfx', 'Soft Click', 'ShortSuite Studio DSP', 'public/audio/sfx/soft-click.wav', 0.110, 'wav', 48000, null, array['Podcast Viral', 'Mind-Blowing Facts', 'Luxury Cars', 'Space Documentary'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '48af1391e34cfca7f5d9409124da933ba898a28af3d0bf0d2a1e09484b8e0fcf', 'verified'),
  (null, 'cinematic-hit', 'sfx', 'Cinematic Hit', 'ShortSuite Studio DSP', 'public/audio/sfx/cinematic-hit.wav', 1.280, 'wav', 48000, null, array['Space Documentary', 'Motivational Cinematic', 'Luxury Cars'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '6ea0ba38bd01bdc189ad31284d297ef711fe76fd89f6d8fdb40e410022d1de51', 'verified'),
  (null, 'transition-sweep', 'sfx', 'Transition Sweep', 'ShortSuite Studio DSP', 'public/audio/sfx/transition-sweep.wav', 0.620, 'wav', 48000, null, array['Space Documentary', 'Luxury Cars', 'Motivational Cinematic'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '03062e8f8e6eb780f3b85b12d8d31982c37c89163c4f5d3177835faccb636d9e', 'verified'),
  (null, 'reveal-sound', 'sfx', 'Reveal Sound', 'ShortSuite Studio DSP', 'public/audio/sfx/reveal-sound.wav', 0.860, 'wav', 48000, null, array['Motivational Cinematic', 'Mind-Blowing Facts', 'Space Documentary', 'Podcast Viral'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '6d5cc6883c7c9d4098f18cdd755187b8e843a2d890d3b67677eb0405828ad9e1', 'verified')
on conflict (asset_key) where user_id is null and asset_key is not null do update
set
  title = excluded.title,
  local_asset_path = excluded.local_asset_path,
  duration_seconds = excluded.duration_seconds,
  sample_rate = excluded.sample_rate,
  category_tags = excluded.category_tags,
  checksum = excluded.checksum,
  commercial_use_cleared = excluded.commercial_use_cleared,
  status = 'verified';
