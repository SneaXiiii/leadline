import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { addTeammate } from "./support/accounts.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 5.5: two people have the same contact open in two browsers. Each sees that the other is
// viewing it, and a change one saves shows up for the other without a reload.

const dialog = (page: Page) => page.getByRole("dialog");
/** Realtime connects over a websocket; give it longer than a page load. */
const LIVE = { timeout: 15_000 };

test("a saved change and who's viewing appear in the other browser", async ({
  page,
  account,
  browser,
}) => {
  const sara = await addTeammate(account, "admin");
  await signIn(page, account.email, account.password);
  await page.goto("/contacts");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await dialog(page).getByLabel("First name").fill("Hina");
  await dialog(page).getByRole("button", { name: "Add contact" }).click();
  await dialog(page).getByRole("link", { name: "Hina" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Hina" })).toBeVisible();

  const saraPage = await (await browser.newContext()).newPage();
  await signIn(saraPage, sara.email, sara.password);
  await saraPage.goto(page.url());
  await expect(saraPage.getByRole("heading", { level: 1, name: "Hina" })).toBeVisible();

  // Each sees the other.
  await expect(page.getByText(`${sara.fullName} is viewing`)).toBeVisible(LIVE);
  await expect(saraPage.getByText(`${account.fullName} is viewing`)).toBeVisible(LIVE);
  await expectNoA11yViolations(page);

  // I save a job title; Sara's page shows it without reloading.
  let reloaded = false;
  saraPage.on("load", () => {
    reloaded = true;
  });
  await page.getByRole("button", { name: "Edit contact" }).click();
  await dialog(page).getByLabel("Job title").fill("Head buyer");
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(saraPage.getByRole("definition").filter({ hasText: /^Head buyer$/ })).toBeVisible(
    LIVE,
  );
  expect(reloaded).toBe(false);

  // A form Sara has open keeps what she typed when my next change arrives.
  await saraPage.getByRole("button", { name: "Edit contact" }).click();
  await dialog(saraPage).getByLabel("Last name").fill("Raza");
  await page.getByRole("button", { name: "Edit contact" }).click();
  await dialog(page).getByLabel("Job title").fill("Owner");
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(dialog(page)).toBeHidden();
  // The page behind an open dialog is hidden from the accessibility tree, so find it directly.
  await expect(saraPage.locator("dd").filter({ hasText: /^Owner$/ })).toBeAttached(LIVE);
  await expect(dialog(saraPage).getByLabel("Last name")).toHaveValue("Raza");

  // When Sara leaves, she's no longer listed.
  await saraPage.close();
  await expect(page.getByText(`${sara.fullName} is viewing`)).toBeHidden(LIVE);
});
