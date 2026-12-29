import type { Site, Status } from './contract.ts';
import { draw, type Length, strip } from './history.ts';
import { type Cause, type Group, look, type State, type View } from './model.ts';
import type { Now } from './poll.ts';
import { ago, count, duration, list, moment, percent } from './words.ts';

const DAY = 86_400_000;

export type Parts = {
  state: State;
  title: string;
  top: string;
  checked: string;
  now: string;
  list: string;
  lately: string;
};

const SHAPES: Record<State | 'reached', string> = {
  up: '<circle cx="8" cy="8" r="6" fill="currentColor"/>',
  down: '<path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="3.6" stroke-linecap="square"/>',
  unknown: '<circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/>',
  reached: '<path d="M2 8h10M8.5 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2"/>',
};
const shape = (kind: keyof typeof SHAPES) =>
  `<svg class="shape shape-${kind}" viewBox="0 0 16 16" aria-hidden="true">${SHAPES[kind]}</svg>`;

const safe = (text: string) => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);
/** A long address breaks at a dot. */
const words = (text: string) => safe(text).replaceAll('.', '<wbr>.');
const link = (address: string) => `<a href="https://${safe(address)}/">${words(address)}</a>`;

const top = (state: State, headline: string, line: string) =>
  `<h1 class="headline${headline.length > 28 ? ' headline-long' : ''}">${shape(state)}<span>${words(headline)}</span></h1><p class="line">${line}</p>`;

export function render(now: Now, length: Length): Parts {
  if (now.kind === 'asking') {
    return {
      state: 'unknown',
      title: 'status.vyoh.gg',
      top: top('unknown', 'Looking…', 'Asking our monitoring how the sites are.'),
      checked: '',
      now: '',
      list: '',
      lately: '',
    };
  }
  if (now.kind === 'known') {
    const view = look(now.status);
    return {
      ...headline(view, now.now),
      now: causes(view, now.now),
      ...below(view, now.now, length),
    };
  }
  return silent(now, length);
}

const rest = (many: number) =>
  many === 0 ? '' : many === 1 ? 'The other one is fine. ' : `The other ${many} are fine. `;

function headline(view: View, now: number) {
  const { sites, causes } = view;
  const total = sites.length;
  const down = causes.reduce((sum, { size }) => sum + size, 0);
  const unknown = sites.filter(({ state }) => state === 'unknown').length;
  // Apart from the headline: a screen reader hears that one again when it changes.
  const checked = `Checked ${ago(now - view.checkedAt)}.`;
  if (total === 0)
    return {
      state: 'unknown' as const,
      title: 'status.vyoh.gg',
      top: top('unknown', 'No sites yet', ''),
      checked,
    };
  if (down > 0) {
    const [first, second] = causes;
    const text =
      down === total && total > 1
        ? `All ${total} sites are down`
        : causes.length === 1 && first
          ? `${first.name} is down`
          : causes.length === 2 && first && second
            ? `${first.name} and ${second.name} are down`
            : `${count(down, 'site')} are down`;
    const since = first && causes.length === 1 ? `Since ${moment(first.since, now)}. ` : '';
    const fine = rest(total - down - unknown);
    const rather = unknown > 0 ? `${count(unknown, 'site')} cannot be checked. ` : '';
    return {
      state: 'down' as const,
      title: `${down} down · status.vyoh.gg`,
      top: top('down', text, `${since}${fine}${rather}`),
      checked,
    };
  }
  if (unknown > 0) {
    const text =
      unknown === total
        ? 'We cannot see the sites right now'
        : `${count(unknown, 'site')} cannot be checked`;
    const line =
      unknown === total
        ? 'Our monitoring runs, and has no way out to check them. '
        : rest(total - unknown);
    return {
      state: 'unknown' as const,
      title: 'Not known · status.vyoh.gg',
      top: top('unknown', text, line),
      checked,
    };
  }
  return {
    state: 'up' as const,
    title: 'All fine · status.vyoh.gg',
    top: top('up', 'Everything is fine', `${count(total, 'site')}.`),
    checked,
  };
}

function causes(view: View, now: number): string {
  if (view.causes.length === 0) return '';
  const one = ({ name, address, size, since, sites }: Cause) => `<li class="cause">
    ${shape('down')}
    <div class="cause-words">
      <strong>${address ? link(address) : safe(name)}</strong>
      <span class="quiet">Down for ${duration(now - since)}, since ${moment(since, now)}${size > 1 ? `. ${size === 2 ? 'Both' : `All ${size}`}: ${safe(list(sites.map((site) => site.name)))}` : ''}</span>
    </div></li>`;
  return `<section aria-labelledby="now-title"><h2 id="now-title">Down now</h2><ul class="causes">${view.causes.map(one).join('')}</ul></section>`;
}

const WORDS: Record<State, string> = { up: 'Fine', down: 'Down', unknown: 'Not known' };

/** A site that is newer than what the strip shows says so. */
function spanOf(sites: Site[], now: number, length: Length): string {
  const first = Math.min(...sites.map(({ watchedFrom }) => Date.parse(watchedFrom)));
  const reach = length === 'day' ? DAY : 90 * DAY;
  if (now - first < reach - DAY / 24) return `since ${moment(first, now)}`;
  return length === 'day' ? 'in 24 hours' : 'in 90 days';
}

/** One that lasts, or that lasted at the last check, is not in the list of earlier ones. */
const noneEarlier = ({ sites }: View, now: number) =>
  sites.some(({ outages }) => outages.length > 0)
    ? 'No earlier outage.'
    : `No outage ${spanOf(sites, now, 'quarter')}.`;

function history(
  sites: Site[],
  view: View,
  now: number,
  length: Length,
): { bars: string; said: string } {
  const end = Math.min(view.checkedAt, now);
  const made = strip(sites, view.gaps, length, view.now, end);
  const share = made.watchedMs > 0 ? 1 - made.downMs / made.watchedMs : null;
  const span = spanOf(sites, now, length);
  const said =
    made.outages === 0
      ? `No outage ${span}`
      : `${count(made.outages, 'outage')} ${span}, together ${duration(made.outagesMs)}`;
  return {
    bars: `${draw(made, said)}<span class="share">${share === null ? '' : percent(Math.max(0, share))}</span>`,
    said,
  };
}

/** Since when a site is as it is, for the detailed list of a group. */
function lasting({ state, since, watchedFrom }: Site, now: number): string {
  const from = Date.parse(since);
  if (state === 'unknown') return 'Not known now. ';
  if (state === 'down') return `Down for ${duration(now - from)}, since ${moment(from, now)}. `;
  // Without an outage, what comes next says it all.
  return from <= Date.parse(watchedFrom) ? '' : `Fine since ${moment(from, now)}. `;
}

function below(view: View, now: number, length: Length): { list: string; lately: string } {
  if (view.sites.length === 0) return { list: '', lately: '' };
  const site = (one: Site, detail: boolean) => {
    const past = history([one], view, now, length);
    return `<li class="row">${shape(one.state)}<span class="name">${one.address ? link(one.address) : words(one.name)}</span><span class="word">${WORDS[one.state]}</span>${detail ? `${past.bars}<span class="detail">${lasting(one, now)}${past.said}.</span>` : past.bars}</li>`;
  };
  const group = (one: Group) => {
    const word =
      one.state === 'unknown'
        ? 'not known'
        : one.up === one.sites.length
          ? `${one.sites.length === 1 ? '' : 'all '}${one.sites.length} fine`
          : `${one.up} of ${one.sites.length} fine`;
    // One site needs no row that opens.
    if (one.sites.length === 1 && one.sites[0])
      return `<li class="group"><ul class="alone">${site(one.sites[0], false)}</ul></li>`;
    return `<li class="group"><details class="ui-disclosure" id="group-${safe(one.id)}"><summary><span class="row">${shape(one.state)}<span class="name">${safe(one.name)}</span><span class="word">${word}</span>${history(one.sites, view, now, length).bars}</span></summary><ul class="sites">${one.sites.map((each) => site(each, true)).join('')}</ul></details></li>`;
  };
  const lengths: [Length, string][] = [
    ['quarter', '90 days'],
    ['day', '24 hours'],
  ];
  const choice = `<fieldset class="ui-mode-switch" aria-label="How far back">${lengths.map(([value, word]) => `<label><input type="radio" id="length-${value}" name="length" value="${value}"${value === length ? ' checked' : ''}/><span>${word}</span></label>`).join('')}</fieldset>`;
  const shown = view.lately.slice(0, 5);
  const lately = `<section aria-labelledby="lately-title"><h2 id="lately-title">Earlier</h2>${
    shown.length === 0
      ? `<p class="quiet">${noneEarlier(view, now)}</p>`
      : `<ul class="lately">${shown.map(({ name, from, until }) => `<li><span class="when">${moment(from, now)}</span><span>${safe(name)}</span><span class="quiet">${duration(until - from)}</span></li>`).join('')}</ul>`
  }</section>`;
  return {
    list: `<section aria-labelledby="sites"><div class="head"><h2 id="sites">Sites</h2>${choice}</div><ul class="groups">${view.groups.map(group).join('')}</ul>
      <p class="legend"><span><svg viewBox="0 0 3 20" preserveAspectRatio="none" aria-hidden="true"><path class="bar-up" d="M0 20v-8h3v8z"/></svg>fine</span><span><svg viewBox="0 0 3 20" preserveAspectRatio="none" aria-hidden="true"><path class="bar-down" d="M0 20V0h3v20z"/></svg>down at some time</span><span><svg viewBox="0 0 3 20" preserveAspectRatio="none" aria-hidden="true"><path class="bar-none" d="M0 20v-2h3v2z"/></svg>not known</span></p></section>`,
    lately,
  };
}

function silent({ last, now, reach }: Extract<Now, { kind: 'silent' }>, length: Length): Parts {
  const isOffline = reach?.self === false;
  const known = last
    ? ` The last check that it knows of was at ${moment(Date.parse(last.checkedAt), now)}.`
    : '';
  const said = isOffline
    ? top(
        'unknown',
        'You seem to be offline',
        `This page cannot reach its own address either, so it is probably your connection.${known}`,
      )
    : top(
        'unknown',
        'Our monitoring does not answer',
        `So this page cannot say how the sites are.${known}`,
      );
  const tried = Object.entries(reach?.sites ?? {});
  const own =
    isOffline || tried.length === 0
      ? ''
      : `<section aria-labelledby="tried"><h2 id="tried">Tried from your browser</h2><ul class="tried">${tried
          .map(
            ([address, answers]) =>
              `<li>${shape(answers ? 'reached' : 'down')}<span>${link(address)}</span><span class="quiet">${answers ? 'answers' : 'does not answer'}</span></li>`,
          )
          .join(
            '',
          )}</ul><p class="quiet">A browser only sees that something answers there, and not whether it works.</p></section>`;
  // The history stays, up to the last check. What is the present becomes unknown.
  const old = last && look(hide(last));
  const under = old ? below(old, now, length) : { list: '', lately: '' };
  return {
    state: 'unknown',
    title: 'Not known · status.vyoh.gg',
    top: said,
    checked: '',
    now: own,
    ...under,
  };
}

const hide = (status: Status): Status => ({
  ...status,
  sites: status.sites.map((site) => ({
    ...site,
    state: 'unknown',
    // Whether one that lasted still does is not known either.
    outages: site.outages.map((one) => ({ ...one, until: one.until ?? status.checkedAt })),
  })),
});
