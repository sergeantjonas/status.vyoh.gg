import type { Site, Status } from './contract.ts';
import { join, type Range, toRanges, within, without } from './spans.ts';

const DAY = 86_400_000;
/** How far back a strip goes. */
export type Length = 'day' | 'quarter';

type Bar = 'up' | 'down' | 'none';
export type Strip = {
  bars: Bar[];
  /** For each bar, which part of the sites was down at some time in it. */
  shares: number[];
  /** Of all sites added up, for the share. */
  downMs: number;
  watchedMs: number;
  /** How often a site was down, and for how long. Two at the same time count once. */
  outages: number;
  outagesMs: number;
};

/** Where each bar begins, in the days of the visitor, and where the last one ends. */
function edges(length: Length, now: number): number[] {
  if (length === 'day') return Array.from({ length: 97 }, (_, at) => now - (96 - at) * (DAY / 96));
  const today = new Date(now);
  return Array.from({ length: 91 }, (_, at) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - 89 + at).getTime(),
  );
}

/** `end` is the last check: nothing after it is known. */
export function strip(
  sites: Site[],
  gaps: Status['gaps'],
  length: Length,
  now: number,
  end: number,
): Strip {
  const at = edges(length, now);
  const start = at[0] ?? now;
  const away = toRanges(gaps, end);
  const spans = sites.map((site) => {
    const whole: Range = [Math.max(Date.parse(site.watchedFrom), start), end];
    const watched = without(whole[1] > whole[0] ? [whole] : [], away);
    // What pulse did not see is no outage, whatever the answer says.
    return { whole, watched, down: without(toRanges(site.outages, end), away) };
  });

  const shares: number[] = [];
  const bars = at.slice(0, -1).map((from, index): Bar => {
    const bar: Range = [from, Math.min(at[index + 1] ?? end, end)];
    const fell = spans.filter(({ down }) => within(down, bar) > 0).length;
    shares.push(fell / spans.length);
    if (fell > 0) return 'down';
    // After the last check. Its length is then below zero, and any time would be more than half.
    if (bar[1] <= bar[0]) return 'none';
    const watched = Math.max(...spans.map((one) => within(one.watched, bar)));
    return watched > (bar[1] - bar[0]) / 2 ? 'up' : 'none';
  });
  const everything: Range = [start, end];
  // Of a group: the times that at least one of its sites was down.
  const together = join(spans.flatMap(({ down }) => down)).filter(
    (one) => within([one], everything) > 0,
  );
  return {
    bars,
    shares,
    downMs: spans.reduce((total, { whole, down }) => total + within(down, whole), 0),
    watchedMs: spans.reduce((total, { whole, watched }) => total + within(watched, whole), 0),
    outages: together.length,
    outagesMs: within(together, everything),
  };
}

const HEIGHT = 20;
/** Low for fine, high for down, a dot for unknown: a shape beside each colour. One site of
    many that fell stands out less than a whole group. */
const SHAPES: Record<Bar, (share: number) => number> = {
  up: () => 8,
  down: (share) => 13 + Math.round(7 * share),
  none: () => 2,
};
const box = (at: number, height: number) => `M${at * 4} ${HEIGHT}v-${height}h3v${height}z`;

export function draw({ bars, shares }: Strip, label: string): string {
  const paths = (['up', 'down', 'none'] as const)
    .map((kind) => [
      kind,
      bars.map((bar, at) => (bar === kind ? box(at, SHAPES[kind](shares[at] ?? 0)) : '')).join(''),
    ])
    .filter(([, path]) => path)
    .map(([kind, path]) => `<path class="bar-${kind}" d="${path}"/>`);
  return `<svg class="strip" role="img" aria-label="${label}" viewBox="0 0 ${bars.length * 4 - 1} ${HEIGHT}" preserveAspectRatio="none">${paths.join('')}</svg>`;
}
