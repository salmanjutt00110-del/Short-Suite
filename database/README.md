# Database Migrations & RLS Policies

Version-controlled Supabase PostgreSQL migrations live in [`../supabase/migrations/`](../supabase/migrations/):

- `202612060001_initial_schema.sql`: Defines `profiles`, `user_settings`, `videos`, `generation_jobs`, `video_scenes`, `media_assets`, `usage_credits`, `subscriptions`, `generation_logs`, `user_api_keys`, `private` helper schema, indexes, constraints, and auto-provisioning signup trigger (`private.handle_new_user()`).
- `202612060002_rls_and_security.sql`: Enables & forces RLS on all 10 tables, applies `(select auth.uid())` + `TO authenticated` ownership policies, restricts privilege escalation on `usage_credits`/`subscriptions`/`videos`, and revokes all client privileges from `public.user_api_keys`.

Setup instructions: [`../docs/SUPABASE_SETUP.md`](../docs/SUPABASE_SETUP.md).
