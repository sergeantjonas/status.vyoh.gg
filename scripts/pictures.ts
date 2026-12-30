import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { answers, NOW, room, share, story } from './made-up.ts';

// `pnpm run pictures`: takes the pictures in portfolio/ from the built page. Every request gets a
// made-up answer from made-up.ts, and one without an answer stops it before it writes anything.
// Another app can copy this file. What may differ there are the constants below. Some apps need more
// here: one with a WebSocket, and one that asks another site with cookies.
// This one began as the script of `artifacts`, and adds an answer for a single picture.

/** What a picture shows. */
export type Shot = {
  /** The address in the app, such as `/`. */
  path: string;
  /** Waits until all of it is there, and clicks first when that is needed. */
  ready: (page: Page) => Promise<unknown>;
  colours?: 'light' | 'dark';
  /** How much larger everything is drawn than in a window of the size of the picture. */
  scale?: number;
  /** For this picture only, before those of all pictures. */
  answers?: Answers;
};
/** A picture of the story: 1440 wide, and 900 high when it says nothing else. */
export type StoryShot = Shot & { height?: number };
/** By address, such as `/api/books?after=2`, or whole for another site. `POST /api/books` for one that is no `GET`. */
export type Answers = Record<string, Answer>;
export type Answer = { json: unknown } | { type: string; body: string | Buffer };

type Size = { width: number; height: number };

const ROOT = join(import.meta.dirname, '..');
const BUILT = join(ROOT, 'dist');
const PORTFOLIO = join(ROOT, 'portfolio');
const ORIGIN = 'http://localhost';
const PLACE = { locale: 'en-GB', timezoneId: 'Europe/Brussels' };
const TYPES: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const built = new Map(
  readdirSync(BUILT, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile())
    .map((item) => {
      const path = join(item.parentPath, item.name);
      return [`/${relative(BUILT, path)}`, path];
    }),
);

const made = new Map<string, Buffer>();
const used = new Set<string>();
// No name leads anywhere, so what gets past the made-up answers does not leave this machine.
const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
try {
  await proveThatItStops();

  const laptop = await take(room.laptop, { width: 1440, height: 900 });
  await keep('laptop-1440.webp', laptop, { width: 1440, height: 900 });
  await keep('laptop-960.webp', laptop, { width: 960, height: 600 });

  const phone = await take({ scale: 2, ...room.phone }, { width: 780, height: 1688 });
  await keep('phone-780.webp', phone, { width: 780, height: 1688 });
  await keep('phone-390.webp', phone, { width: 390, height: 844 });
  await keep('strip-360.webp', phone, { width: 360, height: 779 }, 25_000);

  const wide = { width: 1200, height: 630 };
  await keep('share.jpg', await take(share, wide), wide);

  for (const [name, { height = 900, ...shot }] of Object.entries<StoryShot>(story)) {
    const picture = await take(shot, { width: 1440, height });
    await keep(`${name}-1440.webp`, picture, { width: 1440, height });
    await keep(`${name}-780.webp`, picture, {
      width: 780,
      height: Math.round((height * 780) / 1440),
    });
  }
} finally {
  await browser.close();
}

mkdirSync(PORTFOLIO, { recursive: true });
for (const [name, bytes] of made) {
  writeFileSync(join(PORTFOLIO, name), bytes);
  console.log(`${name}  ${(bytes.length / 1000).toFixed(1)} kB`);
}
for (const name of readdirSync(PORTFOLIO)) {
  if (/\.(webp|jpg)$/.test(name) && !made.has(name))
    console.log(`${name} is not from this run. Remove it when it is an old one.`);
}
const shots = [room.laptop, room.phone, share, ...Object.values(story)];
for (const address of new Set(
  [answers, ...shots.map((shot) => shot.answers ?? {})].flatMap(Object.keys),
)) {
  if (!used.has(address)) console.log(`Nothing asked for ${address}, so made-up.ts can lose it.`);
}
console.log('Look at each of them before they go in a commit.');

/** Without this, a stop that no longer works would go unseen. */
async function proveThatItStops(): Promise<void> {
  const address = '/there-is-no-answer-for-this';
  const ready = (page: Page) => page.evaluate((to) => fetch(to).catch(() => {}), address);
  const reason = await take({ ...room.laptop, ready }, { width: 1440, height: 900 }).then(
    () => 'nothing stopped it',
    (error: Error) => error.message,
  );
  if (!reason.includes(address)) throw new Error(`A request without an answer: ${reason}`);
}

/** Opens the app in a window of its own, and gives what it looks like as a PNG. */
async function take(
  { path, ready, colours = 'light', scale = 1, answers: own = {} }: Shot,
  { width, height }: Size,
): Promise<Buffer> {
  const viewport = { width: Math.round(width / scale), height: Math.round(height / scale) };
  // Not `isInteger`, because 630 / 1.4 is a little more than 450 here.
  if (Math.abs(viewport.width * scale - width) + Math.abs(viewport.height * scale - height) > 0.01)
    throw new Error(`${path}: ${width} × ${height} cannot be divided by a scale of ${scale}.`);
  const context = await browser.newContext({
    ...PLACE,
    viewport,
    deviceScaleFactor: scale,
    colorScheme: colours,
    reducedMotion: 'reduce',
    // A request from one would not come past the answers below.
    serviceWorkers: 'block',
  });
  const { promise: fault, reject } = Promise.withResolvers<never>();
  // It can come while nothing waits for it, and counts at the end then.
  fault.catch(() => {});
  const stop = (reason: string) => reject(new Error(`${path}: ${reason}`));

  await context.route('**/*', async (route) => {
    const request = route.request();
    const { origin, pathname, search, href } = new URL(request.url());
    const address = origin === ORIGIN ? pathname + search : href;
    const asked = request.method() === 'GET' ? address : `${request.method()} ${address}`;
    const from = [own, answers].find((some) => Object.hasOwn(some, asked));
    const answer = from?.[asked];
    if (answer) {
      used.add(asked);
      const headers = { 'access-control-allow-origin': '*' };
      if ('json' in answer) await route.fulfill({ headers, json: answer.json });
      else await route.fulfill({ headers, contentType: answer.type, body: answer.body });
      return;
    }
    const isOurs = origin === ORIGIN && request.method() === 'GET';
    // Any address of the app itself is the same page.
    const file = built.get(asked === path ? '/index.html' : pathname);
    if (isOurs && file) {
      const contentType = TYPES[extname(file)];
      if (contentType) return route.fulfill({ contentType, body: readFileSync(file) });
      stop(`TYPES does not say what ${pathname} is.`);
    } else stop(`made-up.ts has no answer for ${asked}`);
    await route.abort();
  });
  await context.routeWebSocket('**/*', (socket) => {
    stop(`there is no made-up answer for ${socket.url()}`);
  });

  const page = await context.newPage();
  page.on('pageerror', (error) => stop(`an error in the page: ${error.message}`));
  page.on('console', (line) => {
    if (line.type() === 'error') stop(`an error in the console: ${line.text()}`);
  });
  // Playwright would close it by itself, and go on.
  page.on('dialog', (dialog) => {
    stop(`the page asks something: ${dialog.message()}`);
    void dialog.dismiss();
  });
  const picture = async () => {
    await page.clock.setFixedTime(NOW);
    await page.goto(ORIGIN + path);
    await ready(page);
    await page.waitForLoadState('networkidle');
    for (const frame of page.frames()) await frame.evaluate(() => document.fonts.ready);
    return page.screenshot({ animations: 'disabled' });
  };
  try {
    const png = await Promise.race([fault, picture()]);
    await context.close();
    // What came during the picture counts too.
    return await Promise.race([fault, png]);
  } finally {
    await context.close();
  }
}

/** Makes a file of it in this size, with less quality when it would be heavier than it may be. */
async function keep(name: string, png: Buffer, size: Size, most = 400_000): Promise<void> {
  if (made.has(name)) throw new Error(`There are two pictures with the name ${name}.`);
  const page = await browser.newPage();
  const type = name.endsWith('.jpg') ? 'image/jpeg' : 'image/webp';
  for (let quality = 85; quality >= 25; quality -= 10) {
    const file = await page.evaluate(draw, {
      ...size,
      type,
      quality: quality / 100,
      png: png.toString('base64'),
    });
    const bytes = Buffer.from(file, 'base64');
    if (bytes.length > most) continue;
    made.set(name, bytes);
    if (quality < 85) console.log(`${name} has a quality of ${quality}, or it would be too heavy.`);
    await page.close();
    return;
  }
  throw new Error(`${name} stays larger than ${most / 1000} kB.`);
}

/** Runs in the browser, whose canvas makes both kinds of picture, without notes in them. */
async function draw(of: Size & { png: string; type: string; quality: number }): Promise<string> {
  const image = new Image();
  image.src = `data:image/png;base64,${of.png}`;
  await image.decode();
  const canvasOf = (from: CanvasImageSource, width: number, height: number) => {
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width, height });
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser has no canvas.');
    context.imageSmoothingQuality = 'high';
    context.drawImage(from, 0, 0, width, height);
    return canvas;
  };
  let from = canvasOf(image, image.width, image.height);
  // In halves, because a picture that gets much smaller at once becomes rough.
  while (from.width / 2 >= of.width) from = canvasOf(from, from.width / 2, from.height / 2);
  const [, base64 = ''] = canvasOf(from, of.width, of.height)
    .toDataURL(of.type, of.quality)
    .split(',');
  return base64;
}
