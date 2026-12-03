import { randomUUID } from "node:crypto";
import { deleteUserByEmail } from "./support/accounts.ts";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";
import { latestEmailTo, linkIn } from "./support/mailbox.ts";

test("an admin invites a teammate, who accepts and sees the workspace", async ({
  page,
  browser,
  account,
}) => {
  const inviteeEmail = `e2e-invitee-${randomUUID().slice(0, 8)}@example.test`;
  try {
    // The admin invites them as a manager.
    await signIn(page, account.email, account.password);
    await page.getByRole("link", { name: "Team" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Team" })).toBeVisible();
    await expectNoA11yViolations(page);

    const invite = page.getByRole("region", { name: "Invite a teammate" });
    await invite.getByLabel("Email").fill(inviteeEmail);
    await invite.getByLabel("Role").selectOption("manager");
    await invite.getByRole("button", { name: "Send invitation" }).click();
    await expect(page.getByText(`Invitation sent to ${inviteeEmail}.`)).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "Pending invitations" })
        .getByText(inviteeEmail, { exact: true }),
    ).toBeVisible();

    // The invitation arrives in the local mail viewer.
    const email = await latestEmailTo(inviteeEmail);
    expect(email.subject).toBe("You're invited to Leadline");
    const link = linkIn(email.html, "/auth/confirm");

    // The invitee, in their own browser, follows the link, sets a password and joins.
    const inviteeContext = await browser.newContext();
    const invitee = await inviteeContext.newPage();
    await invitee.goto(link);
    await expect(invitee).toHaveURL(/\/welcome$/);
    await expect(
      invitee.getByRole("heading", { level: 1, name: `Join ${account.workspaceName}` }),
    ).toBeVisible();
    await expectNoA11yViolations(invitee);
    await invitee.getByLabel("Your name").fill("Sara Manager");
    await invitee.getByLabel("Choose a password").fill("sara-password-123");
    await invitee.getByRole("button", { name: `Join ${account.workspaceName}` }).click();

    await expect(invitee).toHaveURL(/\/$/);
    await expect(invitee.getByRole("link", { name: account.workspaceName })).toBeVisible();
    await expect(invitee.getByTestId("signed-in-as")).toContainText("Sara Manager");
    await expect(invitee.getByTestId("signed-in-as")).toContainText("manager");

    // The password they chose works for signing in again.
    await invitee.getByRole("button", { name: "Sign out" }).click();
    await expect(invitee).toHaveURL(/\/sign-in$/);
    await signIn(invitee, inviteeEmail, "sara-password-123");
    await inviteeContext.close();

    // The admin's team list now includes them, and the invitation is no longer pending.
    await page.reload();
    const members = page.getByRole("region", { name: "Members" });
    await expect(members.getByText("Sara Manager")).toBeVisible();
    await expect(members.getByLabel("Role for Sara Manager")).toHaveValue("manager");
    await expect(page.getByText("No open invitations.")).toBeVisible();
  } finally {
    await deleteUserByEmail(inviteeEmail);
  }
});

test("the only admin can't demote themselves", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await page.goto("/team");
  // The only admin can't demote themselves.
  await page.getByLabel(`Role for ${account.fullName}`).selectOption("member");
  await expect(
    page.getByRole("alert").filter({ hasText: "A workspace needs at least one admin" }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(`Role for ${account.fullName}`)).toHaveValue("admin");
});
