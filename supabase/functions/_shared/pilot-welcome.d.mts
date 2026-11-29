export declare const DEFAULT_APP_ORIGIN: string;
export declare const MAX_PILOT_WELCOME_BATCH: number;

export type PilotLocale = "pl" | "en";

export declare function normalizePilotLocale<T extends string | null = PilotLocale>(
  rawLocale: unknown,
  fallback?: T,
): PilotLocale | T;

export declare function isNonDeliverableTestEmail(rawEmail: unknown): boolean;

export declare function resolveAppOrigin(
  rawSiteUrl: string | undefined,
  rawAppUrl: string | undefined,
): string;

export declare function normalizePilotWelcomeEmails(
  rawInput: unknown,
  maxBatch?: number,
): {
  valid: string[];
  invalid: string[];
  truncated: boolean;
};

export interface PilotWelcomeCardPayload {
  locale: PilotLocale;
  subtitle: string;
  badge: string;
  heading: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  footerNote: string;
}

export declare function buildPilotWelcomeEmailContent(params: {
  email: string;
  locale?: PilotLocale;
  appOrigin?: string;
}): {
  subject: string;
  registerUrl: string;
  card: PilotWelcomeCardPayload;
};

export declare function buildWaitlistConfirmationEmailContent(params: {
  email: string;
  petsCount?: number;
  locale?: PilotLocale;
  appOrigin?: string;
}): {
  subject: string;
  demoUrl: string;
  card: PilotWelcomeCardPayload;
};
