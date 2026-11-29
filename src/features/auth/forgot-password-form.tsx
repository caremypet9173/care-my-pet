"use client";

import { useRef, useState, type FormEvent } from "react";
import { useLocale } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { authMessages } from "./messages";
import {
  IconArrowLeft,
  IconArrowRight,
  IconAlertCircle,
  IconMailCheck,
} from "@tabler/icons-react";

export function ForgotPasswordForm({ configured }: { configured: boolean }) {
  const locale = useLocale();
  const t = authMessages[locale];
  const pl = locale === "pl";
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const messageRef = useRef<HTMLDivElement>(null);

  function showError(message: string) {
    setError(message);
    requestAnimationFrame(() => messageRef.current?.focus());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const fields = new FormData(event.currentTarget);
    const email = String(fields.get("email") ?? "").trim().toLowerCase();
    if (!email) return;

    setBusy(true);
    setError("");

    try {
      const supabase = createClient();
      const redirectTo = `${window.location.origin}/${locale}/auth/confirm`;
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        email,
        { redirectTo },
      );

      if (resetError) {
        showError(resetError.status === 429 ? t.rateLimit : t.failed);
      } else {
        setSent(true);
      }
    } catch {
      showError(t.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-content">
      <div className="auth-form-heading">
        {sent ? (
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              marginBottom: ".5rem",
              color: "#164d34",
            }}
          >
            <IconMailCheck size={28} aria-hidden="true" />
          </div>
        ) : null}
        <h1>{sent ? t.checkEmail : t.forgotPasswordTitle}</h1>
        <p>{sent ? t.forgotPasswordSent : t.forgotPasswordIntro}</p>
      </div>

      {!configured ? <p role="status">{t.unavailable}</p> : null}

      {error ? (
        <div
          className="auth-message auth-alert is-error"
          role="alert"
          tabIndex={-1}
          ref={messageRef}
        >
          <div className="auth-alert-icon" aria-hidden="true">
            <IconAlertCircle size={22} />
          </div>
          <div className="auth-alert-body">
            <strong>
              {pl ? "Nie udało się wykonać akcji" : "Action failed"}
            </strong>
            <p>{error}</p>
          </div>
        </div>
      ) : null}

      {!sent ? (
        <form onSubmit={submit} className="auth-form">
          <label htmlFor="forgot-email">{t.email}</label>
          <input
            id="forgot-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            disabled={busy}
            placeholder={
              pl ? "np. twoj.email@gmail.com" : "e.g. your.email@example.com"
            }
          />

          <Button type="submit" loading={busy} disabled={!configured}>
            {t.forgotPasswordSubmit}
            <IconArrowRight size={16} aria-hidden="true" />
          </Button>
        </form>
      ) : null}

      <p className="auth-back-link">
        <Link href="/login">
          <IconArrowLeft size={16} aria-hidden="true" />
          {t.backToLogin}
        </Link>
      </p>
    </div>
  );
}
