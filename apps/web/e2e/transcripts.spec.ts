import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 3.5: a call's transcript, uploaded as a file and shown as clean text. Fresh workspace.

const dialog = (page: Page) => page.getByRole("dialog");
const timeline = (page: Page) => page.getByRole("region", { name: "Timeline" });

const vtt = Buffer.from(
  "WEBVTT\n\n1\n00:00:00.500 --> 00:00:03.000\n<v Tariq>Is the generator still on offer?\n\n2\n00:00:03.200 --> 00:00:06.000\n<v Agent>Yes, until Friday.\n",
);

test("add a .vtt transcript to a call and read it as plain text", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await page.goto("/contacts");
  await expect(page.getByTestId("list-count")).toHaveText("0 contacts");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await dialog(page).getByRole("textbox", { name: "First name", exact: true }).fill("Tariq");
  await dialog(page).getByRole("button", { name: "Add contact" }).click();
  await dialog(page).getByRole("link", { name: "Tariq" }).click();

  await timeline(page).getByRole("button", { name: "Log activity" }).click();
  await dialog(page).getByRole("button", { name: "Log call" }).click();
  await expect(dialog(page)).toBeHidden();

  // A file that isn't a transcript is refused with a reason.
  const input = timeline(page).locator('input[type="file"][aria-label="Add transcript"]');
  await input.setInputFiles({
    name: "call.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.7"),
  });
  await expect(
    timeline(page).getByText("Transcripts can be .txt, .docx, .vtt or .srt files."),
  ).toBeVisible();

  await input.setInputFiles({ name: "tariq-call.vtt", mimeType: "text/vtt", buffer: vtt });
  const transcript = timeline(page).locator("details").filter({ hasText: "Transcript" });
  await expect(transcript).toContainText("tariq-call.vtt");
  await expect(timeline(page).getByRole("button", { name: "Add transcript" })).toHaveCount(0);

  await transcript.locator("summary").click();
  await expect(transcript).toContainText("Tariq: Is the generator still on offer?");
  await expect(transcript).toContainText("Agent: Yes, until Friday.");
  await expect(transcript).not.toContainText("-->");
  await expectNoA11yViolations(page);
});
