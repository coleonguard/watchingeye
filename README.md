# watchingeye

[![ci](https://github.com/Slightly-Autonomous/watchingeye/actions/workflows/ci.yml/badge.svg)](https://github.com/Slightly-Autonomous/watchingeye/actions/workflows/ci.yml)

**watchingeye tells you when your UI lies, and hands you a test that proves it.**

![A green "Saved" tick, boxed, on a board whose every save fails](docs/images/finding-saved-lie.png)

The kanban demo above shows a green **Saved** while every save to its API fails. Nobody wrote a test for that tick. watchingeye read the app's own API, saw the save fail, and boxed the claim.

It is agentic UI testing for web apps, built so that an AI agent can change a UI and check its own work without a person catching what broke. No model runs inside it: the rules are code, the driving is seeded, and the same run gives the same findings.

## How it works

**1. It puts your app in states and checks every screen it reaches.** You describe a few seeded scenarios (empty, busy, server down). watchingeye visits their pages at each window width, walks them with the keyboard, drives them with a seeded monkey, and observes your own Playwright specs. Every new screen gets the same checks: overlap, clipping, contrast and WCAG 2.2, colours outside your style, and claims ("Saved", "All systems operational", "7 of 8 healthy", "updated just now") that the app's API contradicts.

![Text drawn over a card's badges, found on the long-titles scenario](docs/images/finding-text-overlap.png)

**2. It acts twice to catch what one look can't.** Reload after a save, drag and count, close a dialog and check where focus went, press Undo, double-click Submit. A change that reverts on reload, a card a drop loses, or focus that falls to the page are found while the monkey drives.

**3. It shrinks each problem to a test.** A bug the monkey found in 45 steps becomes a 2-step Playwright spec that fails while the bug is there. Copy it into your tests as the regression test.

![The replay spec for a card lost by a drop: 45 steps shrunk to 2](docs/images/replay-spec.png)

**4. An agent reads the results and checks its fix.** `sweep`, `findings --new`, `show`, `replay` and `verify` work as a CLI and as MCP tools. Exit codes say gone, still there, or not checked.

![watchingeye findings, as an agent sees them](docs/images/cli-findings.png)

**5. Your app needs nothing, and can help with a tag.** Out of the box it reads your app's API and records what the page was told, so replays repeat. Add an attribute, a config line or one import where it helps: mark a clock as `data-eye-volatile`, a drawing as `data-eye-drawing`, which check a badge shows with `data-eye-check`, every verdict colour in `evidence.verdicts`, a reset endpoint for fast replays, or the in-app hook. See [The project side](#the-project-side).

## Quick start

```bash
pnpm add -D github:Slightly-Autonomous/watchingeye @playwright/test
```

Describe your app in one `eye.config.ts` (how to start it, its scenarios, its style), add the two-line sweep file and config from [Use it](#use-it), then:

```bash
npx watchingeye sweep            # 0: nothing new above low · 1: new problems · 2: the run broke
npx watchingeye findings --new
npx watchingeye verify <id>      # after a fix
```

The output is one merged report (`run/report.md`), a screenshot per problem, replay specs in `run/repro/`, and contact sheets a reviewer agent reads.

## Does it work?

The [demo apps](demos/README.md) carry planted bugs: a kanban board, a checkout wizard, an ops dashboard and a docs site. CI sweeps each one in its own job on every push, judges it against its list of planted bugs, and fails if recall per rule drops below [the baseline](docs/BENCHMARK.md).

![Recall and precision per rule over the planted bugs](docs/images/benchmark.png)

The one miss, `reload-differs`, is kanban's renamed column: the monkey only reaches it when it commits a rename through a menu, which it does on some seeds.

It has also been run on a real app, the circuit studio [Copperline](https://github.com/Slightly-Autonomous/copperline). It found two real keyboard-focus bugs there (both fixed with tests), and every false alarm became a fix and a self-test here. See [what that found](demos/README.md#then-on-a-real-app-copperline).

### Each demo shows one integration

| Demo | What the project adds | What it shows |
|---|---|---|
| ops-dashboard | nothing (tapes are the default) plus `evidence.verdicts` and `ready` | Replays play back what the API said. An amber badge where the API says fail is a `verdict-mismatch`. A 401 before the page is ready is info, not a finding |
| kanban-board | `eye({ reset, state })` from `watchingeye/app` | The board clears its own storage before replays, and every screen is saved with what the board held. A label owner shown only under the mouse is `hover-only` |
| checkout-wizard | `reset: '/__eye/reset'`, `reuse: true` | Replays share one server, reset between runs. A toast that scrolls the page sideways is named as the culprit |
| docs-site | `data-eye-drawing` on a diagram | Spacing inside the drawing is its own, its boxes draw their own focus mark, and a 5 px caption is `tiny-text` |

![Ops dashboard: the queue badge drawn amber while the API says it failed](docs/images/demo-ops-verdict.png)

![Checkout: the toast that runs past the right edge, named as what scrolls the page sideways](docs/images/demo-checkout-toast.png)

![Docs site: the diagram's caption drawn at 5 px](docs/images/demo-docs-tiny.png)

### On real apps

[Talos](https://github.com/Slightly-Autonomous/talos), a home security system's web UI, uses every integration at once. Its eye restarts a real hub on a fresh journal and reboots its virtual devices between replays, and checks every colour on the floor plan against the hub's own health and command outcomes (only a VERIFIED command may be green). Its first sweeps found four real bugs, each now fixed with a test:

- zones and doors showed their state only on hover;
- a camera's view wedge caught the pointer over two rooms;
- plan labels were drawn under 9 px;
- closing a device's details lost keyboard focus.

Every false alarm on the way (a style file Prettier had reflowed, a live page that redraws, a focusable SVG line, an Undo button that undoes something else) became a fix and a self-test here.

## What it combines

- its own screen rules and probes;
- [axe-core](https://github.com/dequelabs/axe-core);
- your app's own API, as the ground truth for every "pass" on screen;
- seeded random driving and a keyboard walk;
- your existing Playwright specs;
- [Playwright's test agents](https://playwright.dev/docs/test-agents);
- the outside crawlers [qa-agent](https://github.com/billrichards/qa-agent) and [Explorbot](https://github.com/testomatio/explorbot), when installed.

# Reference

## What every screen is checked for

The observer checks each screen it hasn't seen before. It doesn't matter who is driving. A screen is checked when the page goes quiet (no DOM change for 350 ms), and also the moment someone acts on it (a press, a key, a navigation), so a screen that lasts less than that is still checked, as it was when they acted.

A screen is its path, its query string (secrets left out) and a `#/` route, plus the controls, open layers and headings showing and their words (digits ignored), and the pass marks showing. So `/docs?menu=open` is its own screen, step "Cart" and step "Address" are two screens, and "Saving…" turning into a green "Saved" is checked again.

| Rule | Finding |
|---|---|
| A control with something else on top of it; a tip over an open menu; an open menu under the page's own header. A control is reported only if it is still covered 300 ms later | `covered` |
| A dialog with `aria-modal` while the page around it still takes clicks | `modal-leak` |
| Text cut off with no ellipsis; cut with an ellipsis and no hover tip | `clipped`, `truncated` |
| Words drawn over other words | `text-overlap` |
| Controls outside the window; the page scrolling sideways (naming the element that sticks out, and what was hovered or focused when it did) | `offscreen`, `sideways-scroll` |
| A colour outside the theme, in the DOM and in screenshot pixels (canvases included, `ignore` regions left out). Greys are free: low saturation or low chroma, so tinted near-blacks and near-whites count as grey | `off-palette`, `forbidden-colour` |
| A pass mark the app's API contradicts (read just before and just after the screenshot), or shown while the app can't be reached | `pass-not-backed` |
| A pass mark in a scenario marked `noPass` (nothing has evidence yet) | `pass-without-evidence` |
| A pass mark no check backs: its scope is unknown to the API, or none of the scope's checks is named near it | `pass-unmatched` |
| Your `truth` function threw (a bug in the eye, not the app being down) | `truth-error` |
| Words that claim success in any colour ("All systems operational", "Saved") while the facts they speak for are not all passing and fresh | `pass-not-backed` |
| A count on screen ("7 of 8 healthy", "2 failing") that the facts behind it disagree with | `count-mismatch` |
| "Updated just now" / "3 min ago" while the page's last data request failed, or its newest data is older than that | `stale-claim` |
| What the eye learned from the page's own API responses, so a wrong guess is visible | `facts-read` (info) |
| Broken images, console errors, page errors, failed requests, HTTP errors | `broken-image`, `console-error`, … |
| WCAG A/AA through 2.2, plus one top-level heading per page | `axe:*` |
| Tab stops off screen, or with no visible focus mark | `focus-hidden`, `focus-unmarked` |
| Words that appear only under the mouse (a tip, a card) and that the keyboard cannot reach: the element cannot take focus, and neither its name nor what focus shows says them. Large drawings are sampled point by point, for tips a single listener draws | `hover-only` |
| A mark in any verdict colour (`evidence.verdicts`) that the truth contradicts: amber where the API says fail, red where it says pass, any known colour on stale data | `verdict-mismatch` |
| Text drawn smaller than 9 px on screen (SVG text measured as drawn) | `tiny-text` |
| A page that stops answering while being checked | `page-unresponsive` |
| A screen that changed since its accepted baseline | `visual-change` |

### How a pass mark is matched to the app's truth

`evidence.truth(app)` returns `{ [scope]: { [checkId]: { verdict: 'pass' | 'fail' | 'unknown', stale: boolean, title: string } } }`. A mark is anything drawn in `evidence.pass` (text, background or a thick left border). Its scope is the nearest `scopeAttr` around it, else `evidence.scopeOf(url)`. Its context is the nearest tip (`tipAttrs[0]`), else the text of the control or row around it. The mark speaks for the checks whose id or `title` appears in that context as a whole word; if the scope has exactly one check, for that one. It is a lie if a check it speaks for is not `pass`, or is `stale`, in both readings. So in a table of services, put the service's check title in the row (or a tip) and its id in `scopeAttr`.

### Claims and facts

A screen makes claims: pass marks, success words, counts and "updated" times. They are checked against facts, from two places:

- **The page's own API responses**, read without any code from you. The eye reads JSON the page fetches and keeps objects with an identity (`id`, `name`, `key`, `slug`, `title`, or the key they sit under) and a verdict (`status`, `state`, `health`, `result`, `ok`, …, mapped to pass, fail or unknown). Each response it learns from is listed in the report as `facts-read`. When a later request to the same path fails, what it had said becomes unknown: that is how "the API stopped and the screen still says healthy" is caught. Guessed facts make a finding **medium**. Give `evidence.facts: (path, json) => facts` to read them exactly (or set `trustNetwork`), and they make it **high**. `facts: false` turns this off.
- **`evidence.truth(app)`**, as below. Where it has the claim's scope, it wins.

A claim speaks for the facts named near it (as for pass marks, below). With none named, words about the whole page ("all", "operational", "healthy") speak for every fact, and words about one action ("Saved") for none. A count is compared only with a set of facts of the same size, from one response or one scope. Set `evidence.passWords` to replace the success words, and `evidence.maxAge_ms` to make old facts stale.

The self-test plants one bug per rule on a page drawn in your theme. Every rule must catch its bug, or a quiet sweep means nothing. It runs first, in every sweep.

## Checks across actions (probes)

Some lies only show across two actions. While the monkey drives, it also runs these probes:

| Probe | What it does | Finding |
|---|---|---|
| Reload | After an action that saved something (a write request, or `localStorage`/`sessionStorage`), reload. Position by position, compare with how the page looked when it loaded: an edit that reverts, an addition that vanishes, or a removal that comes back means the screen showed a change that was never saved. Drawers and panels that a reload closes don't count. | `reload-differs` (high) |
| Kept count | Drag an item onto a list, including empty ones (found as lists like the one the item is in), and count the items (`[draggable]`, `[role=listitem]`, `[data-eye-item]`) before and after. | `item-lost`, `item-duplicated` (high) |
| Focus return | When a click opens a dialog, close it with Escape. Focus must go back to the control that opened it, not to the page. A dialog is anything with a dialog role, or new content the click moved focus into. | `focus-lost` (medium) |
| Undo | When an Undo control appears, press it and compare with the screen before the last action. | `undo-differs` (medium) |
| Double submit | Off by default. Controls matching `probes.submit` (a regex over their words) are only ever double-clicked. Two identical writes that both succeed are a double submit. These controls are pressed even if `monkey.avoid` matches them, so opt in only where that is safe (a test server). | `double-submit` (high) |

Set them per eye or per scenario with `probes: { reload, focus, count, undo, submit }`. Probe findings shrink into replay specs like any other. In the spec, each step runs the same probe (`eye_.probe.reload()`), so the spec fails while the problem is there.

## Coverage

The monkey keeps a graph:
- screens (by signature) are the nodes;
- a control pressed on a screen is an edge to the screen it led to.

It mostly presses controls it has not pressed yet. When a screen has none left, it takes the shortest known way to a screen that does. The report's **Coverage** section gives:
- per scenario, the screens reached and controls pressed out of controls seen;
- the controls never pressed, by screen;
- what `avoid` kept it from.

The graphs are in `run/coverage/`, and the summary is in `run/coverage.json`. A problem that was **not checked** this run says which scenario and test reached it last time, so you know what to run (or seed) to reach it again.

## Style specs

Declare a design system in a `style.yaml` and give it to `defineEye({ style: 'style.yaml' })` (the path is relative to the eye's file). It replaces `theme`:

```yaml
name: copperline
colors:
  ground: "#0E0F11"
  surfaces: ["#16181B", "#1D2024"]
  text: ["#ECECEC", "#9A9EA5"]
  accents: { white: "#FFFFFF" }
  forbidden: [purple, orange]
type: { families: [Inter], sizes: [12, 13, 14, 16, 20, 24], weights: [400, 500, 600] }
space: [4, 8, 12, 16, 24, 32]   # padding, margin, gap (0 is always allowed)
radii: [0, 4, 6, 8]
tips: { attr: data-tip }
principles:                     # for the reviewer: not machine-checked
  - "Minimal: one accent, no decoration that carries no meaning."
```

Every screen is checked against it:
- colours, as with `theme`;
- `off-family` (medium);
- `off-scale-type`, `off-scale-weight`, `off-scale-space` and `off-scale-radius` (low), one finding per value, with where it is first used.

Agents can build from the same file, and the reviewer gets its principles.

`watchingeye style --infer` makes a draft from an app you already have. It runs a route sweep that measures every screen and writes `style.draft.yaml`:
- values used often enough become the scales;
- the rare ones are listed at the top as outliers.

Edit the draft and name it `style.yaml`, and from then on the eye enforces it.

## The project side

Every integration is optional, and each is a tag, an attribute or one import:

| On the page or in the eye config | What it does |
|---|---|
| `data-eye-volatile` on an element | Its text changes on its own (a clock, a live feed): not compared across actions, never an undo that failed. `time`, `[role=timer]`, `[role=marquee]` and `[role=log]` count already, as does anything seen to change between two looks 600 ms apart |
| `data-eye-drawing` on an SVG or canvas wrapper | A drawing: spacing and corners inside are its own, not held to the style's scales. Text in it is still checked for size, and focus marks drawn inside count |
| `data-eye-check="<check id>"` on a mark | Which of the scope's checks this mark speaks for, instead of matching by words |
| `evidence.verdicts: { pass, warn, fail }` | Every verdict colour is checked against the truth, not only the pass colour |
| `ready: async (page) => …` | Errors before the page is ready are info ("before the page was ready"), not findings |
| `hover: false` or `{ max }` | Turn off or bound the hover walk |

Replays of a monkey's find are repeatable three ways:

- **A. Tapes (default, nothing to add).** The monkey records what the page was told (fetch, XHR and EventSource) and the clock. The replay serves the same answers at the same times, whatever the server says now. Shrinking tries live first, then the tape; the spec says which (`tape: '<id>.tape.json'`).
- **B. The in-app hook (optional).** `import { eye } from 'watchingeye/app'; eye({ reset: () => localStorage.clear(), state: () => store.getState() })`. It does nothing unless watchingeye opened the page. `reset` runs before each replay; `state` is saved beside every screen as `run/dom/<state>.state.json`.
- **C. A reset endpoint (optional).** `reset: '/__eye/reset'` (POSTed) or `reset: async (app) => …` in the eye, with `reuse: true` to replay against one running app instead of starting one per replay.

Every written replay spec is type-checked; one that would not compile is kept as `<id>.broken.ts` and marked broken.

For apps with several processes, `startProcess({ command, args, port, udp: [5683], retries: 2 })` waits for TCP and UDP ports and retries a process that exits at once, and `portsFree(tcp, udp)` checks a set of ports before starting (anything answering on a TCP port holds it).

## CLI and MCP (for agents)

```bash
npx watchingeye sweep [--scenarios a,b] [--kinds routes,monkey]   # exit 0 nothing new above low, 1 new problems, 2 broken run
npx watchingeye findings --new [--severity medium] [--json]
npx watchingeye show <id>                                         # the problem, its screenshot, its replay
npx watchingeye replay <id>                                       # run its minimal spec: gone (0), shows (1), did not run (2)
npx watchingeye verify <id>                                       # exit 0 gone, 1 still there, 2 not checked
npx watchingeye probe <screen|keys|hover|axe|monkey> [--scenario s] [--seed n] [--steps n]   # one check, one viewport, fast
npx watchingeye style --infer
npx watchingeye mcp                                               # the same verbs as MCP tools on stdio
```

`--config` names the sweep's Playwright config (default `playwright.config.ts` here). `--out` names its output directory (default `WATCHINGEYE_OUT`, else `.watchingeye` beside the config).

`verify` uses the problem's replay spec when it has one. Otherwise it re-sweeps the scenarios the problem showed in, and says `gone` only if the pages it was on were reached.

The agent loop is: change the code, `sweep`, `findings --new`, fix, `verify <id>`.

For MCP, add to your agent's `.mcp.json`:

```json
{ "mcpServers": { "watchingeye": { "command": "npx", "args": ["watchingeye", "mcp", "--config", "path/to/playwright.config.ts"] } } }
```

No model runs inside watchingeye: agents drive it from outside.

## Use it

Add it as a dev dependency:

```bash
pnpm add -D github:Slightly-Autonomous/watchingeye @playwright/test
```

Then describe your app in one file. Everything app-specific lives there, and the engine has no knowledge of your app beyond it.

```ts
// eye.config.ts
import { defineEye, startProcess } from 'watchingeye';

export default defineEye({
  name: 'My app',
  // A fresh copy of the app for one scenario: a real server on its own data, never a mock.
  // startProcess waits until the URL answers, fails with the output if it doesn't, and stops it on close.
  start: (port, scenario) => startProcess({ command: process.execPath, args: ['server.mjs', '--port', String(port)], port, env: { SEED: scenario.name } }),
  // Or by hand: return { url, pid?, open?(path), kill?(), close() }.
  // States to look at, set up through the app's own API. Each returns the paths worth visiting.
  scenarios: [
    { name: 'empty', about: 'A new account', noPass: true, setup: async () => ['/'] },
    { name: 'busy', about: 'Lots of data', monkey: true, crawl: true, setup: async (app) => { /* … */ return ['/', '/items']; } },
    { name: 'gone', about: 'The server stops', setup: async () => ['/'], after: (app) => app.kill!(), expected: [/ERR_CONNECTION_REFUSED/] },
  ],
  theme: { ground: '#08090A', accents: { pass: '#7ACB98', fail: '#E5675F' }, forbidden: ['purple', 'orange'] },
  // Optional: what counts as "passing" on screen, and where the truth lives.
  evidence: { pass: '#7ACB98', scopeAttr: 'data-project', truth: async (app) => fetchStatus(app) },
  ready: (page) => page.locator('main[data-ready]').waitFor(),
  // Replaces the default avoid list (whole words: delete, export, place order, pay, …); words replaces DEFAULT_WORDS.
  monkey: { avoid: /\b(delete|export|pay now)\b/i, steps: 80, seeds: [1, 2, 3] },
});
```

```ts
// sweeps/eye.sweep.ts
import { sweep } from 'watchingeye';
import eye from '../eye.config';
sweep(eye);
```

```ts
// playwright.sweep.config.ts
import { defineConfig } from '@playwright/test';
import { sweepConfig } from 'watchingeye';
export default defineConfig(sweepConfig({ out: '/abs/path/.watchingeye', sweeps: 'sweeps', flows: { testDir: 'e2e' }, title: 'My app' }));
```

`flows` runs your own e2e specs under the eye, file by file as they were written. Give it the same `timeout` and `expect` your e2e config uses (`flows: { testDir: 'e2e', timeout: 120_000, expect: { timeout: 30_000 } }`): the specs were written for those waits.

Then run it:

```bash
npx playwright test -c playwright.sweep.config.ts                                    # everything
npx playwright test -c playwright.sweep.config.ts --project selftest --project routes # quick
```

### Projects

| Project | What it does |
|---|---|
| `selftest` | Planted bugs in your theme. Every rule must fire. |
| `routes` | Every scenario × every page it names × each window width, with a keyboard walk and a baseline comparison. |
| `monkey` | Seeded random clicks, typing and keys on scenarios marked `monkey`. Replay a run from its seed. |
| `crawl` | qa-agent and Explorbot on scenarios marked `crawl`, when installed. Each is skipped with a reason when it can't run. |
| `flows` | Your own end-to-end specs, observed: import `test` from `watchFixture(eye)` instead of `@playwright/test`. |

To have your specs observed, make a fixture once:

```ts
// fixture.ts
import { watchFixture } from 'watchingeye';
import eye from './eye.config';
export const { test, expect } = watchFixture(eye);
```

A spec can run in one of the eye's scenarios. It then gets the app started for it, the scenario's truth checks and expected errors, and the page closes before the app stops:

```ts
import { test, expect } from './fixture';
test.use({ scenario: 'save-fails' });
test('a failed save never shows Saved', async ({ page, open, snap }) => {
  await page.goto(open('/b/1'));          // open(path) is the scenario's first path by default, logged in
  await page.getByRole('button', { name: 'Save' }).click();
  await snap();                            // check the screen now, without waiting for it to go quiet
});
```

Outside a sweep it is plain Playwright (a named scenario still starts the app). Flows time out after 60 s (`flows.timeout`).

### Output

The output goes to `out`. Each run starts from an empty `run/` (emptied in the global setup, whatever reporters you use), and `run/run.json` holds its id.

- `run/report.md`: every problem, worst first, with the scenarios and widths it showed in, the tools that saw it, how many elements like it, its screenshot, and a **Not run** list of skipped tests with their reasons. One problem is one kind on one kind of element (selectors compared without attribute values), however many screens, scenarios or widths showed it;
- `run/findings.json`: the same as data. Each problem has an `id` that stays the same across runs: its kind and the shape of its element (or its message without ids and numbers), whatever scenario, width or page showed it;
- `run/diff.json`, and a **Since the last run** section: what is new, fixed, back again, still there, flaky (came and went three times in five runs), and not checked. A problem counts as fixed only if this run reached a page it was on. The last 20 runs are kept in `history/`;
- `run/repro/`: for problems the monkey found, the fewest steps that still show them (found by replaying subsets in a fresh app) as a Playwright spec, `<id>.spec.ts`, that fails while the problem is there. Run them with `npx playwright test -c <out>/run/repro`, and copy the ones you want into your tests. The spec imports your eye from the file that called `defineEye` (set `WATCHINGEYE_EYE` if that is wrong). Shrinking first replays the whole sequence. If the problem does not show, it replays it once more at a slow pace before calling it flaky, and a spec that needed the slow pace keeps its waits. It then tries the last 1, 2, 4… steps, since the cause is usually just before the finding, and then delta debugging on what is left. Replays run `parallel` at a time, each in a fresh app. `monkey.shrink` sets the budget (default 3 problems, 40 replays, 120 s, 3 in parallel), and `WATCHINGEYE_NO_SHRINK=1` skips it;
- `run/shots/`: one screenshot per state;
- `run/monkey/`: each monkey run's steps, written as it goes;
- `sheets/sheet-N.png`: contact sheets, screens with problems first, with boxes drawn on them;
- `baselines/`: the last accepted look of each state. Set `WATCHINGEYE_UPDATE=1` to accept the current one.

### Environment

| Variable | Effect |
|---|---|
| `WATCHINGEYE_SCENARIOS=a,b` | Only these scenarios |
| `WATCHINGEYE_SEEDS=1,2,3` | Monkey seeds |
| `WATCHINGEYE_MONKEY_STEPS=80` | Actions per monkey run |
| `WATCHINGEYE_WORKERS=3` | Parallel workers |
| `WATCHINGEYE_KEEP=1` | Add to the last run instead of replacing it |
| `WATCHINGEYE_UPDATE=1` | Accept the current screens as baselines |
| `WATCHINGEYE_NO_SHRINK=1` | Don't shrink and replay what the monkey finds |
| `WATCHINGEYE_EYE=path` | The eye's file, for replay specs |

## Review

![A contact sheet: each screen with its findings under it](docs/images/contact-sheet.png)

After a sweep, give a fresh agent the contact sheets and [`review.md`](review.md), filled in with your app's goals and rules. Don't give it the code. It reports what no rule can see: two parts of a screen that contradict each other, emphasis in the wrong place, things that look broken.

Check each of its claims against the screenshots before changing anything. Then turn every finding into code:
- a real bug gets a test in your app;
- a false alarm gets a fix in the checker, plus a self-test case.

The next run is then quieter and still trustworthy.

## Agents

To let Playwright's planner, generator and healer agents write specs that the eye observes:
1. Run `npx playwright init-agents --loop=claude` in your app.
2. Point their seed spec at a scenario: start the app with `launch(eye, scenario)`, then call `scenario.setup(app)`.
3. Have the specs they write import the `test` from your `watchFixture`.

## Outside crawlers

Both crawlers are optional and install beside the output folder:

```bash
WATCHINGEYE_OUT=/abs/path/.watchingeye node_modules/watchingeye/bin/setup-tools.sh qa-agent
WATCHINGEYE_OUT=/abs/path/.watchingeye node_modules/watchingeye/bin/setup-tools.sh explorbot
```

- **qa-agent** (MIT) runs keyboard, mouse, form, accessibility and runtime-error suites. Some of its findings are wrong, and those are dropped. Its 44 px target rule (WCAG AAA) is reported as low, because axe already holds the 24 px AA minimum.
- **Explorbot** (Elastic License 2.0: use it as a dev tool, never ship it) plans and runs its own exploratory tests. It needs `EXPLORBOT_AI_PROVIDER` and that provider's key, plus `crawl.explorbot.knowledge` in the eye config.

## Develop

```bash
pnpm install
pnpm test        # unit tests
pnpm typecheck
pnpm example     # build, then self-test and sweep the example app in example/; it must find its one planted bug
pnpm demos       # sweep the four demo apps in demos/; each must find exactly its planted bugs
pnpm bench       # the same, rolled up into recall and precision per rule (docs/BENCHMARK.md)
```

[docs/BENCHMARK.md](docs/BENCHMARK.md) gives recall and precision per rule on the demo apps, and replay and coverage per app. CI runs `node bin/bench.mjs --check`, which fails if any rule finds fewer planted bugs than the committed baseline.

[demos/](demos/README.md) holds four small apps with planted bugs (a status dashboard, a checkout wizard, a docs site in three languages, a kanban board). Each was built by an agent using only this README, logging every snag in its `FRICTION.md`; those logs drove the library's fixes.

`dist/` is committed so that a git dependency works without a build step. CI checks that it matches `src/`.

[docs/EXPERIMENTS.md](docs/EXPERIMENTS.md) records what each tool caught on the first app it was used on, and how the tools combine.

## License

Apache-2.0.
