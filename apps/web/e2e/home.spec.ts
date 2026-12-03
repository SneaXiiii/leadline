import { expect, test } from "@playwright/test";
import { expectNoA11yViolations } from "./axe.ts";

test("home page loads and passes axe", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Leadline");
  await expect(page.getByRole("heading", { level: 1, name: "Leadline" })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("home page fits the screen without sideways scrolling", async ({ page }) => {
  await page.goto("/");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});
