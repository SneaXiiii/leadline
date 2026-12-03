import { expect, test } from "@playwright/test";

// Needs the worker running; Playwright starts it (see playwright.config.ts).
test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "manager@leadline.test" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await page.getByRole("link", { name: "Dev tools" }).click();
  await expect(page.getByRole("heading", { name: "Dev tools" })).toBeVisible();
});

test("a test job fails once, is retried, and shows as completed in the panel", async ({ page }) => {
  await page.getByRole("button", { name: "Run a job that fails once" }).click();
  // The newest test job. Other specs queue import jobs at the same time, so it is found by name.
  const newest = page.getByRole("row").filter({ hasText: "dev.test" }).first();
  await expect(newest).toBeVisible();

  // The worker picks it up within a couple of seconds; refresh until it is done.
  await expect(async () => {
    await page.getByRole("button", { name: "Refresh" }).click();
    await expect(newest).toContainText("completed", { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await expect(newest.getByRole("cell").nth(2)).toHaveText("1");
  await expect(newest).toContainText('{"ok":true,"attempts":2}');
});

test("the clock moves forward and goes back to real time", async ({ page }) => {
  const appTime = page.getByTestId("app-time");
  await page.getByRole("button", { name: "Back to real time" }).click();
  await expect(appTime).toContainText("Showing real time.");

  await page.getByRole("button", { name: "+1 hour" }).click();
  await expect(appTime).toContainText("Ahead of real time by 1 h.");
  await page.getByRole("button", { name: "+10 min" }).click();
  await expect(appTime).toContainText("Ahead of real time by 1 h 10 min.");

  await page.getByRole("button", { name: "Back to real time" }).click();
  await expect(appTime).toContainText("Showing real time.");
});

test("a feature flag switches on and off for the workspace", async ({ page }) => {
  await page.getByRole("button", { name: "Turn callQueue on" }).click();
  await expect(page.getByRole("button", { name: "Turn callQueue off" })).toHaveText("On");

  await page.getByRole("button", { name: "Turn callQueue off" }).click();
  await expect(page.getByRole("button", { name: "Turn callQueue on" })).toHaveText("Off");
});
