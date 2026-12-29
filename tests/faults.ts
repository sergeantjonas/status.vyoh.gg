import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** What the browser complains about, the policy included. */
export function complaints(page: Page): string[] {
  const all: string[] = [];
  page.on('pageerror', (error) => all.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') all.push(message.text());
  });
  return all;
}

/** With every row open: nothing for axe, nothing wider than the window. */
export async function expectNoFaults(page: Page) {
  await page.evaluate(() => {
    for (const row of document.querySelectorAll('details')) row.open = true;
  });
  await page.evaluate(() => Promise.all(document.getAnimations().map((one) => one.finished)));
  const tooWide = () => document.documentElement.scrollWidth - innerWidth;
  expect(await page.evaluate(tooWide)).toBeLessThanOrEqual(0);
  // It takes Playwright's WebKit 27.2 down, also on an empty page (2026-12-28).
  if (page.context().browser()?.browserType().name() !== 'chromium') return;
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`)).toEqual([]);
}
