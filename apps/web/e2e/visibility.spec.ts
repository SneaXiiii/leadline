import type { Browser, Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { addTeammate } from "./support/accounts.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 5.2: an admin puts a member on a manager's team; the manager then sees the member's
// leads, and another member doesn't.

async function as(browser: Browser, email: string, password: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email, password);
  return page;
}
const leadCount = async (page: Page) => {
  await page.goto("/leads");
  return page.getByTestId("list-count");
};

test("a manager sees their team's leads; other members don't", async ({
  page,
  account,
  browser,
}) => {
  const manager = await addTeammate(account, "manager");
  const ali = await addTeammate(account, "member");
  const sara = await addTeammate(account, "member");

  await signIn(page, account.email, account.password);
  await page.goto("/team");
  await page.getByLabel(`Manager for ${ali.fullName}`).selectOption({ label: manager.fullName });
  await expect(page.getByLabel(`Manager for ${ali.fullName}`)).toHaveValue(manager.userId);
  await expectNoA11yViolations(page);

  const aliPage = await as(browser, ali.email, ali.password);
  await aliPage.goto("/leads");
  await aliPage.getByRole("button", { name: "New", exact: true }).click();
  const dialog = aliPage.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "First name", exact: true }).fill("Zainab");
  await dialog.getByRole("button", { name: "Add lead" }).click();
  await expect(dialog.getByRole("link", { name: "Zainab" })).toBeVisible();

  const managerPage = await as(browser, manager.email, manager.password);
  await expect(await leadCount(managerPage)).toHaveText("1 lead");
  await expect(managerPage.getByRole("link", { name: "Zainab" })).toBeVisible();

  const saraPage = await as(browser, sara.email, sara.password);
  await expect(await leadCount(saraPage)).toHaveText("0 leads");
  await expect(await leadCount(page)).toHaveText("1 lead");
});
