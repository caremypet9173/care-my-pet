import { escapeHtml } from "./recovery-crypto.mjs";

export const DEFAULT_APP_ORIGIN = "https://caremypet.pl";
export const MAX_PILOT_WELCOME_BATCH = 50;

const PILOT_EMAIL_PATTERN =
  /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const CONTROL_CHARS_PATTERN = /[\r\n\0]/;
const NON_DELIVERABLE_TEST_DOMAIN_PATTERN =
  /@([^@]+\.)?(internal|invalid|localhost|test)$/i;

/**
 * Normalizes a pilot email locale to "pl" | "en", returning fallback when unset/invalid.
 * @template {string | null} T
 * @param {unknown} rawLocale
 * @param {T} [fallback]
 * @returns {"pl" | "en" | T}
 */
export function normalizePilotLocale(rawLocale, fallback = /** @type {any} */ ("pl")) {
  if (typeof rawLocale === "string") {
    const normalized = rawLocale.trim().toLowerCase();
    if (normalized === "pl" || normalized === "en") {
      return normalized;
    }
  }
  return fallback;
}

/**
 * Detects reserved/non-deliverable test email domains so automated tests never trigger SMTP bounces.
 * @param {unknown} rawEmail
 * @returns {boolean}
 */
export function isNonDeliverableTestEmail(rawEmail) {
  if (typeof rawEmail !== "string") return false;
  return NON_DELIVERABLE_TEST_DOMAIN_PATTERN.test(rawEmail.trim().toLowerCase());
}

/**
 * @param {number} count
 */
function formatPetsCountPl(count) {
  const abs = Math.abs(count);
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (abs === 1) return "1 pupil";
  if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) {
    return `${abs} pupile`;
  }
  return `${abs} pupili`;
}

/**
 * Resolves a safe public origin for Care My Pet links in emails.
 * @param {string | undefined} rawSiteUrl
 * @param {string | undefined} rawAppUrl
 * @returns {string}
 */
export function resolveAppOrigin(rawSiteUrl, rawAppUrl) {
  for (const candidate of [rawSiteUrl, rawAppUrl]) {
    if (typeof candidate !== "string") continue;
    const trimmed = candidate.trim();
    if (!trimmed || CONTROL_CHARS_PATTERN.test(trimmed)) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.origin;
      }
    } catch {
      // ignore invalid URL and fall back
    }
  }
  return DEFAULT_APP_ORIGIN;
}

/**
 * Normalizes, validates, and deduplicates recipient email addresses for pilot welcome emails.
 * @param {unknown} rawInput
 * @param {number} [maxBatch]
 * @returns {{ valid: string[]; invalid: string[]; truncated: boolean }}
 */
export function normalizePilotWelcomeEmails(
  rawInput,
  maxBatch = MAX_PILOT_WELCOME_BATCH,
) {
  const list = Array.isArray(rawInput)
    ? rawInput
    : typeof rawInput === "string"
      ? [rawInput]
      : [];

  const valid = [];
  const invalid = [];
  const seen = new Set();
  let truncated = false;

  for (const item of list) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;

    if (CONTROL_CHARS_PATTERN.test(trimmed)) {
      invalid.push(trimmed.replace(/[\r\n\0]+/g, " "));
      continue;
    }

    const normalized = trimmed.toLowerCase();
    if (
      normalized.length < 3 ||
      normalized.length > 254 ||
      !PILOT_EMAIL_PATTERN.test(normalized)
    ) {
      invalid.push(trimmed);
      continue;
    }

    if (seen.has(normalized)) continue;
    if (valid.length >= maxBatch) {
      truncated = true;
      continue;
    }
    seen.add(normalized);
    valid.push(normalized);
  }

  return { valid, invalid, truncated };
}

/**
 * Builds the subject, registration CTA URL, and email card payload for a pilot welcome email.
 * @param {{ email: string; locale?: "pl" | "en"; appOrigin?: string }} params
 */
export function buildPilotWelcomeEmailContent(params) {
  const locale = params.locale === "en" ? "en" : "pl";
  const origin = resolveAppOrigin(params.appOrigin, undefined);
  const registerUrl = `${origin}/${locale}/register`;
  const safeEmail = escapeHtml(params.email.trim().toLowerCase());

  if (locale === "en") {
    return {
      subject: "Care My Pet — your closed pilot access is now active",
      registerUrl,
      card: {
        locale: "en",
        subtitle: "Digital health record for your pets",
        badge: "Pilot invitation",
        heading: "Welcome to the Care My Pet closed pilot!",
        paragraphs: [
          `Your email address (<strong>${safeEmail}</strong>) has been added to the invited caregivers list. You can now create your account and start using the app.`,
          `<strong>How to get started in 2 minutes:</strong><br/>1. Click the button below to open the registration page.<br/>2. Choose <strong>Continue with Google</strong> (if this is your Google account) or enter your email address to receive a one-time activation link and set a password (min. 12 characters).<br/>3. Add your pet's profile and upload your first lab results (PDF or photo) — we will extract the values for you to review before saving.`,
          `Inside the pilot you can maintain pet health records, track lab trends and vitals (weight, blood pressure, glucose, temperature), manage medications and upcoming visits with reminders, use the AI assistant, and share records with co-caregivers or your vet.`,
          `We would love your feedback, ideas, and bug reports — use the pilot feedback button inside the app or simply reply to this email.`,
        ],
        cta: {
          label: "Create your Care My Pet account",
          url: registerUrl,
        },
        footerNote:
          "You are receiving this email because your address was invited to the Care My Pet closed pilot.",
      },
    };
  }

  return {
    subject: "Care My Pet — Twój dostęp do zamkniętego pilotażu jest już aktywny",
    registerUrl,
    card: {
      locale: "pl",
      subtitle: "Cyfrowa kartoteka zdrowia Twoich pupili",
      badge: "Zaproszenie do pilotażu",
      heading: "Witamy w zamkniętym pilotażu Care My Pet!",
      paragraphs: [
        `Twój adres e-mail (<strong>${safeEmail}</strong>) został dodany do listy zaproszonych opiekunów. Możesz już założyć swoje konto i zacząć korzystać z aplikacji.`,
        `<strong>Jak zacząć w 2 minuty:</strong><br/>1. Kliknij przycisk poniżej, aby przejść do strony rejestracji.<br/>2. Wybierz <strong>Kontynuuj z Google</strong> (jeśli to Twoje konto Google) albo podaj swój adres e-mail, aby otrzymać jednorazowy link aktywacyjny i ustalić hasło (min. 12 znaków).<br/>3. Dodaj profil swojego pupila i wgraj pierwsze wyniki badań (PDF lub zdjęcie) — odczytamy parametry za Ciebie i pokażemy je do zatwierdzenia przed zapisem.`,
        `W pilotażu czekają na Ciebie m.in. kartoteki pupili z analizą trendów wyników badań, historia wizyt i szczepień, pomiary życiowe (waga, ciśnienie, glukoza, temperatura), harmonogram leków, terminarz z przypomnieniami, asystent AI oraz bezpieczne udostępnianie kartoteki współopiekunom i weterynarzowi.`,
        `Będziemy wdzięczni za każdą uwagę, pomysł lub zgłoszenie błędu — w aplikacji znajdziesz przycisk do szybkiego przesyłania opinii, możesz też po prostu odpisać na tę wiadomość.`,
      ],
      cta: {
        label: "Załóż konto w Care My Pet",
        url: registerUrl,
      },
      footerNote:
        "Otrzymujesz tę wiadomość, ponieważ Twój adres został zaproszony do zamkniętego pilotażu Care My Pet.",
    },
  };
}

/**
 * Builds the subject, demo CTA URL, and email card payload for a waitlist signup confirmation email.
 * @param {{ email: string; petsCount?: number; locale?: "pl" | "en"; appOrigin?: string }} params
 */
export function buildWaitlistConfirmationEmailContent(params) {
  const locale = normalizePilotLocale(params.locale, "pl");
  const origin = resolveAppOrigin(params.appOrigin, undefined);
  const demoUrl = `${origin}/${locale}/demo/luna`;
  const safeEmail = escapeHtml(params.email.trim().toLowerCase());
  const rawCount = Number(params.petsCount ?? 1);
  const petsCount =
    Number.isFinite(rawCount) && rawCount >= 1 && rawCount <= 50
      ? Math.floor(rawCount)
      : 1;

  if (locale === "en") {
    const petsSummary = petsCount === 1 ? "1 pet" : `${petsCount} pets`;
    return {
      subject: "Care My Pet — pilot waitlist confirmation",
      demoUrl,
      card: {
        locale: "en",
        subtitle: "Digital health record for your pets",
        badge: "Waitlist confirmed",
        heading: "Thank you for joining the Care My Pet pilot waitlist!",
        paragraphs: [
          `We have saved your email address (<strong>${safeEmail}</strong>) on the Care My Pet closed pilot waitlist (${petsSummary}).`,
          `We open access gradually in batches. As soon as a spot opens up and your address is activated, we will send you a separate welcome email with your registration link.`,
          `In the meantime, you can explore our interactive demo record and see how Care My Pet keeps lab results, visits, and medications organized.`,
        ],
        cta: {
          label: "Explore the live demo",
          url: demoUrl,
        },
        footerNote:
          "You are receiving this email because this address was submitted to the Care My Pet pilot waitlist. If this wasn't you, you can safely ignore this message.",
      },
    };
  }

  const petsSummary = formatPetsCountPl(petsCount);
  return {
    subject: "Care My Pet — potwierdzenie zapisu na listę oczekujących pilotażu",
    demoUrl,
    card: {
      locale: "pl",
      subtitle: "Cyfrowa kartoteka zdrowia Twoich pupili",
      badge: "Lista oczekujących",
      heading: "Dziękujemy za zapis na pilotaż Care My Pet!",
      paragraphs: [
        `Potwierdzamy zapis adresu <strong>${safeEmail}</strong> na listę oczekujących zamkniętego pilotażu Care My Pet (${petsSummary}).`,
        `Dostęp otwieramy stopniowo w kolejnych turach. Gdy tylko zwolni się miejsce i aktywujemy Twój adres, wyślemy osobną wiadomość powitalną z linkiem do założenia konta.`,
        `W międzyczasie możesz zobaczyć interaktywną kartotekę pokazową i sprawdzić, jak Care My Pet pomaga uporządkować badania, wizyty i leki pupili.`,
      ],
      cta: {
        label: "Zobacz demo aplikacji",
        url: demoUrl,
      },
      footerNote:
        "Otrzymujesz tę wiadomość, ponieważ ten adres został zapisany na listę oczekujących pilotażu Care My Pet. Jeśli to nie Ty, możesz zignorować tego e-maila.",
    },
  };
}
