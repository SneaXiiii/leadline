import { expectNoA11yViolations } from "./support/axe.ts";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 6.4: empty states that say what to do next, loading skeletons, friendly error pages and
// a keyboard shortcuts help. Each test's account has a workspace of its own with no records.

test("an empty list says how to add the first record", async ({ page, account }) => {
  await signIn(page, account.email, account.password);

  await page.goto("/contacts");
  const contacts = page.getByRole("region", { name: "Contacts" });
  await expect(contacts).toContainText("No contacts yet. Add one, or import a spreadsheet");
  await expect(contacts.getByRole("link", { name: "Import a sheet" })).toHaveAttribute(
    "href",
    "/imports/new",
  );
  await expectNoA11yViolations(page);
  await contacts.getByRole("button", { name: "Add a contact" }).click();
  await expect(page.getByRole("dialog", { name: "New contact" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Cases aren't imported, so only adding one is offered.
  await page.goto("/cases");
  const cases = page.getByRole("region", { name: "Cases" });
  await expect(cases).toContainText("No cases yet. Add the first case to get started.");
  await expect(cases.getByRole("link", { name: "Import a sheet" })).toHaveCount(0);
  await cases.getByRole("button", { name: "Add a case" }).click();
  await expect(page.getByRole("dialog", { name: "New case" })).toBeVisible();
});

test("a search that finds nothing offers to clear it", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await page.goto("/leads?q=nobody-by-this-name");
  const leads = page.getByRole("region", { name: "Leads" });
  await expect(leads).toContainText("No leads match. Try a different search or clear the filters");
  await leads.getByRole("button", { name: "clear the filters" }).click();
  await expect(leads).toContainText("No leads yet.");
  await expect(page).toHaveURL(/\/leads$/);
});

test("a list shows placeholder rows, not 'no records', while it loads", async ({
  page,
  account,
}) => {
  await signIn(page, account.email, account.password);
  // Hold the list's request until the loading state has been checked.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/trpc/**", async (route) => {
    if (route.request().url().includes("records.list")) await held;
    await route.continue();
  });

  await page.goto("/companies");
  await expect(page.getByTestId("list-count")).toHaveText("Loading…");
  const companies = page.getByRole("region", { name: "Companies" });
  await expect(companies.locator("tbody tr[aria-hidden=true]")).not.toHaveCount(0);
  await expect(companies).not.toContainText("No companies");

  release();
  await expect(companies).toContainText("No companies yet.");
  await expect(companies.locator("tbody tr[aria-hidden=true]")).toHaveCount(0);
});

test("a record that isn't there gets a friendly page inside the app", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  const response = await page.goto("/contacts/0190a5b2-0000-7000-8000-000000000000");
  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole("heading", { level: 1, name: "We couldn't find that" }),
  ).toBeVisible();
  await expect(page.getByTestId("signed-in-as")).toBeVisible();
  await expect(page.getByRole("search", { name: "Search for it" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole("link", { name: "Go to the dashboard" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
});

test("an address that isn't part of Leadline says so", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  const response = await page.goto("/no-such-page/here");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole("link", { name: "Go to Leadline" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
});

test("? lists the keyboard shortcuts and / jumps to search", async ({ page, account }) => {
  await signIn(page, account.email, account.password);
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();

  await page.keyboard.press("?");
  const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(help).toContainText("Search everything");
  await expect(help).toContainText("Add a contact, company, lead, deal or case");
  await expectNoA11yViolations(page);
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();

  // The header button opens it too.
  await page.getByRole("button", { name: "Keyboard shortcuts" }).click();
  await expect(help).toBeVisible();
  await page.keyboard.press("Escape");

  const search = page.getByRole("searchbox", { name: "Search everything" });
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  // While typing, "?" and "/" are just characters.
  await page.keyboard.type("who? a/b");
  await expect(search).toHaveValue("who? a/b");
  await expect(help).toBeHidden();
});
