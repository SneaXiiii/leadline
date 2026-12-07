import type { Page } from "@playwright/test";
import { fixturePath } from "@leadline/testing";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Stage 6 gate: the 10-minute demo script in docs/runbooks/demo.md, step by step. Import a
// sheet → work a lead → log a call → convert to customer → open a case → show reports. Runs in a
// fresh workspace, so it can't depend on (or disturb) the demo or development data.

const dialog = (page: Page) => page.getByRole("dialog");
const report = (page: Page, name: string) => page.getByRole("region", { name });
const countIn = (page: Page, reportName: string, rowName: string) =>
  report(page, reportName)
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name: rowName, exact: true }) })
    .getByRole("cell")
    .first();

test("the 10-minute demo runs end to end", async ({ page, account }) => {
  test.setTimeout(180_000);
  await signIn(page, account.email, account.password);

  // 1. Import a sheet: the messy workbook, with odd headers, bad phones and duplicates.
  await page.goto("/leads");
  await page.getByRole("link", { name: "Import", exact: true }).click();
  await page.getByLabel("Sheet", { exact: true }).setInputFiles(fixturePath("messy-leads.xlsx"));
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Import messy-leads.xlsx" }),
  ).toBeVisible();
  await expect(page.getByRole("radio", { name: "Leads" })).toBeChecked();
  await page.getByRole("button", { name: "Save and check rows" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Review messy-leads.xlsx" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Import \d+ rows$/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Import finished" })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("link", { name: "Open the list" }).click();
  await expect(page.getByTestId("list-count")).toHaveText(/^\d{2,3} leads$/);

  // 2. Work a lead: Next lead hands me the one that has waited longest.
  await page.getByRole("button", { name: "Next lead" }).click();
  await expect(page.getByText("You're calling this lead.")).toBeVisible();
  const leadName = (await page.getByRole("heading", { level: 1 }).textContent()) ?? "";
  expect(leadName).not.toBe("");

  // 3. Log a call.
  await page
    .getByRole("region", { name: "Timeline" })
    .getByRole("button", { name: "Log activity" })
    .click();
  await dialog(page)
    .getByRole("group", { name: "Kind of activity" })
    .getByText("Call", { exact: true })
    .click();
  await dialog(page).getByLabel("Duration (minutes)").fill("6");
  await dialog(page)
    .getByLabel("What was said")
    .fill("Interested in 5,000 printed boxes a month. Wants a quote.");
  await dialog(page).getByRole("button", { name: "Log call" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole("region", { name: "Timeline" })).toContainText(
    "Interested in 5,000 printed boxes",
  );

  // 4. Convert to a customer, with a deal.
  await page.getByRole("button", { name: "Convert lead" }).click();
  await dialog(page).getByLabel("Also open a deal").check();
  await dialog(page).getByLabel("Amount").fill("750,000");
  await dialog(page).getByRole("button", { name: "Convert lead" }).click();
  await expect(page).toHaveURL(/\/contacts\/[0-9a-f-]{36}$/);
  // The contact links back to the lead, whose timeline keeps the call.
  await expect(page.getByRole("region", { name: /^Came from leads/ })).toBeVisible();

  // 5. Open a case for them.
  await page.getByRole("button", { name: "Add a case" }).click();
  await expect(dialog(page).getByRole("heading", { name: "New case" })).toBeVisible();
  await dialog(page).getByLabel("Subject").fill("First delivery: 200 boxes arrived crushed");
  await dialog(page).getByLabel("Priority").selectOption({ label: "High" });
  await dialog(page).getByRole("button", { name: "Add case" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Case added" })).toBeVisible();
  await dialog(page).getByRole("button", { name: "Done" }).click();

  // 6. Show reports: the converted lead, the deal, the open case and my call are all counted.
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Reports" })
    .click();
  await expect(countIn(page, "Leads by status", "Converted")).toHaveText("1");
  await expect(report(page, "Deals by stage")).toBeVisible();
  await expect(countIn(page, "Open cases by status", "Open")).toHaveText("1");
  const me = report(page, "Activity this week")
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name: account.fullName }) });
  await expect(me.getByRole("cell").first()).toHaveText("1"); // Calls
  await expectNoA11yViolations(page);
});
