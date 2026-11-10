import { expect, test, type Page } from "@playwright/test";

// Wipes and reloads all data, so it runs on its own after every other spec has finished
// (the "destructive" project in playwright.config.ts). It ends on the default seed.

async function reseed(page: Page, leads: number, reps: number) {
  await page.goto("/login");
  await page.getByRole("button", { name: "admin@leadline.test" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await page.goto("/dev");
  await page.getByLabel("Leads").fill(String(leads));
  await page.getByLabel("Reps").fill(String(reps));
  await page.getByRole("button", { name: "Reset and reseed" }).click();
  // The form goes back to its defaults once the reseed has finished and the page has refreshed.
  await expect(page.getByLabel("Leads")).toHaveValue("5000", { timeout: 60_000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
}

test("reset and reseed replaces the data, and the admin stays signed in", async ({ page }) => {
  test.setTimeout(180_000);

  await reseed(page, 200, 2);
  await expect(page.getByRole("button", { name: "rep2@leadline.test" })).toBeVisible();
  await expect(page.getByRole("button", { name: "rep3@leadline.test" })).toHaveCount(0);

  await reseed(page, 5000, 5);
  await expect(page.getByRole("button", { name: "rep5@leadline.test" })).toBeVisible();
});
