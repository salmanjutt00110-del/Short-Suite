import { Suspense } from "react";
import { createPageMetadata } from "@/lib/metadata";
import { AuthExperienceLayout } from "@/components/AuthExperienceLayout";
import { AuthFormClient } from "@/components/AuthFormClient";
import { getGoogleOAuthStatus, isSupabaseConfigured } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata = createPageMetadata(
  "Reset Password",
  "Set a new password after opening your ShortSuite recovery verification link.",
  "/reset-password"
);

export default async function ResetPasswordPage() {
  const supabaseConfigured = isSupabaseConfigured();
  const googleOAuthStatus = await getGoogleOAuthStatus();

  return (
    <AuthExperienceLayout mode="reset-password">
      <Suspense
        fallback={
          <div className="h-80 w-full animate-pulse rounded-[28px] bg-white/80" />
        }
      >
        <AuthFormClient
          mode="reset-password"
          supabaseConfigured={supabaseConfigured}
          googleOAuthStatus={googleOAuthStatus}
          isDevelopment={process.env.NODE_ENV === "development"}
        />
      </Suspense>
    </AuthExperienceLayout>
  );
}
