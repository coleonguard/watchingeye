# From handy to notable: design

Status, 2026-12-10: 0, 1 and 2 built (see "Built, and rulings" at the end); 3–7 not started. Order: 0 → 1 → 2, then 3–7.

watchingeye is mostly an integration of known tools (Playwright, axe, gremlins-style monkeys, AI crawlers, baselines, Galen-style layout rules). What is its own:

- checking what the UI claims against the app's truth;
- one observer under any driver;
- a self-test that plants bugs in the app's own theme.

This plan makes the first a category of its own ("UI honesty"), and makes what the monkey finds into regression tests.

## 0. Stable finding IDs (foundation)

Everything below needs to name a problem the same way in every run: to say "new, fixed, regressed, flaky", to replay one problem, and to let an agent verify its fix.

- **ID.** `id = sha1(kind | shape(selector), or with no element the message without quoted text and words containing digits)`, cut to 10 characters. It is also the merge key, so one problem is one id.
  - The page is *not* part of the id: the same header overlap on every page is one problem. Each finding instead keeps the **places** it showed on (paths with ids and numbers as `:n`: `/b/12` → `/b/:n`).
  - The ID does not depend on the scenario, the width or the run.
- **Every finding carries it,** raw and merged. `findings.json` and the report show it.
- **History.** `out/history/<run-id>.json` keeps the merged findings of each run (the last 20).
  - After a run, `run/diff.json` and a report section say what is **new**, **fixed** (in the last run, not in this one, on screens this run reached), **still there**, and **flaky** (came and went within the last 5 runs).
  - "Fixed" counts only if this run reached the screen the finding was on. A finding on a screen nobody reached is **not checked**, never fixed.

## 1. Claims, as a model of their own

Today a claim is "an element drawn in the pass colour", and the truth is a `truth(app)` function the user writes. The model becomes:

```
Claim  = something the screen asserts: { kind, about (scope + check), says, where (element), seenAt }
Fact   = what the app's data says:      { about, verdict, at (when the data was produced or received), source }
Rule   = a claim must be backed by a fresh fact that agrees, or it is a finding
```

### Claims the screen makes

| Claim kind | Read from | Example |
|---|---|---|
| `pass` | `evidence.pass` colour (as today) | green badge |
| `pass` | success words in any colour: `evidence.passWords`, default `/\b(passed|passing|healthy|operational|all (systems )?good|up to date|saved|synced|success(ful)?|ok)\b/i` | "All systems operational" in plain grey |
| `count` | "N of M <noun>", "N/M <noun>", "N <noun> (failing\|passing\|healthy\|down)" | "7 of 8 healthy" |
| `fresh` | relative times ("updated 3 s ago", "just now") and absolute times on screen | "updated just now" |

### Facts and where they come from

1. **The page's own API responses, read automatically (new).**
   - The observer records JSON responses the page receives: URL, time, body (capped size).
   - `evidence.facts`, default on when `evidence` is set, turns a response into facts. Without a mapping, a built-in reader walks the JSON for objects with:
     - an identity (`id`, `name`, `key`, `slug`, `title`);
     - a verdict-like field (`status`, `state`, `verdict`, `health`, `result`, `ok`, `passing`), mapped to pass, fail or unknown by a word list;
     - a time, if present (`updated_at`, `updatedAt`, `checked_at`, `timestamp`, `at`).
   - The report says what it learned ("12 facts from GET /api/status") so a wrong guess is visible. `evidence.facts: (url, json) => Fact[]` replaces the guess.
2. **`truth(app)` as today.** Read from the server around the screenshot, it overrides network facts for the same check.
3. **A fact's freshness** is its own time if it has one, else when the page received it.
   - `evidence.maxAge_ms` (default 60 s) makes an older fact *stale*.
   - A failed request for a resource the page had facts from makes those facts *unknown* from then on. This is how "the API stopped" is seen without a `truth()` at all.

### Rules

| Rule | Finding |
|---|---|
| A pass claim about a check whose fact is fail, unknown, stale or missing | `pass-not-backed` (as today, now with stale/missing/unknown in the message) |
| A pass claim no fact is about (scope or check unknown) | `pass-unmatched` |
| A count claim that disagrees with the pass/fail marks on the same screen, or with the facts ("7 of 8 healthy" while 6 marks are pass) | `count-mismatch` |
| A success word on screen while the facts of its scope are not all pass and fresh | `pass-not-backed` (word claim) |
| "Updated 3 s ago" / "just now" while the newest fact behind the screen is older than the text says, or the page's last data request failed | `stale-claim` |

**Matching a claim to facts:** a claim's scope is its nearest `scopeAttr`, else `scopeOf(url)`, else "the page". Its check is any fact whose id or title is named in its context, else the only fact in scope, else all facts in scope (for page-level words like "All systems operational").

**Wrong guesses** from the automatic reader must not produce high findings on apps that did nothing. So network-learned facts make `pass-not-backed` *medium* until the user confirms the mapping (`evidence.facts` given, or `evidence.trustNetwork: true`). `truth()` facts stay high.

## 2. Shrink and replay what the monkey finds

**Record.** The monkey records each action as a structured step, not just a log line:

- `{ op: 'click' | 'fill' | 'press' | 'select' | 'drag' | 'goto', target: { role, name } | { css }, value? }`;
- the target is preferred as role and name (`getByRole`), falling back to the CSS path;
- every finding the observer makes during a monkey run is tagged with the step index it followed.

**Shrink.** After the monkey test ends, each new high or medium finding found by the monkey is shrunk (one per stable ID, at most `monkey.shrink.max` per run, default 3):

- A replay launches a fresh app in the scenario, opens the first path, applies the chosen steps (skipping any whose target is not there), and asks: did a finding with the same stable ID appear?
- ddmin (delta debugging) over the steps before the finding gives a 1-minimal sequence. A first quick pass also drops every step after the finding.
- Budget: `monkey.shrink.replays` (default 30) replays per finding, and a time cap.
- If the full sequence does not reproduce the finding (flaky), it is marked `flaky` and not shrunk.

**Emit.** `run/repro/<id>.spec.ts` is a plain Playwright spec using the project's `watchFixture`, with `test.use({ scenario })`, the minimal steps as `page.getByRole(...).click()` and similar calls, and:

```ts
await expectNoFinding(page, '<id>');   // fails while the bug is there
```

It goes into the report next to the finding ("replay: 4 steps, run/repro/ab12cd34ef.spec.ts"). Copied into `e2e/`, it becomes the regression test.

## 3. Checks that span several actions (probes)

These are run by the monkey at random points (seeded) and by the route sweep once per screen where they apply.

| Probe | How | Finding |
|---|---|---|
| Reload | Note the screen's signature and visible text (minus digits); reload; compare | `reload-differs` |
| Double submit | On a form submit or primary button, double-click; watch for two identical non-GET requests within 1 s | `double-submit` |
| Focus return | Open a dialog by a control, close it with Escape or its close button; focus must be back on the opener (or in a sensible place, not on `body`) | `focus-lost` |
| Kept count | Around a drag: count items in source and target lists before and after; the sum must stay the same | `item-lost` |
| Undo | If the app has an undo control or Ctrl/Cmd-Z: act, undo, compare with before | `undo-differs` |

## 4. Guided exploration and coverage

- **A graph.** States (signatures) are nodes; controls are edges, keyed by role and name.
- **Driving.** The monkey picks untried edges first (seeded, epsilon-greedy), and goes back home when there is nothing new.
- **Coverage report.** Screens reached; controls seen vs pressed; and "never pressed" and "never reached" lists (paths in `discover` or links seen but not visited). A quiet report with 40% coverage says so.

## 5. Run-to-run (see 0)

`run/diff.json`, plus `watchingeye diff`.

## 6. Agent interface

- **CLI:** `watchingeye sweep [--scenarios a,b] [--changed <files>]`, `watchingeye findings [--new]`, `watchingeye replay <id>`, `watchingeye verify <id>` (replays the spec; exits 0 when the finding no longer appears).
- **MCP server** (`watchingeye mcp`), with the same verbs as tools and the contact sheets as images.

## 7. Benchmark

`demos/` becomes `bench/`: each demo's planted bugs and expected misses are tagged by rule. `pnpm bench` writes `docs/BENCHMARK.md` with recall and precision per rule and per demo. CI keeps the table and fails on a drop.

## Not doing (now)

- Learning claim words per language (beyond English defaults plus `passWords`).
- Heap or listener growth checks (needs CDP heap snapshots; later probe).
- Embedding an LLM in the engine. Agents drive it from outside (6).

## Built, and rulings

**0. Stable IDs.**
- The ID is the merge key. Whole-page kinds with no element (`sideways-scroll`, `visual-change`, `page-unresponsive`) add the page. Without it, sideways scrolling on three different pages merged into one problem: the docs-site demo lost a planted bug until this was fixed.
- `history/` keeps 20 runs. `diff.json` and the report's "Since the last run" section are written from the second run on.

**1. Claims.**
- Facts are read from `fetch`/`xhr` JSON responses, listed as `facts-read` (info).
- A failed refresh makes that path's facts unknown.
- Rulings:
  - **Age-based staleness is off by default** (`maxAge_ms`). An old result can still be the latest, and a 60 s default flagged every CI-style page.
  - **Success words about one action** ("Saved") need a named fact. Only whole-page words ("all", "operational", "healthy") speak for every fact.
  - **Counts are compared only with a set of the same size.** With unknowns in the set, only an overclaim is flagged. Facts made unknown by a failed refresh are left to `stale-claim` and `pass-not-backed`, not counted.
- **Result on the ops demo:** it caught the expected miss M1 ("7 of 8 healthy" while 6 pass), and two real, unplanted bugs: the plain-text banner and the "N s ago" times kept after the API stops. M2 (a banner on 15-minute-old data) needs `maxAge_ms`.

**2. Shrink and replay.**
- Steps record paths, not URLs, because the replay runs on another port.
- Findings seen before the first step are not shrunk: the route sweep already reaches them.
- A click that something else takes produces the same `covered` finding in a replay as in the monkey.
- **Result on the ops demo:** the drawer bug went from 39 monkey steps to 4 in 20 replays. The emitted spec fails while the bug is there and passes with the drawer moved below the header.
- **Not yet:** the budget (20 replays) can stop before the sequence is 1-minimal; replays run one after another.

**4, first piece: novelty.**
- **Why:** with replays in place, the checkout demo lost its postal-code crash. The seeded monkey pressed an always-present "Help" button 59 times in 80 steps and never got past the first wizard step. The earlier pass had found it by luck.
- **Change:** the monkey now picks among the least-pressed controls 70% of the time.
- **Self-test:** a six-step wizard behind six always-present buttons is finished in 3 of 3 seeds, against 1 of 3 with uniform random choice.
- **Still to do:** the screen graph, and the coverage report.
