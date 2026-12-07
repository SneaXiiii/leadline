import { SEED_COUNTS, SEED_PASSWORD, SEED_USERS } from "@leadline/db/seed";
import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 2.5: saved views per user, on the seeded workspace. Each run uses its own view name and
// deletes the view at the end, so runs (and the desktop and narrow projects) don't collide.

// The admin sees every seeded contact (members see only their own, task 5.2).
const member = SEED_USERS.find((u) => u.role === "admin");
if (!member) throw new Error("no seeded admin");

const count = (page: Page) => page.getByTestId("list-count");
const menu = (page: Page, label: string | RegExp) =>
  page.locator("summary").filter({ hasText: label });
const all = `${SEED_COUNTS.contacts.toLocaleString("en-US")} contacts`;

test("save a view, reload, reopen it, then delete it", async ({ page }, testInfo) => {
  const name = `Customers ${testInfo.project.name} ${String(Date.now())}`;
  await signIn(page, member.email, SEED_PASSWORD);
  await page.goto("/contacts");
  await expect(count(page)).toHaveText(all);

  // Narrow the list: a stage filter and a search.
  await menu(page, "Stage").click();
  await page.getByRole("checkbox", { name: "Customer", exact: true }).check();
  await page.keyboard.press("Escape");
  await expect(count(page)).not.toHaveText(all);
  const customers = (await count(page).textContent()) ?? "";
  await page.getByLabel("Search contacts").fill("an");
  await expect(page).toHaveURL(/[?&]q=an/);
  await expect(count(page)).not.toHaveText(customers);
  const narrowed = (await count(page).textContent()) ?? "";

  // Save it.
  await menu(page, "Saved views").click();
  await page.getByLabel("Save this view as").fill(name);
  await page.getByRole("button", { name: "Save view" }).click();
  await expect(menu(page, `View: ${name}`)).toBeVisible();
  await expect(page).toHaveURL(/[?&]view=/);

  // A second view with the same name is refused with a clear message.
  await page.getByLabel("Save this view as").fill(name.toUpperCase());
  await page.getByRole("button", { name: "Save view" }).click();
  await expect(page.getByText("You already have a view with that name.")).toBeVisible();
  await page.keyboard.press("Escape");

  // Start over from the plain list, and reload.
  await page.goto("/contacts");
  await page.reload();
  await expect(count(page)).toHaveText(all);
  await expect(page.getByLabel("Search contacts")).toHaveValue("");

  // Reopen the view: the list, the search box and the filter come back.
  await menu(page, "Saved views").click();
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name, exact: true }).click();
  await expect(count(page)).toHaveText(narrowed);
  await expect(page).toHaveURL(/[?&]stage=customer/);
  await expect(page.getByLabel("Search contacts")).toHaveValue("an");
  await expect(menu(page, `View: ${name}`)).toBeVisible();
  await menu(page, "Stage").click();
  await expect(page.getByRole("checkbox", { name: "Customer", exact: true })).toBeChecked();

  // Changing the list leaves the saved view.
  await page.getByRole("checkbox", { name: "Customer", exact: true }).uncheck();
  await page.keyboard.press("Escape");
  await expect(menu(page, "Saved views")).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]view=/);

  // Delete it.
  await menu(page, "Saved views").click();
  await page.getByRole("button", { name: `Delete view ${name}` }).click();
  await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
});
