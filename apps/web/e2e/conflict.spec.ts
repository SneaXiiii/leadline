import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { addTeammate } from "./support/accounts.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 5.4: two people edit the same contact in two browsers. When a save clashes, the second
// person sees both values and who saved theirs, then keeps theirs or takes the other person's.

const dialog = (page: Page) => page.getByRole("dialog");
const PROMPT = "Someone else changed this while you were editing";

async function openEditor(page: Page, phone: string) {
  await page.getByRole("button", { name: "Edit contact" }).click();
  await expect(dialog(page).getByLabel("Phone")).toHaveValue(phone);
}
async function saveChanges(page: Page) {
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
}

test("a clash offers keep mine or take theirs", async ({ page, account, browser }) => {
  const sara = await addTeammate(account, "admin");
  await signIn(page, account.email, account.password);
  await page.goto("/contacts");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await dialog(page).getByLabel("First name").fill("Hina");
  await dialog(page).getByLabel("Phone").fill("0300 1111111");
  await dialog(page).getByRole("button", { name: "Add contact" }).click();
  await dialog(page).getByRole("link", { name: "Hina" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Hina" })).toBeVisible();

  const saraPage = await (await browser.newContext()).newPage();
  await signIn(saraPage, sara.email, sara.password);
  await saraPage.goto(page.url());

  // Both open the editor; Sara saves a new phone first.
  await openEditor(page, "0300 1111111");
  await openEditor(saraPage, "0300 1111111");
  await dialog(saraPage).getByLabel("Phone").fill("0300 2222222");
  await saveChanges(saraPage);
  await expect(dialog(saraPage)).toBeHidden();

  // I change the phone and the job title. The phone clashes; nothing is saved yet.
  await dialog(page).getByLabel("Phone").fill("0300 3333333");
  await dialog(page).getByLabel("Job title").fill("Buyer");
  await saveChanges(page);
  const prompt = dialog(page).getByRole("region", { name: PROMPT });
  await expect(prompt.getByRole("alert")).toHaveText(
    `${sara.fullName} changed phone on this contact after you opened it.`,
  );
  await expect(prompt).toContainText("Yours: 0300 3333333");
  await expect(prompt).toContainText(`Theirs: 0300 2222222 (${sara.fullName},`);
  await expect(prompt.getByRole("heading", { name: PROMPT })).toBeFocused();
  await expect(dialog(page).getByRole("button", { name: "Save changes" })).toBeDisabled();
  await expectNoA11yViolations(page);

  // Take theirs: Sara's phone goes into the form, my job title stays, and saving keeps both.
  await prompt.getByRole("button", { name: "Take theirs" }).click();
  await expect(prompt).toBeHidden();
  await expect(dialog(page).getByLabel("Phone")).toHaveValue("0300 2222222");
  await expect(dialog(page).getByLabel("Job title")).toHaveValue("Buyer");
  await expect(dialog(page).getByRole("status")).toContainText("Their Phone is now in the form.");
  await saveChanges(page);
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole("definition").filter({ hasText: /^Buyer$/ })).toBeVisible();

  // Again, on the job title, and this time I keep mine.
  await saraPage.reload();
  await openEditor(page, "0300 2222222");
  await openEditor(saraPage, "0300 2222222");
  await expect(dialog(saraPage).getByLabel("Job title")).toHaveValue("Buyer");
  await dialog(saraPage).getByLabel("Job title").fill("Head buyer");
  await saveChanges(saraPage);
  await expect(dialog(saraPage)).toBeHidden();

  await dialog(page).getByLabel("Job title").fill("Owner");
  await saveChanges(page);
  await expect(prompt).toContainText("Yours: Owner");
  await expect(prompt).toContainText("Theirs: Head buyer");
  await prompt.getByRole("button", { name: "Keep mine" }).click();
  await expect(dialog(page)).toBeHidden();

  // Sara sees my value after a reload, and so do I.
  await saraPage.reload();
  await openEditor(saraPage, "0300 2222222");
  await expect(dialog(saraPage).getByLabel("Job title")).toHaveValue("Owner");
  await openEditor(page, "0300 2222222");
  await expect(dialog(page).getByLabel("Job title")).toHaveValue("Owner");
});
