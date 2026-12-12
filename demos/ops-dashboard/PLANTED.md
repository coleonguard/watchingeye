# Planted bugs: ops-dashboard

Each bug is marked `PLANTED` in `site/server.mjs`. `expect.mjs` checks each one by kind, scenario and a
selector or message fragment.

| ID | Bug | Where | Scenario | Finding expected |
|---|---|---|---|---|
| P1 | When a poll fails, the page keeps its last badges (green) and only adds an "API unreachable" note | `poll()` catch branch | `gone` (the `after` hook kills the server) | `pass-not-backed` on `span.badge.pass` ("…while the app cannot be reached") |
| P1b | Same bug, header: "8 of 8 healthy" stays green after the API stops | `poll()` | `gone` | `pass-not-backed` on `span#summary` |
| P2 | The badge comes from the HTTP code (`httpCode < 500`), not the API's own verdict. billing answers 200 but its health assertion failed, so its badge says pass | `shown()` | `failing` | `pass-not-backed` on the billing badge ("…but the app says fail") |
| P3 | The header count uses the raw status and ignores staleness, so "8 of 8 healthy" is green while every row correctly says unknown (data 15 min old) | `render()` header | `stale` | `pass-not-backed` on `span#summary` ("…stale") |
| P4 | The same count with zero services: "0 of 0 healthy" in green (0 === 0) | `render()` header | `empty` | `pass-not-backed` on `span#summary` ("…the app says fail") |
| P5 | The detail drawer is a non-modal fixed panel drawn over the header's Pause polling and Refresh buttons | `#drawer` CSS, opened by `/?open=payments` | `healthy` (also reached by the monkey in `failing`) | `covered` on `button#pause` and `button#refresh` |
| P6 | With zero services `render()` reads `list[0].name` and throws (an unhandled rejection in `poll`) | `render()` | `empty` | `page-error` "Cannot read properties of undefined (reading 'name')" |
| P7 | The Refresh button is an SVG icon with no accessible name | header `#refresh` | all | `axe:button-name` on `#refresh` |

## Expected misses (probing the library's limits)

| ID | Bug | Scenario | Why watchingeye should miss it |
|---|---|---|---|
| M1 | The header counts `unknown` as healthy: "7 of 8 healthy" while the list shows 6 pass, 1 fail, 1 unknown. The header is in neutral text colour (not all healthy) | `failing` | No rule compares a number on screen with the marks on screen; the truth check only looks at things drawn in the pass colour |
| M2 | A plain-text banner "All systems operational" shows whenever no service says `fail`, ignoring staleness and unknowns (it shows on 15-minute-old data) | `stale` | A success claim in words, not in the pass colour, is not a pass mark |

Both are verified as missed by `expect.mjs` (it prints "missed as expected").

## Found by the sweep, not planted (real bugs in the first version of the app, since fixed)

- The closed drawer was only moved off screen with `transform`, so its Close button stayed in the tab order:
  `focus-hidden` "Tab stops on button["Close"], which is not on screen" and `offscreen` on `button#close`. Fixed
  with `visibility: hidden` when closed. A true positive.
- A `↻` glyph button was accepted by axe as named (the glyph counts as text). Changed to an SVG so P7 is a real
  nameless button.

## Integrations (added with docs/design/integrations.md)

| ID | Bug | Where | Scenario | Finding expected |
|---|---|---|---|---|
| P10 | A slow service is drawn amber ("warn") before its health is looked at: queue failed its check but shows as merely degraded | `shown()` | `failing` | `verdict-mismatch` on the queue badge (amber, the API says fail) |
| I1 | Not a bug: `/api/me` answers 401 until the first status poll. It must be reported as info "(before the page was ready)", never as a finding | page start | all | info only |
