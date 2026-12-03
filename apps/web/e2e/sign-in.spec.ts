import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

test("sign in, see the app shell, sign out", async ({ page, account }) => {
  await signIn(page, account.email, account.password);

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: account.workspaceName })).toBeVisible();
  await expect(page.getByTestId("signed-in-as")).toContainText(account.fullName);
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);

  // The session is gone: the app sends us back to sign-in.
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("a wrong password is refused with a message", async ({ page, account }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // Filtered by text: Next.js's route announcer is also role="alert".
  await expect(
    page.getByRole("alert").filter({ hasText: "That email and password don't match an account." }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("form errors are shown next to the fields", async ({ page, account: _ }) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await expect(page.getByText("Enter your password.")).toBeVisible();
});

test("after signing in, you land on the page you asked for", async ({ page, account }) => {
  await page.goto("/team");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fteam$/);
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password").fill(account.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/team$/);
  await expect(page.getByRole("heading", { level: 1, name: "Team" })).toBeVisible();
});
