import type { Page } from "@playwright/test";
import { createAccount, deleteAccount } from "./support/accounts.ts";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Stage 3 gate (docs/PLAN.md): a user runs a full "day" by hand: logs 10 calls, adds notes,
// schedules callbacks, finds a contact by a word in a transcript. Signed in as a member, in a
// fresh workspace, so it can run again and leaves the seeded data alone.

const dialog = (page: Page) => page.getByRole("dialog");
const timeline = (page: Page) => page.getByRole("region", { name: "Timeline" });
const tasks = (page: Page) => page.getByRole("region", { name: "Tasks" });

/** Two days from now, as YYYY-MM-DD: always in the future in the workspace's timezone. */
const later = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const PEOPLE = [
  ["Kamran", "Aziz"],
  ["Rabia", "Nawaz"],
  ["Usman", "Tariq"],
  ["Mehwish", "Iqbal"],
  ["Faisal", "Javed"],
] as const;
const OUTCOMES = [
  ["no_answer", "No answer"],
  ["connected", "Connected"],
] as const;

async function log(page: Page, kind: string, fill: () => Promise<void>) {
  await timeline(page).getByRole("button", { name: "Log activity" }).click();
  await dialog(page)
    .getByRole("group", { name: "Kind of activity" })
    .getByText(kind, { exact: true })
    .click();
  await fill();
  await dialog(page).getByRole("button", { name: /^Log / }).click();
  await expect(dialog(page)).toBeHidden();
}

test("a member runs a full day: 10 calls, notes, callbacks, found by a transcript word", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const account = await createAccount("member");
  try {
    await signIn(page, account.email, account.password);
    await expect(page.getByRole("region", { name: "My tasks today" })).toContainText(
      "Nothing left for today.",
    );

    let calls = 0;
    for (const [i, [first, last]] of PEOPLE.entries()) {
      const name = `${first} ${last}`;
      await page.goto("/contacts");
      await page.getByRole("button", { name: "New", exact: true }).click();
      await dialog(page).getByRole("textbox", { name: "First name", exact: true }).fill(first);
      await dialog(page).getByRole("textbox", { name: "Last name", exact: true }).fill(last);
      await dialog(page).getByRole("button", { name: "Add contact" }).click();
      await dialog(page).getByRole("link", { name }).click();
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

      // Two calls each: no answer, then through.
      for (const [outcome, label] of OUTCOMES) {
        await log(page, "Call", async () => {
          await dialog(page).getByLabel("Outcome").selectOption(outcome);
          await dialog(page).getByLabel("Duration (minutes)").fill("3");
          await dialog(page).getByLabel("What was said").fill(`${label} with ${first}`);
        });
        calls += 1;
      }
      // A note on everyone.
      await log(page, "Note", async () => {
        await dialog(page).getByRole("textbox", { name: "Note" }).fill(`${first} wants a quote.`);
      });
      const entries = timeline(page).getByRole("listitem");
      await expect(entries).toHaveCount(3);
      await expect(entries.first()).toContainText(`${first} wants a quote.`);
      await expect(entries.nth(1)).toContainText("Connected");

      // A callback with the first three, each at a different time.
      if (i < 3) {
        await tasks(page).getByRole("button", { name: "Add task" }).click();
        await dialog(page).getByLabel("What").fill(`Call ${first} back with prices`);
        await dialog(page)
          .getByLabel("When")
          .fill(`${later}T${String(11 + i)}:00`);
        await dialog(page).getByRole("button", { name: "Schedule callback" }).click();
        await expect(dialog(page)).toBeHidden();
        await expect(tasks(page).getByRole("listitem")).toContainText(
          `Callback: Call ${first} back with prices`,
        );
      }

      // Mehwish's connected call gets a transcript with a word said nowhere else.
      if (first === "Mehwish") {
        // Newest first: the note, then the connected call.
        await entries
          .nth(1)
          .locator('input[type="file"][aria-label="Add transcript"]')
          .setInputFiles({
            name: "mehwish.txt",
            mimeType: "text/plain",
            buffer: Buffer.from("Mehwish: The old compressor in the cold room keeps tripping.\n"),
          });
        await expect(
          timeline(page).locator("details").filter({ hasText: "Transcript" }),
        ).toBeVisible();
      }
    }
    expect(calls).toBe(10);

    // The callbacks are on the Tasks page, mine, upcoming.
    await page.getByRole("link", { name: "Tasks", exact: true }).click();
    await page.getByRole("link", { name: "Upcoming" }).click();
    await expect(
      page.getByRole("region", { name: "Upcoming" }).getByText(/^Callback: Call .* back/),
    ).toHaveCount(3);

    // Find the contact by a word that appears only in the transcript.
    const box = page.getByRole("search", { name: "Search everything" });
    await box.getByRole("searchbox", { name: "Search everything" }).fill("compressor");
    await box.getByRole("button", { name: "Search" }).click();
    await expect(page.getByRole("region", { name: "Contacts" })).toHaveCount(0);
    const found = page.getByRole("region", { name: "Call transcripts" });
    await expect(found.locator("mark")).toHaveText("compressor");
    await expectNoA11yViolations(page);
    await found.getByRole("link", { name: "Mehwish Iqbal" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Mehwish Iqbal" })).toBeVisible();

    // The dashboard remembers the day's records, most recent first.
    await page.getByRole("link", { name: "Dashboard" }).click();
    const recent = page.getByRole("region", { name: "Recently viewed" }).getByRole("link");
    await expect(recent).toHaveCount(PEOPLE.length);
    await expect(recent.first()).toHaveText("Mehwish Iqbal");
    await expectNoA11yViolations(page);
  } finally {
    await deleteAccount(account);
  }
});
