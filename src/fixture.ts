import { test as base } from '@playwright/test';
import { basename } from 'node:path';
import { flag, type App, type Eye, type Scenario } from './config.js';
import { type Looks, observe } from './observe.js';

/**
 * A drop-in for `@playwright/test`'s `test`: when the eye is running (WATCHINGEYE=1, set by `sweepConfig`),
 * every page a test drives is observed (states, rules, axe, console). Hand-written specs, agent-written specs
 * and recorded flows all get the same checks; outside a sweep it is plain Playwright.
 */
export function watchFixture<A extends App, S extends Scenario<A>>(eye: Eye<A, S> | Looks) {
  const test = base.extend<{ eye: void }>({
    eye: [async ({ page }, use, info) => {
      if (!flag('WATCHINGEYE')) { await use(); return; }
      const obs = await observe(page, eye, { scenario: `flow:${basename(info.file).replace(/\.(spec|test)\.[cm]?[jt]s$/, '')}`, test: info.title.slice(0, 80), maxStates: 40 });
      await use();
      await obs.done();
    }, { auto: true }],
  });
  return { test, expect: base.expect };
}
