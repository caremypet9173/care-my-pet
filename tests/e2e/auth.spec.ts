import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("registration rejects email not on pilot whitelist and opens pre-filled waitlist modal", async ({ page }) => {
  await page.route("**/rest/v1/rpc/check_pilot_access*", async (route) => {
    await route.fulfill({
      json: { eligible: false, has_account: false, reason: "not_whitelisted" },
    });
  });
  await page.goto("/pl/register");
  await page.getByLabel("Adres e-mail").fill("uninvited@example.com");
  await page.getByRole("button", { name: "Wyślij link aktywacyjny", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Trwa zamknięty pilotaż CareMyPet",
  );
  await expect(page.getByRole("main").locator('a[href^="mailto:"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Zapisz się na listę oczekujących →" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Twój adres e-mail *")).toHaveValue("uninvited@example.com");
  await expect(dialog.getByRole("button", { name: "Polski (PL)" })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("button", { name: "English (EN)" })).toHaveAttribute("aria-pressed", "false");
  await dialog.getByRole("button", { name: "Zamknij" }).click();
  await expect(dialog).toHaveCount(0);
});

test("pilot_restricted login alert offers only accessible waitlist modal without email link", async ({ page }) => {
  await page.goto("/pl/login?error=pilot_restricted");
  await page.getByRole("button", { name: "Rozumiem", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Trwa zamknięty pilotaż CareMyPet",
  );
  await expect(page.getByRole("main").locator('a[href^="mailto:"]')).toHaveCount(0);
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "Zapisz się na listę oczekujących →" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Polski (PL)" })).toHaveAttribute("aria-pressed", "true");
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
});

test("email registration sends activation link for eligible pilot email", async ({ page }) => {
  await page.route("**/rest/v1/rpc/check_pilot_access*", async (route) => {
    await route.fulfill({ json: { eligible: true, has_account: false } });
  });
  let otpCalled = false;
  let otpRedirectTo = "";
  await page.route("**/auth/v1/otp*", async (route) => {
    otpCalled = true;
    const reqUrl = new URL(route.request().url());
    otpRedirectTo = reqUrl.searchParams.get("redirect_to") ?? "";
    const body = route.request().postDataJSON();
    expect(body.email).toBe("tester@example.com");
    await route.fulfill({ json: {} });
  });
  await page.goto("/en/register");
  await page.getByLabel("Email address").fill("tester@example.com");
  await page.getByRole("button", { name: "Send activation link", exact: true }).click();
  await expect.poll(() => otpCalled).toBe(true);
  expect(otpRedirectTo).toMatch(/\/en\/auth\/confirm$/);
  expect(otpRedirectTo).not.toContain("?");
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await expect(page).toHaveURL(/\/en\/register$/);
});

test("forgot password flow sends clean recovery redirect and is accessible", async ({ page }) => {
  let recoverCalled = false;
  let recoverRedirectTo = "";
  let recoverEmail = "";
  await page.route("**/auth/v1/recover*", async (route) => {
    recoverCalled = true;
    const reqUrl = new URL(route.request().url());
    recoverRedirectTo = reqUrl.searchParams.get("redirect_to") ?? "";
    const body = route.request().postDataJSON();
    recoverEmail = body.email ?? "";
    await route.fulfill({ json: {} });
  });

  await page.goto("/pl/login");
  await page.getByRole("button", { name: "Rozumiem", exact: true }).click();
  await page.getByRole("link", { name: "Nie pamiętasz hasła?" }).click();
  await expect(page).toHaveURL(/\/pl\/forgot-password$/);
  await expect(page.getByRole("heading", { name: "Resetowanie hasła" })).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);

  await page.getByLabel("Adres e-mail").fill("Tester@Example.com");
  await page.getByRole("button", { name: "Wyślij link do resetu hasła", exact: true }).click();
  await expect.poll(() => recoverCalled).toBe(true);
  expect(recoverEmail).toBe("tester@example.com");
  expect(recoverRedirectTo).toMatch(/\/pl\/auth\/confirm$/);
  expect(recoverRedirectTo).not.toContain("?");
  await expect(page.getByRole("heading", { name: "Sprawdź skrzynkę e-mail" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Jeśli ten adres e-mail jest powiązany z kontem w Care My Pet");

  await page.setViewportSize({ width: 320, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  recoverCalled = false;
  await page.goto("/en/forgot-password");
  await expect(page.getByRole("heading", { name: "Reset password" })).toBeVisible();
  await page.getByLabel("Email address").fill("user@example.com");
  await page.getByRole("button", { name: "Send password reset link", exact: true }).click();
  await expect.poll(() => recoverCalled).toBe(true);
  expect(recoverRedirectTo).toMatch(/\/en\/auth\/confirm$/);
  expect(recoverRedirectTo).not.toContain("?");
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
});

test("failed login allows retry", async ({ page }) => {
  await page.route("**/auth/v1/token**", route => route.fulfill({ status: 400, json: { code: "invalid_credentials", msg: "Invalid login credentials" } }));
  await page.goto("/pl/login");
  await page.getByLabel("Adres e-mail").fill("test@example.com");
  await page.getByLabel("Hasło", { exact: true }).fill("incorrect-password");
  await page.getByRole("button", { name: "Zaloguj się", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Nie udało się zalogować");
  await expect(page.getByRole("button", { name: "Zaloguj się", exact: true })).toBeEnabled();
});

test("Google uses PKCE and a localized callback", async ({ page }) => {
  let authUrl = "";
  await page.route("**/auth/v1/authorize**", async route => {
    authUrl = route.request().url();
    await route.fulfill({ contentType: "text/html", body: "OAuth test endpoint" });
  });
  await page.goto("/en/register");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect.poll(() => authUrl).not.toBe("");
  const url = new URL(authUrl);
  expect(url.searchParams.get("provider")).toBe("google");
  expect(url.searchParams.get("redirect_to")).toMatch(/\/en\/auth\/callback$/);
  expect(url.searchParams.get("code_challenge_method")).toBe("s256");
  expect(url.searchParams.get("code_challenge")).toBeTruthy();
});

test("auth redirects preserve the browser origin", async ({ request }) => {
  for (const [path, destination] of [
    ["/pl/auth/confirm?type=recovery", "/pl/login?error=confirmation"],
    ["/en/auth/callback?error=access_denied&next=https://example.com", "/en/login?error=callback"],
  ]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toBe(destination);
    expect(response.headers()["cache-control"]).toContain("no-store");
  }
});

test("invalid callbacks stay local and private routes require a verified session", async ({ page }) => {
  await page.goto("/en/auth/callback?error=access_denied&next=https://example.com");
  await expect(page).toHaveURL(/\/en\/login\?error=callback$/);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Could not complete sign-in");
  await page.goto("/pl/auth/confirm?type=recovery&next=https://example.com");
  await expect(page).toHaveURL(/\/pl\/login\?error=confirmation$/);
  await page.goto("/en/app");
  await expect(page).toHaveURL(/\/en\/login$/);
});

test("registration is accessible and fits a narrow screen", async ({ page }, testInfo) => {
  await page.goto("/pl/register");
  await page.getByRole("button", { name: "Rozumiem", exact: true }).click();
  await expect(page.locator(".auth-mode-switch a[aria-current]")).toHaveAttribute("href", "/pl/register");
  await expect(page.getByLabel("Adres e-mail")).toBeVisible();
  await expect(page.getByRole("button", { name: /Apple/i })).toHaveCount(0);
  await page.screenshot({ path: `tmp/auth-register-${testInfo.project.name}.png`, fullPage: true });
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
  await page.locator(".auth-mode-switch").getByRole("link", { name: "Zaloguj się" }).click();
  await expect(page.getByRole("heading", { name: "Witaj z powrotem" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Apple/i })).toHaveCount(0);
  await page.getByLabel("Hasło", { exact: true }).fill("example-password-only");
  await page.getByRole("button", { name: "Pokaż hasło", exact: true }).click();
  await expect(page.getByLabel("Hasło", { exact: true })).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Ukryj hasło", exact: true }).click();
  await page.getByLabel("Hasło", { exact: true }).fill("");
  await page.screenshot({ path: `tmp/auth-login-${testInfo.project.name}.png`, fullPage: true });
  await page.setViewportSize({ width: 320, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
