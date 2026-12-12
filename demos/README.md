# Demos

Small apps with known, planted UI bugs, each swept by watchingeye the way a real project would use it. They do two jobs:

- **Regression for the library.** Each demo's `expect.mjs` checks that the sweep reports every planted bug (recall) and nothing else above `low` (precision). CI runs them all.
- **Finding weaknesses.** Each demo was first built by an agent using only the README and the published types, logging every snag in `FRICTION.md`. Those logs drove the fixes and extensions to the library.

| Demo | What it is | Parts of watchingeye it exercises | Integration it shows |
|---|---|---|---|
| `ops-dashboard` | Live service-status page polling an API | evidence/truth (`pass-not-backed`), stale data shown as unknown, `kill` scenarios, `scopeOf` | **Tapes (A, the default):** monkey replays play back what the API said. **Every verdict colour** (`evidence.verdicts`): an amber badge where the API says fail. **Start-up noise:** a 401 before `ready` is info, not a finding |
| `checkout-wizard` | Multi-step form with validation, dialogs, toasts and a cookie banner | monkey with text input, `covered` controls, focus and dialogs, axe, page errors | **Reset endpoint (C):** `reset: '/__eye/reset'` and `reuse: true`, so replays share one server. **Culprit naming:** a toast that scrolls the page sideways is named |
| `docs-site` | Responsive docs site with long German and Arabic (RTL) strings and a dark theme | clipping, text overlap, truncation, off-palette colours, several viewports | **Drawing mode** (`data-eye-drawing`): an SVG diagram whose boxes take focus and draw their own mark; its 5 px caption is `tiny-text` |
| `kanban-board` | Client-routed board with drag and drop, a canvas, and localStorage | `ignore` regions, `ready` hooks, SPA navigation, hand-written flows through `watchFixture` | **In-app hook (B):** `eye({ reset, state })` from `watchingeye/app` clears the board's localStorage before replays and saves its state with each screen. **Hidden information:** a label owner shown only on hover is `hover-only` |

Talos (the project these integrations came from) uses all of them at once: a reset that restarts its hub on a fresh journal and reboots the virtual devices, `reuse`, every verdict colour against the hub's own health and command outcomes (`data-eye-check`), the in-app hook, `data-eye-volatile` on its live timeline, and watchingeye's port and process handling for its UDP hub.

### What they catch

| | |
|---|---|
| ![Kanban: a green Saved tick while every save fails](../docs/images/finding-saved-lie.png) | ![Ops dashboard: "All systems operational" while the status API is down](../docs/images/demo-ops-operational.png) |
| **kanban-board**: "Saved" while every save fails | **ops-dashboard**: "All systems operational" with the API down |
| ![Checkout: an aria-modal dialog that leaves the page clickable](../docs/images/demo-checkout-modal-leak.png) | ![Ops dashboard: "4 s ago" after the last refresh failed](../docs/images/demo-ops-stale-claim.png) |
| **checkout-wizard**: a modal dialog the page still clicks through | **ops-dashboard**: "4 s ago" after the last refresh failed |

Every picture comes from a real sweep: `node bin/bench.mjs`, then `node bin/readme-images.mjs` draws them from the findings.

## Layout of a demo

```
demos/<name>/
  site/server.mjs         the app: plain Node http, no dependencies
  eye.config.ts           defineEye(...) for the app
  sweeps/eye.sweep.ts     sweep(eye)
  flows/*.spec.ts         optional hand-written flows using watchFixture(eye)
  playwright.config.ts    sweepConfig({ out: <demo>/.watchingeye, ... })
  PLANTED.md              each planted bug: what it is, where, the finding expected
  expect.mjs              asserts found == planted (by kind and scope), nothing unexpected above low
  FRICTION.md             the builder's log: bugs, weaknesses, slow parts, missing features
```

Run one (after `pnpm build`):

```bash
npx playwright test -c demos/ops-dashboard/playwright.config.ts; node demos/ops-dashboard/expect.mjs
```

Run all: `pnpm demos`.

## FRICTION.md format

One entry per snag, newest last:

```
## <short title>
- kind: bug | false-positive | false-negative | docs | api | slow | missing-feature
- when: what I was trying to do
- what happened: exact error or behaviour (paste it)
- workaround: what I did instead, or "none"
- cost: minutes lost / config lines it took
- suggestion: what the library should do
```

## What the first round found

Four agents built these demos in parallel against watchingeye 0.1.0 (commit d55d06b), knowing it only from the README and the types. Between them they planted 29 bugs and 13 expected misses. The library found 25 of the 29 on the first pass. The fixes that followed:

| Weakness | Seen by | Now |
|---|---|---|
| Screens that last under ~0.5 s were never checked (a fast flow recorded only its last screen) | checkout, kanban | Each screen is also measured the moment someone acts on it (press, key, navigation) |
| Wizard steps with the same controls, `?menu=open`, and "Saving…" → green "Saved" counted as one screen | checkout, docs, kanban | Heading words, the query string, `#/` routes and pass marks are part of a screen |
| One bug became 6–22 findings (per scenario, per locale, per `data-tip` value) | all four | Merged by kind and element shape across scenarios and widths; the report lists where |
| A crash in your own `truth()` was reported as "the app cannot be reached" | ops | `truth-error` with the message |
| A pass mark no check backed was silently dropped | ops | `pass-unmatched`; a scope with one check needs no title |
| Tinted near-blacks and near-whites were "blue" | ops, docs | Grey is judged by chroma as well as saturation (`theme.greyChroma`) |
| Another reporter (`--reporter=list`) or `--list` left stale or empty results | ops, docs | The run folder is emptied in global setup; `--list` keeps the last report |
| A menu under a sticky header was never "covered" | kanban | Checked against what is actually drawn at the control |
| `aria-modal` hid everything under a dialog that blocked nothing | checkout | `modal-leak` |
| `ignore` did not reach the canvas pixel scan | kanban | Ignored regions are masked out of the pixel scan |
| An icon over its parent's own text was missed; text wholly under an opaque panel was "overlapping" | docs | Text compared line by line, parent text included; text wholly under an opaque box is hidden, not overlapped |
| An app's own overlay (no role) made what it covers "covered" | docs | `layers: [...]` and `data-eye-layer` |
| A screen was checked before `ready` | kanban | Quiet screens wait for `ready` |
| HTTP errors were blamed on the previous page | docs | A failed page load is blamed on the page asked for |
| The monkey started on the last path, never dragged, logged `type into INPUT`, glued `<select>` options together, and threw away clicks something else took | checkout, kanban, docs | First path; drags; labels; real options; a click another element takes is `covered`; goes back to the start when stuck |
| The default `avoid` matched "pay" in "Continue to payment" | checkout | Whole words; README says `avoid` and `words` replace the defaults |
| Seeds and scenarios ran one after another | checkout | `fullyParallel` |
| Flows could not bind to a scenario or force a check, had a 10-minute timeout, and closed the app before the page | kanban, checkout | `test.use({ scenario })` gives `app`, `paths`, `open`, `snap`, truth and expected errors; 60 s timeout; page closes first |
| Every app copied seven lines of spawn-and-wait | all four | `startProcess()` |
| Skipped crawlers said why only in JSON output | all four | A **Not run** section in the report |
| Undocumented: how a pass mark is matched to a check, what a screen is | all four | README sections for both |
| No route discovery or broken links | docs | Opt-in `discover`, `broken-link` |

Still open, logged in the FRICTION files: checks across actions (double submit, focus lost after a dialog, the same screen after a reload, item counts kept across a drag, listener and heap growth per navigation); claim rules (a "7 of 8 healthy" count that disagrees with the marks, success words in any colour); evidence from the page's own API responses; locale checks (raw message keys, untranslated strings); axe and contrast in hover and focus states; full-page contact sheets.

## Second round: probes

Four of the expected misses were bugs that only show across two actions. They moved to planted. The probes catch three of them reliably; the fourth (the rename) only when the monkey gets to rename a column:

| Demo | Bug | Probe | Finding |
|---|---|---|---|
| kanban-board | A card dropped into an empty column is lost | kept count (dragged onto the empty column's own list or its "+") | `item-lost` |
| kanban-board | A renamed column reverts after a reload | reload; counted only if the lost text is a name the monkey typed. Otherwise a known miss: the rename sits in a menu that planted bug #1 hides | `reload-differs` |
| checkout-wizard | Closing the confirm dialog drops focus to the page | focus return (the dialog has no role: focus moved into new content) | `focus-lost` |
| checkout-wizard | A double click on Place order places two orders | double submit (`probes: { submit: /place order/i }`) | `double-submit` |

What building them turned up in the library:
- **Unique selectors.** Drop targets and controls first had selectors like `section.column > button.add`, which match every column, so replays pressed the first one. Controls now get a path by position when their selector isn't unique, and the position is left out of a problem's id.
- **Reload compares around the action.** Comparing a reload against "the page as it loaded" flagged a board drawn mid-route, a "Saving…" line and a validation message. It now compares only what the last (saving) action changed. Text ending in an ellipsis is progress, and a place that was already there, hidden or empty, is page state.
- **Cancelled responses still count.** A double submit counts requests that weren't refused. The page navigated after the first order, which cancelled the second response, but the server had already taken both orders.
- **Native dragging.** Links are natively draggable. Only `draggable="true"` makes an item, and a drag that navigates is not counted.

The renamed-column bug is only reached when the monkey opens the column menu, and planted bug #1 (that menu sits under the sticky header) gets in the way. In one run, a `reload-differs` came from switching boards quickly instead (listed as `R1` in `expect.mjs`). `route()` has no guard against overlapping calls, so a board that finished loading late could be drawn over the newer URL. That race is a real, unplanted bug: a later run replayed it in 5 steps (switch boards, go home, and the late board is drawn at `/`). A menu opened on the old board is wiped the same way and drops focus (`R2`).

## Then on a real app: Copperline

The first sweep of Copperline (a circuit studio) with the probes found 8 new problems.

| Finding | Verdict | What changed |
|---|---|---|
| `focus-lost`: Escape from a result's details left focus on the page | **Real.** The drawer replaces the results strip, so the result that opened it was unmounted | Fixed in Copperline, with an e2e test |
| `reload-differs` ×2: a reload "lost" a panel and a form the click had opened | False positive | Reload counts text changed in place and rows added to a list that was there. A panel or form an action opens is page state a reload may close |
| `reload-differs` ×2: agent activity rows lost on reload | Unconfirmed: the replays did not show them again | Rows the agent added in the background, not by the last action. Left as is |
| `axe:color-contrast` ×3: history text at 2.9:1 | False positive: axe ran while the rows faded in (opacity 0.68) | Finite animations finish before axe, and a contrast failure must still be there 700 ms later |

The demos turned up two more:
- **A page error during teardown is not the app's.** Fixtures tear down in reverse setup order, so an app set up after the page stopped first, under a page still saving. The fixture now closes the page first, and errors after the eye's last look are ignored.
- **A test's colours must come from the theme.** The self-tests run with each demo's eye, so a "faint" grey hard-coded for a dark ground was readable on checkout's light one.

A drag now goes to lists not yet dropped on first, and to an empty one half the time. Uniform choice made the empty-column bug a coin flip per run.

### Second sweep, with a style spec

Copperline now writes its style in `apps/ui/style.yaml` (drafted by `watchingeye style --infer`, then edited), and the eye checks every screen against it. The second sweep went from 32 findings to the ones below.

| Finding | Verdict | What changed |
|---|---|---|
| `focus-lost`: Escape from the Connect dialog left focus on the page | **Real** | Fixed in Copperline, with an e2e test |
| `focus-lost`: the first fix seemed to fail during the drawer's 0.45 s exit animation | False positive | The probe looks again after closing animations end |
| `reload-differs`: selecting a net, then reloading, "lost" the inspector | False positive: the write was `report_view`, which tells agents what the person is looking at | `probes.notSaves`: writes that are not saves do not trigger a reload check |
| `axe:target-size` on the layer buttons | False positive: an open menu lay over them | Targets covered only by an open menu, dialog or tooltip are not reported |
| Every self-test page checked against Copperline's scales | False positive | Self-tests leave the app's style spec out |
| `off-scale-*`, low: 48px, 17.25px, -26px spacing and a few radii | Real, minor | Listed in `style.yaml` as values to fix |

Inferring the style also needed fixes: colours are merged across screens, spacing is matched by size (a -20px bleed is the 20 step), any radius from 100px is a pill, zero does not count toward how common the rest are, and a value used on many screens is kept even if few elements use it.

Running kanban over three more monkey seeds (11, 12 and 13) found the empty-column drop (#7) on all three. Empty lists nothing has been dropped on are now a coverage goal, like an untried control. Two more fixes came from those runs:
- **The #6 matcher was too narrow.** It looked for the flow's test name, but a monkey that switches boards with the editor open finds the same bug, and one problem seen in both keeps only the first test's name.
- **A drag that started while a board was still loading counted the late board's cards** as a copied item. The count probe now waits for data requests already in flight, and does not count if they do not land.
