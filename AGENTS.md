# status.vyoh.gg

What is unusual here. The README has the commands and the layout.

- **Node comes from pnpm.** `package.json` pins it. Run everything through `pnpm`.
- **What pulse answers is agreed with pulse,** in `src/contract/status.ts` of its repo. A change starts there.
- **Never let the page call something fine that it does not know.** Without a good and recent answer everything is "not known".
- **The names of the media sites behind Plex stay out of this repo:** the page has one line for them.
- **Everything the page loads or asks has to be in the policy** in `vite.config.ts`. `pnpm dev` runs without it, and `pnpm run verify` with it.
- **`portfolio/` is what Prism shows of this page,** and all of it is public after the merge. Before a merge that changes it, `pnpm --dir ../prism check-entry "$PWD"` passes, and Jonas looks at the pictures and says yes, every time.
- **The pictures in `portfolio/` come from `pnpm run pictures`,** and never from the real page. What they show is in `scripts/made-up.ts`. A request without an answer there stops it, so add one that is made up too.
- **Install scripts of dependencies do not run,** and a version must be a day old before pnpm installs it (`pnpm-workspace.yaml`).
