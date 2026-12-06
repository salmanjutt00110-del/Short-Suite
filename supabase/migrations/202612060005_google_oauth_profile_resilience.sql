-- ============================================================================
-- ShortSuite — Google OAuth User Provisioning Resilience
-- ============================================================================
-- Ensures OAuth signups carrying Google `picture` / `name` metadata cleanly
-- populate public.profiles on first insert without creating duplicate rows on
-- returning logins or linked-identity accounts.
-- ============================================================================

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
  resolved_avatar := coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'avatar_url', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'picture', '')), '')
  );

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
