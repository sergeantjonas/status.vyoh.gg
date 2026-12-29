const UNITS = [
  [86_400_000, 'd'],
  [3_600_000, 'h'],
  [60_000, 'min'],
] as const;

/** Such as "2 h 14 min". Never less than a minute: checks come once a minute. */
export function duration(ms: number): string {
  let left = Math.max(ms, 60_000);
  const parts = UNITS.map(([size, unit]) => {
    const count = Math.floor(left / size);
    left -= count * size;
    return count > 0 ? `${count} ${unit}` : '';
  });
  return parts
    .slice(0, parts[0] ? 2 : 3)
    .filter(Boolean)
    .join(' ');
}

export const ago = (ms: number) =>
  ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s ago` : `${duration(ms)} ago`;

// The clock and the days of the visitor, in the words of the page.
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

export function moment(ms: number, now: number): string {
  return day.format(ms) === day.format(now)
    ? clock.format(ms)
    : `${day.format(ms)}, ${clock.format(ms)}`;
}

/** Rounded down, so only a site without a single outage has 100%. */
export const percent = (share: number) =>
  share >= 1 ? '100%' : `${(Math.floor(share * 10_000) / 100).toFixed(2)}%`;

export const count = (many: number, one: string) => `${many} ${one}${many === 1 ? '' : 's'}`;

export function list(names: string[]): string {
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
