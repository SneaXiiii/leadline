import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 3.7: one search box finds records by name and by words in notes and call transcripts.
// Fresh workspace.

const dialog = (page: Page) => page.getByRole("dialog");
const timeline = (page: Page) => page.getByRole("region", { name: "Timeline" });

test("a word only in a call transcript finds the contact", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await page.goto("/contacts");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await dialog(page).getByRole("textbox", { name: "First name", exact: true }).fill("Nadia");
  await dialog(page).getByRole("textbox", { name: "Last name", exact: true }).fill("Rehman");
  await dialog(page).getByRole("button", { name: "Add contact" }).click();
  await dialog(page).getByRole("link", { name: "Nadia Rehman" }).click();
  await expect(page).toHaveURL(/\/contacts\/[\w-]+$/);
  const contactUrl = page.url();

  await timeline(page).getByRole("button", { name: "Log activity" }).click();
  await dialog(page).getByRole("button", { name: "Log call" }).click();
  await expect(dialog(page)).toBeHidden();
  await timeline(page)
    .locator('input[type="file"][aria-label="Add transcript"]')
    .setInputFiles({
      name: "nadia.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Nadia: Can you quote for a dehumidifier in the clinic?\n"),
    });
  await expect(timeline(page).locator("details").filter({ hasText: "Transcript" })).toBeVisible();

  // The header search box, from any page.
  await page.goto("/tasks");
  const box = page.getByRole("search", { name: "Search everything" });
  await box.getByRole("searchbox", { name: "Search everything" }).fill("dehumidifier");
  await box.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/\/search\?q=dehumidifier$/);
  await expect(page.getByRole("heading", { level: 1, name: "Search" })).toBeVisible();

  const transcripts = page.getByRole("region", { name: "Call transcripts" });
  await expect(transcripts.locator("mark")).toHaveText("dehumidifier");
  await expect(page.getByRole("region", { name: "Contacts" })).toHaveCount(0);
  await expectNoA11yViolations(page);

  // A name, with a small typo, finds the contact itself.
  const again = page.getByRole("search", { name: "Search again" });
  await again.getByRole("searchbox", { name: "Search again" }).fill("Nadia Rahman");
  await again.getByRole("button", { name: "Search" }).click();
  await expect(
    page.getByRole("region", { name: "Contacts" }).getByRole("link", { name: "Nadia Rehman" }),
  ).toBeVisible();

  await page.goBack();
  await transcripts.getByRole("link", { name: "Nadia Rehman" }).click();
  await expect(page).toHaveURL(contactUrl);
});

test("nothing found says so", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await page.goto("/search?q=zzqqxx");
  await expect(page.getByRole("main").getByRole("status")).toHaveText(
    "Nothing found for “zzqqxx”.",
  );
  await expectNoA11yViolations(page);
});
