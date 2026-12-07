-- ============================================================================
-- ShortSuite Phase 08.1 — Private Supabase Video Exports Bucket & Admin Quota
-- ============================================================================
-- Reversible additive migration enabling verified MP4 + thumbnail exports on
-- Supabase Storage ('video-exports' private bucket) whenever external R2 is
-- inactive, while keeping owner-only RLS and 7-day retention invariants.
-- ============================================================================

-- 1. Private Storage Bucket & Owner-Only RLS for Verified 1080x1920 MP4 Exports
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'video-exports',
  'video-exports',
  false,
  52428800,
  array['video/mp4', 'image/jpeg']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "storage_video_exports_select_own" on storage.objects;
create policy "storage_video_exports_select_own"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'video-exports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "storage_video_exports_insert_own" on storage.objects;
create policy "storage_video_exports_insert_own"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'video-exports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "storage_video_exports_update_own" on storage.objects;
create policy "storage_video_exports_update_own"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'video-exports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'video-exports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "storage_video_exports_delete_own" on storage.objects;
create policy "storage_video_exports_delete_own"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'video-exports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- 2. Extend storage_backend & media_assets.source constraints for supabase_storage
alter table public.video_renders drop constraint if exists video_renders_storage_backend_check;
alter table public.video_renders
  add constraint video_renders_storage_backend_check check (
    storage_backend in ('r2', 'supabase_storage', 'local_qa_staging')
  );

alter table public.media_assets drop constraint if exists media_assets_source_check;
alter table public.media_assets
  add constraint media_assets_source_check check (
    source in ('unsplash', 'pixabay', 'kokoro', 'edge_tts', 'google_tts', 'ffmpeg_render', 'r2_storage', 'supabase_storage')
  );

-- 3. Update render_job_complete_secure to record supabase_storage cleanly
create or replace function public.render_job_complete_secure(
  p_render_id uuid,
  p_job_id uuid,
  p_video_id uuid,
  p_encoder_used text,
  p_hardware_accelerated boolean,
  p_duration_seconds numeric,
  p_file_size_bytes bigint,
  p_storage_backend text,
  p_r2_bucket text,
  p_r2_object_key text,
  p_checksum text,
  p_thumbnail_object_key text,
  p_ffprobe_report jsonb,
  p_telemetry jsonb,
  p_expires_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc', now());
  v_export_path text := '/api/render/exports/' || p_render_id::text || '/download';
  v_thumb_path text := '/api/render/exports/' || p_render_id::text || '/download?kind=thumbnail';
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  perform set_config('app.trusted_render_rpc', 'on', true);

  update public.video_renders
  set status = 'completed',
      stage_step = 9,
      progress = 100,
      encoder_used = p_encoder_used,
      hardware_accelerated = p_hardware_accelerated,
      duration_seconds = p_duration_seconds,
      file_size_bytes = p_file_size_bytes,
      storage_backend = p_storage_backend,
      r2_bucket = p_r2_bucket,
      r2_object_key = p_r2_object_key,
      checksum = p_checksum,
      thumbnail_object_key = p_thumbnail_object_key,
      ffprobe_report = p_ffprobe_report,
      telemetry = p_telemetry,
      verification_status = 'passed',
      completed_at = v_now,
      expires_at = p_expires_at
  where id = p_render_id and user_id = v_uid;

  update public.generation_jobs
  set status = 'completed',
      progress = 100,
      current_step = '9. Completed — Verified 1080×1920 MP4 Ready',
      completed_at = v_now
  where id = p_job_id and user_id = v_uid;

  update public.videos
  set status = 'completed',
      workflow_step = 7,
      production_stage = 'completed',
      duration = round(p_duration_seconds)::integer,
      latest_render_id = p_render_id,
      export_expires_at = p_expires_at,
      r2_object_key = p_r2_object_key,
      r2_thumbnail_key = p_thumbnail_object_key,
      output_url = v_export_path,
      thumbnail_url = v_thumb_path
  where id = p_video_id and user_id = v_uid;

  insert into public.media_assets (
    user_id, video_id, asset_type, source, storage_bucket, storage_path,
    width, height, duration_seconds, file_size_bytes
  )
  values (
    v_uid,
    p_video_id,
    'final_export',
    case
      when p_storage_backend = 'r2' then 'r2_storage'
      when p_storage_backend = 'supabase_storage' then 'supabase_storage'
      else 'ffmpeg_render'
    end,
    p_r2_bucket,
    p_r2_object_key,
    1080,
    1920,
    p_duration_seconds,
    p_file_size_bytes
  );
end;
$$;

revoke execute on function public.render_job_complete_secure(uuid, uuid, uuid, text, boolean, numeric, bigint, text, text, text, text, text, jsonb, jsonb, timestamptz) from public, anon;
grant execute on function public.render_job_complete_secure(uuid, uuid, uuid, text, boolean, numeric, bigint, text, text, text, text, text, jsonb, jsonb, timestamptz) to authenticated;

-- 4. Grant platform owner/admin higher daily generation limit while keeping 3/day pilot cap on standard accounts
update public.usage_credits uc
set daily_limit = 100,
    admin_note = 'Founder / platform owner elevated daily quota'
from public.profiles p
where uc.user_id = p.id
  and p.role = 'admin'
  and uc.daily_limit < 100;
