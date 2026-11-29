import test from "node:test";
import assert from "node:assert/strict";
import { parseAuthConfirmParams } from "../src/lib/safe-redirect.ts";

test("parseAuthConfirmParams parses clean email activation link and defaults to /app/set-password", () => {
  const url = new URL(
    "https://caremypet.pl/pl/auth/confirm?token_hash=pkce_abc123&type=email",
  );
  assert.deepEqual(parseAuthConfirmParams(url.searchParams), {
    tokenHash: "pkce_abc123",
    type: "email",
    nextPath: "/app/set-password",
  });
});

test("parseAuthConfirmParams recovers malformed double-question-mark link from existing emails", () => {
  const url = new URL(
    "https://caremypet.pl/pl/auth/confirm?next=%2Fapp%2Fset-password?token_hash=pkce_66ac86325083df691f4ebc3fe58ee9bb14df3277e95e03aefcd186fc&type=email",
  );
  assert.deepEqual(parseAuthConfirmParams(url.searchParams), {
    tokenHash: "pkce_66ac86325083df691f4ebc3fe58ee9bb14df3277e95e03aefcd186fc",
    type: "email",
    nextPath: "/app/set-password",
  });
});

test("parseAuthConfirmParams preserves explicit safe next path and rejects open redirects", () => {
  const safe = new URL(
    "https://caremypet.pl/en/auth/confirm?token_hash=hash_1&type=email&next=%2Fapp%2Fhousehold",
  );
  assert.deepEqual(parseAuthConfirmParams(safe.searchParams), {
    tokenHash: "hash_1",
    type: "email",
    nextPath: "/app/household",
  });

  const unsafe = new URL(
    "https://caremypet.pl/pl/auth/confirm?next=https%3A%2F%2Fevil.example%2Fphish?token_hash=hash_2&type=email",
  );
  assert.deepEqual(parseAuthConfirmParams(unsafe.searchParams), {
    tokenHash: "hash_2",
    type: "email",
    nextPath: "/app/set-password",
  });
});

test("parseAuthConfirmParams defaults recovery links to /app/set-password?mode=recovery", () => {
  const url = new URL(
    "https://caremypet.pl/pl/auth/confirm?token_hash=pkce_rec123&type=recovery",
  );
  assert.deepEqual(parseAuthConfirmParams(url.searchParams), {
    tokenHash: "pkce_rec123",
    type: "recovery",
    nextPath: "/app/set-password?mode=recovery",
  });
});

test("parseAuthConfirmParams rejects unknown OTP types", () => {
  const invalid = new URL(
    "https://caremypet.pl/pl/auth/confirm?token_hash=hash_3&type=unknown",
  );
  assert.deepEqual(parseAuthConfirmParams(invalid.searchParams), {
    tokenHash: "hash_3",
    type: null,
    nextPath: "/app",
  });
});
