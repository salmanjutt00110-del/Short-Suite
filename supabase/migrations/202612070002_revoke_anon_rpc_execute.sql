-- ============================================================================
-- ShortSuite Security Advisor Fix — Revoke PUBLIC / anon EXECUTE on
-- SECURITY DEFINER RPCs (resolves 10 anon_security_definer_function_executable)
-- Additive & non-destructive: preserves authenticated & service_role access.
-- ============================================================================

revoke execute on function public.admin_list_creator_quotas(text) from public, anon;
grant execute on function public.admin_list_creator_quotas(text) to authenticated, service_role;

revoke execute on function public.admin_set_user_daily_limit(uuid, integer, boolean, text) from public, anon;
grant execute on function public.admin_set_user_daily_limit(uuid, integer, boolean, text) to authenticated, service_role;

revoke execute on function public.get_my_daily_quota() from public, anon;
grant execute on function public.get_my_daily_quota() to authenticated, service_role;

revoke execute on function public.reserve_daily_video_quota() from public, anon;
grant execute on function public.reserve_daily_video_quota() to authenticated, service_role;

revoke execute on function public.refund_daily_video_quota() from public, anon;
grant execute on function public.refund_daily_video_quota() to authenticated, service_role;

revoke execute on function public.render_job_create_secure(uuid, uuid, uuid, integer, text, text, text, integer, integer, integer, boolean) from public, anon;
grant execute on function public.render_job_create_secure(uuid, uuid, uuid, integer, text, text, text, integer, integer, integer, boolean) to authenticated, service_role;

revoke execute on function public.render_job_progress_secure(uuid, uuid, text, integer, integer, text, text, boolean, jsonb) from public, anon;
grant execute on function public.render_job_progress_secure(uuid, uuid, text, integer, integer, text, text, boolean, jsonb) to authenticated, service_role;

revoke execute on function public.render_job_complete_secure(uuid, uuid, uuid, text, boolean, numeric, bigint, text, text, text, text, text, jsonb, jsonb, timestamp with time zone) from public, anon;
grant execute on function public.render_job_complete_secure(uuid, uuid, uuid, text, boolean, numeric, bigint, text, text, text, text, text, jsonb, jsonb, timestamp with time zone) to authenticated, service_role;

revoke execute on function public.render_job_fail_secure(uuid, uuid, uuid, text, text, text) from public, anon;
grant execute on function public.render_job_fail_secure(uuid, uuid, uuid, text, text, text) to authenticated, service_role;

revoke execute on function public.render_job_expire_secure(uuid) from public, anon;
grant execute on function public.render_job_expire_secure(uuid) to authenticated, service_role;
