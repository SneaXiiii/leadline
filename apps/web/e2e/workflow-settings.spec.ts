import { SEED_PASSWORD, SEED_USERS } from "@leadline/db/seed";
import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 2.10: admins edit pipelines, stages, case statuses and priorities. Renaming a stage keeps
// its deals where they are. Runs in a fresh workspace (the `account` fixture is its admin).

const dialog = (page: Page) => page.getByRole("dialog");
const stages = (page: Page) => page.getByRole("region", { name: "Sales pipeline" });

test("rename a stage with a deal in it, add and reorder stages, add a priority", async ({
  page,
  account,
}) => {
  await signIn(page, account.email, account.password);

  // A deal in the first stage.
  await page.goto("/deals");
  // Wait for the page to be interactive before using the shortcut.
  await expect(page.getByTestId("list-count")).toHaveText("0 deals");
  await page.keyboard.press("Alt+n");
  await dialog(page).getByLabel("Deal name").fill("Fleet order");
  await dialog(page).getByRole("button", { name: "Add deal" }).click();
  await dialog(page).getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("cell", { name: "New", exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Pipelines and cases" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Pipelines and cases" })).toBeVisible();
  await expectNoA11yViolations(page);

  // Rename "New" to "Inbound".
  await stages(page).getByRole("button", { name: "Edit New" }).click();
  await dialog(page).getByLabel("Name").fill("Inbound");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(stages(page).getByText("Inbound", { exact: true })).toBeVisible();

  // It can't be removed while the deal is in it.
  await stages(page).getByRole("button", { name: "Remove Inbound" }).click();
  await expect(
    stages(page).getByText('1 deal is still in "Inbound". Move it first.'),
  ).toBeVisible();

  // Add a stage and move it up past Lost and Won.
  await stages(page).getByLabel("New stage").fill("Demo");
  await stages(page).getByLabel("Chance %").fill("40");
  await stages(page).getByRole("button", { name: "Add stage" }).click();
  await expect(stages(page).getByText("Demo", { exact: true })).toBeVisible();
  await stages(page).getByRole("button", { name: "Move Demo up" }).click();
  await expect(stages(page).getByRole("button", { name: "Move Demo down" })).toBeEnabled();
  await stages(page).getByRole("button", { name: "Move Demo up" }).click();
  const names = stages(page).locator("ol > li > span:first-child > span:first-child");
  await expect(names).toHaveText([
    "Inbound",
    "Qualified",
    "Proposal",
    "Negotiation",
    "Demo",
    "Won",
    "Lost",
  ]);

  // A case priority.
  const priorities = page.getByRole("region", { name: "Case priorities" });
  await priorities.getByLabel("New priority").fill("Critical");
  await priorities.getByRole("button", { name: "Add priority" }).click();
  await expect(priorities.getByText("Critical", { exact: true })).toBeVisible();
  await expectNoA11yViolations(page);

  // The deal is where it was, under the new name, and the new stage is a choice for it.
  await page.goto("/deals");
  await expect(page.getByRole("cell", { name: "Inbound", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Fleet order" }).click();
  await expect(
    page.getByRole("region", { name: "Details" }).getByText("Inbound", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit deal" }).click();
  await dialog(page).getByLabel("Stage").selectOption({ label: "Demo" });
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(
    page.getByRole("region", { name: "Details" }).getByText("Demo", { exact: true }),
  ).toBeVisible();
});

test("members see the pipelines but can't change them", async ({ page }) => {
  const member = SEED_USERS.find((u) => u.role === "member");
  if (!member) throw new Error("no seeded member");
  await signIn(page, member.email, SEED_PASSWORD);
  await page.goto("/settings/workflow");
  await expect(page.getByRole("region", { name: "Sales pipeline" })).toBeVisible();
  await expect(page.getByText("Only admins can change these.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add stage" })).toHaveCount(0);
  await expectNoA11yViolations(page);
});
