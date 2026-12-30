# Status page

**Status:** Shipped — the page asks pulse since the switch from the old script. Until then this repo had a script on GitHub Actions that checked the sites every 15 minutes. That one, with its notes, is in the history of this file.

Why the page is not on a server of ours is in [`commonplace/status-page.md`](https://github.com/sergeantjonas/commonplace/blob/main/status-page.md).

## How it decides what to say

- **Two misses in a row, 10 seconds apart,** make the page grey. One is nothing. An answer in another form, an error of pulse and no answer within 8 seconds are all a miss.
- **Checks of more than 3 minutes ago** make it grey too, also when pulse answers. The page also counts by its own clock how long `checkedAt` stays the same, because an answer from a memory somewhere could have an old `now`.
- **The clock of the visitor can be wrong.** Ages come from the times in the answer, and the own clock only counts from the moment of that answer.
- **After a sleep** the page says "Looking…" until there is a new answer.
- **While pulse is silent** the browser tries two of our sites and this page itself. It only sees whether something answers, and a 502 answers too, so the page never says "fine" about it. When this page does not answer either, the visitor is probably offline.
- **A fine site in an outage that lasts** is a contradiction, and becomes "not known".

## Choices

- **No React.** The page is small, and has to be there fast on a bad connection.
- **The switch for light and dark is the HTML of `ModeSwitch` from `@vyoh/ui`, by hand.** The build draws its icons in the page, and a script of one line right after it marks the chosen button. With both in `main.ts`, the buttons would move once that arrives. The policy knows that script by its hash.
- **The policy is in a `<meta>` tag,** because GitHub Pages sets no headers of ours. So it cannot say who may put the page in a frame.
- **axe runs in Chromium only.** It takes Playwright's WebKit 27.2 down, also on an empty page (2026-12-28).
- **The pictures in `portfolio/` have made-up sites,** in `scripts/made-up.ts` and apart from the answers of the tests, because those have the real names. The script comes from `artifacts`. Only here a picture can have an answer of its own, so that one shows a good day and another an outage.
- **The tests use made-up answers,** and put them in the place of pulse in the browser. Only `test:live` asks the real one.
