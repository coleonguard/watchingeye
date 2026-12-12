# Integrations: what watchingeye infers, and the little a project adds

Learned from sweeping the Talos web UI (2026-12-11). Approved by the owner in conversation: record-and-replay
from outside is the default; an in-app hook and a reset endpoint are optional, and our own projects use them.
Talos gets the deepest integration and is the proof point; the demos each show one optional integration.

## The rule

Every feature works with nothing added to the project. Where a project can make it exact, it adds at most one
attribute or one config line. The only code a project ever writes for watchingeye is one optional call
(`eye({...})` from `watchingeye/app`) and one optional reset (an endpoint or a function).

| Feature | watchingeye infers | The project may add |
|---|---|---|
| 1. Culprits | the element past the window edge, what was hovered or focused, the pointer | nothing |
| 2. Repeatable replays | records responses, event streams and the start time; replays them when a live replay does not show the problem | `eye({ reset, state })` in the app (B); `reset` in the eye config (C) |
| 3. Self-changing content | text that changes with no action (a quiet second look), clocks, live regions | `data-eye-volatile` |
| 4. Drawings | SVG: focus marks inside, size as drawn, no CSS scales | `data-eye-drawing` on an HTML drawing |
| 5. Hidden information | hovers what shows a tip, then checks focus or the accessible name gives the same words | nothing (`aria-describedby` and tip attributes count) |
| 6. Every verdict colour | marks in each verdict colour against the truth | `evidence.verdicts` (colour per verdict); `data-eye-check` names the check exactly |
| 7. Harness | waits for TCP and UDP ports, retries an app that exits at once, keeps Spotlight and git out of its output | `udp: [...]` in `startProcess` |
| 8. One quick check | `watchingeye probe <check>` runs one check in one scenario | nothing |
| 9. Before ready | errors before the page is ready are info, not findings | nothing (uses `ready`) |

## Decisions

1. **Culprits.** The in-page measure records, for a sideways scroll, the deepest elements whose right edge passes
   the window (up to three, with their right edge and whether they are a tip or layer), and for every screen the
   hovered element, the focused element and the last pointer position. The finding's selector is the culprit.
   A covered control names both elements with their sizes. Each screen's DOM is saved next to its screenshot
   (`run/dom/<state>.html`).
2. **Replays.**
   - *A, tape (default, nothing in the project).* Monkey runs record a tape (`run/tapes/<scenario>-<seed>.json`):
     the start time, each same-origin fetch/XHR response in order, and each EventSource message with its time.
     Shrinking replays live first, as today. If a live replay does not show the problem, it replays on the tape:
     the clock starts at the recorded time, requests are answered from the tape (the nth request for a method and
     URL gets the nth response, later ones the last), and event streams are played back at their recorded pace.
     The replay record says `mode: live | tape`, and a tape spec loads the tape next to it.
   - *B, in-app hook.* `import { eye } from 'watchingeye/app'; eye({ reset, state })`. It does nothing unless the
     page was opened by watchingeye (its init script defines the hook), so production builds need no flag.
     `reset()` runs before a replay; `state()` is saved with each screen. Truth never comes from the app's own
     store: it must be independent of what the UI renders.
   - *C, reset.* `reset: '/__eye/reset'` (POSTed to the app) or `reset: async (app) => {...}` in the eye config.
     With `reuse: true`, shrinking starts the app once and resets it between replays (one at a time), which is
     much faster for apps that are slow to start.
   - Every written replay spec is type-checked with the project's TypeScript when it has one; a spec that does
     not compile is kept as `<id>.broken.ts` and the report says so.
3. **Self-changing content.** Undo and reload comparisons drop, per page, positions whose text changed during a
   quiet second look (600 ms, no action), plus `time`, `[role=timer]`, `[role=marquee]`, `[role=log]`,
   live regions and `[data-eye-volatile]`.
4. **Drawings.** Inside `svg` or `[data-eye-drawing]`: focus marks may be drawn on descendants (done), text size
   is judged as drawn (done), and spacing and radius scales are not applied.
5. **Hidden information.** In the route sweep, up to 40 controls and tip-carrying elements are hovered. Words that
   appear only on hover must also be reachable: the element (or its control) is focusable and focus shows them,
   or its accessible name or description contains them. Otherwise `hover-only` (medium).
6. **Verdicts.** `evidence.verdicts: { pass, warn, fail, unknown }` (colours); `pass` stays as shorthand. Every
   mark in a verdict colour is matched to a check (by `data-eye-check`, else by name nearby, as today). A mark
   better than the truth is high (`verdict-mismatch`, or `pass-not-backed` for pass); worse is medium. A stale
   result must not show in a known verdict colour.
7. **Harness.** `startProcess({ udp, retries })`: waits until its TCP port and listed UDP ports are free, retries
   an app that exits before answering (default 2), and `portsFree()` is exported. Each run writes
   `.metadata_never_index` and a `.gitignore` of `*` into its output folder.
8. **Probe.** `watchingeye probe <screen|keys|hover|axe|monkey> [--scenario s] [--seed n] [--steps n]`: one
   scenario, one width, one check, no shrinking; prints the findings.
9. **Before ready.** Console and HTTP errors on a page before its `ready` resolved (or load, with no `ready`)
   are recorded as info with "(before the page was ready)".

## Demos

| Demo | Integration it shows | New planted bug or guard |
|---|---|---|
| ops-dashboard | A: tape replays; 6: warn and fail colours; 3: a clock; 9: a 401 before ready | an amber badge where the API says failed; the clock and the early 401 must not be findings |
| kanban-board | B: `eye({ reset, state })` | a hover-only tip on a card badge |
| checkout-wizard | C: `reset: '/__eye/reset'` with `reuse` | a toast that pushes the page sideways, named as the culprit |
| docs-site | 4: an SVG diagram with focus drawn inside | an SVG label too small to read; focus inside the drawing is not a finding |

**Talos** uses all of it: tape replays over its SSE stream, `eye({ reset, state })` in the web app, a reset
function (devsim `POST /__eye/reset` plus a fresh hub) with `reuse`, verdict colours with `data-eye-check` on
device dots and command rings (rings backed by the hub's commands), `data-eye-volatile` on clocks, the floor plan
as a drawing, the hover-only check over every plan tip, `portsFree` and `udp` from watchingeye, and `probe`.

## Not doing

- Truth from the app's own store (it would share the UI's bugs).
- Replacing live replays with tapes: a tape is the fallback, because a shrunk replay asks different questions.
- Canvas contents beyond the pixel scan.

## Build order

1, 9, 3 → 4, 5, 6 → 2 (A, B, C, spec check) → 7, 8 → demos → Talos → docs. Each with a failing self-test or unit
test first; the demos' `expect.mjs` and the benchmark guard recall and precision.
