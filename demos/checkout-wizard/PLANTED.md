# checkout-wizard: planted bugs

The app (`site/server.mjs`) is a 4-step checkout: cart → address → payment → review → done. Each bug is marked
`BUG (planted)` or `BUG (expected miss)` in the source. `expect.mjs` checks this table against
`.watchingeye/run/findings.json`.

## Bugs watchingeye should catch

| id | Bug | Where | Reached by | Finding expected |
|---|---|---|---|---|
| P1 | The cookie banner (fixed, z-index 10) sits on top of the fixed action bar, hiding "Continue"/"Back"/"Place order" until a choice is made | every page, `.cookie` over `.actions` | routes, every scenario | `covered`, message names `cookie-…`, selector `button#next` (also `#place`, `div.actions > button`) |
| P2 | Hand-rolled confirm-remove "modal": a plain `div`, no backdrop, nothing inert; quantity inputs sit visibly under it and stay reachable | `/cart?confirm=1` (or press Remove) | routes (`full`), monkey | `covered`, selector `input#q0`/`input#q1`, message names `dlg-…` |
| P3 | "Name on card" has no label: only an unassociated `<p>` above it | `/payment`, `#card-name` | routes (`full`, `declined`) | `axe:label`, selector `#card-name` |
| P4 | The postal-code formatter does `value.trim().match(/\d+/g)[0]`; whitespace, letters or emoji throw | `/address`, `#postal` input handler | monkey (`full`) typing `"   "`, `"Zürich "`, `"R1"`… | `page-error`, message `Cannot read properties of null (reading '0')` |
| P5 | Cart rows have a fixed height with absolutely placed name and price; a long name wraps onto the price | `/cart`, `.row .name` over `.row .price` | routes (`long-names`) | `text-overlap`, selector `span.name ⨯ … span.price` |
| P6 | Address autosave shows "✓ Address saved" in the pass colour without checking the response; the server answered 500 | `/address`, `#save-state` | routes (`save-fails`), with `evidence.truth` = `/api/truth` | `pass-not-backed`, scenario `save-fails`, selector `span#save-state` |
| P7 | Closing the confirm-remove dialog ("Keep it", Escape) drops focus to `<body>` instead of the Remove button that opened it (was expected miss M1) | `/cart` | monkey with probes (`full`) | `focus-lost` (focus-return probe) |
| P8 | "Place order" is never disabled while the request runs; a double click places two orders (was expected miss M2) | `/review` | monkey with `probes.submit: /place order/i` (`full`) | `double-submit` on `/api/order` |

## Bugs I expect watchingeye to miss

| id | Bug | Where | Why I expect a miss |
|---|---|---|---|
| M3 | Same dialog as P2 but claiming `role="dialog" aria-modal="true"`, still with no backdrop and nothing inert | scenario `aria-modal`, `/cart?confirm=1&modal=aria` | Found while building: `covered` treats an aria-modal dialog as legitimately covering everything under it, without checking the page is really blocked. |

## Real bugs found that I did not plant

| Bug | Finding | What I did |
|---|---|---|
| Two toasts drawn on top of each other after quick quantity changes | `text-overlap "Saved" / "Saved"` (monkey) | Fixed in the app: toasts stack in a flex column. |

## Integrations (added with docs/design/integrations.md)

| ID | Bug | Where | Scenario | Finding expected |
|---|---|---|---|---|
| P9 | The toast stack is placed from the left of a fixed slot and toasts do not wrap: the review page's long toast runs past the right edge and the page scrolls sideways | `#toasts` CSS, `review()` | `full`, `long-names` | `sideways-scroll` naming `div.toast` as what sticks out |
