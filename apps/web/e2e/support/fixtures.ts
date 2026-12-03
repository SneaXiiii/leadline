import { test as base, expect, type Page } from "@playwright/test";
import { createAccount, deleteAccount, type Account } from "./accounts.ts";

/** `test` with an `account`: a fresh admin in their own workspace, deleted after the test. */
export const test = base.extend<{ account: Account }>({
  // Playwright reads a fixture's dependencies from this destructuring, so it must be a pattern.
  // eslint-disable-next-line no-empty-pattern
  account: async ({}, use) => {
    const account = await createAccount("admin");
    await use(account);
    await deleteAccount(account);
  },
});

export { expect };

export async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByTestId("signed-in-as")).toBeVisible();
}
