-- ShortSuite Phase 06.1 Motion Graphics Upgrade — 30 Caption Presets & 30 SFX Assets
alter table public.user_settings drop constraint if exists user_settings_default_caption_style_check;
alter table public.user_settings
  add constraint user_settings_default_caption_style_check check (
    default_caption_style in ('kinetic-pro', 'shani-red-glow', 'cinematic-bold', 'power-punch', 'impact-words', 'dark-shadow-pro', 'neon-purple', 'electric-blue', 'cyber-glow', 'aurora-gradient', 'neon-outline', 'laser-highlight', 'yellow-punch', 'pop-burst', 'bounce-focus', 'word-slam', 'dynamic-scale', 'highlight-sweep', 'minimal-white', 'cinematic-wordflow', 'luxe-motion', 'editorial-serif', 'clean-shadow', 'glass-light', '3d-extrude', 'chrome-metal', 'liquid-reveal', 'typewriter-cinematic', 'mask-reveal-pro', 'split-motion')
  );

alter table public.video_caption_tracks drop constraint if exists video_caption_tracks_style_id_check;
alter table public.video_caption_tracks
  add constraint video_caption_tracks_style_id_check check (
    style_id in ('kinetic-pro', 'shani-red-glow', 'cinematic-bold', 'power-punch', 'impact-words', 'dark-shadow-pro', 'neon-purple', 'electric-blue', 'cyber-glow', 'aurora-gradient', 'neon-outline', 'laser-highlight', 'yellow-punch', 'pop-burst', 'bounce-focus', 'word-slam', 'dynamic-scale', 'highlight-sweep', 'minimal-white', 'cinematic-wordflow', 'luxe-motion', 'editorial-serif', 'clean-shadow', 'glass-light', '3d-extrude', 'chrome-metal', 'liquid-reveal', 'typewriter-cinematic', 'mask-reveal-pro', 'split-motion')
  );

alter table public.audio_assets
  add column if not exists sfx_category text;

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
  (null, 'cinematic-impact', 'sfx', 'Cinematic Impact', 'ShortSuite Studio DSP', 'public/audio/sfx/cinematic-impact.wav', 0.720, 'wav', 48000, null, array['Motivational', 'Documentary', 'Luxury'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), 'fb35173d7aec9558fa5f3292a91e404d2cd334ee532d187971f1be7423821d07', 'verified'),
  (null, 'deep-impact', 'sfx', 'Deep Impact', 'ShortSuite Studio DSP', 'public/audio/sfx/deep-impact.wav', 0.920, 'wav', 48000, null, array['Motivational', 'Fitness', 'Luxury'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '32988219c88f87c2c5300a30becbe09042c4ff1994efdfcdc1ecd63b2da22c55', 'verified'),
  (null, 'trailer-hit', 'sfx', 'Trailer Hit', 'ShortSuite Studio DSP', 'public/audio/sfx/trailer-hit.wav', 1.280, 'wav', 48000, null, array['Space', 'Motivational', 'Documentary'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), 'c9aabeef7700c483c04a7a8926eaa7c318990acf457052af6326ee78bf96850f', 'verified'),
  (null, 'sub-drop', 'sfx', 'Sub Drop', 'ShortSuite Studio DSP', 'public/audio/sfx/sub-drop.wav', 0.980, 'wav', 48000, null, array['Luxury', 'Motivational', 'Viral'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '1e0ce62a137a5b7f70971b866a034b1d87ffcf4c2434d236131d05032985278b', 'verified'),
  (null, 'dramatic-boom', 'sfx', 'Dramatic Boom', 'ShortSuite Studio DSP', 'public/audio/sfx/dramatic-boom.wav', 1.120, 'wav', 48000, null, array['Documentary', 'Space', 'Motivational'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '08d6623fed21cbc3d3be2933f0c8db7c9717e4a0916c0f343d565c2309e2768f', 'verified'),
  (null, 'whoosh', 'sfx', 'Whoosh', 'ShortSuite Studio DSP', 'public/audio/sfx/whoosh.wav', 0.480, 'wav', 48000, null, array['Motivational', 'Facts', 'Luxury'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '8485038ed085709821e195db9705117f1e4aa19840b02396f03e393582fad966', 'verified'),
  (null, 'reverse-whoosh', 'sfx', 'Reverse Whoosh', 'ShortSuite Studio DSP', 'public/audio/sfx/reverse-whoosh.wav', 0.560, 'wav', 48000, null, array['Facts', 'Tech', 'Viral'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '1fdb46549e73477b68835a37db20fb3825ccb081af231ae004a82ebff945b91a', 'verified'),
  (null, 'fast-sweep', 'sfx', 'Fast Sweep', 'ShortSuite Studio DSP', 'public/audio/sfx/fast-sweep.wav', 0.280, 'wav', 48000, null, array['Facts', 'Viral', 'Fitness'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '69a1b596e7d95de5779de41a3395b5ab96e7c32b3701448750feef7742aeeb50', 'verified'),
  (null, 'soft-transition', 'sfx', 'Soft Transition', 'ShortSuite Studio DSP', 'public/audio/sfx/soft-transition.wav', 0.520, 'wav', 48000, null, array['Podcast', 'Documentary', 'Emotional'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '49d60d5777a0c89e1fe9fd3cd472e9c28d9a367c6365926ca2cb3431fe54ab11', 'verified'),
  (null, 'air-movement', 'sfx', 'Air Movement', 'ShortSuite Studio DSP', 'public/audio/sfx/air-movement.wav', 0.640, 'wav', 48000, null, array['Documentary', 'Space', 'Editorial'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), 'd551bd9f474d79a22c58dce80d92a5506b489d8225dcd1dda0e5374258a78dd5', 'verified'),
  (null, 'soft-pop', 'sfx', 'Soft Pop', 'ShortSuite Studio DSP', 'public/audio/sfx/soft-pop.wav', 0.140, 'wav', 48000, null, array['Caption', 'Viral', 'Facts'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '8a171a5c442e90c01bed00c3f40ca0441fa4eb6ac3363114264c189bbc60a2a6', 'verified'),
  (null, 'click', 'sfx', 'Click', 'ShortSuite Studio DSP', 'public/audio/sfx/click.wav', 0.090, 'wav', 48000, null, array['Caption', 'Tech', 'Podcast'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '1c7b8b9086b2a1768e4b8afd2be237713ea0ab9190cb54573923d0c7ef369d13', 'verified'),
  (null, 'tick', 'sfx', 'Tick', 'ShortSuite Studio DSP', 'public/audio/sfx/tick.wav', 0.080, 'wav', 48000, null, array['Caption', 'Editorial', 'Facts'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '1b0ee8e0ef046194848936ac288a7a267f7233af20ccde2e6192ba66f2839b28', 'verified'),
  (null, 'ding', 'sfx', 'Ding', 'ShortSuite Studio DSP', 'public/audio/sfx/ding.wav', 0.680, 'wav', 48000, null, array['Facts', 'Caption', 'Motivational'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '4a7ea3c783a9a949b1c02e43f75c0dc8aaabbfde864b9f58f587b5e5bacd5c9c', 'verified'),
  (null, 'short-impact', 'sfx', 'Short Impact', 'ShortSuite Studio DSP', 'public/audio/sfx/short-impact.wav', 0.240, 'wav', 48000, null, array['Caption', 'Motivational', 'Viral'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '72c82dc03ed585e967ca180e0e704a32dc2812b79d6db52ef4c9ca8f414aa295', 'verified'),
  (null, 'digital-glitch', 'sfx', 'Digital Glitch', 'ShortSuite Studio DSP', 'public/audio/sfx/digital-glitch.wav', 0.260, 'wav', 48000, null, array['Tech', 'Neon', 'Facts'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), 'af4261e2f263eb2b2b123f77f4c39640f6da02166a918fa37719b7d70b3c9338', 'verified'),
  (null, 'ui-confirmation', 'sfx', 'UI Confirmation', 'ShortSuite Studio DSP', 'public/audio/sfx/ui-confirmation.wav', 0.280, 'wav', 48000, null, array['Tech', 'CTA', 'Facts'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), 'db9eef466f9bc99b82b052c183ab871910f0f0600041dcccb7e8f213bbfa0c85', 'verified'),
  (null, 'electronic-pulse', 'sfx', 'Electronic Pulse', 'ShortSuite Studio DSP', 'public/audio/sfx/electronic-pulse.wav', 0.360, 'wav', 48000, null, array['Tech', 'Space', 'Neon'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), 'a6d2af99938cf0cacd786eaf725f9b8a9977de8a6b9b84eaf671f032b54d0405', 'verified'),
  (null, 'futuristic-sweep', 'sfx', 'Futuristic Sweep', 'ShortSuite Studio DSP', 'public/audio/sfx/futuristic-sweep.wav', 0.580, 'wav', 48000, null, array['Tech', 'Space', 'Neon'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '9be08d42f727858212f33b6d53c7336bae70d5f3ccfd58f9b8f757f2a295dd70', 'verified'),
  (null, 'data-transition', 'sfx', 'Data Transition', 'ShortSuite Studio DSP', 'public/audio/sfx/data-transition.wav', 0.320, 'wav', 48000, null, array['Tech', 'Facts', 'Podcast'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '7eab3c9c410ca13503dd9b9c83b4634a3b61460f133503dd5da4b227720f5bca', 'verified'),
  (null, 'heartbeat', 'sfx', 'Heartbeat', 'ShortSuite Studio DSP', 'public/audio/sfx/heartbeat.wav', 0.760, 'wav', 48000, null, array['Emotional', 'Motivational', 'Podcast'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '459a800eb2997ddebb558aca0fe3f48669bc1292509f04275ab9fc5224a9368b', 'verified'),
  (null, 'soft-piano-accent', 'sfx', 'Soft Piano Accent', 'ShortSuite Studio DSP', 'public/audio/sfx/soft-piano-accent.wav', 0.940, 'wav', 48000, null, array['Emotional', 'Podcast', 'Documentary'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), 'b9136fd1148d1792289ff72acc58eb7b306b1c82b25048b184f91b472452ac34', 'verified'),
  (null, 'emotional-swell', 'sfx', 'Emotional Swell', 'ShortSuite Studio DSP', 'public/audio/sfx/emotional-swell.wav', 1.120, 'wav', 48000, null, array['Emotional', 'Documentary', 'Motivational'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '0863b506da71265a555ed352d835c68197f4e57a86f840b004a85d26eae37de5', 'verified'),
  (null, 'ambient-hit', 'sfx', 'Ambient Hit', 'ShortSuite Studio DSP', 'public/audio/sfx/ambient-hit.wav', 0.880, 'wav', 48000, null, array['Documentary', 'Space', 'Emotional'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), 'eb5ce9b7ff0a8dbd3f65c50aa3dc449325a97e104b6236965367c9849a49fa61', 'verified'),
  (null, 'suspense-riser', 'sfx', 'Suspense Riser', 'ShortSuite Studio DSP', 'public/audio/sfx/suspense-riser.wav', 1.150, 'wav', 48000, null, array['Space', 'Motivational', 'Documentary'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), 'e7552e0216f5b2c2698a6f9c9308420a65a66445077063da5438f80c0ca9c980', 'verified'),
  (null, 'elegant-sparkle', 'sfx', 'Elegant Sparkle', 'ShortSuite Studio DSP', 'public/audio/sfx/elegant-sparkle.wav', 0.740, 'wav', 48000, null, array['Luxury', 'Editorial', 'Reveal'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '394e387fbeaf2fd0d95dfd8c0a9f9178cddd460778856c670e2532a335661255', 'verified'),
  (null, 'premium-transition', 'sfx', 'Premium Transition', 'ShortSuite Studio DSP', 'public/audio/sfx/premium-transition.wav', 0.560, 'wav', 48000, null, array['Luxury', 'Automotive', 'Editorial'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '290b0ecc4752ed2777492c761eea0f6c2f47aaacf7d4d1f920567accc8c54af2', 'verified'),
  (null, 'subtle-metallic-hit', 'sfx', 'Subtle Metallic Hit', 'ShortSuite Studio DSP', 'public/audio/sfx/subtle-metallic-hit.wav', 0.620, 'wav', 48000, null, array['Luxury', 'Automotive', 'Tech'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), 'c5a0dc03b46fc97ba23a325dde18554642934605465ff5ee90961566a3b5e5be', 'verified'),
  (null, 'engine-accent', 'sfx', 'Engine Accent', 'ShortSuite Studio DSP', 'public/audio/sfx/engine-accent.wav', 0.820, 'wav', 48000, null, array['Luxury', 'Automotive'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '4e5e3335cde69739ad0f4c640d7be6c9e787779d4d1cdfcf73db2ecef3485221', 'verified'),
  (null, 'cinematic-reveal', 'sfx', 'Cinematic Reveal', 'ShortSuite Studio DSP', 'public/audio/sfx/cinematic-reveal.wav', 0.900, 'wav', 48000, null, array['Luxury', 'Motivational', 'Documentary'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '5f8b54788918ac020396fad25920f407bea83012e4e85ee99bdccaaf60643cc9', 'verified')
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

update public.audio_assets set sfx_category = 'cinematic' where user_id is null and asset_key = 'cinematic-impact';
update public.audio_assets set sfx_category = 'cinematic' where user_id is null and asset_key = 'deep-impact';
update public.audio_assets set sfx_category = 'cinematic' where user_id is null and asset_key = 'trailer-hit';
update public.audio_assets set sfx_category = 'cinematic' where user_id is null and asset_key = 'sub-drop';
update public.audio_assets set sfx_category = 'cinematic' where user_id is null and asset_key = 'dramatic-boom';
update public.audio_assets set sfx_category = 'transitions' where user_id is null and asset_key = 'whoosh';
update public.audio_assets set sfx_category = 'transitions' where user_id is null and asset_key = 'reverse-whoosh';
update public.audio_assets set sfx_category = 'transitions' where user_id is null and asset_key = 'fast-sweep';
update public.audio_assets set sfx_category = 'transitions' where user_id is null and asset_key = 'soft-transition';
update public.audio_assets set sfx_category = 'transitions' where user_id is null and asset_key = 'air-movement';
update public.audio_assets set sfx_category = 'caption_animation' where user_id is null and asset_key = 'soft-pop';
update public.audio_assets set sfx_category = 'caption_animation' where user_id is null and asset_key = 'click';
update public.audio_assets set sfx_category = 'caption_animation' where user_id is null and asset_key = 'tick';
update public.audio_assets set sfx_category = 'caption_animation' where user_id is null and asset_key = 'ding';
update public.audio_assets set sfx_category = 'caption_animation' where user_id is null and asset_key = 'short-impact';
update public.audio_assets set sfx_category = 'technology' where user_id is null and asset_key = 'digital-glitch';
update public.audio_assets set sfx_category = 'technology' where user_id is null and asset_key = 'ui-confirmation';
update public.audio_assets set sfx_category = 'technology' where user_id is null and asset_key = 'electronic-pulse';
update public.audio_assets set sfx_category = 'technology' where user_id is null and asset_key = 'futuristic-sweep';
update public.audio_assets set sfx_category = 'technology' where user_id is null and asset_key = 'data-transition';
update public.audio_assets set sfx_category = 'emotional' where user_id is null and asset_key = 'heartbeat';
update public.audio_assets set sfx_category = 'emotional' where user_id is null and asset_key = 'soft-piano-accent';
update public.audio_assets set sfx_category = 'emotional' where user_id is null and asset_key = 'emotional-swell';
update public.audio_assets set sfx_category = 'emotional' where user_id is null and asset_key = 'ambient-hit';
update public.audio_assets set sfx_category = 'emotional' where user_id is null and asset_key = 'suspense-riser';
update public.audio_assets set sfx_category = 'luxury' where user_id is null and asset_key = 'elegant-sparkle';
update public.audio_assets set sfx_category = 'luxury' where user_id is null and asset_key = 'premium-transition';
update public.audio_assets set sfx_category = 'luxury' where user_id is null and asset_key = 'subtle-metallic-hit';
update public.audio_assets set sfx_category = 'luxury' where user_id is null and asset_key = 'engine-accent';
update public.audio_assets set sfx_category = 'luxury' where user_id is null and asset_key = 'cinematic-reveal';
