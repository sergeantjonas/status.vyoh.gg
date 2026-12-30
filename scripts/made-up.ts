import type { Page } from '@playwright/test';
import type { Site, Span, Status } from '../src/contract.ts';
import type { Answers, Shot, StoryShot } from './pictures.ts';

// What the pictures in portfolio/ show. All of it is made up: no site here exists, and no outage
// was ever measured.

/** The time in the pictures. */
export const NOW = '2026-12-28T19:30:00+01:00';

const PULSE = 'https://pulse.vyoh.gg/api/status';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const now = Date.parse(NOW);
const iso = (ms: number) => new Date(ms).toISOString();

/** How many days ago it began, how many minutes after the time of `NOW`, and for how many minutes. */
type Past = [days: number, minutesLater: number, minutes: number];
const SITES: [address: string, group: string, past: Past[]][] = [
  ['recipes.example', 'sites', [[52, 95, 14]]],
  ['garden.example', 'sites', [[9, 610, 23]]],
  ['atlas.example', 'sites', []],
  ['letters.example', 'sites', [[71, 300, 48]]],
  ['shop.example', 'shop', [[33, 820, 6]]],
  ['orders.example', 'shop', [[33, 821, 9]]],
  ['weather.example', 'home', [[20, 140, 95]]],
  ['doorbell.example', 'home', []],
];

/** `down` has the minutes that a site has been down. */
function answer(down: Record<string, number> = {}): Status {
  return {
    now: iso(now),
    checkedAt: iso(now - 20_000),
    groups: [
      { id: 'sites', name: 'Sites and apps' },
      { id: 'shop', name: 'The shop' },
      { id: 'home', name: 'At home' },
    ],
    sites: SITES.map(([address, group, past]): Site => {
      const outages = past.map(([days, later, minutes]): Span => {
        const from = now - days * DAY + later * MINUTE;
        return { from: iso(from), until: iso(from + minutes * MINUTE) };
      });
      const minutes = down[address];
      if (minutes !== undefined) outages.push({ from: iso(now - minutes * MINUTE), until: null });
      const last = outages.at(-1);
      const watchedFrom = iso(now - 90 * DAY);
      return {
        name: address,
        address,
        group,
        state: minutes === undefined ? 'up' : 'down',
        since: last ? (last.until ?? last.from) : watchedFrom,
        watchedFrom,
        outages,
      };
    }),
    gaps: [],
  };
}

export const answers: Answers = { [PULSE]: { json: answer() } };
const oneDown: Answers = { [PULSE]: { json: answer({ 'garden.example': 12 }) } };
const groupDown: Answers = {
  [PULSE]: { json: answer({ 'shop.example': 34, 'orders.example': 34 }) },
};

const says = (headline: string) => (page: Page) =>
  page.getByRole('heading', { level: 1, name: headline }).waitFor();

export const room: { laptop: Shot; phone: Shot } = {
  laptop: {
    path: '/',
    ready: async (page) => {
      await says('Everything is fine')(page);
      await page.getByText('Sites and apps').click();
    },
  },
  phone: { path: '/', ready: says('garden.example is down'), answers: oneDown },
};
export const share: Shot = { path: '/', ready: says('Everything is fine'), scale: 1.5 };
export const story: Record<string, StoryShot> = {
  down: { path: '/', ready: says('The shop is down'), answers: groupDown, colours: 'dark' },
};
