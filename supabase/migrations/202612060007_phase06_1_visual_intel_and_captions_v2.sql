-- ============================================================================
-- ShortSuite Phase 06.1 — AI Visual Intelligence, Multi-Pass Clip Ranking & Captions V2
-- ============================================================================
-- Reversible additive migration preserving all Phase 01–06 tables, RLS, and data.
-- ============================================================================

-- 1. Allow AI-detected categories cleanly on public.videos + store structured visual_brief
alter table public.videos drop constraint if exists videos_category_check;
alter table public.videos
  add constraint videos_category_check check (
    char_length(trim(category)) between 2 and 80
  );

alter table public.videos
  add column if not exists detected_category text,
  add column if not exists visual_brief jsonb;

grant update (detected_category, visual_brief) on table public.videos to authenticated;

-- 2. Extend public.video_scenes for scene visual intent, multi-pass queries & candidate comparison
alter table public.video_scenes
  add column if not exists shot_type text,
  add column if not exists visual_intent jsonb,
  add column if not exists search_queries jsonb not null default '[]'::jsonb,
  add column if not exists candidate_media jsonb not null default '[]'::jsonb,
  add column if not exists selection_reason text,
  add column if not exists quality_score numeric(5, 2),
  add column if not exists scene_approved boolean not null default false;

-- 3. Extend public.media_assets for transparent quality ranking metadata
alter table public.media_assets
  add column if not exists quality_score numeric(5, 2),
  add column if not exists selection_reason text,
  add column if not exists crop_suitability text;

-- 4. Support Phase 06.1 Caption V2 presets on user_settings & video_caption_tracks (preserving legacy aliases)
alter table public.user_settings drop constraint if exists user_settings_default_caption_style_check;
alter table public.user_settings
  add constraint user_settings_default_caption_style_check check (
    default_caption_style in (
      'kinetic-pro',
      'neon-outline',
      'punch-focus',
      'cinematic-wordflow',
      'luxe-motion',
      'shani-red-glow',
      'neon-purple',
      'yellow-punch',
      'minimal-white',
      'bold-black-box'
    )
  );

alter table public.video_caption_tracks drop constraint if exists video_caption_tracks_style_id_check;
alter table public.video_caption_tracks
  add constraint video_caption_tracks_style_id_check check (
    style_id in (
      'kinetic-pro',
      'neon-outline',
      'punch-focus',
      'cinematic-wordflow',
      'luxe-motion',
      'shani-red-glow',
      'neon-purple',
      'yellow-punch',
      'minimal-white',
      'bold-black-box'
    )
  );
