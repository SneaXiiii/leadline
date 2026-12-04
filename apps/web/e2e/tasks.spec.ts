import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 3.6: callbacks in the contact's timezone, no overlaps, and the task views. Overdue with a
// moving clock is covered by tasks.int.test.ts (a fake clock); here the times are a week ahead.

const dialog = (page: Page) => page.getByRole("dialog");
const tasks = (page: Page) => page.getByRole("region", { name: "Tasks" });

/** A date a week from now, as YYYY-MM-DD. */
const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

async function schedule(page: Page, title: string, time: string) {
  await tasks(page).getByRole("button", { name: "Add task" }).click();
  await expect(dialog(page).getByText("Times are in Asia/Dubai time.")).toBeVisible();
  await dialog(page).getByLabel("What").fill(title);
  await dialog(page).getByLabel("When").fill(`${nextWeek}T${time}`);
  await dialog(page).getByRole("button", { name: "Schedule callback" }).click();
}

test("schedule a callback in the contact's time; an overlapping one is refused", async ({
  page,
  account,
}) => {
  await signIn(page, account.email, account.password);
  await page.goto("/contacts");
  await expect(page.getByTestId("list-count")).toHaveText("0 contacts");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await dialog(page).getByRole("textbox", { name: "First name", exact: true }).fill("Yasir");
  await dialog(page).getByLabel("Timezone").selectOption("Asia/Dubai");
  await dialog(page).getByRole("button", { name: "Add contact" }).click();
  await dialog(page).getByRole("link", { name: "Yasir" }).click();
  await expect(tasks(page).getByText("Nothing to do here yet.")).toBeVisible();

  await schedule(page, "Call back about delivery", "15:00");
  await expect(dialog(page)).toBeHidden();
  const list = tasks(page).getByRole("listitem");
  await expect(list).toHaveCount(1);
  await expect(list.first()).toContainText("Callback: Call back about delivery");
  await expect(list.first()).toContainText("15:00–15:15 (Asia/Dubai)");

  await schedule(page, "Double booked", "15:10");
  await expect(
    dialog(page).getByText("There's already a callback with this person at that time."),
  ).toBeVisible();
  await expectNoA11yViolations(page);
  await page.keyboard.press("Escape");

  // It's on the Tasks page under Upcoming, and Done takes it off.
  await page.getByRole("link", { name: "Tasks", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();
  await page.getByRole("link", { name: "Upcoming" }).click();
  const upcoming = page.getByRole("region", { name: "Upcoming" });
  await expect(upcoming.getByText("Callback: Call back about delivery")).toBeVisible();
  await expect(upcoming.getByRole("link", { name: "Yasir" })).toBeVisible();
  await expectNoA11yViolations(page);
  await upcoming.getByRole("button", { name: 'Mark "Call back about delivery" done' }).click();
  await expect(upcoming.getByText("Nothing scheduled after today.")).toBeVisible();
});
