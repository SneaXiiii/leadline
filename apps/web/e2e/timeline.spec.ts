import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 3.3: log each kind of activity by hand; the timeline shows them newest first with the
// author. Runs in a fresh workspace.

const dialog = (page: Page) => page.getByRole("dialog");
const timeline = (page: Page) => page.getByRole("region", { name: "Timeline" });

async function log(page: Page, kind: string, fill: (page: Page) => Promise<void>) {
  await timeline(page).getByRole("button", { name: "Log activity" }).click();
  await dialog(page)
    .getByRole("group", { name: "Kind of activity" })
    .getByText(kind, { exact: true })
    .click();
  await fill(page);
  await dialog(page).getByRole("button", { name: /^Log / }).click();
  await expect(dialog(page)).toBeHidden();
}

test("log a call, email, WhatsApp message, meeting and note; newest first, with author", async ({
  page,
  account,
}) => {
  await signIn(page, account.email, account.password);
  await page.goto("/contacts");
  await expect(page.getByTestId("list-count")).toHaveText("0 contacts");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await dialog(page).getByRole("textbox", { name: "First name", exact: true }).fill("Nadia");
  await dialog(page).getByRole("button", { name: "Add contact" }).click();
  await dialog(page).getByRole("link", { name: "Nadia" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Nadia" })).toBeVisible();
  await expect(timeline(page).getByText("Nothing logged yet.")).toBeVisible();

  await log(page, "Call", async (p) => {
    await dialog(p).getByLabel("Outcome").selectOption("no_answer");
    await dialog(p).getByLabel("Duration (minutes)").fill("1");
    await dialog(p).getByLabel("What was said").fill("Rang, no answer");
  });
  await log(page, "Email", async (p) => {
    await dialog(p).getByLabel("Subject").fill("Price list");
    await dialog(p).getByLabel("Message").fill("Sent the 2027 price list.");
  });
  await log(page, "WhatsApp", async (p) => {
    await dialog(p).getByLabel("Direction").selectOption("inbound");
    await dialog(p).getByLabel("Message").fill("Can we meet Tuesday?");
  });
  await log(page, "Meeting", async (p) => {
    await dialog(p).getByLabel("Subject").fill("Showroom visit");
    await dialog(p).getByLabel("Duration (minutes)").fill("45");
  });
  // A note needs text.
  await timeline(page).getByRole("button", { name: "Log activity" }).click();
  await dialog(page)
    .getByRole("group", { name: "Kind of activity" })
    .getByText("Note", { exact: true })
    .click();
  await dialog(page).getByRole("button", { name: "Log note" }).click();
  await expect(dialog(page).getByText("Write the note.")).toBeVisible();
  await expectNoA11yViolations(page);
  await dialog(page).getByRole("textbox", { name: "Note" }).fill("Prefers calls after 4pm");
  await dialog(page).getByRole("button", { name: "Log note" }).click();
  await expect(dialog(page)).toBeHidden();

  // Newest first, each with who logged it.
  const entries = timeline(page).getByRole("listitem");
  await expect(entries).toHaveCount(5);
  await expect(entries.locator("> div > span:first-child")).toHaveText([
    /^Note/,
    /^Meeting.*45 min/,
    /^WhatsApp message.*Inbound/,
    /^Email.*Outbound/,
    /^Call.*Outbound · No answer · 1 min/,
  ]);
  for (const entry of await entries.all()) {
    await expect(entry).toContainText(account.fullName);
  }
  await expect(entries.nth(1)).toContainText("Showroom visit");
  await expect(entries.nth(4)).toContainText("Rang, no answer");

  // Last contacted moved (the note doesn't count; the meeting was the last contact).
  await expect(
    page.getByRole("region", { name: "Details" }).getByText(/\(meeting\)$/),
  ).toBeVisible();
  await expectNoA11yViolations(page);
});
