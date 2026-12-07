import { fixturePath } from "@leadline/testing";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 4.7: an import with errors is reviewed first, and nothing is saved until it's confirmed.
// Runs in a fresh workspace as its admin.

const SHEET = [
  "First name,Last name,Email,Phone",
  "Ayesha,Khan,ayesha.khan@example.test,0300 1112233",
  "Bilal,Shah,bilal.shah@example.test,",
  ",,no.name@example.test,",
  "Hina,Aslam,,+92 321 4445566",
  ",,,0333 9998877",
].join("\n");

test("review an import with errors; nothing is saved until it's confirmed", async ({
  page,
  account,
}) => {
  await signIn(page, account.email, account.password);
  await page.goto("/imports/new");
  await page.getByLabel("Sheet", { exact: true }).setInputFiles({
    name: "with-errors.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(SHEET),
  });
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByTestId("import-rows")).toContainText("5 rows");
  await page.getByRole("button", { name: "Save and check rows" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Review with-errors.csv" }),
  ).toBeVisible();
  const review = page.url();
  await expect(page.getByTestId("count-all")).toHaveText("5");
  await expect(page.getByTestId("count-new")).toHaveText("3");
  await expect(page.getByTestId("count-error")).toHaveText("2");
  await expect(page.getByText("2 rows with errors will be left out")).toBeVisible();
  await expect(page.getByRole("cell", { name: "Ayesha Khan" })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: /^Errors/ }).click();
  await expect(page.getByRole("button", { name: /^Errors/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("cell", { name: /No name or company/ })).toHaveCount(2);
  await expect(page.getByRole("cell", { name: "Ayesha Khan" })).toBeHidden();

  // Nothing is saved yet.
  await page.goto("/leads");
  await expect(page.getByTestId("list-count")).toHaveText("0 leads");

  await page.goto(review);
  await page.getByRole("button", { name: "Import 3 rows" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Import finished" })).toContainText(
    "3 added as new, 0 updated, 0 skipped, 2 rows left out with errors",
  );
  await expect(page.getByRole("button", { name: /^Import \d/ })).toBeHidden();
  await page.getByRole("link", { name: "Open the list" }).click();
  await expect(page.getByTestId("list-count")).toHaveText("3 leads");
});

// Task 4.8: the import runs as a background job, then can be undone.
test("an import runs in the background and can be undone", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await page.goto("/imports/new");
  await page.getByLabel("Sheet", { exact: true }).setInputFiles(fixturePath("clean-leads.csv"));
  await page.getByRole("button", { name: "Upload" }).click();
  await page.getByRole("button", { name: "Save and check rows" }).click();
  await expect(page.getByTestId("count-new")).toHaveText("200");

  await page.getByRole("button", { name: "Import 200 rows" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Import finished" })).toContainText(
    "200 added as new",
    { timeout: 30_000 },
  );
  await expect(page.getByTestId("count-new")).toHaveText("200");
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: "Undo import" }).click();
  await expect(page.getByText("Undo archives the 200 records this import added")).toBeVisible();
  await page.getByRole("button", { name: "Yes, undo the import" }).click();
  await expect(page.getByText("This import was undone.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo import" })).toBeHidden();
  await page.goto("/leads");
  await expect(page.getByTestId("list-count")).toHaveText("0 leads");
});
