import { randomUUID } from "node:crypto";
import { seed } from "@leadline/db/seed";
import { expect, test } from "@playwright/test";
import { deleteAllWorkspaces, deleteUserByEmail } from "../support/accounts.ts";
import { expectNoA11yViolations } from "../support/axe.ts";

// Needs an empty database, so this project runs alone, after every other spec (see
// playwright.config.ts). It deletes all workspaces first and restores the seed afterwards.

const email = `e2e-setup-${randomUUID().slice(0, 8)}@example.test`;

test.beforeAll(async () => {
  await deleteAllWorkspaces();
});

test.afterAll(async () => {
  await deleteUserByEmail(email);
  // Put the demo workspace back for the next run and for local use.
  await seed({
    databaseUrl: process.env.DATABASE_URL ?? "",
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? "",
  });
});

test("fresh database: setup creates the workspace and lands the admin on an empty dashboard", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByRole("heading", { level: 1, name: "Set up Leadline" })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByLabel("Company name").fill("Acme Leads");
  await page.getByLabel("Your name").fill("Ayesha Admin");
  await page.getByLabel("Your email").fill(email);
  await page.getByLabel("Choose a password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create workspace" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "Acme Leads" })).toBeVisible();
  await expect(page.getByTestId("signed-in-as")).toContainText("Ayesha Admin");
  await expect(page.getByTestId("signed-in-as")).toContainText("admin");
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  await expect(page.getByText("Nothing left for today.")).toBeVisible();
  await expect(page.getByText("Records you open will show up here.")).toBeVisible();

  // Setup is a one-time step.
  await page.goto("/setup");
  await expect(page).not.toHaveURL(/\/setup$/);
});
