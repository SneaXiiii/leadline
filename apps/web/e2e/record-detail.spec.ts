import { SEED_PASSWORD, SEED_USERS } from "@leadline/db/seed";
import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 2.6: detail pages with related records, on the seeded workspace. Read-only.

const member = SEED_USERS.find((u) => u.role === "member");
if (!member) throw new Error("no seeded member");

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const section = (page: Page, name: string) =>
  page.getByRole("region", { name: new RegExp(`^${name}`) });
const firstRowLink = (page: Page, list: string) =>
  page
    .getByRole("region", { name: list })
    .locator("tbody tr[aria-rowindex]")
    .first()
    .getByRole("link");

test.beforeEach(async ({ page }) => {
  await signIn(page, member.email, SEED_PASSWORD);
});

test("open a contact, then its company and its deals", async ({ page }) => {
  // Every seeded deal is with a contact at a company: start from one to find such a contact.
  await page.goto("/deals");
  const dealLink = firstRowLink(page, "Deals");
  const dealName = ((await dealLink.textContent()) ?? "").trim();
  await dealLink.click();
  await expect(heading(page)).toHaveText(dealName);

  // Open the contact.
  await section(page, "Who it's with").getByRole("link").nth(1).click();
  await expect(page).toHaveURL(/\/contacts\/[0-9a-f-]{36}$/);
  const contactName = ((await heading(page).textContent()) ?? "").trim();
  expect(contactName).not.toBe("");
  await expect(page).toHaveTitle(`${contactName} · Contacts · Leadline`);
  const contactUrl = page.url();
  await expect(section(page, "Deals").getByRole("link", { name: dealName })).toBeVisible();
  await expect(section(page, "Cases")).toBeVisible();
  await expectNoA11yViolations(page);

  // Its company lists the contact among its people.
  const details = section(page, "Details");
  const companyName = ((await details.getByRole("link").textContent()) ?? "").trim();
  await details.getByRole("link", { name: companyName }).click();
  await expect(page).toHaveURL(/\/companies\/[0-9a-f-]{36}$/);
  await expect(heading(page)).toHaveText(companyName);
  await expect(page).toHaveTitle(`${companyName} · Companies · Leadline`);
  await expect(
    section(page, "Contacts").getByRole("link", { name: contactName }).first(),
  ).toBeVisible();
  await expect(section(page, "Deals").getByRole("link", { name: dealName })).toBeVisible();
  await expectNoA11yViolations(page);

  // Back on the contact, open its deal.
  await page.goto(contactUrl);
  await section(page, "Deals").getByRole("link", { name: dealName }).click();
  await expect(page).toHaveURL(/\/deals\/[0-9a-f-]{36}$/);
  await expect(heading(page)).toHaveText(dealName);
  await expect(page).toHaveTitle(`${dealName} · Deals · Leadline`);
  await expectNoA11yViolations(page);

  // The breadcrumb leads back to the list.
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link").click();
  await expect(page).toHaveURL(/\/deals$/);
});

test("every list opens its records, and each detail page passes axe", async ({ page }) => {
  for (const [path, list] of [
    ["/contacts", "Contacts"],
    ["/companies", "Companies"],
    ["/leads", "Leads"],
    ["/cases", "Cases"],
  ] as const) {
    await page.goto(path);
    const link = firstRowLink(page, list);
    const name = ((await link.textContent()) ?? "").trim();
    await link.click();
    await expect(heading(page)).toHaveText(name);
    await expect(page).toHaveTitle(`${name} · ${list} · Leadline`);
    await expect(section(page, "Details")).toBeVisible();
    await expectNoA11yViolations(page);
  }
});

test("a record that doesn't exist is a 404", async ({ page }) => {
  for (const path of ["/contacts/01938c4e-0000-7000-8000-000000000000", "/deals/not-an-id"]) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(404);
  }
});

test("signed-out visitors are sent to sign in", async ({ page }) => {
  await page.goto("/contacts");
  const link = firstRowLink(page, "Contacts");
  const href = (await link.getAttribute("href")) ?? "";
  expect(href).toMatch(/^\/contacts\/[0-9a-f-]{36}$/);
  await page.context().clearCookies();
  await page.goto(href);
  await expect(page).toHaveURL(/\/sign-in/);
});
