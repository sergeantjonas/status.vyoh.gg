import type { Length } from './history.ts';
import { follow, type Now } from './poll.ts';
import './styles.css';
import { type Parts, render } from './view.ts';

const PULSE = 'https://pulse.vyoh.gg/api/status';
/** What the browser tries by itself while pulse is silent. The policy in `vite.config.ts` has to
    let each of them through. */
const OWN = ['vyoh.gg', 'engram.vyoh.gg'];

const COLOURS = { up: '#1a7f45', down: '#c4122f', unknown: '#71717a' };
const ICONS = {
  up: '<circle cx="16" cy="16" r="13" fill="#"/>',
  down: '<path d="M5 5l22 22M27 5L5 27" stroke="#" stroke-width="8"/>',
  unknown: '<circle cx="16" cy="16" r="11" fill="none" stroke="#" stroke-width="5"/>',
};

let length: Length = 'quarter';
let current: Now = { kind: 'asking' };
const shown: Partial<Parts> = {};

function show(now: Now) {
  current = now;
  const parts = render(now, length);
  for (const name of ['top', 'checked', 'now', 'list', 'lately'] as const) {
    if (shown[name] === parts[name]) continue;
    put(document.getElementById(name) as HTMLElement, parts[name]);
  }
  if (shown.state !== parts.state) {
    document.documentElement.dataset.state = parts.state;
    const icon = ICONS[parts.state].replaceAll('#', COLOURS[parts.state]);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${icon}</svg>`;
    (document.getElementById('icon') as HTMLLinkElement).href =
      `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }
  document.title = parts.title;
  Object.assign(shown, parts);
}

/** Keeps the rows that are open, and where the keyboard is, with its ring. */
function put(place: HTMLElement, html: string) {
  const stops = () => [...place.querySelectorAll<HTMLElement>('a, summary, input')];
  const at = stops().indexOf(document.activeElement as HTMLElement);
  const hasKeys = document.activeElement?.closest('fieldset')?.hasAttribute('data-keys');
  place.innerHTML = html;
  for (const id of open) document.getElementById(id)?.setAttribute('open', '');
  if (at < 0) return;
  const stop = stops()[at];
  if (hasKeys) stop?.closest('fieldset')?.setAttribute('data-keys', '');
  stop?.focus({ preventScroll: true });
}

// For the focus ring of a choice: Safari does not say `:focus-visible` after an arrow key there.
const choiceOf = ({ target }: Event) => (target as Element).closest?.('fieldset');
document.addEventListener('keydown', (event) => choiceOf(event)?.setAttribute('data-keys', ''));
document.addEventListener('pointerdown', (event) => choiceOf(event)?.removeAttribute('data-keys'));

document.addEventListener('change', ({ target }) => {
  if (!(target instanceof HTMLInputElement)) return;
  if (target.name === 'length') {
    length = target.value as Length;
    show(current);
  }
  if (target.name === 'mode') setMode(target.value);
});

// Who wants the detailed list of a group gets it on the next visit too.
const OPEN = 'status-open';
let open = readOpen();
document.addEventListener(
  'toggle',
  ({ target }) => {
    if (!(target instanceof HTMLDetailsElement)) return;
    open = open.filter((id) => id !== target.id);
    if (target.open) open.push(target.id);
    try {
      localStorage.setItem(OPEN, JSON.stringify(open));
    } catch {
      // A browser that keeps nothing: the row is then closed on the next visit.
    }
  },
  true,
);
function readOpen(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(OPEN) ?? '[]');
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** Writes the cookie of `mode.js`, as `ModeSwitch` of `@vyoh/ui` does. */
function setMode(mode: string) {
  const { dataset } = document.documentElement;
  if (mode === 'system') delete dataset.mode;
  else dataset.mode = mode;
  const everySite = /(^|\.)vyoh\.gg$/.test(location.hostname) ? '; domain=vyoh.gg' : '';
  const onlyHttps = location.protocol === 'https:' ? '; secure' : '';
  // biome-ignore lint/suspicious/noDocumentCookie: `mode.js` reads this before the page is drawn, and the Cookie Store API answers after it.
  document.cookie = `vyoh-mode=${mode}; path=/; max-age=${mode === 'system' ? 0 : 31536000}; samesite=lax${everySite}${onlyHttps}`;
}

follow({ url: PULSE, own: OWN, show });
