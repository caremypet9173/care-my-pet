import { getLocale } from "next-intl/server";
import { SetPasswordForm } from "@/features/auth/set-password-form";
import { authMessages } from "@/features/auth/messages";
import { Container } from "@/components/layout/container";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const [locale, { mode }] = await Promise.all([getLocale(), searchParams]);
  const t = authMessages[locale];
  return {
    title: mode === "recovery" ? t.resetPasswordTitle : t.setPassword,
    robots: { index: false, follow: false },
  };
}

export default async function SetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const { mode } = await searchParams;
  return (
    <Container className="pets-page" style={{ maxWidth: "28rem", margin: "3rem auto" }}>
      <SetPasswordForm mode={mode === "recovery" ? "recovery" : "setup"} />
    </Container>
  );
}
