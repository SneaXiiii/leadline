import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/**
 * Fails the test if axe finds any WCAG 2.1 A or AA violation on the page. Retries for a few
 * seconds: Next.js streams <title> in after client navigation and router.refresh(), so a page
 * caught mid-render can briefly lack one. A real violation stays and still fails the test.
 */
export async function expectNoA11yViolations(page: Page): Promise<void> {
  await expect(async () => {
    await expect(page).toHaveTitle(/\S/);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const summary = results.violations.map(
      (v) => `${v.id} (${v.impact ?? "unknown"}): ${v.help} — ${v.nodes.length} element(s)`,
    );
    expect(summary).toEqual([]);
  }).toPass({ timeout: 8_000, intervals: [250, 500, 1000] });
}
