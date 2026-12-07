import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 5.7: a record's history lists who changed what; undo puts a change back and is logged.

const dialog = (page: Page) => page.getByRole("dialog");
const history = (page: Page) => page.getByRole("region", { name: "History" });
/** One entry each (the fields an entry changed are a list inside it). */
const entries = (page: Page) => history(page).locator("ol > li");
const jobTitle = (page: Page, value: string) =>
  page.getByRole("definition").filter({ hasText: new RegExp(`^${value}$`) });

test("undo restores the old value and logs the undo", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await page.goto("/contacts");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await dialog(page).getByLabel("First name").fill("Hina");
  await dialog(page).getByLabel("Job title").fill("Buyer");
  await dialog(page).getByRole("button", { name: "Add contact" }).click();
  await dialog(page).getByRole("link", { name: "Hina" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Hina" })).toBeVisible();
  await expect(history(page)).toContainText(`${account.fullName} added this contact`);

  await page.getByRole("button", { name: "Edit contact" }).click();
  await dialog(page).getByLabel("Job title").fill("Head buyer");
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(jobTitle(page, "Head buyer")).toBeVisible();
  await expect(entries(page).first()).toContainText(`${account.fullName} changed`);
  await expect(history(page)).toContainText("Job title: Buyer → Head buyer");
  await expectNoA11yViolations(page);

  await history(page).getByRole("button", { name: /^Undo/ }).click();
  await expect(jobTitle(page, "Buyer")).toBeVisible();
  const [undo, original] = [entries(page).nth(0), entries(page).nth(1)];
  await expect(undo).toContainText(`${account.fullName} undid the change from`);
  await expect(undo).toContainText("Job title: Head buyer → Buyer");
  await expect(original).toContainText("Undone");
  await expect(history(page).getByRole("button", { name: /^Undo/ })).toHaveCount(0);

  // It's saved and logged, not just on screen.
  await page.reload();
  await expect(jobTitle(page, "Buyer")).toBeVisible();
  await expect(entries(page).first()).toContainText("undid the change");
  await expectNoA11yViolations(page);
});
