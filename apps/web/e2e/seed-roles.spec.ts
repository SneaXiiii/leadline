import { SEED_PASSWORD, SEED_USERS, SEED_WORKSPACE } from "@leadline/db/seed";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Stage 1 gate: each seeded role signs in and sees only what it should. Read-only.
for (const user of SEED_USERS) {
  test(`${user.role} ${user.email} signs in and sees only what a ${user.role} should`, async ({
    page,
  }) => {
    await signIn(page, user.email, SEED_PASSWORD);
    await expect(page.getByRole("link", { name: SEED_WORKSPACE.name })).toBeVisible();
    await expect(page.getByTestId("signed-in-as")).toContainText(user.fullName);
    await expect(page.getByTestId("signed-in-as")).toContainText(user.role);

    await page.getByRole("link", { name: "Team" }).click();
    const members = page.getByRole("region", { name: "Members" });
    for (const teammate of SEED_USERS) {
      await expect(members.getByText(teammate.fullName, { exact: false }).first()).toBeVisible();
    }

    const isAdmin = user.role === "admin";
    await expect(page.getByRole("region", { name: "Invite a teammate" })).toHaveCount(
      isAdmin ? 1 : 0,
    );
    await expect(page.getByRole("region", { name: "Pending invitations" })).toHaveCount(
      isAdmin ? 1 : 0,
    );
    await expect(members.getByRole("combobox", { name: /^Role for / })).toHaveCount(
      isAdmin ? SEED_USERS.length : 0,
    );
    // Admins also choose each member's manager (task 5.2).
    await expect(members.getByRole("combobox", { name: /^Manager for / })).toHaveCount(
      isAdmin ? SEED_USERS.filter((u) => u.role === "member").length : 0,
    );
    await expectNoA11yViolations(page);

    // The API refuses admin-only calls too, not just the UI.
    const response = await page.request.get("/api/trpc/members.invitations");
    expect(response.status()).toBe(isAdmin ? 200 : 403);
  });
}
