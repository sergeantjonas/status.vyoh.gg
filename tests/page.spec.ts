import { expect, type Page, test } from '@playwright/test';
import { checkLook } from '@vyoh/ui/test';
import { answer, DAYS, HOUR, MINUTE, NOW } from './answers.ts';
import { complaints, expectNoFaults } from './faults.ts';

const PULSE = 'https://pulse.vyoh.gg/api/status';
const SILENT = 'Our monitoring does not answer';
const OPEN = { 'access-control-allow-origin': '*' };

type Reply = object | string | number | 'away' | 'hangs';

/** Pulse, as the test wants it. `ask` counts. */
async function standIn(page: Page, first: Reply | (() => Reply)) {
  const pulse = { reply: first, asked: 0 };
  await page.route(PULSE, async (route) => {
    pulse.asked += 1;
    const reply = typeof pulse.reply === 'function' ? pulse.reply() : pulse.reply;
    if (reply === 'away') return route.abort();
    if (reply === 'hangs') return;
    if (typeof reply === 'number') return route.fulfill({ status: reply, headers: OPEN });
    if (typeof reply === 'string') return route.fulfill({ body: reply, headers: OPEN });
    return route.fulfill({ json: reply, headers: OPEN });
  });
  await page.route('https://vyoh.gg/', (route) => route.fulfill({ body: 'x' }));
  await page.route('https://engram.vyoh.gg/', (route) => route.abort());
  return pulse;
}
const headline = (page: Page) => page.getByRole('heading', { level: 1 });
const STEP = 2_000;
/** In steps, so that an answer can arrive in between. */
async function wait(page: Page, ms: number) {
  for (let left = ms; left > 0; left -= STEP) {
    await page.clock.runFor(Math.min(left, STEP));
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  }
}

for (const [name, { answer: status, headline: expected }] of Object.entries(DAYS)) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`a day that is ${name}, in ${colorScheme}`, async ({ page }) => {
      const said = complaints(page);
      await page.emulateMedia({ colorScheme });
      await page.clock.setFixedTime(NOW);
      await standIn(page, status);
      await page.goto('/');
      await expect(headline(page)).toHaveText(expected);
      await expectNoFaults(page);
      expect(said).toEqual([]);
    });
  }
}

test('has a look that everyone can read', async ({ page }) => {
  await standIn(page, answer());
  await page.goto('/');
  expect(await checkLook(page)).toEqual([]);
});

test.describe('while pulse changes', () => {
  // The clock of the visitor is hours off, and that must not matter.
  const SKEW = 7 * HOUR;
  const start = async (page: Page) => {
    await page.clock.install({ time: NOW });
    // Asks after exactly 60 and 10 seconds.
    await page.addInitScript(() => {
      Math.random = () => 0.5;
    });
    let passed = 0;
    const fresh = (down = {}) => answer(down, NOW.getTime() - SKEW + passed);
    const pulse = await standIn(page, () => fresh());
    await page.goto('/');
    await expect(headline(page)).toHaveText('Everything is fine');
    const go = async (ms: number) => {
      for (let left = ms; left > 0; left -= STEP) {
        passed += Math.min(left, STEP);
        await wait(page, Math.min(left, STEP));
      }
    };
    return { pulse, fresh, go };
  };

  test('a site falls and comes back, and the row stays open', async ({ page }) => {
    const { pulse, fresh, go } = await start(page);
    const row = page.locator('summary').first();
    await row.click();
    await row.focus();
    pulse.reply = () => fresh({ 'vyoh.gg': 5 });
    await go(62_000);
    await expect(headline(page)).toHaveText('vyoh.gg is down');
    await expect(page).toHaveTitle('1 down · status.vyoh.gg');
    await expect(page.locator('details').first()).toHaveAttribute('open');
    await expect(row).toBeFocused();
    pulse.reply = () => fresh();
    await go(62_000);
    await expect(headline(page)).toHaveText('Everything is fine');
  });

  for (const [what, reply] of Object.entries<Reply>({
    'does not answer': 'away',
    'gives a 502': 502,
    'has not checked yet': 503,
    'gives a page instead': '<!doctype html><title>x</title>',
    'gives half an answer': JSON.stringify(answer()).slice(0, 400),
    'leaves out a field': { ...answer(), gaps: undefined },
    'has a wrong time': JSON.stringify(answer()).replace(/"since":"[^"]*"/, '"since":"soon"'),
  })) {
    test(`pulse ${what}: once is nothing, twice is grey, and then it is back`, async ({ page }) => {
      const { pulse, fresh, go } = await start(page);
      pulse.reply = reply;
      await go(62_000);
      await expect(headline(page)).toHaveText('Everything is fine');
      await go(10_000);
      await expect(headline(page)).toHaveText(SILENT);
      await expect(page.locator('#top')).toContainText('The last check that it knows of was at');
      await expect(page.locator('.tried')).toContainText('vyoh.gganswers');
      await expect(page.locator('.tried')).toContainText('engram.vyoh.ggdoes not answer');
      // The history stays, and nothing in it is called fine.
      await expect(page.locator('.group')).toHaveCount(3);
      await expect(page.locator('.word', { hasText: /fine/i })).toHaveCount(0);
      pulse.reply = () => fresh();
      await go(12_000);
      await expect(headline(page)).toHaveText('Everything is fine');
    });
  }

  test('the checks of pulse stand still while it answers', async ({ page }) => {
    const { pulse, fresh, go } = await start(page);
    const { checkedAt } = fresh();
    pulse.reply = () => ({ ...fresh(), checkedAt });
    await go(150_000);
    await expect(headline(page)).toHaveText('Everything is fine');
    await go(60_000);
    await expect(headline(page)).toHaveText(SILENT);
  });

  test('the same answer again and again gets too old', async ({ page }) => {
    const { pulse, fresh, go } = await start(page);
    pulse.reply = fresh();
    await go(270_000);
    await expect(headline(page)).toHaveText(SILENT);
  });

  test('after a sleep nothing old is called the present', async ({ page }) => {
    const { pulse } = await start(page);
    pulse.reply = 'hangs';
    await page.clock.fastForward(HOUR);
    await expect(headline(page)).toHaveText('Looking…');
  });

  for (const event of ['visibilitychange', 'online']) {
    test(`it asks at once after ${event}`, async ({ page }) => {
      const { pulse, go } = await start(page);
      const before = pulse.asked;
      await page.evaluate((name) => {
        (name === 'online' ? window : document).dispatchEvent(new Event(name));
      }, event);
      await go(2_000);
      expect(pulse.asked - before).toBe(1);
    });
  }

  test('what the browser tried before pulse came back is not shown later', async ({ page }) => {
    const { pulse, fresh, go } = await start(page);
    const held: (() => void)[] = [];
    await page.route('https://vyoh.gg/', async (route) => {
      await new Promise<void>((done) => held.push(done));
      await route.abort().catch(() => {});
    });
    pulse.reply = 'away';
    await go(72_000);
    await expect(headline(page)).toHaveText(SILENT);
    await expect.poll(() => held.length).toBe(1);
    pulse.reply = () => fresh();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(headline(page)).toHaveText('Everything is fine');
    held[0]?.();
    await go(4_000);
    pulse.reply = 'away';
    await go(70_000);
    await expect(headline(page)).toHaveText(SILENT);
    await expect(page.locator('.tried')).toHaveCount(0);
    held[1]?.();
  });

  test('it asks once a minute, also out of view', async ({ page }) => {
    const { pulse, go } = await start(page);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const before = pulse.asked;
    await go(3 * MINUTE + 5_000);
    expect(pulse.asked - before).toBe(3);
  });
});

test('pulse answers late: a while is fine, and too long is no answer', async ({ page }) => {
  test.setTimeout(60_000);
  let delay = 3_000;
  await standIn(page, 'away');
  await page.route(PULSE, async (route) => {
    await new Promise((done) => setTimeout(done, delay));
    // The page can have given up on it.
    await route.fulfill({ json: answer({}, Date.now()), headers: OPEN }).catch(() => {});
  });
  await page.goto('/');
  await expect(headline(page)).toHaveText('Looking…');
  await expect(headline(page)).toHaveText('Everything is fine', { timeout: 5_000 });
  delay = 20_000;
  await page.reload();
  // Two times 8 seconds, with 10 in between.
  await expect(headline(page)).toHaveText(SILENT, { timeout: 35_000 });
  await expect(page.locator('.group')).toHaveCount(0);
});

test('a visitor without a connection hears that it is their own', async ({ page, context }) => {
  await page.clock.install({ time: NOW });
  const pulse = await standIn(page, answer());
  await page.goto('/');
  await expect(headline(page)).toHaveText('Everything is fine');
  pulse.reply = 'away';
  await context.setOffline(true);
  await page.route(/localhost|github\.io/, (route) => route.abort());
  await wait(page, 82_000);
  await expect(headline(page)).toHaveText('You seem to be offline');
  await expectNoFaults(page);
});

test('nobody hears of 90 days when pulse began an hour ago', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await standIn(page, DAYS.young?.answer ?? answer());
  await page.goto('/');
  await expect(page.locator('#lately')).toContainText('No outage since');
  await expect(page.locator('main')).not.toContainText('in 90 days');
  await expect(page.locator('svg[aria-label*="in 90 days"]')).toHaveCount(0);
});

test('an outage that lasts is not "no outage"', async ({ page }) => {
  const first = answer({ 'vyoh.gg': 30 });
  for (const site of first.sites) site.outages = site.outages.filter(({ until }) => !until);
  await page.clock.setFixedTime(NOW);
  await standIn(page, first);
  await page.goto('/');
  await expect(page.locator('#lately')).toContainText('No earlier outage.');
});

test('text of pulse is never a part of the page', async ({ page }) => {
  const bad = '<img src=x onerror=alert(1)>';
  const odd = answer({ 'vyoh.gg': 30, 'plex.vyoh.gg': 30, 'Behind Plex': 30 });
  for (const one of [...odd.groups, ...odd.sites]) one.name = bad;
  for (const site of odd.sites) site.address = null;
  await page.clock.setFixedTime(NOW);
  await standIn(page, odd);
  await page.goto('/');
  // The headline, what is down now, the groups with their sites, and what was before.
  for (const place of ['#top', '#now', '#list', '#lately'])
    await expect(page.locator(place)).toContainText(bad);
  await expect(page.locator('body img')).toHaveCount(0);
});

test('works with the keyboard, and keeps what was chosen', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await standIn(page, answer());
  await page.goto('/');
  await page.locator('summary').first().focus();
  await page.keyboard.press('Enter');
  // The browser tells the page a moment after the row opened.
  const kept = () => page.evaluate(() => localStorage.getItem('status-open'));
  await expect.poll(kept).toContain('group-sites');
  await page.getByRole('radio', { name: '90 days' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: '24 hours' })).toBeChecked();
  await expect(page.getByRole('radio', { name: '24 hours' })).toBeFocused();
  await page.getByRole('radio', { name: 'Dark' }).check();
  await page.reload();
  await expect(page.locator('details[open]')).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
});

test('both choices keep their ring after an arrow key, until a click', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await standIn(page, answer());
  await page.goto('/');
  for (const [name, first, second] of [
    ['How far back', '90 days', '24 hours'],
    ['Light or dark', 'System', 'Light'],
  ] as const) {
    const choice = page.getByRole('group', { name });
    const one = (word: string) => choice.getByRole('radio', { name: word, exact: true });
    await one(first).focus();
    await page.keyboard.press('ArrowRight');
    await expect(one(second)).toBeFocused();
    await expect(one(second)).toHaveCSS('outline-style', 'solid');
    await choice.locator('label', { hasText: first }).click();
    await expect(one(first)).toBeChecked();
    await expect(choice).not.toHaveAttribute('data-keys');
  }
});

test('the switch stands still while the page loads', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'vyoh-mode', value: 'dark', url: baseURL ?? '' }]);
  await page.clock.setFixedTime(NOW);
  await standIn(page, answer());
  let go = () => {};
  const held = new Promise<void>((done) => {
    go = done;
  });
  await page.route('**/assets/*.js', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'commit' });
  const buttons = page.locator('#mode label');
  await expect(buttons).toHaveCount(3);
  const places = () =>
    buttons.evaluateAll((all) =>
      all.map((one) => [one.getBoundingClientRect().left, one.getBoundingClientRect().width]),
    );
  await expect(page.getByRole('radio', { name: 'Dark', exact: true })).toBeChecked();
  const before = await places();
  go();
  await expect(headline(page)).toHaveText('Everything is fine');
  expect(await places()).toEqual(before);
});

test('going back shows what was chosen on another site since', async ({
  page,
  context,
  baseURL,
}) => {
  const choose = (value: string) =>
    context.addCookies([{ name: 'vyoh-mode', value, url: baseURL ?? '' }]);
  await standIn(page, answer());
  await choose('dark');
  await page.goto('/');
  await expect(page.getByRole('radio', { name: 'Dark', exact: true })).toBeChecked();
  await page.goto('about:blank');
  await choose('light');
  await page.goBack();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');
  await expect(page.getByRole('radio', { name: 'Light', exact: true })).toBeChecked();
});

test('what a finger touches is high enough, and a narrow phone is wide enough', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile);
  await page.clock.setFixedTime(NOW);
  await standIn(page, DAYS.mixed?.answer ?? answer());
  await page.goto('/');
  await expect(page.locator('details')).toHaveCount(3);
  const low = await page.evaluate(() => {
    for (const row of document.querySelectorAll('details')) row.open = true;
    return [...document.querySelectorAll('a, summary, .ui-mode-switch label')]
      .filter((one) => one.getBoundingClientRect().height < 43.5)
      .map((one) => one.textContent);
  });
  expect(low).toEqual([]);
  await page.setViewportSize({ width: 320, height: 700 });
  const tooWide = () => document.documentElement.scrollWidth - innerWidth;
  expect(await page.evaluate(tooWide)).toBeLessThanOrEqual(0);
});
