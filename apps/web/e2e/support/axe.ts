import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Fails the test if axe finds any WCAG 2.1 A or AA violation on the page as it is now. */
export async function expectNoA11yViolations(page: Page): Promise<void> {
  // Next.js streams <title> in after a client navigation or refresh; let it land first, so a
  // page is judged as it settles, not mid-render.
  await expect(page).toHaveTitle(/\S/);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const summary = results.violations.map(
    (v) => `${v.id} (${v.impact ?? "unknown"}): ${v.help} — ${v.nodes.length} element(s)`,
  );
  expect(summary).toEqual([]);
}
