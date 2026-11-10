import { expect, test, type Page } from "@playwright/test";

// Uses the seeded admin, rep and "newcomer" (a user with no workspace). The test undoes its own
// changes, so it can run again without a reseed.
test.describe.configure({ mode: "serial" });

async function signInAs(page: Page, email: string) {
  await page.goto("/login");
  await page.getByRole("button", { name: email }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

async function signOut(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
}

test("a rep can't open the team page", async ({ page }) => {
  await signInAs(page, "rep1@leadline.test");
  await expect(page.getByRole("link", { name: "Team" })).toHaveCount(0);

  await page.goto("/settings/team");
  await expect(page.getByText("You don't have access to this page")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Invite a teammate" })).toHaveCount(0);
});

test("an admin invites a teammate, who joins with the invited role and is later removed", async ({
  page,
}) => {
  const newcomer = "newcomer@leadline.test";

  await signInAs(page, "admin@leadline.test");
  await page.getByRole("link", { name: "Team" }).click();
  await page.getByLabel("Email").fill(newcomer);
  await page.getByLabel("Role").selectOption("manager");
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByRole("status")).toHaveText(`Invited ${newcomer}.`);
  const pending = page.getByRole("region", { name: "Pending invites" });
  await expect(pending.getByText(newcomer)).toBeVisible();
  await signOut(page);

  // The invited person has no workspace, so they land on the welcome page and join from there.
  await signInAs(page, newcomer);
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByRole("button", { name: "Join Acme Sales" }).click();
  await expect(page.getByTestId("current-user")).toHaveText(
    "Signed in as Nadia Yousaf · Manager at Acme Sales",
  );
  await signOut(page);

  // Put things back: the admin removes them again.
  await signInAs(page, "admin@leadline.test");
  await page.goto("/settings/team");
  await expect(page.getByRole("region", { name: "Pending invites" })).toHaveCount(0);
  await page.getByRole("button", { name: "Remove Nadia Yousaf" }).click();
  await expect(page.getByRole("region", { name: "Members" }).getByText(newcomer)).toHaveCount(0);
});
