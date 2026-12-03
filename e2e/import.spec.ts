import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./helpers";

// Needs the worker running to do the imports; Playwright starts it (see playwright.config.ts).
// Imports add leads and aren't undone here: the reseed spec, which runs last, puts the data back.

async function uploadFixture(page: Page, file: string) {
  await page.goto("/import");
  // The file picker switches on once the page is interactive.
  await expect(page.getByLabel("Spreadsheet file")).toBeEnabled();
  await page.getByLabel("Spreadsheet file").setInputFiles(`fixtures/${file}`);
  await page.waitForURL(/\/import\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(file);
}

async function startAndFinish(page: Page, rows: number) {
  await page.getByRole("button", { name: `Import ${rows} rows` }).click();
  // The page shows progress while the worker runs, then the result.
  await expect(page.getByText(`Imported ${rows} leads.`)).toBeVisible({ timeout: 60_000 });
}

test("map a fixture and import it; importing it again reuses the mapping", async ({ page }) => {
  await signInAs(page, "manager@leadline.test");
  await page.getByRole("link", { name: "Import" }).click();
  await uploadFixture(page, "clean.csv");
  await expect(page.getByText("25 rows found, with the header on row 1.")).toBeVisible();

  // The guess: known columns go to lead fields, the rest are kept as custom fields.
  await expect(page.getByLabel("Field for Name")).toHaveValue("name");
  await expect(page.getByLabel("Field for Company")).toHaveValue("company");
  await expect(page.getByLabel("Field for Phone")).toHaveValue("phone");
  await expect(page.getByLabel("Field for Email")).toHaveValue("email");
  await expect(page.getByLabel("Field for City")).toHaveValue("custom");
  await expect(page.getByTestId("column-Name")).toContainText("Sara Khan");

  // Change the mapping: rename one custom field, leave one column out.
  await page.getByLabel("Custom field name for City").fill("Town");
  await page.getByLabel("Field for Status").selectOption("skip");
  await page.getByLabel("Default country for phone numbers").selectOption("PK");
  await startAndFinish(page, 25);

  // The imported leads carry the mapped fields.
  await page.getByRole("link", { name: "View these leads" }).click();
  await expect(page.getByTestId("lead-count")).toHaveText("25 leads");
  await page.getByLabel("Search leads").fill("Sara Khan Jr");
  await expect(page.getByTestId("lead-count")).toHaveText("1 lead");
  await page.getByRole("link", { name: "Sara Khan Jr" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sara Khan Jr");
  const details = page.getByRole("region", { name: "Details" });
  await expect(details).toContainText("Indus Textiles");
  await expect(details).toContainText("+923001234568");
  await expect(details).toContainText("sara.khan1@example.com");
  // Status wasn't imported, so the lead starts as New.
  await expect(details.getByText("New")).toBeVisible();
  await expect(page.getByRole("region", { name: "Custom fields" })).toContainText("TownLahore");
  await expect(page.getByRole("region", { name: "Source" })).toContainText("clean.csv");
  await expect(page.getByRole("region", { name: "Source" })).toContainText("row 12");

  // Uploading the same columns again starts from the choices just made.
  await uploadFixture(page, "clean.csv");
  await expect(page.getByLabel("Field for City")).toHaveValue("custom");
  await expect(page.getByLabel("Custom field name for City")).toHaveValue("Town");
  await expect(page.getByLabel("Field for Status")).toHaveValue("skip");
  await expect(page.getByLabel("Field for Name")).toHaveValue("name");
  await expect(page.getByLabel("Default country for phone numbers")).toHaveValue("PK");
});

test("phones that can't be read are flagged for review, not guessed", async ({ page }) => {
  await signInAs(page, "manager@leadline.test");
  await uploadFixture(page, "messy-phones.csv");
  await expect(page.getByLabel("Field for Phone")).toHaveValue("phone");
  await expect(page.getByLabel("Field for Country")).toHaveValue("country");
  await page.getByLabel("Default country for phone numbers").selectOption("PK");
  await startAndFinish(page, 20);
  await expect(page.getByText("6 have a phone or email that needs a look.")).toBeVisible();

  await page.getByRole("link", { name: "Review them" }).click();
  await expect(page.getByTestId("lead-count")).toHaveText("6 leads");
  await expect(page.getByRole("checkbox", { name: "Needs review" })).toBeChecked();
  // What was typed is shown as it was, marked for review.
  await expect(page.getByText("call after 5pm")).toBeVisible();
  await page.getByRole("link", { name: "Words" }).click();
  await expect(page.getByRole("region", { name: "Details" })).toContainText(
    "Needs review: not a phone number.",
  );
});

test("a workbook's tab and header row can be changed before mapping", async ({ page }) => {
  await signInAs(page, "admin@leadline.test");
  await uploadFixture(page, "multi-tab.xlsx");
  await expect(page.getByText('8 rows found in the "Leads" tab')).toBeVisible();
  await expect(page.getByLabel("Tab")).toHaveValue("Leads");

  await page.getByLabel("Tab").selectOption("Old leads");
  await page.getByRole("button", { name: "Re-read sheet" }).click();
  await expect(
    page.getByText('3 rows found in the "Old leads" tab, with the header on row 3.'),
  ).toBeVisible();
  await expect(page.getByLabel("Header row")).toHaveValue("3");
  await expect(page.getByLabel("Field for Name")).toHaveValue("name");
  await expect(page.getByLabel("Field for Company")).toHaveCount(0);

  await page.getByLabel("Header row").fill("2");
  await page.getByRole("button", { name: "Re-read sheet" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Row 2 is empty" })).toBeVisible();
});

test("a Google Sheet is connected and imported (fake sheet)", async ({ page }) => {
  await signInAs(page, "manager@leadline.test");
  await page.goto("/import");
  await page.getByLabel("Google Sheet link").fill("demo-leads");
  await page.getByRole("button", { name: "Connect sheet" }).click();
  await page.waitForURL(/\/import\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Google Sheet · Leads");
  await expect(page.getByText('8 rows found in the "Leads" tab')).toBeVisible();
  await expect(page.getByLabel("Tab")).toHaveValue("Leads");

  await page.getByLabel("Default country for phone numbers").selectOption("PK");
  await startAndFinish(page, 8);
  await expect(page.getByText("2 have a phone or email that needs a look.")).toBeVisible();

  await page.goto("/import");
  await page
    .getByLabel("Google Sheet link")
    .fill("https://docs.google.com/spreadsheets/d/nope/edit");
  await page.getByRole("button", { name: "Connect sheet" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "That sheet wasn't found" }),
  ).toBeVisible();
});

test("files that aren't spreadsheets are refused with a reason", async ({ page }) => {
  await signInAs(page, "manager@leadline.test");
  await page.goto("/import");
  const input = page.getByLabel("Spreadsheet file");
  await expect(input).toBeEnabled();

  await input.setInputFiles({
    name: "brochure.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.7"),
  });
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Upload an Excel file (.xlsx) or a CSV file (.csv)." }),
  ).toBeVisible();

  await input.setInputFiles({
    name: "not-really.xlsx",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("Name,Phone\nSara,0300\n"),
  });
  await expect(
    page.getByRole("alert").filter({ hasText: "isn't a readable Excel workbook" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/import$/);
});

test("a rep can't open the import pages", async ({ page }) => {
  await signInAs(page, "rep1@leadline.test");
  await expect(page.getByRole("link", { name: "Import" })).toHaveCount(0);
  await page.goto("/import");
  await expect(page.getByText("Only managers and admins can import leads")).toBeVisible();
  await expect(page.getByLabel("Spreadsheet file")).toHaveCount(0);

  const response = await page.request.get("/api/imports/00000000-0000-4000-8000-000000000000");
  expect(response.status()).toBe(403);
});
