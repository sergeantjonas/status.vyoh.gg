import type { Status } from './contract.ts';
import { read } from './read.ts';

const TOO_OLD = 3 * 60_000;
const PAUSE = 60_000;
const TRY_AGAIN = 10_000;
const TIMEOUT = 8_000;

/** What the browser of the visitor could reach by itself. */
export type Reach = { self: boolean; sites: Record<string, boolean> };

export type Now =
  | { kind: 'asking' }
  | { kind: 'known'; status: Status; now: number }
  | { kind: 'silent'; last: Status | null; now: number; reach: Reach | null };

type Options = {
  url: string;
  /** Sites that the browser tries itself while pulse is silent. */
  own: string[];
  show: (now: Now) => void;
};

/** Whether anything answers there. Not whether it is well: a 502 answers too. */
const answers = (url: string) =>
  fetch(url, {
    mode: 'no-cors',
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(TIMEOUT),
  }).then(
    () => true,
    () => false,
  );

async function tryItself(own: string[]): Promise<Reach> {
  // The host of this page is the control: when that is away too, it is the visitor's network.
  const [self, ...rest] = await Promise.all([
    answers(`${location.origin}${location.pathname}?${Date.now()}`),
    ...own.map((address) => answers(`https://${address}/`)),
  ]);
  return {
    self: self ?? false,
    sites: Object.fromEntries(own.map((address, at) => [address, rest[at] ?? false])),
  };
}

/** Asks pulse once a minute, and never calls an old answer the present. */
export function follow({ url, own, show }: Options): void {
  let last: { status: Status; at: number } | null = null;
  /** The newest checks, and when this page first heard of them by its own clock. */
  let checks = { at: '', heard: 0 };
  let misses = 0;
  let reach: Reach | null = null;
  let timer = 0;
  let isAsking = false;

  // Pulse can answer while its checks stand still, and even with a `now` that does too.
  const isStuck = () =>
    last !== null &&
    (Date.parse(last.status.now) - Date.parse(last.status.checkedAt) > TOO_OLD ||
      last.at - checks.heard > TOO_OLD);

  const tell = () => {
    const now = last ? Date.parse(last.status.now) + Date.now() - last.at : Date.now();
    const isCurrent = last !== null && now - Date.parse(last.status.checkedAt) <= TOO_OLD;
    const silent: Now = { kind: 'silent', last: last?.status ?? null, now, reach };
    try {
      if (misses >= 2 || isStuck()) show(silent);
      else if (last && isCurrent) show({ kind: 'known', status: last.status, now });
      // Also after the laptop slept: too old to show, and the next answer is on its way.
      else show({ kind: 'asking' });
    } catch (error) {
      // What stands on the page would otherwise stay there as if it were the present.
      console.error(error);
      show({ ...silent, last: null });
    }
  };

  const ask = async () => {
    if (isAsking) return;
    clearTimeout(timer);
    isAsking = true;
    try {
      tell();
      const answer = await fetch(url, {
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.timeout(TIMEOUT),
      });
      if (!answer.ok) throw new Error(String(answer.status));
      const status = read(await answer.json());
      last = { status, at: Date.now() };
      if (status.checkedAt !== checks.at) checks = { at: status.checkedAt, heard: last.at };
      misses = 0;
      reach = null;
    } catch (error) {
      // Only here can someone see why the page is grey.
      console.warn(error);
      misses += 1;
    } finally {
      isAsking = false;
      // A little apart, so that all open pages do not ask in the same second.
      timer = window.setTimeout(
        ask,
        (misses > 0 ? TRY_AGAIN : PAUSE) * (0.9 + Math.random() * 0.2),
      );
    }
    tell();
    if (misses >= 2 || isStuck()) {
      const tried = await tryItself(own);
      // Coming back online asks again meanwhile, and pulse can have answered that.
      if (misses < 2 && !isStuck()) return;
      reach = tried;
      tell();
    }
  };

  setInterval(tell, 5_000);
  // Also in a tab out of view, because its icon and title say how the sites are. A browser
  // can hold the timers there, so ask at once when it is in view again.
  document.addEventListener('visibilitychange', () => document.hidden || ask());
  window.addEventListener('online', ask);
  void ask();
}
