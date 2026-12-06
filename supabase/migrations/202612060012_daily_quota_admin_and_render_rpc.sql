-- ============================================================================
-- ShortSuite Phase 08 — Free Pilot Daily Quota (3/day), Admin Panel & Secure
-- In-App Render RPCs (preserves FORCE RLS and client write protections)
-- ============================================================================

-- 1. Profile role ('user' vs 'admin') with privilege-escalation protection
alter table public.profiles
  add column if not exists role text not null default 'user' check (role in ('user', 'admin'));

update public.profiles
set role = 'admin'
where lower(email) in ('salmanjutt00110@gmail.com');

create or replace function private.enforce_profile_role_invariant()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('role', true) = 'service_role'
     or current_setting('app.trusted_admin_rpc', true) = 'on' then
    return new;
  end if;

  if new.role is distinct from old.role then
    raise exception 'Profile role cannot be altered directly by client sessions.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke execute on function private.enforce_profile_role_invariant() from public, anon, authenticated;

drop trigger if exists trg_profiles_role_invariant on public.profiles;
create trigger trg_profiles_role_invariant
before update on public.profiles
for each row execute function private.enforce_profile_role_invariant();

-- 2. Daily Free-Pilot Quota (3 videos / day default, midnight UTC auto-reset)
alter table public.usage_credits
  add column if not exists daily_limit integer not null default 3 check (daily_limit between 1 and 500),
  add column if not exists daily_used integer not null default 0 check (daily_used >= 0),
  add column if not exists daily_reset_date date not null default ((timezone('utc', now()))::date),
  add column if not exists admin_note text;

-- Update new user onboarding trigger so every free signup starts with 3/day daily_limit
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

  insert into public.profiles (id, full_name, avatar_url, email, role)
  values (
    new.id,
    resolved_name,
    resolved_avatar,
    resolved_email,
    case when lower(resolved_email) = 'salmanjutt00110@gmail.com' then 'admin' else 'user' end
  )
  on conflict (id) do nothing;

  insert into public.user_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.usage_credits (
    user_id, available_credits, used_credits, daily_limit, daily_used, daily_reset_date
  )
  values (
    new.id, 3, 0, 3, 0, (timezone('utc', now()))::date
  )
  on conflict (user_id) do nothing;

  insert into public.subscriptions (user_id, plan, status, monthly_video_limit)
  values (new.id, 'free', 'active', 3)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

revoke execute on function private.handle_new_user() from public, anon, authenticated;

-- 3. Update enforce_video_client_invariants so trusted SECURITY DEFINER render RPCs work safely
create or replace function private.enforce_video_client_invariants()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('role', true) = 'service_role'
     or current_setting('app.trusted_render_rpc', true) = 'on' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'pending')
       or new.output_url is not null
       or new.thumbnail_url is not null
       or new.latest_render_id is not null
       or new.r2_object_key is not null then
      raise exception 'Client inserts on public.videos are restricted to draft or pending rows without export pointers.'
        using errcode = '42501';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.user_id <> old.user_id
       or (new.status is distinct from old.status and new.status not in ('draft', 'pending', 'processing', 'failed'))
       or new.output_url is distinct from old.output_url
       or new.thumbnail_url is distinct from old.thumbnail_url
       or new.latest_render_id is distinct from old.latest_render_id
       or new.export_expires_at is distinct from old.export_expires_at
       or new.r2_object_key is distinct from old.r2_object_key
       or new.r2_thumbnail_key is distinct from old.r2_thumbnail_key then
      raise exception 'System-managed video and export fields cannot be modified directly by client sessions.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function private.enforce_video_client_invariants() from public, anon, authenticated;

-- 4. Daily Quota Read / Reserve / Refund RPCs (SECURITY DEFINER under auth.uid())
create or replace function public.get_my_daily_quota()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (timezone('utc', now()))::date;
  v_limit int := 3;
  v_used int := 0;
  v_role text := 'user';
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select coalesce(p.role, 'user') into v_role
  from public.profiles p where p.id = v_uid;

  insert into public.usage_credits (user_id, available_credits, used_credits, daily_limit, daily_used, daily_reset_date)
  values (v_uid, 3, 0, 3, 0, v_today)
  on conflict (user_id) do nothing;

  update public.usage_credits
  set daily_used = 0,
      daily_reset_date = v_today
  where user_id = v_uid
    and daily_reset_date < v_today;

  select daily_limit, daily_used into v_limit, v_used
  from public.usage_credits
  where user_id = v_uid;

  return jsonb_build_object(
    'dailyLimit', v_limit,
    'dailyUsed', v_used,
    'remainingToday', greatest(0, v_limit - v_used),
    'resetDate', v_today,
    'isAdmin', (v_role = 'admin')
  );
end;
$$;

grant execute on function public.get_my_daily_quota() to authenticated;

create or replace function public.reserve_daily_video_quota()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (timezone('utc', now()))::date;
  v_limit int;
  v_used int;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  insert into public.usage_credits (user_id, available_credits, used_credits, daily_limit, daily_used, daily_reset_date)
  values (v_uid, 3, 0, 3, 0, v_today)
  on conflict (user_id) do nothing;

  update public.usage_credits
  set daily_used = 0,
      daily_reset_date = v_today
  where user_id = v_uid
    and daily_reset_date < v_today;

  update public.usage_credits
  set daily_used = daily_used + 1,
      used_credits = used_credits + 1
  where user_id = v_uid
    and daily_used < daily_limit
  returning daily_limit, daily_used into v_limit, v_used;

  if v_limit is null then
    select daily_limit, daily_used into v_limit, v_used
    from public.usage_credits
    where user_id = v_uid;

    return jsonb_build_object(
      'allowed', false,
      'dailyLimit', coalesce(v_limit, 3),
      'dailyUsed', coalesce(v_used, 3),
      'remainingToday', 0,
      'resetDate', v_today
    );
  end if;

  return jsonb_build_object(
    'allowed', true,
    'dailyLimit', v_limit,
    'dailyUsed', v_used,
    'remainingToday', greatest(0, v_limit - v_used),
    'resetDate', v_today
  );
end;
$$;

grant execute on function public.reserve_daily_video_quota() to authenticated;

create or replace function public.refund_daily_video_quota()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return; end if;

  update public.usage_credits
  set daily_used = greatest(0, daily_used - 1)
  where user_id = v_uid
    and daily_reset_date = (timezone('utc', now()))::date;
end;
$$;

grant execute on function public.refund_daily_video_quota() to authenticated;

-- 5. Strict Admin RPCs (verified server + DB role = 'admin')
create or replace function public.admin_list_creator_quotas(p_search text default '')
returns table (
  user_id uuid,
  email text,
  full_name text,
  role text,
  daily_limit integer,
  daily_used integer,
  remaining_today integer,
  daily_reset_date date,
  total_videos bigint,
  completed_videos bigint,
  admin_note text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean := false;
  v_today date := (timezone('utc', now()))::date;
  v_q text := '%' || lower(trim(coalesce(p_search, ''))) || '%';
begin
  select (p.role = 'admin') into v_is_admin
  from public.profiles p where p.id = v_uid;

  if not coalesce(v_is_admin, false) then
    raise exception 'Admin privileges required.' using errcode = '42501';
  end if;

  return query
  select
    p.id as user_id,
    p.email,
    p.full_name,
    p.role,
    coalesce(uc.daily_limit, 3) as daily_limit,
    case when uc.daily_reset_date = v_today then coalesce(uc.daily_used, 0) else 0 end as daily_used,
    greatest(
      0,
      coalesce(uc.daily_limit, 3) - (case when uc.daily_reset_date = v_today then coalesce(uc.daily_used, 0) else 0 end)
    ) as remaining_today,
    coalesce(uc.daily_reset_date, v_today) as daily_reset_date,
    coalesce(vstats.total_cnt, 0) as total_videos,
    coalesce(vstats.done_cnt, 0) as completed_videos,
    uc.admin_note,
    p.created_at
  from public.profiles p
  left join public.usage_credits uc on uc.user_id = p.id
  left join lateral (
    select
      count(*)::bigint as total_cnt,
      count(*) filter (where v.status = 'completed')::bigint as done_cnt
    from public.videos v
    where v.user_id = p.id
  ) vstats on true
  where v_q = '%%' or lower(p.email) like v_q or lower(p.full_name) like v_q
  order by p.created_at desc
  limit 100;
end;
$$;

grant execute on function public.admin_list_creator_quotas(text) to authenticated;

create or replace function public.admin_set_user_daily_limit(
  p_target_user_id uuid,
  p_daily_limit integer,
  p_reset_today boolean default false,
  p_admin_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean := false;
  v_today date := (timezone('utc', now()))::date;
  v_updated public.usage_credits;
begin
  select (p.role = 'admin') into v_is_admin
  from public.profiles p where p.id = v_uid;

  if not coalesce(v_is_admin, false) then
    raise exception 'Admin privileges required.' using errcode = '42501';
  end if;

  if p_daily_limit < 1 or p_daily_limit > 500 then
    raise exception 'Daily video limit must be between 1 and 500.' using errcode = '22023';
  end if;

  insert into public.usage_credits (
    user_id, available_credits, used_credits, daily_limit, daily_used, daily_reset_date, admin_note
  )
  values (
    p_target_user_id, p_daily_limit, 0, p_daily_limit, 0, v_today, p_admin_note
  )
  on conflict (user_id) do update
  set daily_limit = excluded.daily_limit,
      daily_used = case when p_reset_today then 0
                        when public.usage_credits.daily_reset_date < v_today then 0
                        else public.usage_credits.daily_used end,
      daily_reset_date = v_today,
      admin_note = coalesce(p_admin_note, public.usage_credits.admin_note)
  returning * into v_updated;

  return jsonb_build_object(
    'userId', v_updated.user_id,
    'dailyLimit', v_updated.daily_limit,
    'dailyUsed', v_updated.daily_used,
    'remainingToday', greatest(0, v_updated.daily_limit - v_updated.daily_used),
    'resetDate', v_updated.daily_reset_date,
    'adminNote', v_updated.admin_note
  );
end;
$$;

grant execute on function public.admin_set_user_daily_limit(uuid, integer, boolean, text) to authenticated;

-- 6. Secure Render Job Lifecycle RPCs (enable verified Stage E MP4 rendering under user session)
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
    0,
    2,
    p_render_profile,
    p_width,
    p_height,
    p_fps,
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
      stage_step = p_stage_step,
      progress = p_progress,
      started_at = coalesce(started_at, timezone('utc', now())),
      encoder_used = coalesce(p_encoder_used, encoder_used),
      hardware_accelerated = coalesce(p_hardware_accelerated, hardware_accelerated),
      telemetry = coalesce(p_telemetry, telemetry)
  where id = p_render_id and user_id = v_uid and status <> 'cancelled';

  update public.generation_jobs
  set status = p_status,
      progress = p_progress,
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
    v_uid, p_video_id, 'final_export', 'system_generated', p_r2_bucket, p_r2_object_key,
    1080, 1920, p_duration_seconds, p_file_size_bytes
  );
end;
$$;

grant execute on function public.render_job_complete_secure(uuid, uuid, uuid, text, boolean, numeric, bigint, text, text, text, text, text, jsonb, jsonb, timestamptz) to authenticated;

create or replace function public.render_job_fail_secure(
  p_render_id uuid,
  p_job_id uuid,
  p_video_id uuid,
  p_status text,
  p_error_code text,
  p_safe_error_message text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then return; end if;

  perform set_config('app.trusted_render_rpc', 'on', true);

  update public.video_renders
  set status = p_status,
      verification_status = 'failed',
      error_code = p_error_code,
      safe_error_message = p_safe_error_message,
      completed_at = v_now,
      quota_refunded = true
  where id = p_render_id and user_id = v_uid;

  update public.generation_jobs
  set status = p_status,
      error_message = p_safe_error_message,
      current_step = p_safe_error_message,
      completed_at = v_now
  where id = p_job_id and user_id = v_uid;

  update public.videos
  set status = case when p_status = 'cancelled' then 'draft' else 'failed' end,
      production_stage = p_status
  where id = p_video_id and user_id = v_uid;

  perform public.refund_daily_video_quota();
end;
$$;

grant execute on function public.render_job_fail_secure(uuid, uuid, uuid, text, text, text) to authenticated;
