import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, test } from "./support/fixtures.ts";

// Each test takes an `account` so a workspace exists (with none, sign-in sends you to /setup).

test("visitors who aren't signed in are sent to sign-in, which passes axe", async ({
  page,
  account: _,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page).toHaveTitle("Sign in · Leadline");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to Leadline" })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("the sign-in page fits the screen without sideways scrolling", async ({
  page,
  account: _,
}) => {
  await page.goto("/sign-in");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});
