# watchingeye

Agentic UI testing for web apps. It puts your app in seeded states and drives it every way it can. Every screen it reaches gets the same checks, against rules nobody writes per feature. The output is one merged report, plus contact sheets that a reviewer agent reads.

It exists so that an AI agent can change a UI and check its own work, and the person doesn't have to catch what broke.

It combines:
- its own screen rules;
- [axe-core](https://github.com/dequelabs/axe-core);
- your app's own API, as the ground truth for every "pass" on screen;
- seeded random driving and a keyboard walk;
- your existing Playwright specs;
- [Playwright's test agents](https://playwright.dev/docs/test-agents);
- the outside crawlers [qa-agent](https://github.com/billrichards/qa-agent) and [Explorbot](https://github.com/testomatio/explorbot).

## What every screen is checked for

The observer screenshots and checks each page whenever it goes quiet in a state it hasn't seen before. It doesn't matter who is driving.

| Rule | Finding |
|---|---|
| A control with something else on top of it; a tip over an open menu | `covered` |
| Text cut off with no ellipsis; cut with an ellipsis and no hover tip | `clipped`, `truncated` |
| Words drawn over other words | `text-overlap` |
| Controls outside the window; the page scrolling sideways | `offscreen`, `sideways-scroll` |
| A colour outside the theme, in the DOM and in canvas pixels | `off-palette`, `forbidden-colour` |
| A pass mark the app's API doesn't back: read just before and just after the screenshot | `pass-not-backed` |
| A pass mark where nothing has evidence yet, or while the app can't be reached | `pass-without-evidence` |
| Broken images, console errors, page errors, failed requests, HTTP errors | `broken-image`, `console-error`, … |
| WCAG A/AA through 2.2, plus one top-level heading per page | `axe:*` |
| Tab stops off screen, or with no visible focus mark | `focus-hidden`, `focus-unmarked` |
| A page that stops answering while being checked | `page-unresponsive` |
| A screen that changed since its accepted baseline | `visual-change` |

The self-test plants one bug per rule on a page drawn in your theme. Every rule must catch its bug, or a quiet sweep means nothing. It runs first, in every sweep.

## Use it

Add it as a dev dependency:

```bash
pnpm add -D github:coleonguard/watchingeye @playwright/test
```

Then describe your app in one file. Everything app-specific lives there, and the engine has no knowledge of your app beyond it.

```ts
// eye.config.ts
import { defineEye } from 'watchingeye';

export default defineEye({
  name: 'My app',
  // A fresh copy of the app for one scenario: a real server on its own data, never a mock.
  async start(port, scenario) {
    const server = await startMyServer({ port, seed: scenario.name });
    return { url: `http://127.0.0.1:${port}`, pid: server.pid, open: (p = '/') => `http://127.0.0.1:${port}${p}`,
      kill: () => server.stop(), close: () => server.stopAndClean() };
  },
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
  monkey: { avoid: /delete|export|pay/i },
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

Outside a sweep it is plain Playwright.

### Output

The output goes to `out`. Each run replaces the last one.

- `run/report.md`: every problem, worst first, with the tools that saw it and its screenshot;
- `run/findings.json`: the same as data;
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

## Review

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
```

`dist/` is committed so that a git dependency works without a build step. CI checks that it matches `src/`.

[docs/EXPERIMENTS.md](docs/EXPERIMENTS.md) records what each tool caught on the first app it was used on, and how the tools combine.

## License

Apache-2.0.
