import type { Site, Span, Status } from './contract.ts';

const MINUTE = 60_000;
// `Date.parse` alone also takes "soon 1", and not the same in every browser.
const MOMENT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
const OUR_SITE = /^([a-z0-9-]+\.)*vyoh\.gg$/i;

function need(isGood: boolean, what: string): asserts isGood {
  if (!isGood) throw new Error(`The answer of pulse has another form: ${what}.`);
}

function object(value: unknown, what: string): Record<string, unknown> {
  need(typeof value === 'object' && value !== null, what);
  return value as Record<string, unknown>;
}
function text(value: unknown, what: string): string {
  need(typeof value === 'string' && value !== '', what);
  return value;
}
function moment(value: unknown, what: string): string {
  need(typeof value === 'string' && MOMENT.test(value) && !Number.isNaN(Date.parse(value)), what);
  return value;
}
function array<T>(value: unknown, what: string, read: (one: unknown, what: string) => T): T[] {
  need(Array.isArray(value), what);
  return value.map((one, at) => read(one, `${what}[${at}]`));
}

function span(value: unknown, what: string): Span {
  const { from, until } = object(value, what);
  const read = {
    from: moment(from, `${what}.from`),
    until: until === null ? null : moment(until, `${what}.until`),
  };
  need(read.until === null || Date.parse(read.until) >= Date.parse(read.from), `${what}.until`);
  return read;
}

function site(value: unknown, what: string): Site {
  const { name, address, group, state, since, watchedFrom, outages } = object(value, what);
  need(address === null || typeof address === 'string', `${what}.address`);
  const past = array(outages, `${what}.outages`, span);
  return {
    name: text(name, `${what}.name`),
    // It becomes a link, so only to our own sites. Any other stays without one.
    address: address !== null && OUR_SITE.test(address) ? address : null,
    group: text(group, `${what}.group`),
    state: stateOf(state, past),
    since: moment(since, `${what}.since`),
    watchedFrom: moment(watchedFrom, `${what}.watchedFrom`),
    outages: past,
  };
}

/** One that this page does not know is not known. And a site is not fine in an outage. */
function stateOf(state: unknown, outages: Span[]): Site['state'] {
  if (state === 'down') return state;
  return state === 'up' && !outages.some(({ until }) => until === null) ? state : 'unknown';
}

/** Takes only what it knows, field by field, and throws when one has another form. */
export function read(answer: unknown): Status {
  const { now, checkedAt, groups, sites, gaps } = object(answer, 'the answer');
  const status: Status = {
    now: moment(now, 'now'),
    checkedAt: moment(checkedAt, 'checkedAt'),
    groups: array(groups, 'groups', (value, what) => {
      const { id, name } = object(value, what);
      return { id: text(id, `${what}.id`), name: text(name, `${what}.name`) };
    }),
    sites: array(sites, 'sites', site),
    gaps: array(gaps, 'gaps', span),
  };
  // Checks from the future would never become too old.
  need(Date.parse(status.checkedAt) - Date.parse(status.now) < MINUTE, 'checkedAt is after now');
  const ids = status.groups.map(({ id }) => id);
  need(new Set(ids).size === ids.length, 'a group is there twice');
  return status;
}
