# ShortSuite Supabase Setup & Deployment Guide

## 1. Create the Supabase Project

1. Confirm project name (recommended: `ShortSuite`) and region (for example `ap-southeast-1` or `us-east-1`) in your Supabase organization (`shani0010` or target organization).
2. Provision the project in Supabase Dashboard or via the Supabase MCP `create_project` tool once approved.

## 2. Apply Version-Controlled SQL Migrations

Run the migrations in order against your PostgreSQL database:

1. [`supabase/migrations/202612060001_initial_schema.sql`](../supabase/migrations/202612060001_initial_schema.sql)
2. [`supabase/migrations/202612060002_rls_and_security.sql`](../supabase/migrations/202612060002_rls_and_security.sql)

With Supabase CLI or MCP:
- Via MCP: apply each migration or run via Supabase SQL editor / CLI `supabase db push` after linking (`supabase link --project-ref <ref>`).
- Verify all 10 tables appear with RLS enabled (`relrowsecurity = true`) and zero Security Advisor warnings.

## 3. Configure `.env.local`

Copy [`.env.example`](../.env.example) to `.env.local` and supply:

```bash
NEXT_PUBLIC_SITE_URL=http://localhost:3000
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-or-publishable-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
BYOK_ENCRYPTION_KEY=<64-hex-characters-generated-with-crypto-randomBytes-32>
NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED=false
```

Generate a cryptographically random `BYOK_ENCRYPTION_KEY`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 4. Configure Supabase Auth URLs & Email Templates

In **Supabase Dashboard → Authentication → URL Configuration**:
- **Site URL**: `http://localhost:3000` (and production URL on Vercel when deployed)
- **Additional Redirect URLs**:
  - `http://localhost:3000/auth/callback`
  - `http://localhost:3000/auth/confirm`
  - `https://<your-domain>/auth/callback`
  - `https://<your-domain>/auth/confirm`

In **Authentication → Email Templates**, ensure **Confirm signup** and **Reset password** point cleanly to `/auth/confirm?token_hash={{ .TokenHash }}&type=signup` / `type=recovery` (or standard Supabase PKCE callback to `/auth/callback`).

## 5. Google OAuth Setup (Required Manual Credentials & Dashboard Steps)

ShortSuite's `/login`, `/signup`, and `/auth/callback` Google OAuth code is implemented and ready, but Google Sign-In stays explicitly disabled (`Continue with Google (Unavailable)`) until real Google OAuth credentials are configured:

1. **Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID (Web application):**
   - **Authorized JavaScript origins:**
     - `http://localhost:3000`
     - Your production site origin (e.g., `https://shortsuite.ai`)
   - **Authorized redirect URI:**
     - `https://xsojwmmtcprqirwbtqzl.supabase.co/auth/v1/callback`
   - Copy your generated **Client ID** and **Client Secret**.
2. **Supabase Dashboard (`ShortSuite` / `xsojwmmtcprqirwbtqzl`) → Authentication → Providers → Google:**
   - Enable **Sign in with Google**.
   - Paste your Google **Client ID** and **Client Secret** and click **Save**.
3. **Supabase Dashboard → Authentication → URL Configuration:**
   - Verify **Site URL** (`http://localhost:3000` locally or production URL).
   - Verify **Additional Redirect URLs** include `http://localhost:3000/auth/callback` and `http://localhost:3000/auth/callback**` (plus production `https://<domain>/auth/callback` and `https://<domain>/auth/callback**`).
4. **Environment Configuration (`.env.local` & Vercel):**
   - `/login` and `/signup` automatically inspect live Supabase `/auth/v1/settings` (`external.google === true`) and activate the `"Continue with Google"` button immediately once Google provider is saved in Supabase Dashboard (set `NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED=true` cleanly as well to match).
5. **Verify End-to-End:** Complete a real Google sign-in in a browser, confirm `/auth/callback` exchanges the code, confirm `/dashboard` opens with a persisted Supabase session, and check `public.profiles` for your synced user row.
