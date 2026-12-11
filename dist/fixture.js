import { test as base } from '@playwright/test';
import { basename } from 'node:path';
import { launch, openUrl } from './apps.js';
import { flag } from './config.js';
import { observe } from './observe.js';
/**
 * A drop-in for `@playwright/test`'s `test`: when the eye is running (WATCHINGEYE=1, set by `sweepConfig`),
 * every page a test drives is observed (states, rules, axe, console). With `test.use({ scenario: 'name' })`
 * the test also gets the app started in that scenario (`app`, `paths`, `open`), its truth checks and its
 * expected errors; the page closes before the app stops. Outside a sweep it is plain Playwright (a named
 * scenario still starts the app, so the same spec runs in CI).
 */
export function watchFixture(eye) {
    const full = eye;
    const test = base.extend({
        scenario: [undefined, { option: true }],
        app: async ({ scenario }, use) => {
            if (!scenario) {
                await use(undefined);
                return;
            }
            const sc = full.scenarios?.find((x) => x.name === scenario);
            if (!sc)
                throw new Error(`no scenario named ${scenario} in this eye (has: ${(full.scenarios ?? []).map((x) => x.name).join(', ') || 'none'})`);
            const app = await launch(full, sc);
            try {
                await use(app);
            }
            finally {
                await app.close();
            }
        },
        paths: async ({ app, scenario }, use) => {
            const sc = full.scenarios?.find((x) => x.name === scenario);
            await use(app && sc ? await sc.setup(app) : []);
        },
        open: async ({ app, paths }, use) => {
            await use((path) => { if (!app)
                throw new Error('open() needs test.use({ scenario })'); return openUrl(app, path ?? paths[0] ?? '/'); });
        },
        // The page depends on the app, so it closes first: no "Failed to fetch" from a server already gone.
        // Teardown runs in reverse: the app was set up after the page, so it would stop first, under a page still
        // saving. Close the page here, while the app still answers.
        page: async ({ page, app: _app }, use) => { await use(page); await page.close().catch(() => undefined); },
        eyeObserver: [async ({ page, app, scenario }, use, info) => {
                if (!flag('WATCHINGEYE')) {
                    await use(null);
                    return;
                }
                const sc = full.scenarios?.find((x) => x.name === scenario);
                const truth = app && full.evidence?.truth ? () => full.evidence.truth(app) : undefined;
                const obs = await observe(page, eye, { scenario: `flow:${basename(info.file).replace(/\.(spec|test)\.[cm]?[jt]s$/, '')}`, test: info.title.slice(0, 80), maxStates: 40, truth, noPass: sc?.noPass, expected: sc?.expected });
                await use(obs);
                await obs.done();
            }, { auto: true }],
        snap: async ({ eyeObserver }, use) => { await use(async () => { await eyeObserver?.snap(); }); },
    });
    return { test, expect: base.expect };
}
