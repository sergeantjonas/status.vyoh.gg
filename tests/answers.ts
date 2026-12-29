// Made-up answers of pulse. No number here is a reading of a real site.
import type { Site, Status } from '../src/contract.ts';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const NOW = new Date('2026-12-28T20:45:00Z');

export const iso = (ms: number) => new Date(ms).toISOString();

type Down = Record<string, number>;
const SITES: [address: string, group: string][] = [
  ['vyoh.gg', 'sites'],
  ['engram.vyoh.gg', 'sites'],
  ['hello.vyoh.gg', 'sites'],
  ['api.vyoh.gg', 'services'],
  ['notify.vyoh.gg', 'services'],
  ['plex.vyoh.gg', 'media'],
  ['Behind Plex', 'media'],
];

/** `down` has the minutes that a site has been down. */
export function answer(down: Down = {}, now = NOW.getTime()): Status {
  const start = now - 90 * DAY;
  return {
    now: iso(now),
    checkedAt: iso(now - 20_000),
    groups: [
      { id: 'sites', name: 'Sites and apps' },
      { id: 'services', name: 'Services' },
      { id: 'media', name: 'Media' },
    ],
    sites: SITES.map(([name, group], at): Site => {
      const from = now - (12 + 9 * at) * DAY;
      const past = { from: iso(from), until: iso(from + (4 + 31 * at) * MINUTE) };
      const minutes = down[name];
      const last =
        minutes === undefined ? [] : [{ from: iso(now - minutes * MINUTE), until: null }];
      return {
        name,
        address: name.includes('.') ? name : null,
        group,
        state: minutes === undefined ? 'up' : 'down',
        since: last[0]?.from ?? past.until,
        watchedFrom: iso(start),
        outages: [past, ...last],
      };
    }),
    gaps: [{ from: iso(now - 37 * DAY), until: iso(now - 37 * DAY + 4 * HOUR) }],
  };
}

const all = (minutes: number): Down => Object.fromEntries(SITES.map(([name]) => [name, minutes]));

/** As in the first hour after pulse began to check: nearly nothing is known. */
function young(): Status {
  const good = answer();
  const first = iso(NOW.getTime() - HOUR);
  return {
    ...good,
    sites: good.sites.map((site) => ({ ...site, since: first, watchedFrom: first, outages: [] })),
  };
}
function cutOff(): Status {
  const good = answer();
  const from = iso(NOW.getTime() - 25 * MINUTE);
  return {
    ...good,
    gaps: [...good.gaps, { from, until: null }],
    sites: good.sites.map((site) => ({ ...site, state: 'unknown', since: from })),
  };
}

export const DAYS: Record<string, { answer: Status; headline: string }> = {
  good: { answer: answer(), headline: 'Everything is fine' },
  young: { answer: young(), headline: 'Everything is fine' },
  one: { answer: answer({ 'engram.vyoh.gg': 31 }), headline: 'engram.vyoh.gg is down' },
  mixed: {
    answer: answer({ 'plex.vyoh.gg': 134, 'Behind Plex': 134, 'api.vyoh.gg': 6 }),
    headline: 'Media and api.vyoh.gg are down',
  },
  all: { answer: answer(all(12)), headline: 'All 7 sites are down' },
  cutOff: { answer: cutOff(), headline: 'We cannot see the sites right now' },
  empty: { answer: { ...answer(), groups: [], sites: [] }, headline: 'No sites yet' },
};
