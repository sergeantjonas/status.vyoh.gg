// The arithmetic of the history: gaps, outages across them, groups, and the change of the clock.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Site, Span, Status } from '../src/contract.ts';
import { strip } from '../src/history.ts';
import { look } from '../src/model.ts';
import { HOUR, iso, NOW } from './answers.ts';

process.env.TZ = 'Europe/Brussels';
const now = NOW.getTime();
const before = (hours: number) => iso(now - hours * HOUR);

const site = (name: string, outages: Span[] = [], more: Partial<Site> = {}): Site => ({
  name,
  address: null,
  group: 'a',
  state: 'up',
  since: before(2000),
  watchedFrom: before(90 * 24),
  outages,
  ...more,
});
const day = (sites: Site[], gaps: Span[] = []) => strip(sites, gaps, 'day', now, now);
const count = (bars: string[], kind: string) => bars.filter((bar) => bar === kind).length;

test('an outage across a gap counts only outside it', () => {
  const outage = { from: before(22), until: null };
  const made = day([site('x', [outage])], [{ from: before(21), until: before(1) }]);
  assert.equal(made.downMs, 2 * HOUR);
  assert.equal(made.watchedMs, 4 * HOUR);
  assert.equal(count(made.bars, 'down'), 8);
  assert.equal(count(made.bars, 'none'), 80);
});

test('the same gap twice counts once', () => {
  const gap = { from: before(10), until: before(5) };
  assert.equal(day([site('x')], [gap, gap]).watchedMs, 19 * HOUR);
});

test('a gap that lasts leaves no fine bars', () => {
  const made = day([site('x')], [{ from: before(2), until: null }]);
  assert.equal(count(made.bars.slice(-8), 'none'), 8);
  assert.equal(made.watchedMs, 22 * HOUR);
});

test('nothing after the last check is fine', () => {
  const made = strip([site('x')], [], 'day', now, now - 2 * HOUR);
  assert.equal(count(made.bars.slice(-8), 'none'), 8);
  assert.equal(count(made.bars, 'up'), 88);
  const days = strip([site('x')], [], 'quarter', now, now - 72 * HOUR);
  assert.equal(count(days.bars.slice(-3), 'none'), 3);
});

test('a site from before its first check is not known', () => {
  const made = day([site('x', [], { watchedFrom: before(6) })]);
  assert.equal(count(made.bars, 'up'), 24);
});

test('sites that fall together are one outage of the group', () => {
  const down = [{ from: before(5), until: before(3) }];
  const made = day(Array.from({ length: 8 }, (_, at) => site(`s${at}`, down)));
  assert.equal(made.outages, 1);
  assert.equal(made.outagesMs, 2 * HOUR);
  assert.equal(made.downMs, 16 * HOUR);
});

test('90 days have 90 bars across the end of summer time', () => {
  const at = Date.parse('2026-11-10T12:00:00Z');
  const outage = { from: '2026-10-25T00:30:00Z', until: '2026-10-25T01:30:00Z' };
  const one = site('x', [outage], { watchedFrom: '2026-01-01T00:00:00Z' });
  const made = strip([one], [], 'quarter', at, at);
  assert.equal(made.bars.length, 90);
  assert.equal(count(made.bars, 'down'), 1);
});

test('earlier: two that fell together are one line, and one that lasts is not there', () => {
  const at = (minute: number, long: number) => ({
    from: `2026-12-20T02:${minute}:00.000Z`,
    until: `2026-12-20T03:${long}:00.000Z`,
  });
  const status: Status = {
    now: before(0),
    checkedAt: before(0),
    groups: [{ id: 'a', name: 'A' }],
    sites: [
      site('x', [at(29, 10)]),
      site('y', [at(31, 12), { from: before(1), until: before(0) }]),
    ],
    gaps: [],
  };
  assert.deepEqual(
    look(status).lately.map(({ name }) => name),
    ['A'],
  );
});
