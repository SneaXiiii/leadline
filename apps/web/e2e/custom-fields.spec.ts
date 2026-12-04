import { SEED_PASSWORD, SEED_USERS } from "@leadline/db/seed";
import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 2.8: an admin defines a custom field; it shows in forms, lists, filters and detail pages.
// Runs in a fresh workspace (the `account` fixture is an admin of its own workspace).

const dialog = (page: Page) => page.getByRole("dialog");
const menu = (page: Page, label: string) => page.locator("summary").filter({ hasText: label });

async function addContact(page: Page, firstName: string, budget: string) {
  await page.getByRole("button", { name: "New", exact: true }).click();
  await dialog(page)
    .getByRole("group", { name: "What to add" })
    .getByText("Contact", { exact: true })
    .click();
  await dialog(page).getByLabel("First name").fill(firstName);
  await dialog(page).getByLabel("Budget band").selectOption(budget);
  await dialog(page).getByRole("button", { name: "Add contact" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Contact added" })).toBeVisible();
  await dialog(page).getByRole("button", { name: "Done" }).click();
}

test("define a picklist field, fill it in, see it in the list, filter by it", async ({
  page,
  account,
}) => {
  await signIn(page, account.email, account.password);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Custom fields" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Custom fields" })).toBeVisible();
  await expect(page.getByText("No custom fields for contacts yet.")).toBeVisible();

  // A picklist needs choices.
  await page.getByLabel("Name").fill("Budget band");
  await page.getByLabel("Type").selectOption("picklist");
  await page.getByRole("button", { name: "Add field" }).click();
  await expect(page.getByText("Add at least one choice.")).toBeVisible();
  await page.getByLabel("Choices").fill("Under 1M\n1M-5M\nOver 5M");
  await page.getByRole("button", { name: "Add field" }).click();
  await expect(page.getByText("Added Budget band.")).toBeVisible();
  await expect(page.getByText("Picklist: Under 1M, 1M-5M, Over 5M")).toBeVisible();
  await expectNoA11yViolations(page);

  // The field is in the contact form.
  await page.goto("/contacts");
  await addContact(page, "Asma", "1M-5M");
  await addContact(page, "Babar", "Over 5M");
  await expect(page.getByTestId("list-count")).toHaveText("2 contacts");

  // A column for it, from the column picker.
  await menu(page, "Columns").click();
  await page.getByRole("checkbox", { name: "Budget band" }).check();
  await page.keyboard.press("Escape");
  const table = page.getByRole("region", { name: "Contacts" });
  await expect(table.getByRole("columnheader", { name: "Budget band" })).toBeVisible();
  await expect(table.getByRole("cell", { name: "1M-5M" })).toBeVisible();

  // And a filter.
  await menu(page, "Budget band").click();
  await page.getByRole("checkbox", { name: "Over 5M" }).check();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("list-count")).toHaveText("1 contact");
  await expect(page).toHaveURL(/cf\.budget_band=Over/);
  await expect(table.getByRole("link", { name: "Babar" })).toBeVisible();

  // The detail page shows the value, and editing can change it.
  await table.getByRole("link", { name: "Babar" }).click();
  const details = page.getByRole("region", { name: "Details" });
  await expect(details.getByText("Over 5M")).toBeVisible();
  await page.getByRole("button", { name: "Edit contact" }).click();
  await expect(dialog(page).getByLabel("Budget band")).toHaveValue("Over 5M");
  await dialog(page).getByLabel("Budget band").selectOption("Under 1M");
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(details.getByText("Under 1M")).toBeVisible();
  await expectNoA11yViolations(page);
});

test("members see custom fields but can't change them", async ({ page }) => {
  // The seeded member: Settings isn't in their menu, and the fields page is read-only for them.
  const member = SEED_USERS.find((u) => u.role === "member");
  if (!member) throw new Error("no seeded member");
  await signIn(page, member.email, SEED_PASSWORD);
  await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await page.goto("/settings/fields");
  await expect(page.getByText("Only admins can add or change fields.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add field" })).toHaveCount(0);
  await expectNoA11yViolations(page);
});
