/**
 * Validates that a redirect target is a strictly relative, same-origin path.
 * Blocks protocol-relative URLs ("//evil.com"), backslash bypasses ("/\evil.com"),
 * embedded schemes ("https://", "javascript:"), and control characters ("\r", "\n").
 */
export function sanitizeRelativePath(
  raw: string | null | undefined,
  fallback = "/app",
): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith("/")) return fallback;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return fallback;
  if (/[\r\n\t\\]/.test(trimmed)) return fallback;
  // Strip any leading locale prefix (/pl/ or /en/) so localized routers don't double-prefix
  const withoutLocale = trimmed.replace(/^\/(?:pl|en)(?=\/|$)/, "") || "/";
  if (withoutLocale.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(withoutLocale.slice(1))) {
    return fallback;
  }
  return withoutLocale;
}

export const VALID_CONFIRM_OTP_TYPES = [
  "email",
  "magiclink",
  "signup",
  "invite",
  "recovery",
] as const;

export type ConfirmOtpType = (typeof VALID_CONFIRM_OTP_TYPES)[number];

export interface ParsedAuthConfirmParams {
  tokenHash: string | null;
  type: ConfirmOtpType | null;
  nextPath: string;
}

function isValidConfirmType(value: string | null): value is ConfirmOtpType {
  return (
    value !== null &&
    (VALID_CONFIRM_OTP_TYPES as readonly string[]).includes(value)
  );
}

/**
 * Parses `token_hash`, `type`, and safe `next` redirect path from `/auth/confirm`
 * query parameters. Also recovers malformed links produced when an email template
 * appends `?token_hash=...` onto a `RedirectTo` that already contained `?next=...`
 * (e.g. `?next=%2Fapp%2Fset-password?token_hash=pkce_...&type=email`).
 */
export function parseAuthConfirmParams(
  searchParams: URLSearchParams,
): ParsedAuthConfirmParams {
  let tokenHash = searchParams.get("token_hash")?.trim() || null;
  let rawType = searchParams.get("type")?.trim() || null;
  let rawNext = searchParams.get("next");

  if ((!tokenHash || !rawType) && rawNext && rawNext.includes("?")) {
    const qIndex = rawNext.indexOf("?");
    const baseNext = rawNext.slice(0, qIndex);
    const embedded = new URLSearchParams(rawNext.slice(qIndex + 1));
    let extracted = false;

    if (!tokenHash) {
      const embeddedHash = embedded.get("token_hash")?.trim();
      if (embeddedHash) {
        tokenHash = embeddedHash;
        embedded.delete("token_hash");
        extracted = true;
      }
    }

    if (!rawType) {
      const embeddedType = embedded.get("type")?.trim();
      if (embeddedType) {
        rawType = embeddedType;
        embedded.delete("type");
        extracted = true;
      }
    }

    if (extracted) {
      const remaining = embedded.toString();
      rawNext = remaining ? `${baseNext}?${remaining}` : baseNext;
    }
  }

  const type = isValidConfirmType(rawType) ? rawType : null;
  const defaultNext =
    type === "recovery"
      ? "/app/set-password?mode=recovery"
      : type === "email" || type === "signup" || type === "magiclink"
        ? "/app/set-password"
        : "/app";
  const nextPath = sanitizeRelativePath(rawNext, defaultNext);

  return { tokenHash, type, nextPath };
}
