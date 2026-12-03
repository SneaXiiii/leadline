import { expect, test, type Page } from "@playwright/test";
import { leadCount, signInAs } from "../helpers";

// Measures the lead list in a real browser with 50,000 leads: how long scrolling, filtering,
// sorting and searching take, and whether scrolling stays smooth.
//
// It wipes and reseeds the database twice, so it only runs when asked:
//   PowerShell:  $env:PERF = "1"; npx playwright test --project=perf
//   bash:        PERF=1 npx playwright test --project=perf
test.skip(!process.env.PERF, "Set PERF=1 to run the 50,000-lead timing run");

const LEADS = 50_000;

async function reseed(page: Page, leads: number) {
  await page.goto("/dev");
  await page.getByLabel("Leads").fill(String(leads));
  await page.getByLabel("Reps").fill("5");
  await page.getByRole("button", { name: "Reset and reseed" }).click();
  await expect(page.getByLabel("Leads")).toHaveValue("5000", { timeout: 300_000 });
}

/**
 * Runs an action in the page and returns how many milliseconds pass until the list has
 * settled: nothing loading and every row on screen filled in. Timed inside the browser,
 * frame by frame, so the test runner's own delays don't count.
 */
function timeUntilSettled(page: Page, action: string): Promise<number> {
  return page.evaluate(
    (source) =>
      new Promise<number>((resolve) => {
        const started = performance.now();
        new Function(source)();
        const settled = () =>
          !document.querySelector('[role="row"][data-loaded="false"]') &&
          !document.querySelector('[role="status"]')?.textContent?.includes("Loading") &&
          document.querySelectorAll('[role="rowgroup"] [role="row"]').length > 0;
        // Two frames in, so the action's own re-render has happened before the first check.
        const check = () =>
          settled() ? resolve(performance.now() - started) : requestAnimationFrame(check);
        requestAnimationFrame(() => requestAnimationFrame(check));
      }),
    action,
  );
}

const SCROLLER = `document.querySelector('[data-testid="lead-scroller"]')`;
const clickLabel = (group: string, label: string) =>
  `[...document.querySelector('fieldset[aria-label="${group}"]').querySelectorAll('label')]
     .find((el) => el.textContent.trim() === '${label}').querySelector('input').click()`;
const clickHeader = (label: string) =>
  `[...document.querySelectorAll('[role="columnheader"] button')]
     .find((el) => el.textContent.trim().startsWith('${label}')).click()`;

test("the lead list stays fast and smooth on 50,000 leads", async ({ page }) => {
  test.setTimeout(900_000);
  await signInAs(page, "admin@leadline.test");
  await reseed(page, LEADS);

  const timings: Record<string, number> = {};
  try {
    const opened = Date.now();
    await page.goto("/leads");
    await expect(page.locator('[role="rowgroup"] [role="row"]').first()).toBeVisible();
    timings["open the list"] = Date.now() - opened;
    expect(await leadCount(page)).toBe(LEADS);

    // Jumps: each lands on rows that have to be fetched.
    timings["jump to the middle"] = await timeUntilSettled(
      page,
      `${SCROLLER}.scrollTop = ${SCROLLER}.scrollHeight / 2`,
    );
    timings["jump to the end"] = await timeUntilSettled(
      page,
      `${SCROLLER}.scrollTop = ${SCROLLER}.scrollHeight`,
    );
    await expect(page.locator(`[role="row"][aria-rowindex="${LEADS + 1}"]`)).toBeVisible();
    await timeUntilSettled(page, `${SCROLLER}.scrollTop = 0`);

    // Smoothness: scroll steadily for 120 frames and look at how long frames take.
    const frames = await page.evaluate(
      () =>
        new Promise<number[]>((resolve) => {
          const scroller = document.querySelector('[data-testid="lead-scroller"]')!;
          const times: number[] = [];
          let last = performance.now();
          const step = () => {
            const now = performance.now();
            times.push(now - last);
            last = now;
            scroller.scrollTop += 400; // ten rows a frame: a fast flick
            if (times.length < 120) requestAnimationFrame(step);
            else resolve(times);
          };
          requestAnimationFrame(step);
        }),
    );
    const sorted = [...frames].sort((a, b) => a - b);
    timings["scroll: typical frame"] = sorted[Math.floor(sorted.length / 2)];
    timings["scroll: slowest frame"] = sorted[sorted.length - 1];
    await timeUntilSettled(page, `${SCROLLER}.scrollTop = 0`);

    // Filters and sorting.
    await page.locator("summary").filter({ hasText: "Status" }).click();
    timings["filter by status"] = await timeUntilSettled(page, clickLabel("Status", "Won"));
    expect(await leadCount(page)).toBeLessThan(LEADS);
    timings["clear the filter"] = await timeUntilSettled(page, clickLabel("Status", "Won"));
    expect(await leadCount(page)).toBe(LEADS);
    await page.locator("summary").filter({ hasText: "Status" }).click();

    timings["sort by name"] = await timeUntilSettled(page, clickHeader("Name"));
    timings["sort by last contacted"] = await timeUntilSettled(page, clickHeader("Last contacted"));

    // Search waits a quarter of a second for typing to stop before it asks the server.
    const typed = Date.now();
    await page.getByLabel("Search leads").fill("khan");
    await expect(page.getByTestId("lead-count")).not.toHaveText(
      `${LEADS.toLocaleString("en")} leads`,
    );
    await expect(page.getByText("Loading…")).toHaveCount(0);
    timings["search (including the typing pause)"] = Date.now() - typed;
    expect(await leadCount(page)).toBeGreaterThan(100);

    const report = Object.fromEntries(
      Object.entries(timings).map(([label, ms]) => [label, `${Math.round(ms)} ms`]),
    );
    console.log(`Lead list in the browser on ${LEADS.toLocaleString("en")} leads:`, report);

    // Budgets, generous enough for a dev server on a laptop.
    for (const [label, ms] of Object.entries(timings)) {
      const budget =
        label === "open the list" ? 5000 : label.startsWith("scroll: typical") ? 34 : 1500;
      expect(ms, label).toBeLessThan(budget);
    }
    // However long the list is, only the rows on screen are in the page.
    expect(await page.locator('[role="rowgroup"] [role="row"]').count()).toBeLessThan(80);
  } finally {
    // Back to the default data, so the other specs find what they expect.
    await reseed(page, 5000);
  }
});
