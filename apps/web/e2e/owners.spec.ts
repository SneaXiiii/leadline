import type { Page } from "@playwright/test";
import { fixturePath } from "@leadline/testing";
import { expectNoA11yViolations } from "./support/axe.ts";
import { addTeammate } from "./support/accounts.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 5.1: an import shared out between two people, then a whole filtered view reassigned.

const count = (page: Page) => page.getByTestId("list-count");
const menu = (page: Page, label: string) => page.locator("summary").filter({ hasText: label });

test("share an import between two people, then reassign one person's leads", async ({
  page,
  account,
}) => {
  const ali = await addTeammate(account, "member");
  const sara = await addTeammate(account, "member");
  await signIn(page, account.email, account.password);

  await page.goto("/imports/new");
  await page.getByLabel("Sheet", { exact: true }).setInputFiles(fixturePath("clean-leads.csv"));
  await page.getByRole("button", { name: "Upload" }).click();
  await page.getByRole("button", { name: "Save and check rows" }).click();
  await page.getByRole("radio", { name: "Shared evenly, in turn, between" }).check();
  const people = page.getByRole("group", { name: "People to share between" });
  await people.getByRole("checkbox", { name: ali.fullName }).check();
  await people.getByRole("checkbox", { name: sara.fullName }).check();
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Import 200 rows" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Import finished" })).toBeVisible({
    timeout: 30_000,
  });

  // 100 each.
  await page.goto("/leads");
  await expect(count(page)).toHaveText("200 leads");
  await menu(page, "Owner").click();
  await page.getByRole("checkbox", { name: ali.fullName }).check();
  await expect(count(page)).toHaveText("100 leads");

  // Give Ali's 100 to Sara.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Assign", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Assign 100 leads" })).toBeVisible();
  await expectNoA11yViolations(page);
  await dialog.getByLabel("Assign to").selectOption({ label: sara.fullName });
  await dialog.getByRole("button", { name: "Assign", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "100 leads assigned." })).toBeVisible();
  await expect(count(page)).toHaveText("0 leads");
});
