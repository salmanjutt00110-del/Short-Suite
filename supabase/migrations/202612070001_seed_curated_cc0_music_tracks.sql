-- ShortSuite Curated CC0 Background Music Library (5 Categories / Moods)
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
  bpm,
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
  (null, 'epic-horizon-pulse', 'music', 'Horizon Rising (Epic Studio Bed)', 'ShortSuite Studio DSP', 'public/audio/music/epic-horizon-pulse.mp3', 34.286, 'mp3', 48000, 112, 'Epic', array['Motivational Cinematic'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '7fb50e635c7b5b4a640531b03099ad711354b31c40da69000072f502b2044921', 'verified'),
  (null, 'kinetic-facts-drive', 'music', 'Curiosity Pulse (Facts & Viral Bed)', 'ShortSuite Studio DSP', 'public/audio/music/kinetic-facts-drive.mp3', 30.968, 'mp3', 48000, 124, 'Hype', array['Mind-Blowing Facts'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '19311993ed7c73a2ab8993f334d7f2579b07eb3f301266d0574d43c5a6cd77e1', 'verified'),
  (null, 'deep-cosmos-drift', 'music', 'Orbital Horizon (Space Documentary Bed)', 'ShortSuite Studio DSP', 'public/audio/music/deep-cosmos-drift.mp3', 33.488, 'mp3', 48000, 86, 'Documentary', array['Space Documentary'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '6d835b6860cb2e5260ea6ba88ef1e7cfbedb2acd603f87a1bca3c71ffd8ed42e', 'verified'),
  (null, 'midnight-velvet-groove', 'music', 'Velvet Chrome (Luxury & Design Bed)', 'ShortSuite Studio DSP', 'public/audio/music/midnight-velvet-groove.mp3', 36.226, 'mp3', 48000, 106, 'Luxury', array['Luxury Cars'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '4743357032ce21aa242cf352965cdbeeac56a78ab9450995b66532b3f7e0c126', 'verified'),
  (null, 'studio-lo-fi-warmth', 'music', 'Warm Spotlight (Podcast & Storytelling Bed)', 'ShortSuite Studio DSP', 'public/audio/music/studio-lo-fi-warmth.mp3', 35.122, 'mp3', 48000, 82, 'Calm', array['Podcast Viral'], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '7a10bc075af8ccbc3acb0028e0796b97142cccc74bb25b5cd5f28ff28ff1d118', 'verified')
on conflict (asset_key) where user_id is null and asset_key is not null do update
set
  title = excluded.title,
  local_asset_path = excluded.local_asset_path,
  duration_seconds = excluded.duration_seconds,
  bpm = excluded.bpm,
  mood = excluded.mood,
  category_tags = excluded.category_tags,
  checksum = excluded.checksum,
  status = 'verified',
  commercial_use_cleared = true,
  updated_at = timezone('utc', now());
