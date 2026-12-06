import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createPageMetadata } from "@/lib/metadata";
import { AuthExperienceLayout } from "@/components/AuthExperienceLayout";
import { AuthFormClient } from "@/components/AuthFormClient";
import { getServerAuthContext } from "@/lib/auth/session";
import { sanitizeRedirectPath } from "@/lib/auth/validation";
import { getGoogleOAuthStatus } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata = createPageMetadata(
  "Sign In",
  "Sign in to ShortSuite — AI Faceless Shorts Generator — with Google or Email.",
  "/login"
);

export default async function LoginPage(props: {
  searchParams: Promise<{ redirectTo?: string; next?: string }>;
}) {
  const [params, { supabaseConfigured, user }, googleOAuthStatus] = await Promise.all([
    props.searchParams,
    getServerAuthContext(),
    getGoogleOAuthStatus(),
  ]);

  if (user) {
    redirect(sanitizeRedirectPath(params.redirectTo ?? params.next, "/dashboard"));
  }

  return (
    <AuthExperienceLayout mode="login">
      <Suspense
        fallback={
          <div className="ss-glass-panel h-[460px] w-full animate-pulse rounded-[28px]" />
        }
      >
        <AuthFormClient
          mode="login"
          supabaseConfigured={supabaseConfigured}
          googleOAuthStatus={googleOAuthStatus}
        />
      </Suspense>
    </AuthExperienceLayout>
  );
}
