# checkout-wizard: friction log

Built by an agent adopting watchingeye for the first time, from `README.md`, `dist/*.d.ts` and `example/` only.
Run: `npx playwright test -c demos/checkout-wizard/playwright.config.ts; node demos/checkout-wizard/expect.mjs`
(2 workers, shared machine).

Sweep wall-clock times:

| Run | What | Time |
|---|---|---|
| 1 | first sweep, minimal config (no evidence, default avoid), 6 scenarios, 1 seed | 41 s |
| 2 | + evidence, `ready`, `expected`, `avoid` | 42 s |
| 3 | monkey only, `full`, 8 seeds × 80 steps | 1 min 54 s (≈14 s per seed, run one after another despite 2 workers) |
| 4 | monkey only, `full` starting on /review, 10 seeds | 2 min 21 s, 0 orders placed |
| 5 | + `aria-modal` scenario, `flows/checkout.spec.ts`, extra monkey words | 44 s |
| 6 | final (after `WATCHINGEYE_UPDATE=1` once): 15 tests, 43 states, 24 problems; expect.mjs PASS | 44 s |

Config size (non-blank, non-comment lines): first working sweep 34 lines in `eye.config.ts` + 3 (sweep) + 5
(playwright config). Final: 40 + 3 + 5, plus a 3-line fixture and a 30-line flow. Of the 40, 6 are the
spawn-and-wait-for-"listening" boilerplate that every demo copies from `example/`, and 4 are scenario seeding.

## The example imports `../src`, not the package
- kind: docs
- when: learning how a consumer imports the library
- what happened: `example/eye.config.ts` and `example/sweeps/eye.sweep.ts` import from `'../src/index.js'`, so the only working consumer in the repo does not show the import a real consumer uses. `import { ... } from 'watchingeye'` did resolve (package self-reference) under Playwright's TS loader, so no fallback was needed.
- workaround: none needed
- cost: 2 min
- suggestion: make `example/` import `'watchingeye'` like a consumer would.

## The default monkey `avoid` blocks a checkout at step 2
- kind: api
- when: first monkey run with no `monkey` options
- what happened: `DEFAULT_AVOID` is `/delete|remove|export|order|upload|purchase|buy|pay|sign out|log out/i`. "pay" matches **"Continue to payment"**, so with defaults the monkey can never leave the address step (seed 1 log: "Continue to address" pressed 4×, "Continue to payment" never). "remove" matches the cart's Remove button, so the confirm-remove dialog (a planted bug) is never opened by the monkey either. The words are substrings, not words: "pay" would also block "Display", "Repayment", "Paypal".
- workaround: `monkey: { avoid: /place order/i }`. This *replaces* the default, so delete/sign-out protection is gone too; the README does not say whether `avoid` replaces or extends the default. To extend, a user has to write `new RegExp(DEFAULT_AVOID.source + '|…', 'i')`.
- cost: 10 min, 1 config line
- suggestion: match whole words (`\bpay\b`), document replace-vs-extend, and offer `allow` (a regex that wins over `avoid`) so "Continue to payment" can be allowed without dropping the rest of the defaults.

## The monkey log does not name the field it typed into
- kind: api
- when: finding which field threw the page error
- what happened: monkey log lines read `type "   " into INPUT` and `miss Quantity`. The address inputs all have proper `<label for>`, but the log says `INPUT`, so I could not tell from the log which field caused `TypeError: Cannot read properties of null (reading '0')`. `miss` is never explained (control not clickable? covered? detached?).
- workaround: guessed from the error (the postal-code formatter).
- cost: 5 min
- suggestion: name a field by its label / `aria-label` / `name` / `id` (the same accessible name `click` lines use), log the URL on every navigation, and say why a step was a `miss`.

## One planted bug (the cookie banner) became 13 medium findings
- kind: api
- when: reading the first report
- what happened: the cookie banner covers the fixed action bar on every page. The report lists it once per (scenario × covered button): `button#next is under button#cookie-reject`, `main > div.actions > button is under button#cookie-accept`, `button#place is under …`, repeated for each of 6 scenarios. 13 of 18 problems were the same cause. The covering element is named as one of the banner's buttons, not the banner.
- workaround: expect.mjs groups by kind + selector fragment.
- cost: 5 min
- suggestion: group `covered` findings by the covering element's container (the fixed/sticky ancestor), and across scenarios ("in 6 scenarios"). Name the overlay (`div.cookie[aria-label=Cookies]`), not whichever child is on top.

## An `aria-modal` dialog hides every control under it, even when nothing is inert
- kind: false-negative
- when: the planted "modal leaves controls under it covered and reachable" bug
- what happened: my first version of the confirm-remove dialog was a `div role="dialog" aria-modal="true"` with no backdrop and no `inert` on the page: quantity inputs sit visibly under it and stay in the Tab order. watchingeye reported nothing. Removing `role`/`aria-modal` (same pixels) made it report `input#q0 is under h2#dlg-title` and `input#q1 is under button#dlg-cancel`. So the `covered` rule trusts the aria-modal claim without checking that the page behind is really blocked.
- workaround: planted the hand-rolled (no-role) variant, which is caught; the aria-modal variant is recorded here and in PLANTED.md as a known miss.
- cost: 10 min
- suggestion: when an `aria-modal` dialog (or `<dialog open>` without `showModal`) is open, report `modal-leak` if controls outside it are still focusable (not `inert`, no `showModal`) or visible through no backdrop. The keyboard walk could do this cheaply: Tab from the dialog and flag a stop outside it.

## Placeholder-only field is not an axe finding
- kind: false-negative
- when: the planted unlabeled field
- what happened: `<input id="card-name" placeholder="Name on card">` with no label produced no finding: axe accepts a placeholder as an accessible name. `docs/EXPERIMENTS.md` says qa-agent catches this, but qa-agent needs a setup step.
- workaround: replaced the placeholder with an unassociated `<p>Name on card</p>`; then `axe:label` fires on `#card-name`.
- cost: 5 min
- suggestion: an own rule for "the only name is the placeholder" (it vanishes as soon as you type), so this does not depend on an optional crawler.

## A real bug I did not plant: stacked toasts
- kind: (positive) true finding
- when: first monkey run
- what happened: `text-overlap ... "Saved" / "Saved" — div#toasts > div.toast ⨯ div#toasts > div.toast`. Two quick quantity changes drew two absolutely-positioned toasts on top of each other. Real bug in my app.
- workaround: fixed in the app (toasts now stack in a flex column).
- cost: 2 min
- suggestion: none, this is the library working.

## How evidence marks are matched to truth is not documented
- kind: docs
- when: wiring `evidence` for the "Saved shown when the save failed" bug
- what happened: README and `Truth` say `scope → check id → { verdict, stale, title }` and `scopeAttr` names the scope, but nothing says how a green mark is matched to a check id inside the scope (by text? by `title`? by a `data-check` attribute?). I guessed: mark text "✓ Address saved", truth `{ address: { save: { title: 'Address saved' } } }`, and it worked: `Pass colour for Address saved on address, but the app says fail`.
- workaround: guessed
- cost: 5 min
- suggestion: one sentence in the README on matching, plus what happens to a mark whose scope has several checks.

## The monkey reaches step 4 but the observer never checks it
- kind: false-negative
- when: checking whether the monkey can reach "Review"
- what happened: with `avoid: /place order/i`, 4 of 8 seeds pressed "Continue to review" (seed 5 at step 16, seed 1 at 26, seed 4 at 36, seed 3 at 38) and the page did navigate (the next steps are "Back", "Back", which only exist there). But `states.jsonl` has no `/review` state from any monkey run: across 8 seeds × 80 steps the monkey recorded only 21 states, and none at /review or /payment except one. The monkey moves on before the page goes quiet, so a page it passes through quickly is never screenshotted or checked.
- workaround: rely on routes/flows for the review page.
- cost: 10 min
- suggestion: force a capture (`snap`) after every navigation the monkey causes, before its next action, and report per seed which URLs it reached vs which it checked.

## The monkey gets stuck in dead ends
- kind: missing-feature
- when: reading monkey logs
- what happened: seed 1 removed every item (empty cart: "Continue" disabled), then spent its last ~30 of 80 steps on `click Help` / `Escape`, the only things left. No restart, no back-navigation.
- workaround: none (more seeds)
- cost: n/a
- suggestion: when the last N steps found no new state, go back or restart from the scenario's first path. Optionally weight unexplored controls over ones already pressed.

## The monkey starts on the scenario's LAST path, not the first
- kind: bug
- when: working out why every monkey seed began with the confirm-remove dialog open
- what happened: `Scenario.setup` is documented as "returns the paths worth visiting, first one first". With `['/cart', '/address', '/payment', '/review', '/cart?confirm=1']` every seed's first state was `/cart?confirm=1`; after reordering to put `/review` last, every seed started on `/review` (the page with "Place order"). Repro: any scenario with `monkey: true` and two paths; the first monkey state in `states.jsonl` is the last path.
- workaround: put the page I want the monkey to start on (`/cart`) last in the list.
- cost: 10 min
- suggestion: start on the first path (as documented), or add `monkeyStart` to Scenario; log the start URL at the top of `monkey/<scenario>-<seed>.txt`.

## The observer skips any screen that does not stay quiet ~0.5 s, and a flow cannot ask for a check
- kind: false-negative
- when: adding a hand-written happy-path flow through `watchFixture`
- what happened: the flow (cookie choice → open/close dialog → address → payment → review → double-click "Place order" → done) recorded **one** state, `/done`. Cart without the banner, the open dialog, address, payment and review were never checked. Adding `page.waitForTimeout(ms)` after each step: 300 ms → still only `/done`; 700 ms → all 6 states. The fixture's extra fixture is `eye: void`, so there is no `snap()` to call. Same root cause as the monkey missing `/review`.
- workaround: `settle()` (a 1200 ms wait) after every step in the flow; +7 lines and +4 s per flow run.
- cost: 15 min
- suggestion: expose the observer from the fixture (`async ({ page, eye }) => eye.snap()`), snap automatically after every Playwright action that navigates or changes the DOM, and document the quiet window.

## A page error from the monkey has no step, no screenshot and no replay line
- kind: api
- when: reproducing P4
- what happened: the finding is `page-error [full / monkey#1] TypeError: Cannot read properties of null (reading '0')` with `extra.stack` `app.js:64:101`, but no `state`, no screenshot, no box, and no step number in the monkey log. The README says "Replay a run from its seed" but not how (which env var / test title / step).
- workaround: read the stack, open app.js, guess.
- cost: 5 min
- suggestion: attach the monkey step index, the action line (`type "   " into Postal code`), the URL and a screenshot to page errors raised during a monkey step; print a one-line replay command in the report.

## Default monkey words have no emoji or very large numbers; replace vs extend undocumented
- kind: docs
- when: making the monkey type "odd input" as a real form fuzzer would
- what happened: `DEFAULT_WORDS` is `'', 'R1', 'Zürich ', 120×a, '<b>x</b>', '-1', '1e9', '   ', 'display'`: no emoji, no astral-plane characters, no 20-digit number, no zero-width space. The README does not say whether `monkey.words` replaces or extends the defaults (same as `avoid`).
- workaround: `words: [...DEFAULT_WORDS, '🛒🔥', '99999999999999999999', '\u200b']` (assumed replace).
- cost: 3 min, 1 line
- suggestion: add emoji / RTL / huge-number / zero-width entries to the defaults; document replace vs extend; consider picking words by input type (`number`, `email`, `tel`).

## Monkey seeds for one scenario run serially
- kind: slow
- when: running 8 and 10 seeds with `workers: 2`
- what happened: `states.jsonl` timestamps show seed N+1 starting only after seed N ends (≈14 s each), so 8 seeds took 1 min 54 s while the second worker sat idle. Default seeds also appear to be just `[1]`; the README lists `WATCHINGEYE_SEEDS` but not the default.
- workaround: none
- cost: ~1 min per sweep with several seeds
- suggestion: make each seed its own parallelisable test; document the default seeds and steps.

## Skipped crawlers say nothing in the report
- kind: docs
- when: trying `crawl: true` without installing qa-agent/Explorbot
- what happened: the crawl project lists `- [crawl] › qa-agent full` and `- … explorbot full` as skipped. The README says each is "skipped with a reason", but the reason is printed nowhere I looked (line output, `report.md`, `findings.json`).
- workaround: removed `crawl: true` (it did nothing without setup).
- cost: 3 min
- suggestion: put a "Not run" section in `report.md` with each skipped tool and its reason.

## Baselines are accepted silently on the first run
- kind: api
- when: after fixing my own app (a payment-field bug) between runs
- what happened: the first sweep wrote baselines without being asked, including screens with planted bugs. After my fix, each later run reported `visual-change` (info) "1.1% of the screen changed since the baseline" on `/payment` until I ran once with `WATCHINGEYE_UPDATE=1`. Harmless at info, but a first run with a real bug becomes the "accepted" look without anyone accepting it.
- workaround: `WATCHINGEYE_UPDATE=1` once.
- cost: 2 min
- suggestion: say in the report when baselines were created rather than compared ("12 new baselines, not compared").

## `avoid` held: no orders placed by the monkey
- kind: (positive) observation
- when: checking whether `avoid: /place order/i` keeps the monkey from ordering
- what happened: the server logs every order to `.watchingeye/run/orders.log`. 10 seeds × 80 steps starting on `/review` (where "Place order" is), including `Tab Enter` steps, placed 0 orders. I can't tell from the docs whether `Tab Enter` checks `avoid` for the control it lands on, or whether it was luck; the docs only promise "never presses a control whose words match avoid".
- workaround: expect.mjs fails if orders.log has more than the flow's 2 orders.
- cost: 10 min (to add the server-side order log)
- suggestion: state that keyboard activation honours `avoid` too, and let the app declare forbidden requests (`monkey.forbid: [/POST \/api\/order/]`) that the monkey's page aborts and reports, a stronger guarantee than matching button words.

## Double submit and lost focus are invisible (expected)
- kind: missing-feature
- when: the expected misses M1 and M2
- what happened: the flow double-clicks "Place order" and the server records 2 orders (`orders.log`); no finding. Closing the dialog drops focus to `<body>`; no finding (the keyboard walk only runs on routes and only checks each stop's visibility and focus mark).
- workaround: none (recorded as expected misses)
- cost: n/a
- suggestion: (a) a `double-submit` check: the monkey sometimes double-clicks a control and compares the app's requests (two identical non-GET requests within ~300 ms → finding); (b) a `focus-lost` check: after Escape or a click that removes the focused element, `document.activeElement === body` → finding.

## Proposed extensions, ranked by value for form-heavy apps
1. **Snap on every driven change.** Capture after each monkey step and each Playwright action that changes the URL or DOM, and expose `eye.snap()` in the fixture. Today fast drivers skip most screens (flow: 1 of 6; monkey: `/review` never checked).
2. **Monkey that finishes flows.** Start on the first path; `allow` beside `avoid`, whole-word matching; restart or go back after N steps with no new state; weight controls not yet pressed; type by input type. With defaults it cannot pass "Continue to payment".
3. **`forbid` requests.** Let the eye list API calls the monkey must never make (`POST /api/order`); abort and report them. Stronger than matching button text.
4. **Interaction checks no screenshot rule sees:** `double-submit` (duplicate non-GET within a few hundred ms after a double click), `focus-lost` (focus on `<body>` after a dialog closes), `modal-leak` (focusable controls outside an open `aria-modal` dialog).
5. **Replayable findings.** Every monkey finding carries seed, step, action line, URL and a screenshot, plus a printed replay command.
6. **Group findings by cause.** One `covered` entry per overlay (cookie banner) across pages and scenarios, instead of 14.
7. **`startNode(script, args)` helper** for the spawn-and-wait-for-"listening" boilerplate every demo copies.
8. **Report what did not run** (skipped crawlers and why; baselines created rather than compared).
