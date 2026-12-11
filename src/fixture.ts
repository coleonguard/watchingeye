import { test as base } from '@playwright/test';
import { basename } from 'node:path';
import { launch, openUrl } from './apps.js';
import { flag, type App, type Eye, type Scenario } from './config.js';
import { type Looks, observe } from './observe.js';

export type EyeFixtures<A extends App> = {
  /** Name of one of the eye's scenarios: the app is started in it for this test (`test.use({ scenario })`). */
  scenario: string | undefined;
  /** The app started for the scenario, or undefined when the test names none. */
  app: A | undefined;
  /** The paths the scenario's setup returned. */
  paths: string[];
  /** The URL that opens a path in the app (default the scenario's first path), logged in. */
  open: (path?: string) => string;
  /** Check the screen as it is now, even if it never went quiet (no-op outside a sweep). */
  snap: () => Promise<void>;
};

/**
 * A drop-in for `@playwright/test`'s `test`: when the eye is running (WATCHINGEYE=1, set by `sweepConfig`),
 * every page a test drives is observed (states, rules, axe, console). With `test.use({ scenario: 'name' })`
 * the test also gets the app started in that scenario (`app`, `paths`, `open`), its truth checks and its
 * expected errors; the page closes before the app stops. Outside a sweep it is plain Playwright (a named
 * scenario still starts the app, so the same spec runs in CI).
 */
export function watchFixture<A extends App, S extends Scenario<A>>(eye: Eye<A, S> | Looks) {
  const full = eye as Partial<Eye<A, S>>;
  const test = base.extend<EyeFixtures<A> & { eyeObserver: { snap: () => Promise<void> } | null }>({
    scenario: [undefined, { option: true }],
    app: async ({ scenario }, use) => {
      if (!scenario) { await use(undefined); return; }
      const sc = full.scenarios?.find((x) => x.name === scenario);
      if (!sc) throw new Error(`no scenario named ${scenario} in this eye (has: ${(full.scenarios ?? []).map((x) => x.name).join(', ') || 'none'})`);
      const app = await launch(full as Eye<A, S>, sc);
      try { await use(app); } finally { await app.close(); }
    },
    paths: async ({ app, scenario }, use) => {
      const sc = full.scenarios?.find((x) => x.name === scenario);
      await use(app && sc ? await sc.setup(app) : []);
    },
    open: async ({ app, paths }, use) => {
      await use((path) => { if (!app) throw new Error('open() needs test.use({ scenario })'); return openUrl(app, path ?? paths[0] ?? '/'); });
    },
    // The page depends on the app, so it closes first: no "Failed to fetch" from a server already gone.
    // Teardown runs in reverse: the app was set up after the page, so it would stop first, under a page still
    // saving. Close the page here, while the app still answers.
    page: async ({ page, app: _app }, use) => { await use(page); await page.close().catch(() => undefined); },
    eyeObserver: [async ({ page, app, scenario }, use, info) => {
      if (!flag('WATCHINGEYE')) { await use(null); return; }
      const sc = full.scenarios?.find((x) => x.name === scenario);
      const truth = app && full.evidence?.truth ? () => full.evidence!.truth!(app) : undefined;
      const obs = await observe(page, eye, { scenario: `flow:${basename(info.file).replace(/\.(spec|test)\.[cm]?[jt]s$/, '')}`, test: info.title.slice(0, 80), maxStates: 40, truth, noPass: sc?.noPass, expected: sc?.expected });
      await use(obs);
      await obs.done();
    }, { auto: true }],
    snap: async ({ eyeObserver }, use) => { await use(async () => { await eyeObserver?.snap(); }); },
  });
  return { test, expect: base.expect };
}
