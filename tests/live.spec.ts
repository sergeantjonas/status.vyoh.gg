// Against the real pulse: `pnpm run test:live`. With BASE_URL also the page as it is published.
import { expect, test } from '@playwright/test';
import { read } from '../src/read.ts';
import { complaints, expectNoFaults } from './faults.ts';

for (const colorScheme of ['light', 'dark'] as const) {
  test(`shows every site of pulse, in ${colorScheme}`, async ({ page }, info) => {
    const said = complaints(page);
    await page.emulateMedia({ colorScheme });
    const answered = page.waitForResponse('https://pulse.vyoh.gg/api/status');
    await page.goto('');
    const status = read(await (await answered).json());
    await expect(page.locator('#checked')).toHaveText(/^Checked .* ago\.$/);
    await page.evaluate(() => document.fonts.ready);
    await expectNoFaults(page);
    for (const { name } of status.sites)
      await expect(page.locator('.name', { hasText: name }).first()).toBeVisible();
    expect(said).toEqual([]);
    // After the check of what the browser said: Playwright puts a style of its own in the page
    // for a picture, and the policy refuses that in WebKit.
    await page.screenshot({ path: info.outputPath('open.png'), fullPage: true });
  });
}
