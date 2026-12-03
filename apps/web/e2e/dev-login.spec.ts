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

test("a production build hides dev login", async ({ page, account: _ }) => {
  test.skip(!production, "run with CI=1 to test the production build");
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in to Leadline" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Dev login" })).toHaveCount(0);
  await expect(page.getByText("Dev login")).toHaveCount(0);
});
