import { expect, type Page } from "@playwright/test";

/** Signs in through the dev login as a seeded user. */
export async function signInAs(page: Page, email: string) {
  await page.goto("/login");
  await page.getByRole("button", { name: email }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

/** The number in "5,000 leads" above the lead list. */
export async function leadCount(page: Page): Promise<number> {
  const text = await page.getByTestId("lead-count").innerText();
  return Number(text.replace(/[^\d]/g, ""));
}

/** Waits until the lead list has finished loading the rows on screen. */
export async function listSettled(page: Page) {
  await expect(page.getByText("Loading…")).toHaveCount(0);
  await expect(page.locator('[role="row"][data-loaded="false"]')).toHaveCount(0);
}
