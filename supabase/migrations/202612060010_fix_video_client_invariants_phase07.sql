-- Preserve Phase 04 client draft/pending/duration edits while keeping Phase 07 export columns protected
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
