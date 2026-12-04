import type { Page } from "@playwright/test";
import { SEED_PASSWORD, SEED_USERS } from "@leadline/db/seed";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 3.8: the home dashboard shows my tasks today, my overdue callbacks and recently viewed.

const members = SEED_USERS.filter((u) => u.role === "member");
const section = (page: Page, name: string) => page.getByRole("region", { name });

// Read-only on the seed: every seeded person has two missed callbacks and tasks of their own.
for (const user of members) {
  test(`seeded ${user.email} sees their own tasks only`, async ({ page }) => {
    await signIn(page, user.email, SEED_PASSWORD);
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();

    const overdue = section(page, "Overdue callbacks").getByRole("listitem");
    await expect(overdue).toHaveCount(2);
    const today = section(page, "My tasks today").getByRole("listitem");
    for (const item of [...(await overdue.all()), ...(await today.all())]) {
      await expect(item).toContainText(user.fullName);
      for (const other of SEED_USERS.filter((u) => u.id !== user.id)) {
        await expect(item).not.toContainText(other.fullName);
      }
    }
    await expect(overdue.first()).toContainText("Callback: Call back");
    await expect(overdue.first()).toContainText("Overdue");
    await expectNoA11yViolations(page);
  });
}

test("records I open show up under Recently viewed", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await expect(section(page, "Recently viewed")).toContainText(
    "Records you open will show up here.",
  );
  await expect(section(page, "My tasks today")).toContainText("Nothing left for today.");

  await page.goto("/companies");
  await page.getByRole("button", { name: "New", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Thar Coal Traders");
  await dialog.getByRole("button", { name: "Add company" }).click();
  await dialog.getByRole("link", { name: "Thar Coal Traders" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Thar Coal Traders" })).toBeVisible();

  await page.getByRole("link", { name: "Dashboard" }).click();
  const recent = section(page, "Recently viewed");
  await expect(recent.getByRole("link", { name: "Thar Coal Traders" })).toBeVisible();
  await expect(recent).toContainText("Company");
  await expectNoA11yViolations(page);
});
