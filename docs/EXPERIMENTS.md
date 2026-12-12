# What each tool contributed

watchingeye was built inside [Copperline](https://github.com/Slightly-Autonomous/copperline), a local studio where a
person and an AI agent design circuit boards, and extracted once it worked. These are the first runs on
Copperline's UI (2026-12-10). Each tool is listed with:
- what it caught that no other tool did;
- what it got wrong;
- how the eye uses it now.

| Tool | Unique real catches | False alarms seen | How it is used |
|---|---|---|---|
| **Own screen rules** (`src/inpage.ts`) | Board page JS crash (focus before Pixi was ready). Results strip squeezed to nothing at 1024 px, then a grey block after the fix. Long names breaking the top bar. Comment button covering Run in a split pane. Long words overflowing comments. Cut text with no hover tip. | Text "overlapping" when it was scrolled away or line-clamped. Crossfading copies. A menu over page text. Pass marks flagged in states where checks had really run. All fixed in the checker, each with a self-test case. | Every new state. This is the core. |
| **API truth check** | Not needed yet, but it removed the false pass-mark alarms. Each green mark is matched to a fresh pass from the app's own API. | none | Every state, when the eye has `evidence.truth`. |
| **axe-core** | Result cells named by an `aria-label` that dropped their visible number (WCAG 2.5.3, on every board). Results drawer not keyboard-scrollable. Small Pin/Remove targets (2.2 target-size). Missing top heading. | none | Every state, tags A/AA through 2.2. |
| **Seeded monkey** | The board crash showed up first here (racing focus and navigation). HTTP 400/409 paths, all low and expected. | none after the expected-error filter | `board`, `crowded`, `busy`; 3 seeds in a full run. |
| **Keyboard walk** | none so far | The composer's focus mark (a border colour behind a transition) was missed at first. Fixed by comparing focused and blurred styles with transitions off. | Every page. |
| **qa-agent** (MIT) | The composer labelled only by its placeholder (axe missed it). Small targets. Missing h1. | WebGL driver warnings reported as console errors. `meter` called an invalid role (it is valid ARIA 1.2). A cancelled request counted as failed. Its 44 px target rule is AAA. Filtered or lowered in `fromQa` (`src/crawlers.ts`). | `crawl` on `board`, `crowded`, `busy`. |
| **Existing e2e through the fixture** | Same axe finding in states only reachable by a flow: drawers, 3D view, split schematic. | none | `flows`: every e2e spec observes for free. |
| **Playwright test agents** | Installed and working: the test MCP server runs the scenario seed and returns the board snapshot. | n/a | Planner/generator/healer in the app's `.claude/agents`. They need a Claude Code session with the project's `playwright-test` MCP server approved. The old local `claude` CLI (an API key with no credit) could not run them headless. |
| **Explorbot** (ELv2) | Not run yet: it needs an AI provider key. | n/a | `crawl` skips it and says why. Install with `bin/setup-tools.sh explorbot`. |
| **Open-QA** | Left out: its visual-regression agent does not compare images. | | |
| **Fresh reviewer agent** | Found what no rule could, each checked against the screenshots. The header says "sweep-agent · working" while the composer says "No agent listening". An empty board (0 parts, no outline) shows DRC "0 issues · pass". The board switcher and the Connect popover can be open together, covering Accept/Reject. Long project names wrap to two lines on dashboard cards. "Zürich" becomes the board slug "Z-rich". An empty board shows raw errors ("expected one .kicad_sch, found 0"). | It said the gone scenario looks live. That screen was captured *before* the studio stopped; after the stop the UI correctly says "Studio offline" with every check unknown. That exposed a sweep gap: the after-stop screen looked unchanged to the observer and was never checked. Now fixed: the capture is forced, and every pass mark counts as unbacked when the studio is unreachable. It also said the stale scenario overstates DRC: by design, checks re-run after every change, so that pass was fresh. And it called the antenna's copper-coloured dots orange. | After each sweep, on the contact sheets only. Its claims are verified before anything is changed. |

## How they combine

1. **Deterministic first.** States are seeded through the API. The rules, axe and the truth check run on every new screen and cost nothing per feature. Most bugs came from here.
2. **Breadth from drivers, not new checks.** The monkey, keyboard walk, e2e flows and, later, agent-written tests reach more states. The same observer judges all of them, so each driver adds coverage without adding rules.
3. **Outside crawlers as second opinions.** qa-agent and Explorbot find what our rules lack (placeholder-only labels). Their noise is filtered once, in code, after the other tools show it is wrong.
4. **Judgement last.** A fresh agent looks only at the contact sheets. It answers "is this confusing or ugly?", which no rule can.
5. **Every finding ends in code.**
   - A real bug gets a unit or e2e test.
   - A false alarm gets a checker fix plus a self-test case.

   So the next run is quieter and still trustworthy.

## What happened to the reviewer's findings

All six were real and are fixed in Copperline (commit f87245a), each with a test:
- the composer now says the agent is working;
- an empty board's DRC is unknown, not pass;
- the Connect panel closes on an outside press;
- long names keep to one line, with the full name on hover;
- board names keep their accents;
- an empty board says it has no schematic yet.
