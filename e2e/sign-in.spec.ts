import { expect, test } from "@playwright/test";

// The dev login signs in as users from the seed data (`npm run db:reset`).
const SEEDED = [
  { role: "Admin", email: "admin@leadline.test", name: "Ayesha Malik" },
  { role: "Manager", email: "manager@leadline.test", name: "Bilal Ahmed" },
  { role: "Rep", email: "rep1@leadline.test", name: "Ali Raza" },
];

test("a visitor who isn't signed in is sent to the login page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Dev login" })).toBeVisible();
});

for (const { role, email, name } of SEEDED) {
  test(`sign in as ${role.toLowerCase()}, then sign out`, async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: email }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("current-user")).toHaveText(
      `Signed in as ${name} · ${role} at Acme Sales`,
    );

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
  });
}

test("an API request without a session gets 401, not a redirect", async ({ request }) => {
  const response = await request.get("/api/does-not-exist", { maxRedirects: 0 });
  expect(response.status()).toBe(401);
});
