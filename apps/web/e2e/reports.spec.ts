import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 6.5: the reports page. Each test runs in a fresh workspace (the `account` fixture); the
// numbers themselves are checked against the demo seed in reports.int.test.ts.

const report = (page: Page, name: string) => page.getByRole("region", { name });
/** The count in a report's row, e.g. the number of leads whose status is "New". */
const countIn = (page: Page, reportName: string, rowName: string) =>
  report(page, reportName)
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name: rowName, exact: true }) })
    .getByRole("cell")
    .first();

test("reports count what's in the workspace and link to the records", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Reports" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();

  for (const name of [
    "Leads by status",
    "Deals by stage",
    "Open cases by status",
    "Activity this week",
  ]) {
    await expect(report(page, name)).toBeVisible();
  }
  await expect(countIn(page, "Leads by status", "New")).toHaveText("0");
  // Everyone on the team is listed, even with nothing logged yet.
  await expect(
    report(page, "Activity this week").getByRole("rowheader", { name: account.fullName }),
  ).toBeVisible();
  await expectNoA11yViolations(page);

  // Add a lead; the report counts it, and its status links to the filtered list.
  await page.goto("/leads");
  await page.getByRole("button", { name: "Add a lead" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("First name").fill("Zara");
  await dialog.getByRole("button", { name: "Add lead" }).click();
  await expect(dialog.getByRole("heading", { name: "Lead added" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/reports");
  await expect(countIn(page, "Leads by status", "New")).toHaveText("1");
  await expect(countIn(page, "Leads by status", "Contacted")).toHaveText("0");
  await report(page, "Leads by status").getByRole("link", { name: "New", exact: true }).click();
  await expect(page).toHaveURL(/\/leads\?status=new$/);
  await expect(page.getByTestId("list-count")).toHaveText("1 lead");
});
