import { getLocale } from "next-intl/server";
import { AuthShell } from "@/features/auth/auth-shell";
import { ForgotPasswordForm } from "@/features/auth/forgot-password-form";
import { authMessages } from "@/features/auth/messages";
import { getSupabaseConfig } from "@/lib/supabase/config";

export async function generateMetadata() {
  return {
    title: authMessages[await getLocale()].forgotPasswordTitle,
    robots: { index: false, follow: false },
  };
}

export default function ForgotPasswordPage() {
  return (
    <AuthShell>
      <ForgotPasswordForm configured={!!getSupabaseConfig()} />
    </AuthShell>
  );
}
