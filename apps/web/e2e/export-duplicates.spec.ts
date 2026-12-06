import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { SEED_PASSWORD, SEED_USERS } from "@leadline/db/seed";
import { fixturePath } from "@leadline/testing";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 4.9: export a list view with chosen columns, and find and merge duplicates. Fresh
// workspace as its admin.

const dialog = (page: Page) => page.getByRole("dialog");

test("export the leads list as CSV with the chosen columns", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await page.goto("/imports/new");
  await page.getByLabel("Sheet", { exact: true }).setInputFiles(fixturePath("clean-leads.csv"));
  await page.getByRole("button", { name: "Upload" }).click();
  await page.getByRole("button", { name: "Save and check rows" }).click();
  await page.getByRole("button", { name: "Import 200 rows" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Import finished" })).toBeVisible({
    timeout: 30_000,
  });

  await page.goto("/leads");
  await expect(page.getByTestId("list-count")).toHaveText("200 leads");
  await page.getByRole("button", { name: "Export" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Export leads" })).toBeVisible();
  await expectNoA11yViolations(page);
  await dialog(page).getByRole("radio", { name: "CSV (.csv)" }).check();
  await dialog(page).getByRole("checkbox", { name: "Added" }).uncheck();
  await dialog(page).getByRole("checkbox", { name: "Phone" }).check();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog(page).getByRole("button", { name: "Download" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^leads-\d{4}-\d{2}-\d{2}\.csv$/);
  const lines = (await readFile(await download.path(), "utf8"))
    .replace(/^\uFEFF/, "")
    .split("\r\n");
  expect(lines[0]).toBe("First name,Last name,Company,Email,Phone,Status");
  expect(lines).toHaveLength(201);
  await expect(dialog(page)).toBeHidden();
});

test("members can't export", async ({ page }) => {
  const member = SEED_USERS.find((u) => u.role === "member");
  if (!member) throw new Error("no seeded member");
  await signIn(page, member.email, SEED_PASSWORD);
  await page.goto("/leads");
  await expect(page.getByTestId("list-count")).not.toHaveText("Loading…");
  await expect(page.getByRole("button", { name: "Export" })).toHaveCount(0);
  const refused = await page.request.post("/api/exports", {
    data: { type: "lead", format: "csv", columns: ["name"] },
  });
  expect(refused.status()).toBe(403);
});

async function addContact(page: Page, first: string, last: string, email: string) {
  await page.goto("/contacts");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await dialog(page).getByRole("textbox", { name: "First name", exact: true }).fill(first);
  await dialog(page).getByRole("textbox", { name: "Last name", exact: true }).fill(last);
  await dialog(page).getByRole("textbox", { name: "Email", exact: true }).fill(email);
  await dialog(page).getByRole("button", { name: "Add contact" }).click();
  await expect(dialog(page).getByRole("link", { name: `${first} ${last}`.trim() })).toBeVisible();
  await page.keyboard.press("Escape");
}

test("find duplicate contacts and merge them", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await addContact(page, "Sara", "", "sara@example.test");
  await addContact(page, "Sara", "Khan", "SARA@example.test");

  await page.goto("/contacts");
  await page.getByRole("link", { name: "Find duplicates" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Duplicates" })).toBeVisible();
  const group = page.getByRole("region", { name: "Same email: sara@example.test" });
  await expect(group).toBeVisible();
  await expectNoA11yViolations(page);

  // The first one added is kept, with its own values unless another is chosen.
  const name = group.getByRole("group", { name: "Name" });
  await expect(name.getByRole("radio", { name: "Sara", exact: true })).toBeChecked();
  await name.getByRole("radio", { name: "Sara Khan" }).check();
  await group.getByRole("button", { name: "Merge" }).click();
  await expect(page.getByText("No duplicates: no two contacts share an email")).toBeVisible();
  await page.getByRole("link", { name: "Open the record you kept" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sara Khan" })).toBeVisible();

  await page.goto("/contacts");
  await expect(page.getByTestId("list-count")).toHaveText("1 contact");
});
