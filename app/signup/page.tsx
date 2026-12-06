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
  "Create Account",
  "Get started free on ShortSuite — AI Faceless Shorts Generator — using Google or Email.",
  "/signup"
);

export default async function SignupPage(props: {
  searchParams: Promise<{ redirectTo?: string; next?: string }>;
}) {
  const [params, { supabaseConfigured, user }, googleOAuthStatus] = await Promise.all([
    props.searchParams,
    getServerAuthContext(),
    getGoogleOAuthStatus(),
  ]);

  if (user) {
    redirect(sanitizeRedirectPath(params.redirectTo ?? params.next, "/create"));
  }

  return (
    <AuthExperienceLayout mode="signup">
      <Suspense
        fallback={
          <div className="ss-glass-panel h-[480px] w-full animate-pulse rounded-[28px]" />
        }
      >
        <AuthFormClient
          mode="signup"
          supabaseConfigured={supabaseConfigured}
          googleOAuthStatus={googleOAuthStatus}
        />
      </Suspense>
    </AuthExperienceLayout>
  );
}
