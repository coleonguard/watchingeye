# docs-site: friction log

Built by an agent adopting watchingeye for the first time, from `README.md`, `dist/*.d.ts` and `example/` only (`src/` was never opened). Newest last.

## The example imports from `../src`, not from the package name
- kind: docs
- when: copying `example/` as the starting point, as the task brief suggests
- what happened: `example/eye.config.ts`, `example/sweeps/eye.sweep.ts` and `example/playwright.config.ts` all `import ... from '../src/index.js'`. A consumer cannot do that. `import ... from 'watchingeye'` (package self-reference) does work under Playwright's TS loader, so nothing broke, but the "tiny working consumer" does not show the import a consumer must write.
- workaround: imported from `'watchingeye'`; it resolved first time.
- cost: 2 min
- suggestion: make `example/` import from `'watchingeye'` like a real consumer.

## `playwright test --list` wipes the previous run's report
- kind: bug
- when: checking which tests the sweep would register (`npx playwright test -c demos/docs-site/playwright.config.ts --list`)
- what happened: the eye's reporter ran on the listing and printed `watchingeye: 0 states, 0 problems ... report demos/docs-site/.watchingeye/run/report.md`, i.e. it rewrote the report with an empty one. `--list` is the usual "dry run" in Playwright and should not destroy output.
- workaround: none (only list before a real run).
- cost: 1 min
- suggestion: the reporter should do nothing when `config.listOnly` / no test ran.

## No route discovery: every page must be listed by hand, per scenario
- kind: missing-feature
- when: writing the first `scenarios`
- what happened: `routes` visits exactly the paths a scenario's `setup` returns. A docs site has a nav on every page, but the eye never follows it. Six pages × three locales meant writing a helper that appends `?lang=xx` to each path. A page I forget is never checked, and a broken internal link (planted miss M1, `/docs/migrate`) is invisible.
- workaround: `const pages = [...]` and a `locale(lang)` helper that maps them; 3 lines.
- cost: 5 min, 3 config lines
- suggestion: an opt-in `discover: { from: '/', depth: 2, sameOrigin: true, keepQuery: ['lang'] }` per scenario that collects in-app links from each visited page, visits them, and reports `broken-link` for internal links answering 4xx/5xx.

## Minimum working config: 22 lines over three files
- kind: api
- when: first sweep
- what happened: `eye.config.ts` 17 lines (most of it the `start()` spawn/wait-for-"listening" boilerplate copied from the example), `sweeps/eye.sweep.ts` 3 lines, `playwright.config.ts` 5 lines. It ran first time, which is good. The `start()` boilerplate (spawn node script, wait for a stdout line, kill on close) will be identical in every demo.
- workaround: copied it from the example.
- cost: 10 min
- suggestion: ship a helper, e.g. `nodeServer(scriptPath, { args: (port, scenario) => [...], ready: /listening/ })` returning a ready `start`.

## First full sweep: 63 s wall clock
- kind: slow
- when: first full run (3 scenarios × 6 pages × 3 viewports = 54 page loads + selftest), `workers: 2`
- what happened: `7 passed (1.0m)`, 63.6 s wall. Each scenario is ONE test (~20 s each) that walks pages × widths serially, so parallelism caps at the number of scenarios. With 2 workers and 3 scenarios one worker idles for the last 20 s.
- workaround: none.
- cost: n/a
- suggestion: split route tests per scenario × viewport (or per page) so workers stay busy; at minimum document that.

## Near-white text colour reported as "blue" off-palette
- kind: false-positive
- when: first sweep, dark GitHub-like palette with body text `#E6EDF3`
- what happened: `low | off-palette | header.top > a.brand | blue color rgb(230, 237, 243) (on 6 elements) is not a theme colour` plus `pixels:blue 2.08% of the screen is blue`, on every page in every locale (18 sightings × 3 scenarios × 2 = 6 findings). `#E6EDF3` is an off-white; it reads as grey to any human. HSL saturation explodes near white/black (l=0.93 → s≈0.35 > greySaturation 0.16), so the grey test is wrong for very light and very dark colours.
- workaround: added `text: '#E6EDF3'` to `theme.accents`. Raising `greySaturation` would also hide real tints, so I did not.
- cost: 5 min, 1 config line
- suggestion: judge "grey" by chroma (max-min of RGB, or OKLCH chroma) instead of HSL saturation; add a self-test case with a near-white text colour.

## Two distinct overlaps merged into one finding because selectors are not unique
- kind: bug
- when: reading the `text-overlap` findings for the quick-links row at 375 px (German)
- what happened: the row has two overlapping pairs (`Installation`/`Konfiguration` overlap 18 px, `Konfiguration`/`Bereitstellung` overlap 37 px). Both have the selector `div > ul.quick > li > a ⨯ div > ul.quick > li > a` (no `:nth-child`), and the merge key is kind + selector + scenario, so only one is reported. The same applies to every row of the API table (`tbody > tr > td > code ⨯ tbody > tr > td > code`). A fix for one pair would leave the finding "still there" with no way to tell.
- workaround: none; expect.mjs matches on selector fragments only.
- cost: 10 min
- suggestion: generate unique selectors (`:nth-child`, ids, text) or include the text pair in the merge key.

## Small but obvious text overlap missed (English quick links)
- kind: false-negative
- when: planted bug 1, quick links in fixed 52 px grid columns at 375 px
- what happened: in English, "Configure" (x 84–155) runs 11 px into "Deploy" (x 144–195); it is plainly visible in the screenshot (`run/shots/<en 375 home>.png`). No `text-overlap` for `en` at all. German (37 px overlap) is caught. Either the threshold is a fraction of the box (11 px of a 51 px word is ~20%) or a minimum pixel overlap; neither is documented.
- workaround: expect.mjs checks bug 1 in `de` only; the `en` miss is reported.
- cost: 10 min
- suggestion: document the threshold; any glyph-on-glyph overlap of a few px between two text runs on the same line is a bug, so the threshold for same-baseline runs could be much lower.

## An icon inside the element whose own text it overlaps is not checked
- kind: false-negative
- when: planted bug 4, RTL callout: `<div class="callout"><span class="icon">!</span>Long text…</div>`; in `ar` the icon sits on top of the first line
- what happened: no finding, with or without `aria-hidden` on the icon. After wrapping the text in a `<p>` (`<div class="callout"><span class="icon">!</span><p>…</p></div>`) the same overlap is reported: `text-overlap | div.docs > article > div[role=note].callout > span.icon ⨯ ... | "!" / "لا يرفع Lumen ..."`. So text that is a direct child text node of an ancestor of the other element is never compared with it. "Icon span + bare text in the same box" is a very common markup pattern (buttons, badges, callouts).
- workaround: wrapped the text in `<p>` in the app (realistic, but it means the original markup was a miss).
- cost: 15 min (two extra sweeps to bisect)
- suggestion: compare text-node rects, not element boxes, and allow an ancestor's own text nodes against a descendant's.

## State identity ignores the query string, so later paths silently replace earlier ones
- kind: bug
- when: planted bug 6 (hamburger menu under the sticky header). I added `/docs#menu` (CSS `:target`) and then `/docs?menu=open` (server renders the menu open) to the scenario's paths.
- what happened: neither was ever checked. `states.jsonl` had no entry for them, with no warning. When I moved `/docs?menu=open` to the front of the list it WAS checked and plain `/docs` disappeared instead: both get the same state id (`31bd38fac965` in `ar`). The state id appears to be pathname-based, so pages that differ only in query (`?tab=`, `?page=2`, `?menu=open`) or hash collapse into one, first one wins. Languages survive only because each is its own scenario.
- workaround: serve the docs page at `/docs/` too and seed the open menu as `/docs/?menu=open` (a distinct pathname).
- cost: 20 min, 3 sweeps
- suggestion: key states by full URL (minus `secrets`) plus visible DOM, and warn when a scenario returns two paths that map to one state.

## An overlay menu that is open on purpose is reported as covering the page and as text drawn over text
- kind: false-positive
- when: the menu-open page at 375 px
- what happened: besides the planted `covered | nav#menu > a is under header.top > div.langs > a`, the sweep reports `covered | nav > ul > li > a is under nav#menu > a` (the sidebar links beneath the open menu) and `text-overlap | nav#menu > a ⨯ nav > ul > li > a | "Changelog" / "Configuration reference…"`. The menu has an opaque background, so no text is drawn over text: the sidebar is simply hidden, which is what an open overlay menu is for. `text-overlap` also fires for the header covering the menu's first link ("Lumen Docs" / "Home"), which is the planted bug again, under a second kind.
- workaround: expect.mjs lists these under "library false positives" so they do not fail the run but are printed.
- cost: 10 min
- suggestion: `text-overlap` should skip pairs where the upper element (or an ancestor up to the stacking context) has an opaque background covering the lower text; `covered` should not fire for content under an open, opaque overlay (`[aria-expanded=true]` controls → their `aria-controls` target), or should be low.

## HTTP error attributed to the previous page's URL
- kind: bug
- when: visiting a 404 page (`/nope`) on purpose
- what happened: `low | http-error | en | url: /search?lang=en | 404 GET /nope?lang=en`. The request belongs to `/nope`, but the finding's `url`/state is `/search`, the page visited before it. Anyone filtering findings by page gets it wrong.
- workaround: `expected: [/404 GET \/nope/]` on each scenario (1 line); then the 404 page is still checked for layout.
- cost: 3 min, 1 config line
- suggestion: attribute navigation responses to the page that was being loaded; offer a per-path "expected status" so a 404 page is a first-class route.

## The monkey starts on the scenario's LAST path, and its findings look like it found things it did not
- kind: docs
- when: probing whether random driving finds the hamburger bug by clicking "Menu" (expected miss M5)
- what happened: the monkey's first state was `/docs/?menu=open&lang=en`, the last path my `setup` returns (the `Scenario.setup` doc says "first one first"). So the monkey reported `covered | monkey#1 | nav#menu > a is under header.top`, which at first looked like the monkey had opened the menu itself. It had not: it was the URL-seeded page. My expect.mjs probe was fooled until I checked the URL.
- workaround: the M5 probe excludes `menu=open` URLs.
- cost: 10 min
- suggestion: document where the monkey (and Explorbot) start, or make it configurable (`monkey: { start: '/' }`).

## I had to read `src/` to learn what counts as a "new state"
- kind: docs
- when: after 3 sweeps of trying to get the open-menu page checked (>10 min stuck)
- what happened: README says the observer checks a page "whenever it goes quiet in a state it hasn't seen before" but never says what a state is. `src/inpage.ts` `signature()`: `location.pathname` + the SET of shown interactive elements / layers / h1-h3 described by tag, role, first two classes, aria-expanded/selected and data-state. Text, query string, hash and counts are ignored. Consequences for a docs site: `/docs?lang=de` and `/docs?lang=en` are one state within one observer; a menu whose links have the same tag/class as other links on the page adds nothing to the set; a server-rendered open menu with `aria-expanded="false"` on its button is the same state as the closed one.
- workaround: separate pathname for the menu page; set `aria-expanded` correctly in the app.
- cost: 25 min including the src read
- suggestion: document the signature in the README ("a state is ..."), with the hint that `aria-expanded`/`data-state` are how an app makes a UI state visible to the eye.

## Monkey: 80 steps over most pages, 2 states recorded
- kind: false-negative
- when: `monkey: true` on `en` (seed 1, 80 steps, ~15 s)
- what happened: `run/monkey/en-1.txt` shows it visiting home, docs, changelog, the language switcher (de, ar pages) and clicking "Menu" several times, but `states.jsonl` has only 2 `monkey#1` states (`/docs/?menu=open&lang=en`, `/changelog?lang=de`). New pages in other languages (`/docs?lang=ar` etc.) are new states for this observer, yet nothing was captured. From the source, a signature is added to `seen` before the capture runs, and if the monkey navigates during the capture the error is swallowed (`/* the page moved on mid-capture */`) and that state is never retried. The monkey does not seem to wait for a capture before its next action. Also, axe is off for monkey states (`axe: false`), so the low-contrast hover (M2) could not have been seen even if hovered.
- workaround: none; route sweep with URL-seeded states does the real work.
- cost: 10 min
- suggestion: have the monkey await the observer's pending capture before each action (or after each navigation), and only mark a signature seen once its capture succeeded.

## Merged findings keep only the first viewport
- kind: api
- when: answering "which viewport did this come from?"
- what happened: each finding has `test: "routes@375"` and the report prints `[de / routes@375]`, which is good, and contact-sheet tiles are captioned `de · routes@375 · /?lang=de · 375px`. But merging keeps only the first sighting: `clipped ... (5× via invariants)` does not say whether it was 375 only or all three widths, which matters a lot for responsive bugs (does the German title clip on desktop too? yes, but you must open the shots to find out). `viewport` exists on `StateRecord` but not on `Finding`.
- workaround: join `findings.jsonl` (raw) with `states.jsonl` by `state` myself.
- cost: 5 min
- suggestion: add `viewports: number[]` (and `urls`) to `Merged`, print `@375,768,1440` in the report.

## One CSS bug = six findings
- kind: api
- when: reading the first report (39 problems for 8 planted bugs)
- what happened: the purple link is reported as `forbidden-colour a.legacy` AND `forbidden-colour pixels:purple`, once per locale: 6 high findings. The API-table overlap: 3 text-overlap + 6 sideways-scroll findings. Locales are scenarios, and merging is per scenario, so every locale-independent bug is tripled.
- workaround: expect.mjs groups by kind + selector across scenarios.
- cost: n/a
- suggestion: merge across scenarios when the selector and kind match (list the scenarios), and fold a `pixels:<hue>` finding into the DOM finding of the same hue on the same state.

## Contact sheets show only the first screen
- kind: missing-feature
- when: reviewing the sheets for the RTL callout and clipped headings
- what happened: screenshots are viewport-sized. At 375 px most of a docs page (the callout, the API example, the German cards) is below the fold, so the box for a finding there is not on the sheet, and a reviewer agent cannot see it. Visible upside: tiles are captioned with scenario, test@width and URL, and boxes are drawn for findings in view.
- workaround: none.
- cost: n/a
- suggestion: full-page shots for route states (or crop a second tile around each off-screen finding's box).

## Crawlers: skip reason only visible with a JSON reporter, and setup needs network installs
- kind: docs
- when: `crawl: true` on `en`
- what happened: both crawl tests show as `-  [crawl] › qa-agent en` with no reason in the list reporter or report.md. With `--reporter=json` the annotation says `qa-agent is not installed at .../.watchingeye/venv/bin/qa-agent: see the watchingeye README`. Installing needs `uv` and a PyPI download (Explorbot an npm install + AI key), which this task forbids, so the crawl project was never exercised.
- workaround: left `crawl: true` on; it skips cleanly in ~0 s.
- cost: 5 min
- suggestion: put skipped tools and their reasons in report.md ("Not run: qa-agent (not installed: run bin/setup-tools.sh qa-agent)").

## No checks for hover/focus states, untranslated strings or broken links
- kind: missing-feature
- when: planting the expected misses
- what happened: as predicted, M2 (hover colour #2B3139 on #0D1117, ~1.3:1), M3 (German placeholder showing the raw key `search.placeholder`) and M1 (internal link to a 404, unless the monkey happens to click it, and then only `low`, attributed to the previous page) are not reported. In an earlier run the monkey did click "Migrating from v1" and logged `low | http-error | url: /docs#configure?lang=en | 404 GET /docs/migrate?lang=en`; after an unrelated app change the same seed took a different path and missed it, so monkey coverage is not stable across app edits.
- workaround: listed as expected misses in expect.mjs.
- cost: n/a
- suggestion: see the ranked extensions below.

## `truncated` is quiet on real prose (positive)
- kind: docs
- when: checking noise on paragraphs, headings and the sidebar
- what happened: only the two sidebar links that really are cut with an ellipsis (and carry a `title`) were reported, as `info`. No noise from prose, long German compounds that wrap, scrollable `<pre>` blocks, or the TOC. `clipped` likewise ignored the horizontally scrollable code blocks. axe correctly flagged those `<pre overflow-x:auto>` blocks as `scrollable-region-focusable`, which was a real, unplanted bug in my app (fixed with `tabindex="0"`).
- workaround: n/a
- cost: n/a
- suggestion: none.

## Sweep timings
- kind: slow
- when: every full run (`npx playwright test -c demos/docs-site/playwright.config.ts`, workers 2)
- what happened: 63.6 s (first), 64.5 s, 65.1 s, 64.4 s (final, 8 tests incl. monkey 15 s, 68 states). A single-scenario routes run (`WATCHINGEYE_SCENARIOS=ar --project routes`) is ~24-25 s. About 1 s per page×width; the self-test is ~1 s. Acceptable, but the per-scenario test granularity (see above) leaves a worker idle.
- workaround: `WATCHINGEYE_SCENARIOS` + `--project routes` while iterating.
- cost: n/a
- suggestion: as above.

## Final config size
- kind: api
- when: done
- what happened: 30 lines over three files (eye.config.ts 20, sweep 4, playwright.config 6). Beyond the minimum: `expected` for the 404 (library attribution bug), a `text` accent (grey false positive), the `/docs/` pathname trick (state identity), the locale helper (no route discovery / query handling).

## Proposed extensions, ranked by value for a content site
1. Route discovery + `broken-link`: follow same-origin links from the scenario's paths (keeping chosen query params like `lang`), report internal 4xx/5xx links. Would have found M1 and removed the hand-written page list.
2. Full-URL state keys (or `stateKey(url, page)` hook) and a warning when two paths collapse into one state.
3. Text-node-level overlap that skips text hidden under an opaque upper layer and includes an ancestor's own text vs. a descendant; a documented, lower threshold for same-line runs.
4. Interaction recipes per scenario: `states: [{ path: '/docs', viewport: 375, do: (page) => page.click('#burger') }]` so hover/menu/open states are checked deterministically, with axe and contrast evaluated in the hovered/focused state (M2).
5. Locale awareness: `locales: ['en','de','ar']` with a `localeParam` that multiplies routes, merges findings across locales, and flags raw message keys (`/^[a-z]+(\.[a-z]+)+$/` text) and untranslated strings identical to the source locale (M3); RTL checks (icons mirrored, logical vs physical padding).
6. Merge across scenarios/viewports with lists of where each finding appeared; full-page shots for the sheets.
7. Chroma-based grey detection.
