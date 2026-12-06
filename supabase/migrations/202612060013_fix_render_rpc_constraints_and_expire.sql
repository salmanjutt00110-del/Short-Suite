-- ============================================================================
-- ShortSuite Phase 08 — Fix Stage E Render RPC Constraints & Export Expiry RPC
-- ============================================================================

create or replace function public.render_job_create_secure(
  p_video_id uuid,
  p_package_id uuid,
  p_render_job_id uuid,
  p_manifest_version integer,
  p_manifest_checksum text,
  p_idempotency_key text,
  p_render_profile text default 'vertical-1080p-30fps',
  p_width integer default 1080,
  p_height integer default 1920,
  p_fps integer default 30,
  p_quota_reserved boolean default true
)
returns public.video_renders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_row public.video_renders;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select user_id into v_owner from public.videos where id = p_video_id;
  if v_owner is null or v_owner <> v_uid then
    raise exception 'Project not found for authenticated user.' using errcode = '42501';
  end if;

  insert into public.video_renders (
    user_id,
    video_id,
    package_id,
    render_job_id,
    manifest_version,
    manifest_checksum,
    idempotency_key,
    status,
    stage_step,
    progress,
    render_profile,
    output_width,
    output_height,
    fps,
    storage_backend,
    quota_reserved,
    quota_refunded
  )
  values (
    v_uid,
    p_video_id,
    p_package_id,
    p_render_job_id,
    p_manifest_version,
    p_manifest_checksum,
    p_idempotency_key,
    'queued',
    1,
    2,
    p_render_profile,
    p_width,
    p_height,
    p_fps,
    'local_qa_staging',
    p_quota_reserved,
    false
  )
  returning * into v_row;

  return v_row;
end;
$$;

grant execute on function public.render_job_create_secure(uuid, uuid, uuid, integer, text, text, text, integer, integer, integer, boolean) to authenticated;

create or replace function public.render_job_progress_secure(
  p_render_id uuid,
  p_job_id uuid,
  p_status text,
  p_stage_step integer,
  p_progress integer,
  p_message text,
  p_encoder_used text default null,
  p_hardware_accelerated boolean default null,
  p_telemetry jsonb default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_cur_status text;
  v_safe_step integer := greatest(1, least(9, coalesce(p_stage_step, 1)));
  v_safe_progress integer := greatest(0, least(100, coalesce(p_progress, 0)));
begin
  if v_uid is null then return false; end if;

  select status into v_cur_status
  from public.video_renders
  where id = p_render_id and user_id = v_uid;

  if v_cur_status is null or v_cur_status = 'cancelled' then
    return false;
  end if;

  update public.video_renders
  set status = p_status,
      stage_step = v_safe_step,
      progress = v_safe_progress,
      started_at = coalesce(started_at, timezone('utc', now())),
      encoder_used = coalesce(p_encoder_used, encoder_used),
      hardware_accelerated = coalesce(p_hardware_accelerated, hardware_accelerated),
      telemetry = coalesce(p_telemetry, telemetry)
  where id = p_render_id and user_id = v_uid and status <> 'cancelled';

  update public.generation_jobs
  set status = p_status,
      progress = v_safe_progress,
      current_step = p_message,
      started_at = coalesce(started_at, timezone('utc', now()))
  where id = p_job_id and user_id = v_uid and status <> 'cancelled';

  return true;
end;
$$;

grant execute on function public.render_job_progress_secure(uuid, uuid, text, integer, integer, text, text, boolean, jsonb) to authenticated;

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
    case when p_storage_backend = 'r2' then 'r2_storage' else 'ffmpeg_render' end,
    p_r2_bucket,
    p_r2_object_key,
    1080,
    1920,
    p_duration_seconds,
    p_file_size_bytes
  );
end;
$$;

grant execute on function public.render_job_complete_secure(uuid, uuid, uuid, text, boolean, numeric, bigint, text, text, text, text, text, jsonb, jsonb, timestamptz) to authenticated;

create or replace function public.render_job_expire_secure(p_render_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  perform set_config('app.trusted_render_rpc', 'on', true);

  update public.video_renders
  set status = 'expired',
      expired_cleaned_at = v_now
  where id = p_render_id and user_id = v_uid;

  update public.videos
  set output_url = null,
      thumbnail_url = null
  where latest_render_id = p_render_id and user_id = v_uid;
end;
$$;

grant execute on function public.render_job_expire_secure(uuid) to authenticated;
