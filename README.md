# status.vyoh.gg

One page that says whether the sites on `vyoh.gg` answer: <https://status.vyoh.gg>.

- **The data comes from pulse,** which checks every site once a minute. The page asks `https://pulse.vyoh.gg/api/status` once a minute, in the browser of the visitor. Which sites are there, their names and their groups are in [pulse](https://github.com/sergeantjonas/pulse), and nothing changes here for a new one.
- **The page is a few fixed files on GitHub Pages,** and not on a server of ours, so it still opens when those are down. It then says that our monitoring does not answer. A page that was open already keeps the history up to the last check.
- **Messages about a site that is down** come from pulse, and not from here.

## Working on it

```sh
pnpm dev                # the page on the real pulse
pnpm run browsers       # once: the browsers for the tests
pnpm run verify         # everything that the pipeline runs
pnpm run pictures       # takes the pictures in portfolio/ again, with made-up sites
pnpm run test:live      # the built page on the real pulse, after `pnpm run build`
```

`BASE_URL=https://status.vyoh.gg/ pnpm run test:live` looks at the page that is online.

A push to `main` publishes the page when `verify` is good (`.github/workflows/page.yml`). A push to another branch only runs the checks. The domain is a setting of the repo on GitHub, under Pages.

## Where things are

| File | |
|---|---|
| `src/contract.ts` | what pulse answers |
| `src/read.ts` | checks each field of it. An answer in another form counts as no answer |
| `src/poll.ts` | asks, and decides when an answer is too old to be the present |
| `src/model.ts`, `history.ts`, `spans.ts` | what is down, what was, and the strips |
| `src/view.ts`, `words.ts` | the HTML and the words |
| `src/look.css`, `styles.css` | the look, on top of `@vyoh/ui` |
| `vite.config.ts` | the build, with the security policy of the page |
| `portfolio/` | what Prism, a site with a room for each app, shows of this page |
| `scripts/` | takes the pictures for it, from the built page |

- **A new address that the page asks** goes in the policy too, or the browser refuses it.
- **Text of pulse goes through `safe()`** before it is HTML.

Why it is built this way is in [docs/working-notes/status-page.md](docs/working-notes/status-page.md).
