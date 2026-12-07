import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { addTeammate } from "./support/accounts.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 5.6: two people work the call queue. "Next lead" never gives them the same lead, and a
// lead's page says who is calling it.

const dialog = (page: Page) => page.getByRole("dialog");

async function addLead(page: Page, firstName: string) {
  await page.getByRole("button", { name: "New", exact: true }).click();
  await dialog(page).getByRole("textbox", { name: "First name", exact: true }).fill(firstName);
  await dialog(page).getByRole("button", { name: "Add lead" }).click();
  await expect(dialog(page).getByRole("link", { name: firstName })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
}

test("next lead hands two people different leads", async ({ page, account, browser }) => {
  const sara = await addTeammate(account, "admin");
  await signIn(page, account.email, account.password);
  await page.goto("/leads");
  await addLead(page, "Amna");
  await addLead(page, "Bilal");

  // I take the lead that has waited longest.
  await page.getByRole("button", { name: "Next lead" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Amna" })).toBeVisible();
  await expect(page.getByText("You're calling this lead.")).toBeVisible();
  await expectNoA11yViolations(page);
  const amna = page.url();

  // Sara presses it too and gets the other one; Amna's page tells her I'm on it.
  const saraPage = await (await browser.newContext()).newPage();
  await signIn(saraPage, sara.email, sara.password);
  await saraPage.goto("/leads");
  await saraPage.getByRole("button", { name: "Next lead" }).click();
  await expect(saraPage.getByRole("heading", { level: 1, name: "Bilal" })).toBeVisible();
  await saraPage.goto(amna);
  await expect(saraPage.getByText(`${account.fullName} is calling this lead.`)).toBeVisible();
  await expectNoA11yViolations(saraPage);

  // I let Amna go: she's back in the queue, and as the longest waiting, next comes back to her.
  await page.getByRole("button", { name: "Release" }).click();
  await expect(page.getByText("You're calling this lead.")).toBeHidden();
  await page.getByRole("button", { name: "Next lead" }).click();
  await expect(page.getByText("You're calling this lead.")).toBeVisible();

  // Next moves on from her, and nothing else is waiting (Bilal is Sara's).
  await page.getByRole("button", { name: "Next lead" }).click();
  await expect(page.getByRole("status").filter({ hasText: "No leads are waiting" })).toBeVisible();
  await expect(page).toHaveURL(amna);
});
