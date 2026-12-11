# kanban-board: friction log

Built by an agent adopting watchingeye for the first time, from `README.md`, `dist/*.d.ts` and `example/`.
Started 2026-12-10 20:20.

## The example imports from `../src`, not from the package name
- kind: docs
- when: copying `example/` as the template for a consumer
- what happened: `example/eye.config.ts`, `example/playwright.config.ts` and `example/sweeps/eye.sweep.ts` all import `'../src/index.js'`. A consumer can't do that. I had to trust the README that `'watchingeye'` works; it does resolve (package self-reference, also under Playwright's TS loader), so no fallback to `../../dist/index.js` was needed.
- workaround: imported `'watchingeye'` everywhere
- cost: 2 min
- suggestion: make the example import `'watchingeye'` so it doubles as a copy-paste consumer template.

## Minimal config is small
- kind: api (positive note)
- when: first run
- what happened: the minimal working setup was eye.config.ts with `name`, `start`, `scenarios`, `theme` (≈15 lines excluding seed data), a 3-line sweep file and a 6-line playwright config. First sweep ran first time. Wall clock: **29.5 s** (2 workers; selftest + 10 route states + 1 monkey seed).
- workaround: n/a
- cost: 0
- suggestion: none.

## README contradicts itself on canvas pixels
- kind: docs
- when: deciding whether I need `ignore` for the burndown `<canvas>`
- what happened: the rules table says off-palette/forbidden colours are checked "in the DOM and in canvas pixels"; `Eye.ignore` in `config.d.ts` says "canvases are always skipped". With no `ignore`, the orange line in my canvas produced `high forbidden-colour … pixels:orange — 0.06% of the screen is orange` once per scenario (5 high findings). So canvases are skipped by the DOM rules but not by the pixel scan.
- workaround: see next entries (`ignore: ['#burndown']`)
- cost: 5 min
- suggestion: state exactly which rules skip canvases and which do not, and say how to exempt a region from the pixel scan.

## One missing label is reported 19 times
- kind: api
- when: reading the first report
- what happened: the single planted bug "the + add-card button has no accessible name" became 19 medium `axe:button-name` problems: one per column per scenario (`section[data-col="b1c1"] > .add[type="button"]`, `…b1c2…`, …). The merge key is kind + selector + scenario, and axe's selector includes the per-column `data-col`. The report is dominated by one bug.
- workaround: expect.mjs counts by kind + selector fragment `.add`
- cost: 5 min
- suggestion: merge axe findings across scenarios and across repeated siblings (same rule + same selector once the attribute values are normalised), and show "19 elements in 5 scenarios".

## The monkey's step log is not one line per step
- kind: bug
- when: reading `run/monkey/busy-1.txt` to see whether the monkey ever drags
- what happened: labels are the element's raw text, newlines included, so one step spans two lines:
  ```
  click Task 12
            5 pts
  ```
  and a select is logged as `select in Choose…Big sprintOps` (every option's text glued together). This makes the log hard to read and impossible to grep or replay line by line.
- workaround: none
- cost: 3 min
- suggestion: collapse whitespace in labels, cap them, and log the chosen option for selects.

## The monkey never drags
- kind: missing-feature
- when: checking whether drag and drop gets exercised (busy scenario, seed 1)
- what happened: the log has only `click`, `select`, `miss`, `Tab Enter`, `Escape` and typing. Nothing in `MonkeyOptions` or `Eye.monkey` offers drags. The app's main interaction (moving a card) is never tried by the automatic sweeps; only a hand-written flow reaches it.
- workaround: hand-written flow `flows/cards.spec.ts`
- cost: 0
- suggestion: add a drag action: pick a `[draggable=true]` element (or one with pointerdown handlers) and drop it on another visible element, for both HTML5 DnD (`dragTo`) and pointer-event libraries (mouse down/move/up).

## `covered` misses a menu hidden under the sticky header (monkey screenshot shows it)
- kind: false-negative
- when: monkey busy seed 1 clicked "Column menu for Done"
- what happened: shot `run/shots/1f222606b2c4.png` clearly shows the column menu opened upward with "Rename" and "Sort by points" entirely under the sticky `<header>` (z-index 20 vs menu z-index 5). No `covered` finding was recorded in that state or any other.
- workaround: investigating (see below)
- cost: 10 min
- suggestion: see the follow-up entry.

## Cause found: anything inside `role="menu"` is never `covered`, even by a header painted above it
- kind: false-negative
- when: following up the entry above with the hand-written flow `rename a column from its menu`
- what happened: the flow's screenshot shows the menu with "Rename" and "Sort by points" under `header.top`; no finding. Experiments (each reverted): making the header `position: relative` instead of sticky → still nothing. Removing `role="menu"`/`role="menuitem"` from the same markup → immediately `covered: section.column > div.col-head > div.menu > button is under header.top` (two items, boxes y=-6 and y=26). So an open ARIA menu is treated as a layer that cannot be covered, whatever is on top. The self-test only proves the dialog case ("a menu painted above a later dialog is not covered by it; a menu really under one is").
- workaround: none that keeps the app accessible (stripping ARIA roles to please the checker is wrong). Listed in expect.mjs as a known library miss.
- cost: 20 min, 3 sweep runs
- suggestion: exempt a menu only from elements that are *meant* to sit below it (page content, earlier layers); still report a menu item hidden under a fixed/sticky header or a later layer. Add a self-test case "menu opening under a sticky header".

## Flows inherit the sweep's 10-minute test timeout
- kind: api
- when: my first rename flow tried to `click({ force: true })` a menu item that sits under the header; the click hit the header and the next `fill` waited for an input that never appeared
- what happened: the flows project ran for over 4 minutes with no output before I killed it. `sweepConfig(...)` sets `timeout: 600000` globally, so a broken hand-written spec hangs for 10 minutes instead of Playwright's usual 30 s.
- workaround: patch the returned config: `config.projects!.find((p) => p.name === 'flows')!.timeout = 60_000;` (2 lines)
- cost: 8 min
- suggestion: give the flows project the user's own timeout (or Playwright's default) and only lengthen sweeps; or accept `flows.timeout`.

## Flows: the app fixture is torn down before the eye's last look
- kind: api
- when: writing an `app` fixture (via `launch(eye, scenario)`) for the flows, extending `watchFixture(eye).test`
- what happened: the eye's auto fixture is set up first, so my `app` fixture is torn down first. The board's last save then failed against a dead server and the eye recorded `high page-error TypeError: Failed to fetch` and `medium request-failed PUT /api/boards/b1: net::ERR_CONNECTION_REFUSED` in two flows: noise caused by fixture order, not the app.
- workaround: override `page` to depend on `app`: `page: async ({ page, app }, use) => { void app; await use(page); }` (1 line, non-obvious)
- cost: 10 min
- suggestion: the README's flow section should show how a flow gets a running app (it only says "outside a sweep it is plain Playwright"). Better: ship an `app`/`scenario` fixture in `watchFixture` (`test.use({ scenario: 'fresh' })`) that launches, sets up, and tears down after the observer.

## Flows: only screens where the flow pauses are checked
- kind: false-negative
- when: running the four flows
- what happened: each flow produced exactly **one** state (4 states for 4 flows), the screen at the end of the test. The open column menu, the open "New card" drawer and the board before the drag were never captured, because a Playwright flow never lets the page go quiet long enough. Neither the README nor `fixture.d.ts` says how long "quiet" is, and the fixture gives the test no handle (`eye: void`) to force a look. `observe()` returns `snap()`, but `watchFixture` doesn't expose it.
- workaround: a `settle(page)` helper = `page.waitForTimeout(1000)` called where a screen matters; this raised 4 states to 6 and got the menu screen checked. Slows each flow by 1 s per pause.
- cost: 15 min
- suggestion: expose the observer as the fixture value (`async ({ page, eye }) => { …; await eye.snap(); }`), and/or snap automatically after each Playwright action (hook `page` actions or use `test.step`), and document the quiet window.

## The fixture is otherwise a real drop-in
- kind: api (positive note)
- when: adopting `watchFixture` in specs written like an existing suite
- what happened: replacing `import { test, expect } from '@playwright/test'` with my fixture file worked; `test.extend` on the returned `test` works; flows are tagged `flow:<file>` in findings. It caught planted bug 3 (`page-error TypeError: Cannot read properties of undefined (reading 'title')`) and bug 6 (`covered … is under form#editor-form`) with zero extra config. Flows wall clock: **8–9 s** for 4 specs.
- workaround: n/a
- cost: 0
- suggestion: none.

## `ignore` does not reach the canvas pixel scan
- kind: bug
- when: adding `ignore: ['#burndown']` (the canvas itself) to silence the burndown chart
- what happened: no change. Still `high forbidden-colour pixels:orange — 0.06% of the screen is orange` on every screen, 7 problems, with `box: {x:27, y:801, w:198, h:72}`: exactly the ignored canvas. `ignore` only affects the DOM rules (which already skip canvases), so for canvases it does nothing at all.
- workaround: added the chart colour to the theme as an accent (`chart: '#F28C28'`) and dropped `orange` from `forbidden`. That also allows orange anywhere in the DOM, which weakens the palette check for the rest of the app.
- cost: 10 min, 1 sweep; 2 config lines
- suggestion: mask `ignore`d elements' boxes out of the screenshot before the pixel scan (and out of `visual-change` diffs); or add `theme.canvasAllowed` / per-selector palettes.

## How a pass mark is matched to a truth check is undocumented
- kind: docs
- when: writing `evidence.truth` for the "✓ Saved" tick
- what happened: `Truth` is `scope → check id → { verdict, stale, title }`, but nothing says how a green mark on screen picks its check. I guessed `title` must match the mark's text ("Saved") and the scope comes from `scopeAttr`. That worked first time: `high pass-not-backed span#saved — Pass colour for Saved on b1, but the app says fail`. A good finding, but I got there by guessing.
- workaround: guessed
- cost: 5 min
- suggestion: document the matching rule (text vs title vs id, what happens with two checks in one scope, what happens to a mark with no scope).

## `expected` and `evidence` work as described
- kind: api (positive note)
- when: save-fails scenario
- what happened: `expected: [/PUT \/api\/boards\//]` removed the `http-error 500 PUT /api/boards/b1` that the scenario causes on purpose, while the pass-not-backed stayed. Full sweep + flows: **34 s** wall clock.
- workaround: n/a
- cost: 0
- suggestion: none.

## Canvas on top of controls is invisible to `covered`
- kind: false-negative
- when: busy scenario (60 cards): the fixed burndown canvas sits over the bottom cards of the Backlog column (visible in every busy screenshot)
- what happened: no `covered` finding. Canvases are skipped entirely, including as the thing on top, so a fixed chart/overlay hiding controls is never reported. (Planted as expected miss M4.)
- workaround: none
- cost: 0
- suggestion: skip canvases as *subjects* of text rules, but keep them as occluders for `covered`.

## qa-agent needs an install step; the skip reason is only in Playwright's output
- kind: docs
- when: setting `crawl: true` on `busy` to see whether the crawl works without setup
- what happened: both crawl tests are skipped: `qa-agent is not installed at …/demos/kanban-board/.watchingeye/venv/bin/qa-agent: see the watchingeye README` (and the same for Explorbot). Reasonable, but the reason only shows with `--reporter=json`/list annotations; `report.md` says nothing about skipped tools, so a reader of the report can't tell a quiet crawl from no crawl. I did not run `setup-tools.sh` (it installs from the network).
- workaround: none; `crawl: true` left on `busy` so the skip is visible
- cost: 5 min
- suggestion: list skipped tools and their reasons at the top of `report.md` ("qa-agent: not installed").

## The monkey knows a control is unclickable but doesn't say so
- kind: false-negative
- when: reading `run/monkey/busy-1.txt` after 3 seeds
- what happened: the log contains `miss Sort by points` five times: the monkey aimed at a visible menu item and its click landed on something else (the sticky header, planted bug 1). That is exactly the `covered` bug the rules missed, and it was thrown away: no finding.
- workaround: none
- cost: 0
- suggestion: when a click on a visible, enabled control lands on another element, record a `covered` (or `unclickable`) finding with what received the click (`document.elementFromPoint` at the click point).

## The monkey runs no axe, and 3 seeds take ~55 s
- kind: slow
- when: `WATCHINGEYE_SEEDS=1,2,3 … --project monkey`
- what happened: 16 states, **0 problems**, although every busy screen has the nameless `+` button that axe reports in the routes sweep. So monkey states are not given to axe (undocumented; `ObserveOptions.axe` says axe runs "on every new state (default)"). Each seed took ~18 s for ~100 steps on a page with 60 cards; 3 seeds ran 55 s wall clock with 2 workers.
- workaround: none needed (routes covers the board's axe)
- cost: 3 min
- suggestion: document which drivers run axe; consider axe on monkey states that the routes sweep never reached (drawer open, menu open).

## A pass mark that appears after a slow save is never checked (state signature ignores text)
- kind: bug
- when: probing `ready` with a slow backend: `KANBAN_SAVE_LATENCY_MS=1500 WATCHINGEYE_SCENARIOS=save-fails npx playwright test -c demos/kanban-board/playwright.config.ts --project routes`
- what happened: the planted `pass-not-backed` (bug 4) disappears. The only screenshot of the board shows "Saving…" in grey; 1.5 s later the same `<span id="saved">` turns into a green "✓ Saved" that the API says failed, and nothing looks at it. The state id is the same (`42a5ed438b07`) whether the tick reads "Saving…" or "✓ Saved", so the later screen counts as already seen. Making `ready` wait until the save finished (`#saved.saving` detached) did **not** help: the observer had already taken its look before `ready` resolved, and the post-ready look is deduplicated by the same signature. At the default 250 ms latency the bug is found only because the first quiet moment happens to come after the tick.
- minimal repro: a page whose `<span>` reads "Saving…" (grey), then after 1500 ms reads "✓ Saved" in the evidence pass colour while `truth` says `fail`. Expected `pass-not-backed`; got nothing.
- workaround: none in config. Kept the default latency and documented the probe (`KANBAN_SAVE_LATENCY_MS` in `site/server.mjs`).
- cost: 20 min, 4 runs
- suggestion: include the colours/text of pass-coloured marks (or at least whether any pass mark is present) in the state signature; take the routes look *after* `ready`, not before; and wait for in-flight XHR/fetch to finish (or a bounded time) before calling a screen quiet.

## Flows get no evidence check and no `expected` filter
- kind: missing-feature
- when: a temporary flow (`flows/save-fails.spec.ts`, since removed) that turns on save failures through the API and opens the board, asserting the tick reads "✓ Saved"
- what happened: the only findings were `high http-error 500 PUT /api/boards/b1` (and the axe ones). No `pass-not-backed`, no `pass-without-evidence`: the fixture is given the eye, but `evidence.truth(app)` needs the running app, and a flow's app (started by my own fixture with `launch`) is unknown to it. Likewise a scenario's `expected` patterns don't apply because a flow has no scenario. So the library's strongest check (UI claims vs API truth) is switched off on the "drop-in fixture" path, silently.
- workaround: none; the evidence check is covered by the routes sweep's `save-fails` scenario only
- cost: 5 min
- suggestion: let a flow bind to a scenario and app (`test.use({ scenario: 'save-fails' })` with the fixture launching it), so truth and `expected` apply; at minimum warn "evidence configured but no app known: pass marks not checked" in the report.

## `routes` does not discover client-side routes, and never navigates client-side
- kind: missing-feature
- when: checking whether the boards list's links (`/b/b2`, the Ops board) get swept
- what happened: `routes` visits exactly the paths `setup` returns, each with a fresh `page.goto`. The Ops board is never route-checked (only the monkey sometimes reaches it), and no route sweep exercises a History-API transition, so bugs that live in the transition (planted bug 6, a drawer surviving navigation) are only reachable by a hand-written flow.
- workaround: list more paths in `setup`; write a flow for transitions
- cost: 0
- suggestion: optionally crawl same-origin links from the listed pages (`routes: { follow: 'a[href^="/"]', max: 20 }`), and for SPAs visit the second path by clicking/`history.pushState` from the first instead of a full load.

## `ready` made no measurable difference
- kind: docs
- when: comparing the first sweep (no `ready`) with later ones (`ready: (page) => page.locator('main[data-ready]').waitFor()`)
- what happened: identical states and findings with and without it. The app shows a spinner for ~250 ms per route; the spinner was never captured either way, apparently because the eye's own quiet window is longer than that, not because of `ready`. With a slow save the eye looked *before* `ready` resolved (entry above). So I can't tell from the docs or from behaviour what `ready` is for in the routes sweep, or whether the observer honours it at all.
- workaround: kept the one-line `ready`
- cost: 10 min
- suggestion: document the order: observer looks → ready → forced look? Make the observer skip looks until `ready` has resolved on each navigation (and make `watchFixture` call `ready` after client-side navigations too).

---

## Summary (2026-12-10, ~45 min of effort)

**Config needed.** `eye.config.ts` 69 lines, of which ~25 are seed data helpers and ~20 are scenarios; the
eye-specific options beyond the minimum are 12 lines (`evidence` 4, `ready` 1, `ignore` 1, `monkey` 1,
`expected` 1, theme workaround 2 + comments). `playwright.config.ts` 17 lines (3 of them the flows-timeout
patch). `sweeps/eye.sweep.ts` 4 lines. `flows/fixture.ts` 29 lines, ~15 of which (app fixture, page-order
override, `settle`) exist only because the fixture has no app/scenario support.

**Timings** (2 workers, shared machine): first minimal sweep 29.5 s; flows alone 8–9 s; full sweep with
flows 33.6–34.1 s (three runs, stable: 30 states, 33 problems, same findings each time); monkey with 3 seeds
55 s.

**Library bugs**
1. `role="menu"` content is exempt from `covered` even when a sticky header is painted over it.
2. `ignore` does not apply to the canvas pixel scan.
3. A pass mark that appears after the first look is never checked: the state signature ignores the tick's text/colour, and the observer looks before `ready`.
4. Monkey step log: multi-line labels, concatenated `<select>` option text.

**Proposed extensions, by value for a rich client app**
1. Fixture-level app/scenario binding for flows (`test.use({ scenario })`), so evidence truth and `expected` work in flows and teardown order is right.
2. Expose `snap()` from `watchFixture` and auto-snap after each Playwright action, so mid-flow screens (menus, drawers, dialogs) are checked without sleeps.
3. Pass-mark-aware state signatures (+ wait for in-flight fetches), so async "Saved"/"Synced" ticks are judged.
4. A monkey drag action (HTML5 DnD and pointer events) and a "click landed elsewhere" → `covered` finding.
5. Invariants across actions that no screenshot shows: "same screen after reload" (localStorage/server drift, M2), "item count conserved across a drag" via `truth` diff before/after an action (M1), listener/heap growth per navigation (M3).
6. Mask `ignore`d regions out of the pixel scan and visual diffs; keep canvases as occluders for `covered` (M4).
7. Route discovery from same-origin links and client-side (pushState) transitions in `routes`.
8. Merge axe findings across scenarios and repeated siblings (one missing label = 25 problems today); list skipped tools in `report.md`.
