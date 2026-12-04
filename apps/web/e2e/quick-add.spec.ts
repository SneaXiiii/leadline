import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 2.7: quick-add from anywhere, plus editing on detail pages. Each test runs in a fresh
// workspace (the `account` fixture), so the seeded workspace's counts stay as they are.

const dialog = (page: Page) => page.getByRole("dialog");
/** Picks the record type in the quick-add dialog. */
const chooseType = (page: Page, name: string) =>
  dialog(page).getByRole("group", { name: "What to add" }).getByText(name, { exact: true }).click();

test("create a contact, then a case on it, without leaving the page", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await page.goto("/cases");
  await expect(page.getByTestId("list-count")).toHaveText("0 cases");

  // The keyboard shortcut opens quick-add on the page's own type.
  await page.keyboard.press("Alt+n");
  await expect(dialog(page).getByRole("heading", { name: "New case" })).toBeVisible();
  await chooseType(page, "Contact");
  await expect(dialog(page).getByRole("heading", { name: "New contact" })).toBeVisible();

  // The form checks with the same rules as the server.
  await dialog(page).getByRole("button", { name: "Add contact" }).click();
  await expect(dialog(page).getByText("Enter a first or last name.")).toBeVisible();
  await expectNoA11yViolations(page);

  await dialog(page).getByLabel("First name").fill("Zara");
  await dialog(page).getByLabel("Last name").fill("Ahmed");
  await dialog(page).getByLabel("Email").fill("zara@example.test");
  await dialog(page).getByLabel("Phone").fill("0300 1234567");
  await dialog(page).getByRole("button", { name: "Add contact" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Contact added" })).toBeVisible();

  // A case on the new contact: the link is filled in.
  await dialog(page).getByRole("button", { name: "Add a case for Zara Ahmed" }).click();
  await expect(dialog(page).getByRole("heading", { name: "New case" })).toBeVisible();
  await expect(dialog(page).getByRole("combobox", { name: "Contact" })).toHaveValue("Zara Ahmed");
  await dialog(page).getByLabel("Subject").fill("Order arrived damaged");
  await dialog(page).getByLabel("Priority").selectOption({ label: "High" });
  await dialog(page).getByRole("button", { name: "Add case" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Case added" })).toBeVisible();
  await dialog(page).getByRole("button", { name: "Done" }).click();

  // Still on the same page, which now lists the case.
  await expect(page).toHaveURL(/\/cases$/);
  await expect(page.getByTestId("list-count")).toHaveText("1 case");
  await expect(page.getByRole("link", { name: "Order arrived damaged" })).toBeVisible();

  // The contact's page shows the case.
  await page.goto("/contacts");
  await page.getByRole("link", { name: "Zara Ahmed" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Zara Ahmed" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Order arrived damaged" })).toBeVisible();
});

test("the New button, a company picked by typing, and editing on the detail page", async ({
  page,
  account,
}) => {
  await signIn(page, account.email, account.password);
  await page.goto("/");

  // A company, from the header's New button.
  await page.getByRole("button", { name: "New", exact: true }).click();
  await chooseType(page, "Company");
  await dialog(page).getByLabel("Name").fill("Indus Traders");
  await dialog(page).getByLabel("City").fill("Karachi");
  await dialog(page).getByRole("button", { name: "Add company" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Company added" })).toBeVisible();

  // A contact at it, choosing the company by typing part of its name.
  await dialog(page).getByRole("button", { name: "Add another company" }).click();
  await chooseType(page, "Contact");
  await dialog(page).getByLabel("First name").fill("Bilal");
  const company = dialog(page).getByRole("combobox", { name: "Company" });
  await company.fill("indus");
  await expect(dialog(page).getByRole("option", { name: /Indus Traders/ })).toBeVisible();
  await expectNoA11yViolations(page);
  await company.press("ArrowDown");
  await company.press("Enter");
  await expect(company).toHaveValue("Indus Traders");
  await dialog(page).getByRole("button", { name: "Add contact" }).click();
  await dialog(page).getByRole("link", { name: "Bilal" }).click();

  // On the contact's page: edit it, then add a deal linked to it and its company.
  await expect(page.getByRole("heading", { level: 1, name: "Bilal" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Indus Traders" })).toBeVisible();
  await page.getByRole("button", { name: "Edit contact" }).click();
  await expect(dialog(page).getByLabel("First name")).toHaveValue("Bilal");
  await dialog(page).getByLabel("Last name").fill("Shah");
  await dialog(page).getByLabel("Job title").fill("Buyer");
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: "Bilal Shah" })).toBeVisible();
  await expect(page.getByText("Buyer at Indus Traders")).toBeVisible();

  await page.getByRole("button", { name: "Add a deal" }).click();
  await expect(dialog(page).getByRole("combobox", { name: "Contact" })).toHaveValue("Bilal Shah");
  await expect(dialog(page).getByRole("combobox", { name: "Company" })).toHaveValue(
    "Indus Traders",
  );
  await dialog(page).getByLabel("Deal name").fill("Fleet order");
  await dialog(page).getByLabel("Amount").fill("1,250,000");
  await dialog(page).getByRole("button", { name: "Add deal" }).click();
  await dialog(page).getByRole("button", { name: "Done" }).click();
  const deals = page.getByRole("region", { name: /^Deals/ });
  await expect(deals.getByRole("link", { name: "Fleet order" })).toBeVisible();
  await expect(deals.getByText(/1,250,000/)).toBeVisible();
  await expectNoA11yViolations(page);
});
