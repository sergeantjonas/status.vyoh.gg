// The answer of `GET https://pulse.vyoh.gg/api/status`. Pulse has it as a schema, in
// `src/contract/status.ts` of its repo.

/** One that still lasts has null as its end. */
export type Span = { from: string; until: string | null };

export type Site = {
  /** What the page calls it: mostly its address. */
  name: string;
  /** What a visitor types, without https. null for sites that are one line together. */
  address: string | null;
  /** The id of a group. The page puts one that it does not know under "Other". */
  group: string;
  /** "down" after three failed checks in a row. What pulse calls late is "unknown" too. */
  state: 'up' | 'down' | 'unknown';
  /** For "down" the first check that failed, for "unknown" when that began, and for "up" the
      first good check after the last outage, or `watchedFrom` when there was none. */
  since: string;
  /** The first check ever, or 90 days ago when that is later. */
  watchedFrom: string;
  /** The last 90 days, the oldest first, without overlap. A site that is down has one that
      lasts, with `from` the same as `since`. An outage ends where a gap begins. */
  outages: Span[];
};

export type Status = {
  /** The clock of pulse when it sent this answer, also when the rest comes from its memory. */
  now: string;
  /** When pulse last did a round of checks. Not its other rounds, which go on without checks. */
  checkedAt: string;
  /** In the order in which the page shows them. */
  groups: { id: string; name: string }[];
  sites: Site[];
  /** When nobody knows how the sites were, the oldest first and without overlap. */
  gaps: Span[];
};
