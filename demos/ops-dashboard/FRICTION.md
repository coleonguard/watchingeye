# FRICTION: ops-dashboard

Built from README.md, `dist/*.d.ts` and `example/` only. Total effort about 75 minutes. Final config: `eye.config.ts`
41 lines (start 7, scenarios 7, theme 1, evidence/truth 12), `playwright.config.ts` 6, `sweeps/eye.sweep.ts` 4.

Sweep wall-clock times (2 workers, shared machine):
- first minimal config (no evidence, no monkey): 20.3 s, 9 tests;
- with `evidence.truth`: 19.0 s;
- final (routes for 5 scenarios + monkey on 2): 48.3 s, 48.5 s, 48.4 s across three runs. Monkey is 41 s of
  test time (21.6 s + 19.5 s for 1 seed × 80 steps each); routes 2.0–4.2 s per scenario, `gone` 6.4 s; self-test about 4 s.

## The example is not written as a consumer
- kind: docs
- when: copying `example/` as the "tiny working consumer"
- what happened: `example/eye.config.ts` and its sweep import from `'../src/index.js'`, not `'watchingeye'`, so it
  does not show whether the package self-reference works under Playwright's TS loader. (It does: `import ... from 'watchingeye'` resolved first try.)
- workaround: used `'watchingeye'` anyway
- cost: 2 min
- suggestion: make `example/` import `'watchingeye'` so it is the consumer it claims to be.

## A near-black panel colour is reported as "blue"
- kind: false-positive
- when: first sweep, theme with only `pass`/`fail` accents
- what happened: `off-palette` low: "blue background rgb(23, 26, 32) (on 4 elements) is not a theme colour" and
  "25.94% of the screen is blue" (the open drawer). The colour is a neutral dark panel; HSL saturation explodes at 11% lightness.
- workaround: added `panel: '#171A20'` to `theme.accents`, although the docs say accents are "saturated colours the design allows"
- cost: 3 min, 1 config line
- suggestion: judge greyness by chroma (e.g. OKLCH C, or max−min channel < ~12) instead of HSL saturation, or let very dark/light colours count as grey. Or add `theme.neutrals: []`.

## The truth check silently ignores a pass mark whose text is not a check title
- kind: false-negative / docs
- when: adding `evidence.truth` + `scopeAttr: 'data-service'` with truth `{ billing: { status: { verdict: 'fail', stale: false, title: 'billing' } }, ... }`
- what happened: the billing badge (green, text "pass", inside `<tr data-service="billing">`) was not flagged, nor the
  green header in the stale and empty scenarios. No finding, no warning. Changing the check id to the service name did not help.
  Only after reading the compiled `dist/selftest.js` (not `src/`) did I see the self-test's marks carry the title in their
  text or a tip (`<span data-tip="DRC: pass">DRC</span>`). Adding `data-tip="billing: pass"` to each badge and
  `data-tip="fleet"` to the header made all three fire. The README never says a mark is matched to a check by its title
  appearing in the mark's text or tip, nor what `title`, `verdict` (is it the string `'pass'`?) and `stale` mean.
- workaround: `data-tip` on every badge and the summary (3 app edits). A real status table writes "pass" in the badge and the name in another cell, so every adopter hits this.
- cost: 15 min
- suggestion: document the matching; when a scope has exactly one check, match it without a title; and when `truth` is given, report a pass mark that matches no check (e.g. `pass-unmatched`, medium) instead of dropping it. A quiet run here meant nothing.

## A mark whose scope is not in the truth is silently ignored
- kind: false-negative
- when: probing: `<span id="summary" data-service="fleet-typo" data-tip="fleet">` (green) while truth has `fleet` stale
- what happened: 0 pass findings in the `stale` scenario (P3 vanishes).
- workaround: none (spelling it right)
- cost: 2 min
- suggestion: an unknown scope on a pass mark should be a finding (or at least a warning in report.md listing scopes seen on screen vs scopes in the truth).
- repro: any pass-coloured `<span data-scope="nope" data-tip="x">x</span>` with `truth = () => ({ real: { x: { verdict: 'fail', stale: false, title: 'x' } } })` → no finding.

## An exception in my own truth function is reported as "the app cannot be reached"
- kind: bug
- when: probing a truth function with a coding error
- what happened: with `truth` starting `throw new TypeError("my truth function has a typo")`, the healthy scenario got
  10 high findings "Pass colour on "pass" while the app cannot be reached, so nothing backs it". The real error text is
  never shown anywhere in report.md or findings.json.
- workaround: none
- cost: 3 min
- suggestion: only a network error (ECONNREFUSED / fetch failed) should mean unreachable; any other throw should fail the test or be a `truth-error` finding carrying the message.
- repro: `evidence: { pass, truth: async () => { throw new TypeError('x'); } }` on any app with a pass mark → `pass-not-backed` "cannot be reached".

## One bug, nine findings; one axe issue, five findings
- kind: api
- when: reading report.md after adding `data-tip`
- what happened: in `gone`, P1 was one finding "(8×)" while the badges had identical selectors; after adding
  `data-tip="auth: pass"` etc. each badge's selector became unique and the report shows 8 separate findings
  plus the header. `axe:button-name` on `#refresh` is listed once per scenario (5 entries). 22 problems for 7 bugs.
- workaround: expect.mjs matches by fragment, so it copes
- cost: 0 min, but a reviewer reads 3× more lines than bugs
- suggestion: merge across scenarios (list the scenarios), and merge selectors that differ only in attribute values (`span[data-tip=*].badge.pass`).

## `--reporter=list` silently breaks the run: stale report, failing self-test, expect.mjs passes on old data
- kind: bug
- when: running `npx playwright test -c demos/ops-dashboard/playwright.config.ts --reporter=list` to see per-test durations
- what happened: 4 self-tests failed, e.g.
  `Expected [StringContaining "on p/b1, but the app says fail"]` / `Received [...,"Pass colour for DRC on p/b1, but the app says fail (near \"DRC: pass\")", (same again)]`.
  `run/findings.jsonl` had kept growing (183 lines) while `findings.json` and `report.md` kept their old timestamps
  (20:27 vs 20:29). So `expect.mjs` read the previous run's findings and printed PASS.
- workaround: never pass `--reporter`; use `--reporter=json` only for one-off inspection, then rerun normally
- cost: 8 min
- suggestion: reset the run dir in globalSetup (not in the reporter), and have the self-test filter by its own test id/run id; or warn loudly when the eye reporter is not in the reporter list. expect scripts would benefit from a run id/timestamp in findings.json to detect staleness.
- repro: run the sweep once normally, then again with `--reporter=list`.

## Crawl: qa-agent needs a networked install; skip reason hidden
- kind: docs / missing-feature
- when: `crawl: true` on `healthy`
- what happened: both crawl tests were skipped. The list output shows only `- [crawl] › qa-agent healthy`; the reason
  ("qa-agent is not installed at …/.watchingeye/venv/bin/qa-agent: see the watchingeye README") was only visible with `--reporter=json`.
  `bin/setup-tools.sh` installs from the network, which this task forbids, so I removed `crawl: true`.
- workaround: dropped crawl
- cost: 4 min
- suggestion: print skipped-tool reasons in the eye's end-of-run summary and report.md.

## README contradicts itself on the "server gone" kind
- kind: docs
- when: writing expect.mjs for P1
- what happened: the rules table says `pass-without-evidence` is for "a pass mark … while the app can't be reached"; the
  library reports `pass-not-backed` "…while the app cannot be reached" (and `example/expect.mjs` expects that).
- workaround: expect `pass-not-backed`
- cost: 2 min
- suggestion: fix the table.

## Undocumented but good: aria-modal suppresses `covered`; `gone` waits for the poll
- kind: docs
- when: probing false positives
- what happened: (a) giving the drawer `role="dialog" aria-modal="true"` makes the `covered` findings disappear (correct:
  a modal is meant to block). (b) with a correct app that clears badges to unknown when a poll fails (3 s interval), the
  `gone` scenario does not flag the badges, so the forced look after `after()` waits long enough. Neither behaviour is documented.
  Also `after` only runs on the last viewport (1024), so `gone` findings exist only at that width.
- workaround: none needed
- suggestion: document what counts as an intended layer, and how long the post-`after` look waits.

## State ids ignore text/class changes
- kind: false-negative risk (not proven)
- when: comparing the buggy and fixed `gone` screens
- what happened: the screen with 8 green "pass" badges and the screen with 8 grey "unknown" badges got the same state
  id (`861b37c8d384`). If the signature ignores text and classes, a polling page whose badge flips in place (pass→fail
  while the server stays up) is "already seen" and never re-checked by the observer outside forced looks.
- workaround: none; my scenarios seed before load, so they don't depend on it
- suggestion: include visible text of pass-coloured marks and their colours in the state signature.

## Truth is read from the API, not from what the page last received
- kind: missing-feature
- when: watching the monkey press "Pause polling"
- what happened: with polling paused the page shows data that keeps ageing, but `truth()` fetches fresh data each look, so
  the pass marks are always "backed". A frozen or cached client can never be caught unless a scenario outlasts the staleness window.
- workaround: none
- suggestion: optionally take evidence from the page's own responses (`evidence.fromResponses: '/api/status'` via `page.on('response')`) and judge freshness by when the page last got them.

## No way to check a count or a success claim in words (M1, M2)
- kind: missing-feature
- when: planting the expected misses
- what happened: "7 of 8 healthy" over a list of 6 pass (M1) and plain-text "All systems operational" on stale data (M2) are not found, as predicted.
- workaround: none
- suggestion: `evidence.claims: [{ selector: '#summary', count: /(\d+) of (\d+)/, of: '[data-service] .badge' }]`, and `evidence.passWords: /operational|healthy|all good/i` treating such text as a pass mark in any colour.

## Boilerplate to start a Node server
- kind: api
- when: writing `start`
- what happened: 7 lines copied from `example/` (spawn, wait for "listening", kill, close). Every plain-Node demo writes the same thing.
- suggestion: export `startProcess(cmd, args, { ready: /listening/ })` returning an `App`.

## Honesty note
- kind: docs
- what happened: early on I grepped `dist/sweeps.js` for `after|kill|noPass` to see when `after` runs, and later read
  `dist/selftest.js` for the Truth shape (above). I never opened `src/`.
