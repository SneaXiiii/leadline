import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, test } from "./support/fixtures.ts";

const production = process.env.E2E_SERVER_MODE === "production";

test("dev login signs in as a local user in one click", async ({ page, account }) => {
  test.skip(production, "dev login only exists outside production builds");
  await page.goto("/sign-in");
  const devLogin = page.getByRole("region", { name: "Dev login" });
  await expect(devLogin).toBeVisible();
  await expectNoA11yViolations(page);

  await devLogin.getByRole("button", { name: `Sign in as ${account.fullName}` }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("signed-in-as")).toContainText(account.fullName);
});

// Task 6.3: while anyone can sign in as anyone, every screen says the data is for show.
test("a demo data banner shows while one-click sign-in is on", async ({ page, account }) => {
  test.skip(production, "one-click sign-in is off in the production build CI tests");
  const banner = page.getByRole("complementary", { name: "Demo data" });
  await page.goto("/sign-in");
  await expect(banner).toContainText("Don't enter real customer details");
  await page
    .getByRole("region", { name: "Dev login" })
    .getByRole("button", { name: `Sign in as ${account.fullName}` })
    .click();
  await expect(page.getByTestId("signed-in-as")).toBeVisible();
  await expect(banner).toBeVisible();
  await expectNoA11yViolations(page);
});

test("a production build hides dev login", async ({ page, account: _ }) => {
  test.skip(!production, "run with CI=1 to test the production build");
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in to Leadline" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Dev login" })).toHaveCount(0);
  await expect(page.getByText("Dev login")).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Demo data" })).toHaveCount(0);
});
