import type { Page } from "@playwright/test";
import { SEED_PASSWORD, SEED_USERS } from "@leadline/db/seed";
import { fixturePath, type FixtureName } from "@leadline/testing";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 4.5: upload a sheet, map its columns, and the next upload of the same sheet starts from
// the saved mapping. Runs in a fresh workspace as its admin.

async function upload(page: Page, fixture: FixtureName) {
  await page.goto("/imports/new");
  await page.getByLabel("Sheet", { exact: true }).setInputFiles(fixturePath(fixture));
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page).toHaveURL(/\/imports\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: `Import ${fixture}` })).toBeVisible();
}

const column = (page: Page, header: string) => page.getByLabel(header, { exact: true });

test("map a sheet's columns; uploading it again reuses the mapping", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await page.goto("/leads");
  await page.getByRole("link", { name: "Import" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Import" })).toBeVisible();
  await expectNoA11yViolations(page);

  await upload(page, "clean-leads.csv");
  await expect(page.getByTestId("import-rows")).toContainText("200 rows");
  await expect(page.getByTestId("mapping-from")).toContainText("matched by their names");
  await expect(page.getByRole("radio", { name: "Leads" })).toBeChecked();
  await expect(column(page, "First name")).toHaveValue("firstName");
  await expect(column(page, "Email")).toHaveValue("email");
  await expect(column(page, "Source")).toHaveValue("source");
  await expect(column(page, "Created")).toHaveValue("");
  await expect(
    page.getByText("e.g. margie.mitchell.0@glaring-issue.pk", { exact: false }),
  ).toBeVisible();
  await expectNoA11yViolations(page);

  // Skip Source, keep the rest, save: the rows are checked and the review opens.
  await column(page, "Source").selectOption({ label: "Don't import" });
  await page.getByRole("button", { name: "Save and check rows" }).click();
  await expect(page).toHaveURL(/\/imports\/[0-9a-f-]{36}\/review$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Review clean-leads.csv" }),
  ).toBeVisible();

  await upload(page, "clean-leads.csv");
  await expect(page.getByTestId("mapping-from")).toContainText("the mapping you saved");
  await expect(column(page, "Source")).toHaveValue("");
  await expect(column(page, "Email")).toHaveValue("email");
});

test("a workbook: choose the tab, import as contacts, and a bad mapping is explained", async ({
  page,
  account,
}) => {
  await signIn(page, account.email, account.password);
  await upload(page, "multi-tab.xlsx");
  await expect(page.getByTestId("import-rows")).toContainText('80 rows in the "Leads" tab');

  await page.getByLabel("Tab").selectOption("Contacts");
  await expect(page.getByTestId("import-rows")).toContainText('60 rows in the "Contacts" tab');
  await page.getByRole("radio", { name: "Contacts" }).check();
  await expect(column(page, "Full name")).toHaveValue("fullName");
  await expect(column(page, "Job title")).toHaveValue("title");
  await expectNoA11yViolations(page);

  await column(page, "Full name").selectOption({ label: "Don't import" });
  await page.getByRole("button", { name: "Save and check rows" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Choose the column with each contact's name." }),
  ).toBeVisible();
});

test("members can't import", async ({ page }) => {
  const member = SEED_USERS.find((u) => u.role === "member");
  if (!member) throw new Error("no seeded member");
  await signIn(page, member.email, SEED_PASSWORD);
  await page.goto("/leads");
  await expect(page.getByRole("heading", { level: 1, name: "Leads" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Import" })).toHaveCount(0);
  await page.goto("/imports/new");
  await expect(page.getByText("Only admins and managers can import sheets.")).toBeVisible();
});
