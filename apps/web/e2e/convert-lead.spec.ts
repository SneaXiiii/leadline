import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 2.9: converting a lead links to an existing contact with the same email (no duplicate),
// creates the company and, if asked, a deal. Runs in a fresh workspace.

const dialog = (page: Page) => page.getByRole("dialog");

async function quickAdd(page: Page, type: string, fill: Record<string, string>) {
  await page.getByRole("button", { name: "New", exact: true }).click();
  await dialog(page)
    .getByRole("group", { name: "What to add" })
    .getByText(type, { exact: true })
    .click();
  for (const [label, value] of Object.entries(fill)) {
    await dialog(page).getByRole("textbox", { name: label, exact: true }).fill(value);
  }
  await dialog(page)
    .getByRole("button", { name: `Add ${type.toLowerCase()}` })
    .click();
  await expect(dialog(page).getByRole("heading", { name: `${type} added` })).toBeVisible();
}

test("convert a lead whose email already belongs to a contact", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await page.goto("/contacts");
  await quickAdd(page, "Contact", {
    "First name": "Sana",
    "Last name": "Mirza",
    Email: "sana@example.test",
  });
  await dialog(page).getByRole("button", { name: "Done" }).click();
  await quickAdd(page, "Lead", {
    "First name": "Sana",
    Company: "Mirza Textiles",
    Email: "SANA@example.test",
  });
  await dialog(page).getByRole("link", { name: "Sana" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Sana" })).toBeVisible();
  await page.getByRole("button", { name: "Convert lead" }).click();
  await expect(dialog(page).getByText("who has the same email")).toBeVisible();
  await expect(dialog(page).getByRole("radio", { name: /Link to Sana Mirza/ })).toBeChecked();
  await expect(dialog(page).getByText("Creates the company Mirza Textiles.")).toBeVisible();
  await dialog(page).getByLabel("Also open a deal").check();
  await dialog(page).getByLabel("Amount").fill("500,000");
  await expectNoA11yViolations(page);
  await dialog(page).getByRole("button", { name: "Convert lead" }).click();

  // On the existing contact, now at the new company, with the deal and the lead it came from.
  await expect(page.getByRole("heading", { level: 1, name: "Sana Mirza" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mirza Textiles", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mirza Textiles deal" })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Came from leads/ })).toBeVisible();

  // Still one contact: no duplicate.
  await page.goto("/contacts");
  await expect(page.getByTestId("list-count")).toHaveText("1 contact");

  // The lead shows where it went, and can't be converted or edited again.
  await page.goto("/leads");
  await page.getByRole("link", { name: "Sana" }).click();
  await expect(
    page.getByRole("region", { name: "Conversion" }).getByRole("link", { name: "Sana Mirza" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Convert lead" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit lead" })).toHaveCount(0);
});
