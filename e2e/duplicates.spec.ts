import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

// Uses the duplicates in the seed data (about 3% of leads repeat a phone or an email).
// Merging removes leads; the reseed spec, which runs last, puts the data back.
test.describe.configure({ mode: "serial" });

test("a manager merges one group of duplicates and dismisses another", async ({ page }) => {
  await signInAs(page, "manager@leadline.test");
  await page.goto("/leads");
  await page.getByRole("link", { name: "Duplicates" }).click();
  await expect(page.getByRole("heading", { name: "Possible duplicates" })).toBeVisible();
  await expect(page.getByTestId("duplicate-count")).toContainText(
    "of leads share a phone number or an email",
  );

  // Merge the first group.
  const first = page.getByRole("region").first();
  const merged = (await first.getAttribute("aria-label"))!;
  const names = await first.getByRole("link").allInnerTexts();
  expect(names.length).toBeGreaterThan(1);
  await first.getByRole("button", { name: /^Merge leads with/ }).click();
  await expect(page.getByRole("region", { name: merged, exact: true })).toHaveCount(0);

  // Dismiss the next one: both leads stay.
  const next = page.getByRole("region").first();
  const dismissed = (await next.getAttribute("aria-label"))!;
  expect(dismissed).not.toBe(merged);
  await next.getByRole("button", { name: /^Not duplicates/ }).click();
  await expect(page.getByRole("region", { name: dismissed, exact: true })).toHaveCount(0);

  // Neither comes back after a reload.
  await page.reload();
  await expect(page.getByTestId("duplicate-count")).toBeVisible();
  await expect(page.getByRole("region", { name: merged, exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: dismissed, exact: true })).toHaveCount(0);
});

test("the kept lead can be chosen, and a lead left out of the merge", async ({ page }) => {
  await signInAs(page, "admin@leadline.test");
  await page.goto("/leads/duplicates");
  const label = (await page.getByRole("region").first().getAttribute("aria-label"))!;
  const group = page.getByRole("region", { name: label, exact: true });
  const keepers = group.getByRole("radio");
  const count = await keepers.count();
  expect(count).toBeGreaterThan(1);

  // Keep the last lead instead of the suggested one.
  await keepers.nth(count - 1).check();
  await expect(group.getByRole("checkbox").nth(count - 1)).toBeDisabled();
  await expect(group.getByRole("button", { name: /^Merge leads with/ })).toHaveText(
    `Merge ${count} leads into one`,
  );
  // Leaving every other lead out means there is nothing to merge.
  for (let i = 0; i < count - 1; i++) await group.getByRole("checkbox").nth(i).uncheck();
  await expect(group.getByRole("button", { name: /^Merge leads with/ })).toBeDisabled();
  await group.getByRole("checkbox").first().check();

  const keptLink = group.getByRole("row").nth(count).getByRole("link");
  const keptHref = (await keptLink.getAttribute("href"))!;
  await expect(group.getByRole("button", { name: /^Merge leads with/ })).toHaveText(
    "Merge 2 leads into one",
  );
  await group.getByRole("button", { name: /^Merge leads with/ }).click();
  // One lead went into the kept one. A pair is no longer a group; a bigger group shrinks by one.
  if (count === 2) await expect(group).toHaveCount(0);
  else await expect(keepers).toHaveCount(count - 1);

  // The kept lead is still there.
  await page.goto(keptHref);
  await expect(page.getByRole("region", { name: "Details" })).toBeVisible();
});

test("a rep can't open the duplicates page", async ({ page }) => {
  await signInAs(page, "rep1@leadline.test");
  await page.goto("/leads");
  await expect(page.getByRole("link", { name: "Duplicates" })).toHaveCount(0);
  await page.goto("/leads/duplicates");
  await expect(page.getByText("Only managers and admins can merge leads")).toBeVisible();
});
