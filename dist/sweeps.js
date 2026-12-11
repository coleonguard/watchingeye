import { test } from '@playwright/test';
import { existsSync, appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, openUrl } from './apps.js';
import { DEFAULT_VIEWPORTS, picked } from './config.js';
import { explorbotBin, qaAgentBin, runExplorbot, runQaAgent } from './crawlers.js';
import { keyboardWalk, monkey, openAndWait } from './drive.js';
import { record, runDir } from './findings.js';
import { observe } from './observe.js';
import { selftest } from './selftest.js';
/** The tag each kind of sweep puts in its titles; `sweepConfig` makes one Playwright project per tag. */
export const KINDS = ['selftest', 'routes', 'monkey', 'crawl'];
export const tag = (k) => `[${k}]`;
/**
 * Register every sweep for an app. Call it from one spec file (e.g. `sweeps/eye.sweep.ts`):
 * `sweep(eye)`. `sweepConfig` runs each kind as its own project.
 */
export function sweep(eye) {
    test.describe(tag('selftest'), () => selftest(eye));
    test.describe(tag('routes'), () => routes(eye));
    test.describe(tag('monkey'), () => monkeys(eye));
    test.describe(tag('crawl'), () => crawl(eye));
}
const truthFor = (eye, app) => (eye.evidence?.truth ? () => eye.evidence.truth(app) : undefined);
/** Every scenario, every page it names, at each width: screenshot, rules, axe, keyboard, baseline diff. */
export function routes(eye) {
    const viewports = eye.viewports ?? DEFAULT_VIEWPORTS;
    for (const sc of picked(eye.scenarios)) {
        test(`${sc.name}: ${sc.about}`, async ({ browser }) => {
            test.setTimeout(300_000);
            const app = await launch(eye, sc);
            try {
                const paths = await sc.setup(app);
                for (const vp of viewports) {
                    const ctx = await browser.newContext({ viewport: vp });
                    const page = await ctx.newPage();
                    const name = `routes@${vp.width}`;
                    const obs = await observe(page, eye, { scenario: sc.name, test: name, noPass: sc.noPass, baseline: true, truth: truthFor(eye, app), expected: sc.expected });
                    await openAndWait(page, openUrl(app, paths[0]), eye);
                    for (const p of paths) {
                        if (p !== paths[0])
                            await openAndWait(page, `${app.url}${p}`, eye);
                        await obs.snap();
                        await keyboardWalk(page, { scenario: sc.name, test: name });
                        await obs.snap();
                    }
                    // After the pages are open: stop the server and so on, then look again even if nothing seems to change.
                    if (sc.after && vp === viewports[viewports.length - 1]) {
                        await sc.after(app);
                        await page.waitForTimeout(4000);
                        await obs.snap(true);
                    }
                    await obs.done();
                    await ctx.close();
                }
            }
            finally {
                await app.close();
            }
        });
    }
}
/** Random driving under the observer: crashes, errors and states nobody scripted. Seeded, so replayable. */
export function monkeys(eye) {
    const steps = Number(process.env.WATCHINGEYE_MONKEY_STEPS ?? eye.monkey?.steps ?? 80);
    const seeds = process.env.WATCHINGEYE_SEEDS ? process.env.WATCHINGEYE_SEEDS.split(',').map(Number) : eye.monkey?.seeds ?? [1];
    for (const sc of picked(eye.scenarios)) {
        if (!sc.monkey)
            continue;
        for (const seed of seeds) {
            test(`monkey ${sc.name} seed ${seed}`, async ({ browser }) => {
                test.setTimeout(600_000);
                const app = await launch(eye, sc);
                try {
                    const paths = await sc.setup(app);
                    const ctx = await browser.newContext({ viewport: (eye.viewports ?? DEFAULT_VIEWPORTS)[0] });
                    const page = await ctx.newPage();
                    const obs = await observe(page, eye, { scenario: sc.name, test: `monkey#${seed}`, noPass: sc.noPass, maxStates: 80, axe: false, truth: truthFor(eye, app), expected: sc.expected });
                    await openAndWait(page, openUrl(app, paths[paths.length - 1]), eye);
                    mkdirSync(join(runDir(), 'monkey'), { recursive: true });
                    // Written as it goes, so a run that hangs still says what it last did.
                    const file = join(runDir(), 'monkey', `${sc.name}-${seed}.txt`);
                    writeFileSync(file, '');
                    await monkey(page, app.url, seed, steps, { avoid: eye.monkey?.avoid, words: eye.monkey?.words, onStep: (line) => appendFileSync(file, `${line}\n`) });
                    await obs.done();
                    await ctx.close();
                }
                finally {
                    await app.close();
                }
            });
        }
    }
}
/** Outside crawlers on the scenarios marked `crawl`: qa-agent when installed, Explorbot when installed and given a key. */
export function crawl(eye) {
    for (const sc of picked(eye.scenarios)) {
        if (!sc.crawl)
            continue;
        test(`qa-agent ${sc.name}`, async () => {
            test.skip(!existsSync(qaAgentBin()), `qa-agent is not installed at ${qaAgentBin()}: see the watchingeye README`);
            test.setTimeout(900_000);
            const app = await launch(eye, sc);
            try {
                const paths = await sc.setup(app);
                const found = await runQaAgent(paths.map((p) => openUrl(app, p)), join(runDir(), 'qa-agent', sc.name), sc.name, { instructions: eye.crawl?.qaAgent?.instructions ?? process.env.WATCHINGEYE_QA_INSTRUCTIONS, secrets: eye.secrets });
                for (const f of found)
                    record.finding(f);
            }
            finally {
                await app.close();
            }
        });
        test(`explorbot ${sc.name}`, async () => {
            test.skip(!existsSync(join(explorbotBin(), 'explorbot')), `Explorbot is not installed at ${explorbotBin()}: see the watchingeye README`);
            test.skip(!process.env.EXPLORBOT_AI_PROVIDER, 'Explorbot needs an AI provider key: set EXPLORBOT_AI_PROVIDER and its key (see the watchingeye README)');
            test.skip(!eye.crawl?.explorbot, 'This eye gives Explorbot no knowledge (crawl.explorbot.knowledge)');
            test.setTimeout(1_500_000);
            const app = await launch(eye, sc);
            try {
                const paths = await sc.setup(app);
                const found = await runExplorbot(paths[paths.length - 1], openUrl(app, '/'), app.url, join(runDir(), 'explorbot', sc.name), sc.name, eye.crawl.explorbot);
                for (const f of found)
                    record.finding(f);
            }
            finally {
                await app.close();
            }
        });
    }
}
