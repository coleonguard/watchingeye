# docs-site: planted bugs

The app is `site/server.mjs` (Lumen Docs): home, guide (`/docs`, sticky sidebar + table of contents), API reference, changelog, client-side search, 404. Locales via `?lang=en|de|ar` (also stored in a cookie); Arabic is `dir=rtl`. Each planted bug is marked `PLANTED` in the source.

Scenarios: `en`, `de`, `ar`, each visiting `/`, `/docs`, `/api`, `/changelog`, `/search`, `/nope` (404) and `/docs/?menu=open` (mobile menu open), at 375×812, 768×1024 and 1440×900. `en` is also driven by the monkey.

## Must be found

| # | Bug | Where | Expected finding |
|---|---|---|---|
| 1 | Quick links squeezed into fixed 52 px grid columns with `nowrap` at ≤480 px, so words run into each other | home `.quick`, 375 px | `text-overlap` `ul.quick` in `de` (secondary: `sideways-scroll` 7 px and `offscreen` on `/` in `de`) |
| 2 | Feature card titles `white-space:nowrap; overflow:hidden`, no ellipsis; "Versionsverwaltungsunterstützung" is cut | home `.card h3`, `de` | `clipped` `article.card > h3` in `de` |
| 3 | Leftover purple link colour `#A371F7` (theme forbids purple) | changelog `a.legacy` | `forbidden-colour` `a.legacy`, every locale (secondary: `pixels:purple`) |
| 4 | RTL override moves the callout padding but not the absolutely positioned icon (`left:14px`), and justified text runs under it | `/docs` `.callout .icon`, `ar` | `text-overlap` `span.icon` in `ar` |
| 5 | API table `table-layout:fixed` + `td code { white-space:nowrap }`: long signatures run over the Returns column | `/api` table | `text-overlap` `td > code`, every locale (secondary: `sideways-scroll` on `/api` at 375 and 768) |
| 6 | Open mobile menu is `position:fixed; top:0; z-index:5` under the sticky header (`z-index:10`), so its first link is hidden | `/docs/?menu=open` at 375 px | `covered` `nav#menu > a is under header.top`, every locale (secondary: `text-overlap` brand ⨯ menu link) |
| 7 | Hero image has no `alt` | home `img` | `axe:image-alt`, every locale |
| 8 | Changelog shows a sha256 checksum that cannot wrap | `/changelog`, 375 px | `sideways-scroll` on `/changelog` at 375 px, every locale |

## Expected misses (probe the library's limits)

| # | Bug | Why the eye should miss it |
|---|---|---|
| M1 | Sidebar link "Migrating from v1" goes to `/docs/migrate`, a 404 | Routes never follow links. (The monkey may click it: then it shows as a `low` `http-error`, attributed to the previous page.) |
| M2 | `.side a:hover { color: #2B3139 }`: hovered sidebar links ~1.3:1 contrast | No hover states are checked; axe sees the resting colour |
| M3 | German search placeholder is the raw message key `search.placeholder` | No rule knows about untranslated strings |
| M4 | Bug 1 in English: "Configure" runs 11 px into "Deploy" | Found in `de` (37 px overlap) but not `en`: the overlap threshold is too coarse (see FRICTION.md) |
| M5 | The same menu bug when the menu is opened by clicking "Menu" (monkey) | The click changes the DOM but not the path or title, so no new state is recorded (see FRICTION.md) |

## Integrations (added with docs/design/integrations.md)

| ID | Bug | Where | Scenario | Finding expected |
|---|---|---|---|---|
| 9 | The build-flow diagram's arrow caption ("offline") is drawn at 5 px | `FLOW` | all | `tiny-text` |
