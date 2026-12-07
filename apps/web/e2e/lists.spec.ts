import { SEED_COUNTS, SEED_PASSWORD, SEED_USERS } from "@leadline/db/seed";
import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 2.4: list views on the seeded workspace (5,000 contacts). Read-only.

const admin = SEED_USERS.find((u) => u.role === "admin");
if (!admin) throw new Error("no seeded admin");

const count = (page: Page) => page.getByTestId("list-count");
const list = (page: Page, name: string) => page.getByRole("region", { name });
/** The toolbar's filter and column menus (native <details>). */
const menu = (page: Page, label: string) => page.locator("summary").filter({ hasText: label });

/** Milliseconds from `act` until the result count shows something other than `before`. */
async function timeUntilCountChanges(page: Page, before: string, act: () => Promise<void>) {
  const started = Date.now();
  await act();
  await expect(count(page)).not.toHaveText(before);
  await expect(count(page)).not.toHaveText("Loading…");
  return Date.now() - started;
}

test.beforeEach(async ({ page }) => {
  await signIn(page, admin.email, SEED_PASSWORD);
});

test("the contact list shows all 5,000 contacts, virtualized, and passes axe", async ({ page }) => {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Contacts" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Contacts" })).toBeVisible();
  await expect(count(page)).toHaveText(`${SEED_COUNTS.contacts.toLocaleString("en-US")} contacts`);
  const rows = list(page, "Contacts").locator("tbody tr[aria-rowindex]");
  await expect(rows.first()).toBeVisible();
  // Only a window of rows is in the page, not all 5,000.
  expect(await rows.count()).toBeLessThan(80);
  await expectNoA11yViolations(page);
});

test("search and filters respond in under a second and live in the URL", async ({ page }) => {
  await page.goto("/contacts");
  const all = `${SEED_COUNTS.contacts.toLocaleString("en-US")} contacts`;
  await expect(count(page)).toHaveText(all);

  // A stage filter.
  await menu(page, "Stage").click();
  const filterTime = await timeUntilCountChanges(page, all, async () => {
    await page.getByRole("checkbox", { name: "Customer", exact: true }).check();
  });
  expect(filterTime).toBeLessThan(1000);
  await expect(page).toHaveURL(/[?&]stage=customer/);
  const customers = (await count(page).textContent()) ?? "";
  expect(customers).toMatch(/^[\d,]+ contacts$/);

  // A search on top of it (includes the 250 ms typing pause).
  const firstName = await list(page, "Contacts")
    .locator("tbody tr[aria-rowindex] td")
    .first()
    .textContent();
  const lastName = (firstName ?? "").trim().split(" ").at(-1) ?? "";
  const searchTime = await timeUntilCountChanges(page, customers, async () => {
    await page.getByLabel("Search contacts").fill(lastName);
  });
  expect(searchTime).toBeLessThan(1000);
  await expect(page).toHaveURL(new RegExp(`[?&]q=${encodeURIComponent(lastName)}`));
  const narrowed = (await count(page).textContent()) ?? "";

  // The URL holds the whole view: a reload shows the same list.
  await page.reload();
  await expect(count(page)).toHaveText(narrowed);
  await expect(page.getByLabel("Search contacts")).toHaveValue(lastName);
  await menu(page, "Stage").click();
  await expect(page.getByRole("checkbox", { name: "Customer", exact: true })).toBeChecked();
  // Escape closes the menu (on a narrow screen it covers the toolbar).
  await page.keyboard.press("Escape");
  await expect(page.getByRole("checkbox", { name: "Customer", exact: true })).toBeHidden();

  await page.getByRole("button", { name: "Clear search and filters" }).click();
  await expect(count(page)).toHaveText(all);
});

test("sorting by a column header and choosing columns", async ({ page }) => {
  await page.goto("/contacts");
  const table = list(page, "Contacts");
  await expect(table.locator("tbody tr[aria-rowindex]").first()).toBeVisible();

  await table.getByRole("button", { name: /^Name/ }).click();
  await expect(page).toHaveURL(/sort=name\.desc/);
  await expect(table.getByRole("columnheader", { name: /Name/ })).toHaveAttribute(
    "aria-sort",
    "descending",
  );

  await menu(page, "Columns").click();
  await page.getByRole("checkbox", { name: "Email" }).uncheck();
  await expect(table.getByRole("columnheader", { name: "Email" })).toHaveCount(0);
  await expect(page).toHaveURL(/cols=/);
  await page.getByRole("checkbox", { name: "Title" }).check();
  await expect(table.getByRole("columnheader", { name: "Title" })).toBeVisible();
});

test("scrolling loads more rows from the server", async ({ page }) => {
  await page.goto("/contacts?sort=created.desc");
  const table = list(page, "Contacts");
  await expect(table.locator("tbody tr[aria-rowindex]").first()).toBeVisible();
  // Scroll past the first page (100 rows).
  for (let i = 0; i < 6; i++) {
    await table.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await page.waitForTimeout(150);
  }
  const lastIndex = await table
    .locator("tbody tr[aria-rowindex]")
    .last()
    .getAttribute("aria-rowindex");
  expect(Number(lastIndex)).toBeGreaterThan(102);
});

test("every record list loads with its seeded count", async ({ page }) => {
  for (const [path, label, total] of [
    ["/companies", "companies", SEED_COUNTS.accounts],
    ["/leads", "leads", SEED_COUNTS.leads],
    ["/deals", "deals", SEED_COUNTS.deals],
    ["/cases", "cases", SEED_COUNTS.cases],
  ] as const) {
    await page.goto(path);
    await expect(count(page)).toHaveText(`${total.toLocaleString("en-US")} ${label}`);
  }
  await expectNoA11yViolations(page);
});
