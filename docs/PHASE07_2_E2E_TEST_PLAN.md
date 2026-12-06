# Phase 07.2 — End-to-End QA & Google Cloud OAuth Verification Plan

## 1. Automated & Live Verification Completed Locally

- `npm run typecheck` (`tsc --noEmit`): zero errors.
- `npm run lint` (`eslint .`): zero errors, zero warnings.
- `npm run build` (`next build`): compiled cleanly (`43/43` static pages + dynamic SSR/API routes).
- `node scripts/verify-phase07_2.mjs`:
  - `/api/health`: `supabasePublicConfigured: true`, `googleOAuthEnabled: true`.
  - `/`: Verified `"Faceless AI Shorts"`, `"Explained in Seconds"`, `"Get Started Free"`, social proof strip, `ss-glass-panel` classes, zero `"Phase 0X"` dev labels.
  - `/login` & `/signup`: Verified `"AI Faceless Shorts Generator"` tagline, `"Continue with Google"` rendered BEFORE `"or continue with email"`, `"Continue with Email"`, `"Data encrypted, secure auth"`, Privacy & Terms links, zero `"Google OAuth Unavailable"` text, minimal signup (`Email` + `Password` only).
  - `/pricing`, `/privacy`, `/terms`: Zero internal `"Phase 0X"` dev banners.
  - Protected routes (`/create`, `/dashboard`, `/studio`, `/my-videos`, `/settings`): HTTP 307 redirect to `/login` when unauthenticated.
  - Live Supabase `/auth/v1/authorize?provider=google`: HTTP 302 redirect to `accounts.google.com/o/oauth2/v2/auth`.

## 2. Manual & Cross-Device QA Test Matrix (Dummy Account Workflow)

Use a clean non-admin test email account (e.g., `qa-creator+test@example.com` or an approved Google Test User):

1. **Landing & Navigation**:
   - Visit `http://localhost:3000` at widths `320px`, `375px`, `414px`, `768px`, `1024px`, `1440px`.
   - Confirm zero horizontal overflow (`document.documentElement.scrollWidth <= window.innerWidth`), legible frosted glass cards, and interactive phone preview stage buttons (`AI Script`, `Voiceover`, `Visuals`, `Captions`, `Music & SFX`, `Export MP4`).
   - Confirm `Get Started Free` routes cleanly to `/signup?redirectTo=/create` (or `/create` if already signed in).
2. **Email Signup -> Verification -> Login -> Password Reset**:
   - Open `/signup`: confirm `"Continue with Google"` appears first above `"or continue with email"`, followed cleanly by `Email` and `Password` (with show/hide eye toggle + strength bar).
   - Submit empty/weak inputs to confirm `aria-live` inline validation messages.
   - Sign up with `qa-creator+test@example.com` + strong password -> verify `"Email verification sent!"` card & resend button (when email confirmation is enabled) or immediate redirect to `/create`.
   - Open `/login`: submit wrong password -> confirm `"Incorrect email or password..."`; sign up again with existing email -> confirm `"Email already in use — log in instead."` + direct login link.
   - Open `/forgot-password` -> request recovery link -> open `/reset-password` from email link and set new password.
3. **Google OAuth Flow**:
   - Click `"Continue with Google"` on `/login` and `/signup`.
   - Verify Google account selector opens (`prompt=select_account`), completes via `https://xsojwmmtcprqirwbtqzl.supabase.co/auth/v1/callback` -> `http://localhost:3000/auth/callback`, creates session cookies (`HttpOnly`), provisions `profiles` / `usage_credits` / `subscriptions`, and lands in `/dashboard` or `/create`.
4. **Accessibility & Motion Checks**:
   - Verify Tab keyboard navigation across Navbar, Hero buttons, Phone stage toggles, Login/Signup Google button, Email/Password/Eye toggle/Checkbox, and Footer.
   - Toggle OS Reduced Motion & Reduced Transparency settings (`prefers-reduced-motion: reduce`, `prefers-reduced-transparency: reduce`) to verify animations pause and frosted cards fall back to crisp opaque `#FFFFFF`.

## 3. Manual Google Cloud Console Checklist (If Editing Production Domain or Consent Screen)

1. Navigate to **Google Cloud Console -> APIs & Services -> OAuth consent screen**:
   - Set **User Type** to **External**.
   - While Publishing Status is **Testing**, add all QA Google email addresses under **Test users**.
2. Navigate to **APIs & Services -> Credentials -> OAuth 2.0 Client ID (Web application)**:
   - **Authorized JavaScript origins**:
     - `http://localhost:3000`
     - `https://<your-production-domain>`
   - **Authorized redirect URIs**:
     - `https://xsojwmmtcprqirwbtqzl.supabase.co/auth/v1/callback`
3. In **Supabase Dashboard -> Authentication -> URL Configuration**:
   - **Site URL**: `http://localhost:3000` (or production URL in prod)
   - **Redirect URLs**: `http://localhost:3000/auth/callback` and `https://<your-production-domain>/auth/callback`
