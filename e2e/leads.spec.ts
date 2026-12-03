import { expect, test, type Page } from "@playwright/test";
import { leadCount, listSettled, signInAs } from "./helpers";

// Runs on the seed data (5,000 leads). Other specs import a few more leads at the same time,
// so counts are compared with each other, not with exact numbers.

/** The button that opens a dropdown of checkboxes (Status, Owner, Columns). */
const menu = (page: Page, name: string) => page.locator("summary").filter({ hasText: name });
const rows = (page: Page) => page.locator('[role="rowgroup"] [role="row"]');
const cell = (page: Page, row: number, column: number) =>
  rows(page).nth(row).getByRole("cell").nth(column);

async function openList(page: Page, email = "rep1@leadline.test") {
  await signInAs(page, email);
  await page.getByRole("link", { name: "Leads" }).click();
  await expect(page.getByRole("heading", { name: "Leads" })).toBeVisible();
  await listSettled(page);
}

test("the list shows thousands of leads but only draws the rows on screen", async ({ page }) => {
  await openList(page);
  const total = await leadCount(page);
  expect(total).toBeGreaterThanOrEqual(4000);
  await expect(page.getByRole("table", { name: "Leads" })).toHaveAttribute(
    "aria-rowcount",
    String(total + 1),
  );
  expect(await rows(page).count()).toBeLessThan(80);

  // Jump to the very end: the last lead is fetched and drawn.
  await page.getByTestId("lead-scroller").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const last = page.locator(`[role="row"][aria-rowindex="${total + 1}"]`);
  await expect(last).toHaveAttribute("data-loaded", "true");
  await expect(last.getByRole("link")).toBeVisible();
  expect(await rows(page).count()).toBeLessThan(80);

  // And the middle, a page nobody has loaded yet.
  await page.getByTestId("lead-scroller").evaluate((element) => {
    element.scrollTop = element.scrollHeight / 2;
  });
  await listSettled(page);
  await expect(rows(page).first().getByRole("link")).toBeVisible();
});

test("search, filters and sorting narrow and order the list", async ({ page }) => {
  await openList(page);
  const total = await leadCount(page);

  // The oldest lead is from the seed, whatever other specs are importing.
  const oldest = await page.request.get("/api/leads?sort=created&dir=asc&limit=1");
  const [lead] = (await oldest.json()).rows as { name: string; phone: string | null }[];

  await page.getByLabel("Search leads").fill(lead.name);
  await expect(page).toHaveURL(/[?&]q=/);
  await listSettled(page);
  const matches = await leadCount(page);
  expect(matches).toBeGreaterThan(0);
  expect(matches).toBeLessThan(total);
  await expect(rows(page).first().getByRole("link")).toHaveText(lead.name);

  await page.getByLabel("Search leads").fill("no lead is called this");
  await expect(page.getByTestId("lead-count")).toHaveText("0 leads");
  await expect(page.getByText("No leads match.")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await listSettled(page);
  expect(await leadCount(page)).toBe(total);

  // Filter by status: fewer leads, all with that status (column 5).
  await menu(page, "Status").click();
  await page.getByRole("group", { name: "Status" }).getByLabel("Won").check();
  await listSettled(page);
  const won = await leadCount(page);
  expect(won).toBeGreaterThan(0);
  expect(won).toBeLessThan(total);
  for (const status of await rows(page).locator('[role="cell"]:nth-child(5)').allInnerTexts()) {
    expect(status).toBe("Won");
  }

  // Adding an owner narrows it further.
  await menu(page, "Owner").click();
  await page.getByRole("group", { name: "Owner" }).getByLabel("Ali Raza").check();
  await listSettled(page);
  const wonByAli = await leadCount(page);
  expect(wonByAli).toBeGreaterThan(0);
  expect(wonByAli).toBeLessThan(won);
  await expect(cell(page, 0, 5)).toHaveText("Ali Raza");

  // Sort by name, both ways.
  const nameHeader = page.getByRole("columnheader", { name: "Name" });
  await nameHeader.getByRole("button").click();
  await listSettled(page);
  await expect(nameHeader).toHaveAttribute("aria-sort", "ascending");
  const ascending = await rows(page).locator('[role="cell"]:nth-child(1)').allInnerTexts();
  expect(ascending).toEqual([...ascending].sort((a, b) => a.localeCompare(b)));
  await nameHeader.getByRole("button").click();
  await listSettled(page);
  await expect(nameHeader).toHaveAttribute("aria-sort", "descending");
  const descending = await rows(page).locator('[role="cell"]:nth-child(1)').allInnerTexts();
  expect(descending[0].localeCompare(descending.at(-1)!)).toBeGreaterThanOrEqual(0);

  // The filters are in the address, so a reload (or a shared link) shows the same list.
  await page.reload();
  await listSettled(page);
  expect(await leadCount(page)).toBe(wonByAli);
  await expect(page.getByRole("columnheader", { name: "Name" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
});

test("columns can be picked, and the list saved as a view", async ({ page }) => {
  await openList(page, "rep2@leadline.test");
  const viewName = `Won leads ${Date.now()}`;

  await expect(page.getByRole("columnheader", { name: "Email" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "City" })).toHaveCount(0);

  // Show a custom field, hide a built-in one.
  await menu(page, "Columns").click();
  const picker = page.getByRole("group", { name: "Columns" });
  await picker.getByLabel("City").check();
  await picker.getByLabel("Email").uncheck();
  await menu(page, "Columns").click();
  await expect(page.getByRole("columnheader", { name: "City" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Email" })).toHaveCount(0);

  await menu(page, "Status").click();
  await page.getByRole("group", { name: "Status" }).getByLabel("Won").check();
  await listSettled(page);
  const won = await leadCount(page);
  // Won leads all come from the seed, which gives every lead a city: the new seventh column.
  const cities = await rows(page).locator('[role="cell"]:nth-child(7)').allInnerTexts();
  expect(cities.length).toBeGreaterThan(0);
  expect(cities.every((city) => city !== "")).toBe(true);

  await page.getByRole("button", { name: "Save view" }).click();
  await page.getByLabel("View name").fill(viewName);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByLabel("Saved view")).toContainText(viewName);

  // A fresh visit starts from the default list; picking the view brings everything back.
  await page.goto("/leads");
  await listSettled(page);
  expect(await leadCount(page)).toBeGreaterThan(won);
  await expect(page.getByRole("columnheader", { name: "City" })).toHaveCount(0);
  await page.getByLabel("Saved view").selectOption({ label: viewName });
  await listSettled(page);
  expect(await leadCount(page)).toBe(won);
  await expect(page.getByRole("columnheader", { name: "City" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Email" })).toHaveCount(0);

  // Put things back.
  await page.getByRole("button", { name: "Delete view" }).click();
  await expect(page.getByLabel("Saved view")).not.toContainText(viewName);
  await page.reload();
  await expect(page.getByLabel("Saved view")).not.toContainText(viewName);
});

test("open a lead from the list and see every field, custom field and its source", async ({
  page,
}) => {
  await openList(page);
  // The oldest seeded lead: its values are read from the API, then checked on the page.
  const response = await page.request.get("/api/leads?sort=created&dir=asc&limit=1");
  const [lead] = (await response.json()).rows as {
    id: string;
    name: string;
    company: string | null;
    phone: string | null;
    email: string | null;
    status: string;
    ownerName: string | null;
    custom: Record<string, string | number>;
  }[];

  await page.getByRole("columnheader", { name: "Added" }).waitFor({ state: "detached" });
  await menu(page, "Columns").click();
  await page.getByRole("group", { name: "Columns" }).getByLabel("Added").check();
  await menu(page, "Columns").click();
  // The list starts newest first; one click on "Added" turns it round.
  await page.getByRole("columnheader", { name: "Added" }).getByRole("button").click();
  await listSettled(page);
  await expect(page.getByRole("columnheader", { name: "Added" })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await rows(page).first().getByRole("link", { name: lead.name }).click();
  await expect(page).toHaveURL(new RegExp(`/leads/${lead.id}$`));

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(lead.name);
  const details = page.getByRole("region", { name: "Details" });
  for (const value of [
    lead.name,
    lead.company,
    lead.phone,
    lead.email,
    lead.status,
    lead.ownerName,
  ]) {
    if (value) await expect(details).toContainText(value);
  }
  await expect(details).toContainText(/Timezone(Asia|America|Europe)\/\w+/);

  const custom = page.getByRole("region", { name: "Custom fields" });
  expect(Object.keys(lead.custom).sort()).toEqual(["Budget", "City", "Lead source"]);
  for (const [name, value] of Object.entries(lead.custom)) {
    await expect(custom).toContainText(`${name}${value}`);
  }

  const source = page.getByRole("region", { name: "Source" });
  await expect(source).toContainText("Acme leads (Google Sheet)");
  await expect(source).toContainText('Google Sheet · tab "Leads"');

  await page.getByRole("link", { name: "← All leads" }).click();
  await expect(page.getByRole("table", { name: "Leads" })).toBeVisible();
});

test("a lead that doesn't exist says so", async ({ page }) => {
  await signInAs(page, "rep1@leadline.test");
  await page.goto("/leads/00000000-0000-4000-8000-000000000000");
  await expect(
    page.getByRole("alert").filter({ hasText: "This lead doesn't exist" }),
  ).toBeVisible();
});
