# Planted bugs

Each bug is real-looking code in `site/`, not a test hook. "Reached by" says which driver gets the app into
the state; "expected finding" is what `expect.mjs` asserts (kind + a fragment of selector/message/scope).

## Bugs watchingeye should catch

| # | Bug | Where | Reached by | Expected finding |
|---|---|---|---|---|
| 1 | The column "…" menu opens upward and sits under the sticky header (menu `z-index: 5`, header `z-index: 20`), hiding "Rename" and "Sort by points" | `app.css` `.menu` | flow `rename a column from its menu`; monkey (sometimes) | `covered`, selector contains `menu`, by `header`. **Not found: a library false negative** (anything inside `role="menu"` is exempt from `covered`; see FRICTION.md). `expect.mjs` reports it as a known library miss and does not fail on it |
| 2 | Card badges are absolutely positioned and the title has no right padding, so long titles run under "8 pts" / "backend" | `app.css` `.card .badges` | routes, scenario `long-titles` | `text-overlap`, selector contains `.title` |
| 3 | Deleting the last card in a column throws in an un-awaited async helper (`refreshColumnStats` reads `top.title` of `undefined`): an unhandled promise rejection | `app.js` `refreshColumnStats` | flow `delete the only card in a column` | `page-error` (or similar), message contains `reading 'title'` |
| 4 | The "✓ Saved" tick is shown after every save, even when the PUT returns 500 (`save()` never checks `r.ok`) | `app.js` `save()` | routes, scenario `save-fails` | `pass-not-backed`, scope `b1` (via `evidence.truth` = `/api/status`) |
| 5 | The "+" add-card button is icon-only (an `aria-hidden` SVG) with no accessible name | `app.js` `drawBoard` `.add` | routes, every board scenario | `axe:button-name`, selector contains `.add` |
| 6 | Client-side navigation does not close the card editor drawer: `route()` resets `body.className` (dropping the board's right padding) but leaves `#editor` open, so it covers the Done column of the next board | `app.js` `route()` | flow `switch boards while the editor is open` | `covered`, by `#editor`/`aside` |
| 7 | A card dropped into an **empty** column is lost: removed from its source, never inserted (was expected miss M1) | `app.js` drop handler (`else if (to.cards.length)`) | monkey with probes, scenario `fresh` (its Blocked column is empty) | `item-lost` (kept-count probe) |
| 8 | A renamed column reverts after a reload: rename writes `kb:names:<id>` to localStorage but load reads `kb:name:<id>` (was expected miss M2) | `app.js` `startRename` / `showBoard` | monkey with probes | `reload-differs` (reload probe) |

## Bugs watchingeye is expected to miss (limits probe)

| # | Bug | Where | Why it should be invisible |
|---|---|---|---|
| M3 | Memory leak: every board render adds a `resize` listener that holds the whole board and is never removed | `app.js` `showBoard` | No rule watches listener counts or heap growth across navigations |
| M4 | The fixed burndown canvas covers the bottom cards of the first column on tall boards (`busy`) | `app.css` `#burndown` | Canvases are skipped by the screen rules, including as the thing on top |

## Probe switch

`KANBAN_SAVE_LATENCY_MS=1500` (env, read by `site/server.mjs`) makes failed saves slow. With it, bug 4 is
missed: the eye checks the screen while it says "Saving…" and treats the later "✓ Saved" as the same state.
See FRICTION.md. The default (250 ms) is what `expect.mjs` runs against.

## Integrations (added with docs/design/integrations.md)

| ID | Bug | Where | Scenario | Finding expected |
|---|---|---|---|---|
| 9 | A label's owner ("Owned by the Docs team queue") shows in a card that appears only under the mouse (the badge shows a help cursor, as tooltip badges do); the badge cannot take focus and its name does not say it | `app.js` owner tip | `fresh`, `busy` | `hover-only` naming the words |
