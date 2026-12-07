import { SEED_PASSWORD, SEED_USERS } from "@leadline/db/seed";
import type { Page } from "@playwright/test";
import { createAccount, deleteAccount } from "./support/accounts.ts";
import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Stage 2 gate (docs/PLAN.md):
// - Signed in as a member, create and update 20 records of mixed types with no errors.
// - Every screen works at 360 px wide and passes axe.

const dialog = (page: Page) => page.getByRole("dialog");

/** Opens quick-add on a type, fills text fields by label, saves, and checks it saved. */
async function quickAdd(page: Page, type: string, fill: Record<string, string>) {
  await page.getByRole("button", { name: "New", exact: true }).click();
  await dialog(page)
    .getByRole("group", { name: "What to add" })
    .getByText(type, { exact: true })
    .click();
  await fillAndSave(page, fill, `Add ${type.toLowerCase()}`);
  await expect(dialog(page).getByRole("heading", { name: `${type} added` })).toBeVisible();
}

async function fillAndSave(page: Page, fill: Record<string, string>, button: string) {
  for (const [label, value] of Object.entries(fill)) {
    await dialog(page).getByRole("textbox", { name: label, exact: true }).fill(value);
  }
  await dialog(page).getByRole("button", { name: button }).click();
}

/** Opens a record from its list, edits it, and checks the change shows on its page. */
async function edit(
  page: Page,
  path: string,
  name: string,
  noun: string,
  change: (page: Page) => Promise<void>,
  shows: string,
) {
  await page.goto(path);
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await page.getByRole("button", { name: `Edit ${noun}` }).click();
  await change(page);
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(
    page.getByRole("region", { name: "Details" }).getByText(shows, { exact: true }),
  ).toBeVisible();
}

test("a member creates and updates 20 records of mixed types with no errors", async ({ page }) => {
  test.setTimeout(300_000);
  const account = await createAccount("member");
  try {
    await signIn(page, account.email, account.password);
    await page.goto("/contacts");
    await expect(page.getByTestId("list-count")).toHaveText("0 contacts");

    // 20 creates: 4 of each type.
    for (let i = 1; i <= 4; i++) {
      await quickAdd(page, "Company", { Name: `Gate Co ${String(i)}` });
      await dialog(page).getByRole("button", { name: "Done" }).click();
      await quickAdd(page, "Contact", {
        "First name": "Gate",
        "Last name": `Person ${String(i)}`,
        Email: `gate${String(i)}@example.test`,
        Phone: `0300 555000${String(i)}`,
      });
      await dialog(page)
        .getByRole("button", { name: `Add a case for Gate Person ${String(i)}` })
        .click();
      await fillAndSave(page, { Subject: `Gate case ${String(i)}` }, "Add case");
      await expect(dialog(page).getByRole("heading", { name: "Case added" })).toBeVisible();
      await dialog(page).getByRole("button", { name: "Done" }).click();
      await quickAdd(page, "Deal", { "Deal name": `Gate deal ${String(i)}`, Amount: "100,000" });
      await dialog(page).getByRole("button", { name: "Done" }).click();
      await quickAdd(page, "Lead", { "First name": `Gate lead ${String(i)}`, Company: "Gate Ltd" });
      await dialog(page).getByRole("button", { name: "Done" }).click();
    }
    for (const [path, label] of [
      ["/contacts", "4 contacts"],
      ["/companies", "4 companies"],
      ["/leads", "4 leads"],
      ["/deals", "4 deals"],
      ["/cases", "4 cases"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByTestId("list-count")).toHaveText(label);
    }

    // 20 updates: every record, through its edit form.
    for (let i = 1; i <= 4; i++) {
      const n = String(i);
      await edit(
        page,
        "/companies",
        `Gate Co ${n}`,
        "company",
        (p) => dialog(p).getByLabel("City").fill("Lahore"),
        "Lahore",
      );
      await edit(
        page,
        "/contacts",
        `Gate Person ${n}`,
        "contact",
        (p) => dialog(p).getByLabel("Job title").fill("Buyer"),
        "Buyer",
      );
      await edit(
        page,
        "/cases",
        `Gate case ${n}`,
        "case",
        async (p) => {
          await dialog(p).getByLabel("Priority").selectOption({ label: "High" });
        },
        "High",
      );
      await edit(
        page,
        "/deals",
        `Gate deal ${n}`,
        "deal",
        (p) => dialog(p).getByLabel("Expected close").fill("2027-03-31"),
        "31 Mar 2027",
      );
      await edit(
        page,
        "/leads",
        `Gate lead ${n}`,
        "lead",
        (p) => dialog(p).getByLabel("Source").fill("Gate"),
        "Gate",
      );
    }
    // No error alerts on the page (Next.js's route announcer, outside <main>, is one too).
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  } finally {
    await deleteAccount(account);
  }
});

/** Fails if the page scrolls sideways: everything must fit the viewport. */
async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function check(page: Page) {
  await expectNoA11yViolations(page);
  await expectNoSidewaysScroll(page);
}

test("every screen works at 360 px wide and passes axe", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "narrow", "the 360 px project checks this");
  test.setTimeout(180_000);
  const admin = SEED_USERS.find((u) => u.role === "admin");
  if (!admin) throw new Error("no seeded admin");

  await page.goto("/sign-in");
  await check(page);
  await signIn(page, admin.email, SEED_PASSWORD);
  await check(page);

  for (const [path, list] of [
    ["/contacts", "Contacts"],
    ["/companies", "Companies"],
    ["/leads", "Leads"],
    ["/deals", "Deals"],
    ["/cases", "Cases"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByTestId("list-count")).not.toHaveText("Loading…");
    await check(page);
    // Its first record's detail page.
    await page
      .getByRole("region", { name: list })
      .locator("tbody tr[aria-rowindex]")
      .first()
      .getByRole("link")
      .click();
    await expect(page.getByRole("region", { name: "Details" })).toBeVisible();
    await check(page);
  }

  // The edit dialog (on the last detail page) and the quick-add dialog.
  await page.getByRole("button", { name: /^Edit / }).click();
  await expect(dialog(page)).toBeVisible();
  await check(page);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await expect(dialog(page).getByRole("heading", { name: /^New / })).toBeVisible();
  await check(page);
  await page.keyboard.press("Escape");

  // The saved-views menu, open.
  await page.goto("/contacts");
  await page.locator("summary").filter({ hasText: "Saved views" }).click();
  await check(page);

  for (const path of [
    "/",
    "/tasks",
    "/reports",
    "/team",
    "/settings",
    "/settings/fields",
    "/settings/workflow",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await check(page);
  }
});
