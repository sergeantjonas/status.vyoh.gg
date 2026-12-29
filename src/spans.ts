import type { Span } from './contract.ts';

/** From and until, in milliseconds. */
export type Range = [number, number];

export const toRanges = (spans: Span[], end: number): Range[] =>
  join(spans.map(({ from, until }): Range => [Date.parse(from), until ? Date.parse(until) : end]));

/** In order and without overlap, so that no moment counts twice. */
export function join(ranges: Range[]): Range[] {
  const joined: Range[] = [];
  for (const [from, until] of ranges.toSorted((a, b) => a[0] - b[0])) {
    const last = joined.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], until);
    else if (until > from) joined.push([from, until]);
  }
  return joined;
}

/** What is left of `ranges` outside `holes`. Both come from `join`. */
export const without = (ranges: Range[], holes: Range[]): Range[] =>
  ranges.flatMap((range) => {
    const left: Range[] = [];
    let [from] = range;
    for (const [start, end] of holes) {
      if (end <= from || start >= range[1]) continue;
      if (start > from) left.push([from, start]);
      from = Math.max(from, end);
    }
    if (from < range[1]) left.push([from, range[1]]);
    return left;
  });

/** How much of `ranges` lies in `window`. */
export const within = (ranges: Range[], window: Range): number =>
  ranges.reduce(
    (total, [from, until]) =>
      total + Math.max(0, Math.min(until, window[1]) - Math.max(from, window[0])),
    0,
  );
