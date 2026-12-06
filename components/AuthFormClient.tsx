"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  MailCheck,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { GoogleLogoIcon } from "@/components/GoogleLogoIcon";
import {
  evaluatePasswordStrength,
  sanitizeRedirectPath,
  validateEmail,
  validatePasswordForLogin,
  validatePasswordForSignup,
} from "@/lib/auth/validation";
import { tryCreateBrowserSupabaseClient } from "@/lib/supabase/client";
import type { GoogleOAuthStatus } from "@/lib/supabase/env";

export type AuthMode = "login" | "signup" | "forgot-password" | "reset-password";

interface AuthFormClientProps {
  mode: AuthMode;
  supabaseConfigured: boolean;
  googleOAuthStatus: GoogleOAuthStatus;
  isDevelopment?: boolean;
}

const ERROR_CODE_COPY: Record<string, string> = {
  supabase_not_configured:
    "Authentication service credentials are not configured yet. Add Supabase keys to continue.",
  missing_auth_code: "Authentication callback did not include an authorization code.",
  auth_callback_failed: "Unable to verify your sign-in session. Please try again.",
  oauth_access_denied: "Google sign-in was canceled. Try again or continue with email.",
  oauth_provider_error: "Google sign-in could not be completed. Please try again.",
  invalid_verification_link: "This verification or recovery link is invalid or expired.",
  verification_failed: "Email verification failed or expired. Request a new link below.",
};

function mapFriendlyAuthError(rawMessage: string, mode: AuthMode): string {
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes("already registered") ||
    lower.includes("user already exists") ||
    lower.includes("already has an account")
  ) {
    return "This email already has an account — sign in instead.";
  }
  if (lower.includes("invalid login credentials")) {
    return "Incorrect email or password. If you joined with Google, click Continue with Google above or reset your password.";
  }
  if (lower.includes("email not confirmed")) {
    return "Email verification pending — check your inbox to activate your account.";
  }
  if (lower.includes("rate limit") || lower.includes("too many requests")) {
    return "Too many attempts right now. Wait a moment and try again.";
  }
  if (mode === "signup" && lower.includes("password")) {
    return "Choose a stronger password with at least 8 characters, a letter, and a number.";
  }
  return rawMessage;
}

export function AuthFormClient({
  mode,
  supabaseConfigured,
  googleOAuthStatus,
}: AuthFormClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const prefersReducedMotion = useReducedMotion();

  const defaultPostAuth = mode === "signup" ? "/create" : "/dashboard";
  const redirectTo = useMemo(
    () => sanitizeRedirectPath(searchParams.get("redirectTo") ?? searchParams.get("next"), defaultPostAuth),
    [searchParams, defaultPostAuth]
  );

  const queryErrorCode = searchParams.get("error");
  const initialQueryMessage = queryErrorCode
    ? ERROR_CODE_COPY[queryErrorCode] ?? null
    : null;

  const [email, setEmail] = useState(() => searchParams.get("email")?.trim() ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [analyticsConsent, setAnalyticsConsent] = useState(false);

  const [touched, setTouched] = useState<{
    email?: boolean;
    password?: boolean;
    confirmPassword?: boolean;
  }>({});
  const [submittedOnce, setSubmittedOnce] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(initialQueryMessage);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const passwordStrength = useMemo(() => evaluatePasswordStrength(password), [password]);

  const inlineErrors = useMemo(() => {
    const errors: Partial<Record<"email" | "password" | "confirmPassword", string>> = {};
    if (mode !== "reset-password" && (touched.email || submittedOnce)) {
      const err = validateEmail(email);
      if (err) errors.email = err;
    }
    if (mode === "login" && (touched.password || submittedOnce)) {
      const err = validatePasswordForLogin(password);
      if (err) errors.password = err;
    } else if (
      (mode === "signup" || mode === "reset-password") &&
      (touched.password || submittedOnce)
    ) {
      const err = validatePasswordForSignup(password);
      if (err) errors.password = err;
    }
    if (mode === "reset-password" && (touched.confirmPassword || submittedOnce)) {
      if (!confirmPassword) {
        errors.confirmPassword = "Confirm your password.";
      } else if (confirmPassword !== password) {
        errors.confirmPassword = "Passwords do not match.";
      }
    }
    return errors;
  }, [confirmPassword, email, mode, password, submittedOnce, touched]);

  const delayStyle = (ms: number) => ({ animationDelay: `${ms}ms` });

  const persistAnalyticsChoice = () => {
    if (typeof window === "undefined") return;
    if (analyticsConsent) {
      window.localStorage.setItem("ss_analytics_consent", "granted");
    } else {
      window.localStorage.removeItem("ss_analytics_consent");
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmittedOnce(true);
    setFormError(null);
    setFormSuccess(null);

    if (mode !== "reset-password") {
      const emailErr = validateEmail(email);
      if (emailErr) {
        setFormError(emailErr);
        return;
      }
    }

    if (mode === "login") {
      const passErr = validatePasswordForLogin(password);
      if (passErr) {
        setFormError(passErr);
        return;
      }
    } else if (mode === "signup") {
      const passErr = validatePasswordForSignup(password);
      if (passErr) {
        setFormError(passErr);
        return;
      }
    } else if (mode === "reset-password") {
      const passErr = validatePasswordForSignup(password);
      if (passErr) {
        setFormError(passErr);
        return;
      }
      if (password !== confirmPassword) {
        setFormError("Passwords do not match.");
        return;
      }
    }

    const supabase = tryCreateBrowserSupabaseClient();
    if (!supabase || !supabaseConfigured) {
      setFormError("Authentication service is not configured in this environment yet.");
      return;
    }

    persistAnalyticsChoice();
    setSubmitting(true);

    try {
      const origin = window.location.origin;

      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (error) {
          setFormError(mapFriendlyAuthError(error.message, "login"));
          return;
        }
        router.replace(redirectTo);
        router.refresh();
        return;
      }

      if (mode === "signup") {
        const normalizedEmail = email.trim().toLowerCase();
        const derivedDisplayName = normalizedEmail.split("@")[0]?.slice(0, 40) || "Creator";
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            data: { full_name: derivedDisplayName },
            emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(redirectTo)}`,
          },
        });
        if (error) {
          setFormError(mapFriendlyAuthError(error.message, "signup"));
          return;
        }
        // Supabase Email Enumeration Protection returns 200 OK with identities: [] for existing accounts
        if (
          !data.session &&
          data.user &&
          Array.isArray(data.user.identities) &&
          data.user.identities.length === 0
        ) {
          setPendingConfirmationEmail(null);
          setFormSuccess(null);
          setFormError("This email already has an account — sign in instead.");
          return;
        }
        if (data.session) {
          router.replace(redirectTo);
          router.refresh();
          return;
        }
        setPendingConfirmationEmail(normalizedEmail);
        setFormSuccess("Email verification sent!");
        return;
      }

      if (mode === "forgot-password") {
        const { error } = await supabase.auth.resetPasswordForEmail(
          email.trim().toLowerCase(),
          {
            redirectTo: `${origin}/auth/confirm?type=recovery&next=/reset-password`,
          }
        );
        if (error) {
          setFormError(mapFriendlyAuthError(error.message, "forgot-password"));
          return;
        }
        setFormSuccess(
          "If an account matches that email, a recovery link is on its way."
        );
        return;
      }

      if (mode === "reset-password") {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) {
          setFormError(mapFriendlyAuthError(error.message, "reset-password"));
          return;
        }
        setFormSuccess("Password updated! Opening your workspace...");
        router.replace("/dashboard");
        router.refresh();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!pendingConfirmationEmail) return;
    const supabase = tryCreateBrowserSupabaseClient();
    if (!supabase) return;

    setResendBusy(true);
    setFormError(null);
    try {
      const origin = window.location.origin;
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: pendingConfirmationEmail,
        options: {
          emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(redirectTo)}`,
        },
      });
      if (error) {
        setFormError(mapFriendlyAuthError(error.message, "signup"));
      } else {
        setFormSuccess(`Email verification sent again to ${pendingConfirmationEmail}!`);
      }
    } finally {
      setResendBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setFormError(null);
    if (oauthLoading || !googleOAuthStatus.enabled) {
      return;
    }

    const supabase = tryCreateBrowserSupabaseClient();
    if (!supabase) {
      setFormError("Authentication service credentials are missing.");
      return;
    }

    persistAnalyticsChoice();
    setOauthLoading(true);

    try {
      const origin = window.location.origin;
      const callbackUrl =
        redirectTo === "/dashboard"
          ? `${origin}/auth/callback`
          : `${origin}/auth/callback?next=${encodeURIComponent(redirectTo)}`;

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callbackUrl,
          queryParams: {
            access_type: "offline",
            prompt: "select_account",
          },
        },
      });

      if (error) {
        setFormError(mapFriendlyAuthError(error.message, mode));
        setOauthLoading(false);
        return;
      }

      if (data?.url && typeof window !== "undefined") {
        window.location.assign(data.url);
      } else {
        setFormError("Unable to retrieve Google authorization URL.");
        setOauthLoading(false);
      }
    } catch {
      setFormError("Unable to start Google authentication right now.");
      setOauthLoading(false);
    }
  };

  const submitLabel =
    mode === "login" || mode === "signup"
      ? "Continue with Email"
      : mode === "forgot-password"
        ? "Send Recovery Link"
        : "Update Password";

  const strengthColors: Record<0 | 1 | 2 | 3 | 4, string> = {
    0: "bg-slate-200",
    1: "bg-[#DC2626]",
    2: "bg-amber-500",
    3: "bg-[#2563EB]",
    4: "bg-[#059669]",
  };

  const strengthTextColors: Record<0 | 1 | 2 | 3 | 4, string> = {
    0: "text-[#475569]",
    1: "text-[#DC2626]",
    2: "text-amber-700",
    3: "text-[#2563EB]",
    4: "text-[#059669]",
  };

  const fadeSlide = (delaySec: number) =>
    prefersReducedMotion
      ? {}
      : {
          initial: { opacity: 0.85, y: 10 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.32, delay: delaySec, ease: [0.16, 1, 0.3, 1] as const },
        };

  return (
    <motion.div
      initial={prefersReducedMotion ? false : { opacity: 0.9, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      className="ss-glass-panel relative w-full rounded-[26px] p-5 sm:rounded-[28px] sm:p-8"
    >
      {/* Crisp top gradient accent bar (nested inside border radius cleanly without overflow-hidden on backdrop-filter) */}
      <div
        aria-hidden="true"
        className="ss-gradient-bg pointer-events-none mx-auto mb-4 h-1 w-24 rounded-full opacity-90"
      />

      {/* Official Logo + Tagline Above Form */}
      <motion.div {...fadeSlide(0.03)} className="flex flex-col items-center text-center">
        <BrandLogo variant="full" href="" priority />
        <span className="mt-2 inline-flex items-center rounded-full border border-[#2563EB]/20 bg-[#EEF4FF]/90 px-3 py-0.5 text-[11px] font-bold tracking-wide text-[#1E3A8A]">
          AI Faceless Shorts Generator
        </span>
      </motion.div>

      <motion.div {...fadeSlide(0.07)} className="mt-4 text-center">
        <h1 className="text-2xl font-extrabold tracking-tight text-[#0F172A] sm:text-[26px]">
          {mode === "login" && "Welcome back"}
          {mode === "signup" && "Get started free"}
          {mode === "forgot-password" && "Reset your password"}
          {mode === "reset-password" && "Choose a new password"}
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-[#334155]">
          {mode === "login" && "Continue into your ShortSuite studio and saved Shorts."}
          {mode === "signup" && "Create 3 free 9:16 Shorts every day — zero editing required."}
          {mode === "forgot-password" && "Enter your email and we’ll send a secure reset link."}
          {mode === "reset-password" && "Use at least 8 characters with letters and numbers."}
        </p>
      </motion.div>

      <AnimatePresence mode="wait">
        {formError ? (
          <motion.div
            key="auth-error"
            role="alert"
            aria-live="assertive"
            initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mt-4 flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50/95 px-3.5 py-3 text-left text-xs font-medium text-[#991B1B]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
            <div className="space-y-1.5">
              <span>{formError}</span>
              {formError.toLowerCase().includes("sign in instead") ||
              formError.toLowerCase().includes("log in instead") ? (
                <div className="space-y-1">
                  <p className="text-[11px] text-[#7F1D1D]">
                    If you signed up with Google, choose Continue with Google on the Sign In page.
                  </p>
                  <Link
                    href={`/login${
                      email.trim()
                        ? `?email=${encodeURIComponent(email.trim().toLowerCase())}`
                        : ""
                    }`}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[#2563EB] px-3.5 py-1 text-xs font-bold text-white transition hover:opacity-95"
                  >
                    <span>Sign in to existing account</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              ) : null}
            </div>
          </motion.div>
        ) : null}

        {formSuccess && !pendingConfirmationEmail ? (
          <motion.div
            key="auth-success"
            role="status"
            aria-live="polite"
            initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mt-4 flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/95 px-3.5 py-2.5 text-left text-xs font-medium text-[#065F46]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
            <span>{formSuccess}</span>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Email Verification Sent Confirmation Card */}
      {mode === "signup" && pendingConfirmationEmail ? (
        <motion.div
          role="status"
          aria-live="polite"
          initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          className="mt-5 space-y-4 rounded-2xl border border-blue-200/80 bg-white/90 p-5 text-center"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
            <MailCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-[#0F172A]">Email verification sent!</h2>
            <p className="text-xs leading-relaxed text-[#334155]">
              Open the verification link we sent to{" "}
              <span className="break-all font-semibold text-[#0F172A]">
                {pendingConfirmationEmail}
              </span>{" "}
              to activate your account.
            </p>
          </div>

          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="button"
              disabled={resendBusy}
              onClick={() => void handleResendVerification()}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-4 text-xs font-semibold text-[#0F172A] transition hover:border-[#2563EB] hover:text-[#2563EB] disabled:opacity-60"
            >
              {resendBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{resendBusy ? "Sending..." : "Resend Verification Email"}</span>
            </button>

            <Link
              href="/login"
              className="ss-gradient-bg ss-pill-glow inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold text-white transition hover:opacity-95"
            >
              <span>Continue to Sign In</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>

            <button
              type="button"
              onClick={() => {
                setPendingConfirmationEmail(null);
                setFormSuccess(null);
              }}
              className="min-h-[36px] text-xs font-medium text-[#475569] hover:text-[#0F172A]"
            >
              Use a different email
            </button>
          </div>
        </motion.div>
      ) : (
        <div className="mt-5">
          {/* Social Login First on Both Login and Signup */}
          {(mode === "login" || mode === "signup") && googleOAuthStatus.enabled ? (
            <motion.div {...fadeSlide(0.11)}>
              <motion.button
                whileHover={prefersReducedMotion ? undefined : { y: -2, scale: 1.005 }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={oauthLoading}
                className="inline-flex min-h-[50px] w-full items-center justify-center gap-3 rounded-full border border-slate-300/80 bg-white px-5 text-sm font-bold text-[#0F172A] shadow-sm transition-colors duration-200 hover:border-[#2563EB]/60 hover:bg-[#F8FBFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] disabled:cursor-wait disabled:opacity-70"
              >
                {oauthLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" aria-hidden="true" />
                ) : (
                  <GoogleLogoIcon className="h-5 w-5 shrink-0" />
                )}
                <span>{oauthLoading ? "Connecting to Google..." : "Continue with Google"}</span>
              </motion.button>

              <div className="my-5 flex items-center gap-3 text-xs font-medium text-[#475569]">
                <span className="h-px flex-1 bg-slate-300/70" />
                <span>or continue with email</span>
                <span className="h-px flex-1 bg-slate-300/70" />
              </div>
            </motion.div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {mode !== "reset-password" ? (
              <motion.div {...fadeSlide(0.14)}>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-bold text-[#0F172A]"
                >
                  Email
                </label>
                <div className="relative mt-1.5">
                  <Mail
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#475569]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-email"
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    required
                    value={email}
                    aria-invalid={Boolean(inlineErrors.email)}
                    aria-describedby={inlineErrors.email ? "err-email" : undefined}
                    onBlur={() => setTouched((prev) => ({ ...prev, email: true }))}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className={`min-h-[48px] w-full rounded-xl border bg-white/85 pl-10 pr-3.5 text-base text-[#0F172A] placeholder:text-[#64748B] transition focus:bg-white focus:outline-none focus:ring-3 ${
                      inlineErrors.email
                        ? "border-red-300 focus:border-[#DC2626] focus:ring-red-100"
                        : "border-slate-300/80 focus:border-[#2563EB] focus:ring-[#DCEEFF]/80"
                    }`}
                  />
                </div>
                {inlineErrors.email ? (
                  <p id="err-email" role="alert" className="mt-1 text-xs font-medium text-[#DC2626]">
                    {inlineErrors.email}
                  </p>
                ) : null}
              </motion.div>
            ) : null}

            {mode !== "forgot-password" ? (
              <motion.div {...fadeSlide(0.18)}>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-bold text-[#0F172A]"
                  >
                    Password
                  </label>
                  {mode === "login" ? (
                    <Link
                      href="/forgot-password"
                      className="inline-flex min-h-[28px] items-center text-xs font-semibold text-[#2563EB] hover:underline"
                    >
                      Forgot password?
                    </Link>
                  ) : null}
                </div>
                <div className="relative mt-1.5">
                  <Lock
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#475569]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    required
                    value={password}
                    aria-invalid={Boolean(inlineErrors.password)}
                    aria-describedby={inlineErrors.password ? "err-password" : undefined}
                    onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      mode === "login" ? "Enter your password" : "Create password (8+ chars)"
                    }
                    className={`min-h-[48px] w-full rounded-xl border bg-white/85 pl-10 pr-12 text-base text-[#0F172A] placeholder:text-[#64748B] transition focus:bg-white focus:outline-none focus:ring-3 ${
                      inlineErrors.password
                        ? "border-red-300 focus:border-[#DC2626] focus:ring-red-100"
                        : "border-slate-300/80 focus:border-[#2563EB] focus:ring-[#DCEEFF]/80"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-1.5 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[#475569] transition hover:bg-slate-100 hover:text-[#0F172A] focus-visible:outline-2 focus-visible:outline-[#2563EB]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>

                {inlineErrors.password ? (
                  <p id="err-password" role="alert" className="mt-1 text-xs font-medium text-[#DC2626]">
                    {inlineErrors.password}
                  </p>
                ) : null}

                {/* Password Strength Meter (Signup & Reset Password) */}
                {(mode === "signup" || mode === "reset-password") && password.length > 0 ? (
                  <div className="mt-2.5 space-y-1.5" aria-live="polite">
                    <div className="grid grid-cols-4 gap-1.5">
                      {[1, 2, 3, 4].map((level) => (
                        <span
                          key={level}
                          className={`h-1.5 rounded-full transition-colors duration-200 ${
                            passwordStrength.score >= level
                              ? strengthColors[passwordStrength.score]
                              : "bg-slate-200"
                          }`}
                        />
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className={`font-semibold ${strengthTextColors[passwordStrength.score]}`}>
                        Strength: {passwordStrength.label}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 text-[#475569]">
                        <span
                          className={`inline-flex items-center gap-1 ${
                            passwordStrength.hasMinLength ? "font-semibold text-[#059669]" : ""
                          }`}
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                          8+ chars
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 ${
                            passwordStrength.hasLetterAndNumber
                              ? "font-semibold text-[#059669]"
                              : ""
                          }`}
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                          Letter &amp; number
                        </span>
                      </div>
                    </div>
                  </div>
                ) : null}
              </motion.div>
            ) : null}

            {mode === "reset-password" ? (
              <div className="ss-auth-stagger" style={delayStyle(160)}>
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-bold text-[#0F172A]"
                >
                  Confirm Password
                </label>
                <div className="relative mt-1.5">
                  <Lock
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#475569]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-confirm-password"
                    name="confirmPassword"
                    type={showConfirmPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    aria-invalid={Boolean(inlineErrors.confirmPassword)}
                    aria-describedby={inlineErrors.confirmPassword ? "err-confirm-password" : undefined}
                    onBlur={() => setTouched((prev) => ({ ...prev, confirmPassword: true }))}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className={`min-h-[48px] w-full rounded-xl border bg-white/85 pl-10 pr-12 text-base text-[#0F172A] placeholder:text-[#64748B] transition focus:bg-white focus:outline-none focus:ring-3 ${
                      inlineErrors.confirmPassword
                        ? "border-red-300 focus:border-[#DC2626] focus:ring-red-100"
                        : "border-slate-300/80 focus:border-[#2563EB] focus:ring-[#DCEEFF]/80"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={
                      showConfirmPassword ? "Hide confirm password" : "Show confirm password"
                    }
                    className="absolute right-1.5 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[#475569] transition hover:bg-slate-100 hover:text-[#0F172A]"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {inlineErrors.confirmPassword ? (
                  <p id="err-confirm-password" role="alert" className="mt-1 text-xs font-medium text-[#DC2626]">
                    {inlineErrors.confirmPassword}
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* Optional GDPR Analytics Consent (Opt-in only) */}
            {(mode === "login" || mode === "signup") ? (
              <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-xs text-[#334155]">
                <input
                  type="checkbox"
                  checked={analyticsConsent}
                  onChange={(e) => setAnalyticsConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[#2563EB]"
                />
                <span>
                  Optional: Allow anonymous product usage analytics to help improve ShortSuite.
                </span>
              </label>
            ) : null}

            <motion.div {...fadeSlide(0.22)}>
              <motion.button
                whileHover={prefersReducedMotion ? undefined : { y: -2, scale: 1.005 }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
                type="submit"
                disabled={submitting}
                className="ss-gradient-bg ss-pill-glow inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full px-5 text-base font-semibold text-white transition-opacity duration-200 hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] disabled:opacity-65"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{submitting ? "Please wait..." : submitLabel}</span>
              </motion.button>
            </motion.div>
          </form>

          {/* Trust & Legal Strip */}
          <div className="mt-5 flex flex-col items-center gap-2 text-center text-xs text-[#475569]">
            <div className="inline-flex items-center gap-1.5 font-semibold text-[#0F172A]">
              <ShieldCheck className="h-4 w-4 text-[#059669]" aria-hidden="true" />
              <span>Data encrypted, secure auth</span>
            </div>
            <p className="text-[11px] leading-relaxed">
              Protected by HttpOnly cookies &amp; Row-Level Security. View our{" "}
              <Link href="/privacy" className="font-semibold text-[#2563EB] hover:underline">
                Privacy Policy
              </Link>{" "}
              and{" "}
              <Link href="/terms" className="font-semibold text-[#2563EB] hover:underline">
                Terms
              </Link>
              .
            </p>
          </div>
        </div>
      )}

      {/* Smooth Navigation Footer Links */}
      <div className="mt-5 border-t border-slate-300/60 pt-4 text-center text-xs text-[#334155]">
        {mode === "login" ? (
          <p>
            Don&apos;t have an account?{" "}
            <Link href="/signup" className="font-bold text-[#2563EB] hover:underline">
              Get started free
            </Link>
          </p>
        ) : mode === "signup" ? (
          <p>
            Already have an account?{" "}
            <Link href="/login" className="font-bold text-[#2563EB] hover:underline">
              Sign in
            </Link>
          </p>
        ) : (
          <p>
            Remembered your password?{" "}
            <Link href="/login" className="font-bold text-[#2563EB] hover:underline">
              Back to Sign In
            </Link>
          </p>
        )}
      </div>
    </motion.div>
  );
}
