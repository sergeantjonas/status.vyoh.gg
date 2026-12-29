import type { Site, Status } from './contract.ts';

export type State = Site['state'];
export type Cause = {
  /** A whole group that is down is one line, and so is a single site. */
  name: string;
  address: string | null;
  size: number;
  since: number;
  sites: Site[];
};
export type Group = { id: string; name: string; state: State; up: number; sites: Site[] };
export type Outage = { name: string; from: number; until: number };

export type View = {
  now: number;
  checkedAt: number;
  sites: Site[];
  causes: Cause[];
  groups: Group[];
  lately: Outage[];
  gaps: Status['gaps'];
};

const OTHER = { id: 'other', name: 'Other' };
const RANK: Record<State, number> = { down: 0, unknown: 1, up: 2 };
/** Sites that fall within this time of each other fell together. */
const SAME_MOMENT = 5 * 60_000;

export function look(status: Status): View {
  const { sites, gaps } = status;
  const known = new Map(status.groups.map((group) => [group.id, group.name]));
  const inGroup = Map.groupBy(sites, ({ group }) => (known.has(group) ? group : OTHER.id));
  const names = known.has('other') ? status.groups : [...status.groups, OTHER];
  const groups = names.flatMap(({ id, name }): Group[] => {
    const own = inGroup.get(id)?.toSorted((a, b) => RANK[a.state] - RANK[b.state]);
    if (!own) return [];
    const up = own.filter(({ state }) => state === 'up').length;
    return [{ id, name, sites: own, up, state: own[0]?.state ?? 'unknown' }];
  });

  const causes = groups.flatMap((group): Cause[] => {
    const down = group.sites.filter(({ state }) => state === 'down');
    const since = Math.min(...down.map((site) => Date.parse(site.since)));
    if (down.length > 1 && down.length === group.sites.length)
      return [{ name: group.name, address: null, size: down.length, since, sites: down }];
    return down.map((site) => ({
      name: site.name,
      address: site.address,
      size: 1,
      since: Date.parse(site.since),
      sites: [site],
    }));
  });

  const now = Date.parse(status.now);
  return {
    now,
    checkedAt: Date.parse(status.checkedAt),
    sites,
    causes: causes.toSorted((a, b) => a.since - b.since),
    groups,
    lately: findLately(groups, Date.parse(status.checkedAt)),
    gaps,
  };
}

/** What is over, the newest first. Sites of one group that fell together are one line. */
function findLately(groups: Group[], checkedAt: number): Outage[] {
  return groups
    .flatMap((group) => {
      const all = group.sites
        .flatMap(({ name, outages }) =>
          outages.flatMap(({ from, until }) =>
            // One that lasted until the last check may last still.
            until && Date.parse(until) < checkedAt
              ? [{ name, from: Date.parse(from), until: Date.parse(until) }]
              : [],
          ),
        )
        .toSorted((a, b) => a.from - b.from);
      const together: (typeof all)[] = [];
      for (const one of all) {
        const last = together.at(-1);
        const isSame =
          last?.[0] &&
          one.from - last[0].from < SAME_MOMENT &&
          !last.some(({ name }) => name === one.name);
        if (last && isSame) last.push(one);
        else together.push([one]);
      }
      return together.map((some): Outage => {
        const first = some[0]?.name ?? '';
        const isWhole = some.length > 1 && some.length === group.sites.length;
        return {
          name: isWhole
            ? group.name
            : some.length > 1
              ? `${first} and ${some.length - 1} more`
              : first,
          from: Math.min(...some.map(({ from }) => from)),
          until: Math.max(...some.map(({ until }) => until)),
        };
      });
    })
    .toSorted((a, b) => b.from - a.from);
}
