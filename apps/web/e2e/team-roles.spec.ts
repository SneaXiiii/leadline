import { createAccount, deleteAccount, type Account } from "./support/accounts.ts";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

let member: Account;
test.beforeEach(async () => {
  member = await createAccount("member");
});
test.afterEach(async () => {
  await deleteAccount(member);
});

test("a member sees the team but no invite or role controls", async ({ page }) => {
  await signIn(page, member.email, member.password);
  await page.goto("/team");
  await expect(
    page.getByRole("region", { name: "Members" }).getByText(member.fullName),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Invite a teammate" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Pending invitations" })).toHaveCount(0);
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await expectNoA11yViolations(page);
});
