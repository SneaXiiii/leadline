import { expect, test } from "@playwright/test";

test("the login page loads", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Leadline" })).toBeVisible();
});

test("the app reaches the local database and auth", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(await response.json()).toEqual({ ok: true, database: { ok: true }, auth: { ok: true } });
});
