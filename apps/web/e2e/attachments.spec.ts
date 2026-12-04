import { SEED_PASSWORD, SEED_USERS } from "@leadline/db/seed";
import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 3.4: files on timeline entries, checked by content, viewed through short-lived links.
// Runs in a fresh workspace.

const dialog = (page: Page) => page.getByRole("dialog");
const timeline = (page: Page) => page.getByRole("region", { name: "Timeline" });
const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
// What every Windows program starts with, dressed up as a PDF.
const program = Buffer.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff, 0xff, 0, 0]);

test("attach a PDF to a note, open it; a disguised program is refused", async ({
  page,
  account,
  browser,
}) => {
  await signIn(page, account.email, account.password);
  await page.goto("/contacts");
  await expect(page.getByTestId("list-count")).toHaveText("0 contacts");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await dialog(page).getByRole("textbox", { name: "First name", exact: true }).fill("Imran");
  await dialog(page).getByRole("button", { name: "Add contact" }).click();
  await dialog(page).getByRole("link", { name: "Imran" }).click();

  await timeline(page).getByRole("button", { name: "Log activity" }).click();
  await dialog(page)
    .getByRole("group", { name: "Kind of activity" })
    .getByText("Note", { exact: true })
    .click();
  await dialog(page).getByRole("textbox", { name: "Note" }).fill("Sent the signed quote");
  await dialog(page).getByRole("button", { name: "Log note" }).click();
  await expect(dialog(page)).toBeHidden();

  const fileInput = timeline(page).locator('input[type="file"]');
  await fileInput.setInputFiles({
    name: "invoice.pdf",
    mimeType: "application/pdf",
    buffer: program,
  });
  await expect(timeline(page).getByText("That kind of file can't be attached.")).toBeVisible();

  await fileInput.setInputFiles({
    name: "Quote 2027.pdf",
    mimeType: "application/pdf",
    buffer: pdf,
  });
  const link = timeline(page).getByRole("link", { name: "Quote 2027.pdf" });
  await expect(link).toBeVisible();
  await expect(timeline(page).getByText("That kind of file can't be attached.")).toBeHidden();
  await expectNoA11yViolations(page);

  // The link redirects to a short-lived signed URL that serves the file.
  const href = (await link.getAttribute("href")) ?? "";
  const redirect = await page.request.get(href, { maxRedirects: 0 });
  expect(redirect.status()).toBe(302);
  expect(redirect.headers().location).toMatch(/token=/);
  const file = await page.request.get(href);
  expect(file.status()).toBe(200);
  expect(Buffer.from(await file.body()).equals(pdf)).toBe(true);

  // Someone signed out gets nothing; someone in another workspace can't open it either.
  const anonymous = await browser.newContext();
  expect((await anonymous.request.get(href, { maxRedirects: 0 })).status()).toBe(401);
  const upload = await anonymous.request.post("/api/attachments", {
    multipart: {
      interactionId: "01938c4e-0000-7000-8000-000000000000",
      file: { name: "a.pdf", mimeType: "application/pdf", buffer: pdf },
    },
  });
  expect(upload.status()).toBe(401);
  await anonymous.close();

  const outsider = await browser.newContext();
  const outsiderPage = await outsider.newPage();
  const member = SEED_USERS.find((u) => u.role === "member");
  if (!member) throw new Error("no seeded member");
  await signIn(outsiderPage, member.email, SEED_PASSWORD);
  expect((await outsiderPage.request.get(href, { maxRedirects: 0 })).status()).toBe(404);
  await outsider.close();
});
