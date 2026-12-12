import { test } from '@playwright/test';
import { existsSync, appendFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { launch, openUrl } from './apps.js';
import { appReset } from './hook.js';
import { checkSpec } from './speccheck.js';
import { recordTape } from './tape.js';
import { DEFAULT_VIEWPORTS, flag, picked, scrub } from './config.js';
import { explorbotBin, qaAgentBin, runExplorbot, runQaAgent } from './crawlers.js';
import { hoverWalk, keyboardWalk, monkey, openAndWait, readyAgain } from './drive.js';
import { Prober } from './probes.js';
import { Graph } from './coverage.js';
import { findings, record, runDir, stableId } from './findings.js';
import { play, reproduce, shrink, specFor } from './replay.js';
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
    // `watchingeye probe` runs one check: at one width, with only that check.
    const only = process.env.WATCHINGEYE_ONLY;
    const viewports = only ? (eye.viewports ?? DEFAULT_VIEWPORTS).slice(0, 1) : eye.viewports ?? DEFAULT_VIEWPORTS;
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
                    const obs = await observe(page, eye, { scenario: sc.name, test: name, noPass: sc.noPass, baseline: !only, truth: truthFor(eye, app), expected: sc.expected, ...(only && only !== 'axe' ? { axe: false } : {}) });
                    await openAndWait(page, openUrl(app, paths[0]), eye);
                    for (const p of paths) {
                        if (p !== paths[0])
                            await openAndWait(page, `${app.url}${p}`, eye);
                        await obs.snap();
                        if (!only || only === 'keys') {
                            await keyboardWalk(page, { scenario: sc.name, test: name });
                            await obs.snap();
                        }
                        // Words shown only on hover must be reachable by keyboard (once per page, at the first width).
                        if (vp === viewports[0] && eye.hover !== false && (!only || only === 'hover')) {
                            await hoverWalk(page, { scenario: sc.name, test: name }, eye.hover?.max ?? 40, (eye.tipAttrs ?? ['data-tip', 'title']).filter((a) => a !== 'aria-label'));
                            await obs.snap();
                        }
                    }
                    if (eye.discover && vp === viewports[0] && !only)
                        await discover(page, app, paths, eye, { scenario: sc.name, test: name }, obs);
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
                let stopped = false;
                const stop = async () => { if (!stopped) {
                    stopped = true;
                    await app.close();
                } };
                try {
                    const paths = await sc.setup(app);
                    const ctx = await browser.newContext({ viewport: (eye.viewports ?? DEFAULT_VIEWPORTS)[0] });
                    const page = await ctx.newPage();
                    const obs = await observe(page, eye, { scenario: sc.name, test: `monkey#${seed}`, noPass: sc.noPass, maxStates: 80, axe: false, truth: truthFor(eye, app), expected: sc.expected });
                    // Everything the page is told, so a replay that does not show the problem live can replay the run itself.
                    const rec = await recordTape(page);
                    // The first path, as the docs say: scenarios list the main screen first. The app's own state starts fresh
                    // (watchingeye/app), as it will in every replay.
                    await openAndWait(page, openUrl(app, paths[0]), eye);
                    if (await appReset(page))
                        await openAndWait(page, openUrl(app, paths[0]), eye);
                    mkdirSync(join(runDir(), 'monkey'), { recursive: true });
                    // Written as it goes, so a run that hangs still says what it last did.
                    const file = join(runDir(), 'monkey', `${sc.name}-${seed}.txt`);
                    writeFileSync(file, '');
                    const did = [];
                    const base = { scenario: sc.name, test: `monkey#${seed}` };
                    const graph = new Graph();
                    const probe = new Prober(page, (f) => record.finding({ ...base, ...f }), () => readyAgain(page, eye), eye.secrets);
                    probe.idle = () => obs.idle();
                    await monkey(page, app.url, seed, steps, { avoid: eye.monkey?.avoid, words: eye.monkey?.words, base, home: openUrl(app, paths[0]), onStep: (line) => appendFileSync(file, `${line}\n`), steps: did, probe, probes: { ...eye.probes, ...sc.probes }, graph });
                    mkdirSync(join(runDir(), 'coverage'), { recursive: true });
                    writeFileSync(join(runDir(), 'coverage', `${sc.name}-${seed}.json`), JSON.stringify({ scenario: sc.name, ...graph.toJSON() }));
                    await obs.done();
                    const tape = rec.tape();
                    mkdirSync(join(runDir(), 'tapes'), { recursive: true });
                    writeFileSync(join(runDir(), 'tapes', `${sc.name}-${seed}.json`), JSON.stringify(tape));
                    await ctx.close();
                    await stop();
                    const sh = eye.monkey?.shrink;
                    if (sh !== false && !flag('WATCHINGEYE_NO_SHRINK')) {
                        const budget = { max: sh?.max ?? 3, replays: sh?.replays ?? 40, seconds: sh?.seconds ?? 120, parallel: sh?.parallel ?? 3 };
                        test.setTimeout(600_000 + budget.max * (budget.seconds + 30) * 1000);
                        await shrinkFound(browser, eye, sc, `monkey#${seed}`, did, budget, tape);
                    }
                }
                finally {
                    await stop();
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
/** Follow same-origin links from the listed pages, breadth first: each new page is checked, and a link that fails is a broken-link. */
async function discover(page, app, listed, eye, base, obs) {
    const o = typeof eye.discover === 'object' ? eye.discover : {};
    const max = o.max ?? 20;
    const origin = new URL(app.url).origin;
    const key = (u) => { const q = new URLSearchParams(); for (const k of o.keep ?? []) {
        const v = u.searchParams.get(k);
        if (v !== null)
            q.set(k, v);
    } return u.pathname + (q.size ? `?${q}` : ''); };
    const done = new Set(listed.map((p) => key(new URL(p, origin))));
    const queue = [];
    const collect = async (from) => {
        const hrefs = await page.$$eval('a[href]', (as) => as.filter((a) => !a.hasAttribute('download')).map((a) => a.href)).catch(() => []);
        for (const h of hrefs) {
            const u = new URL(h);
            if (u.origin !== origin)
                continue;
            const k = key(u);
            if (!done.has(k)) {
                done.add(k);
                queue.push({ path: k, from });
            }
        }
    };
    for (const p of listed) {
        await openAndWait(page, openUrl(app, p), eye);
        await collect(p);
    }
    let visited = 0;
    while (queue.length && visited < max) {
        const { path, from } = queue.shift();
        visited++;
        const res = await page.goto(openUrl(app, path)).catch(() => null);
        if (!res || res.status() >= 400) {
            record.finding({ ...base, source: 'routes', kind: 'broken-link', severity: 'medium', url: scrub(from, eye.secrets), selector: `a[href="${path}"]`, message: `${from} links to ${path}, which answers ${res ? res.status() : 'nothing'}` });
            continue;
        }
        if (eye.ready)
            await eye.ready(page, page.url()).catch(() => undefined);
        await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
        await obs.snap();
        await collect(path);
    }
    // Back where the scenario left off, so its `after` (stop the server, …) acts on the page it expects.
    await openAndWait(page, openUrl(app, listed[0]), eye);
}
/**
 * Shrink each problem the monkey found (worst first, up to `max`) to the fewest steps that still show it, by
 * replaying subsets in a fresh app (ddmin), and write a Playwright spec that fails while it is there.
 */
async function shrinkFound(browser, eye, sc, testName, steps, budget, tape) {
    const RANK = { high: 0, medium: 1, low: 2, info: 3 };
    const mine = findings().filter((f) => f.scenario === sc.name && f.test === testName && (f.severity === 'high' || f.severity === 'medium') && f.kind !== 'page-unresponsive');
    const first = new Map();
    for (const f of mine) {
        const id = stableId(f);
        const had = first.get(id);
        if (!had || (f.at ?? 0) < (had.at ?? 0))
            first.set(id, f);
    }
    // What showed before any step, the route sweep already reaches: shrink only what took steps to find.
    const picks = [...first.entries()].filter(([, f]) => steps.some((s) => (s.at ?? 0) < (f.at ?? 0))).sort(([, a], [, b]) => RANK[a.severity] - RANK[b.severity] || (a.at ?? 0) - (b.at ?? 0)).slice(0, budget.max);
    const dir = join(runDir(), 'repro');
    mkdirSync(dir, { recursive: true });
    // So `npx playwright test -c <out>/run/repro` runs the specs where they are.
    writeFileSync(join(dir, 'playwright.config.ts'), "export default { testDir: '.', timeout: 120_000, workers: 1 };\n");
    const vp = (eye.viewports ?? DEFAULT_VIEWPORTS)[0];
    // With a reset and `reuse`, one app serves every replay, reset in between: one replay at a time.
    const shared = eye.reuse && eye.reset ? await launch(eye, sc) : undefined;
    const parallel = shared ? 1 : budget.parallel;
    try {
        for (const [id, f] of picks) {
            const prefix = steps.filter((s) => (s.at ?? 0) < (f.at ?? Infinity));
            let deadline = Date.now() + budget.seconds * 1000;
            let replays = 0;
            let onTape = false;
            // A slow replay (for findings that need time) waits longer between steps and for each control.
            const shows = async (xs, slow) => {
                if (Date.now() > deadline)
                    return false;
                replays++;
                const ctx = await browser.newContext({ viewport: vp });
                try {
                    const page = await ctx.newPage();
                    const r = await reproduce(page, eye, { scenario: sc.name, ...(shared ? { app: shared } : {}), ...(onTape && tape ? { tape } : {}) });
                    await play(page, xs, slow ? 4000 : 1500, r.add, slow ? 600 : 150, r.probe);
                    await page.waitForTimeout(slow ? 1500 : 400);
                    return (await r.found()).some((g) => stableId(g) === id);
                }
                catch {
                    return false;
                }
                finally {
                    await ctx.close();
                }
            };
            const rec = { id, kind: f.kind, scenario: sc.name, reproduced: false, from: prefix.length, steps: prefix.length, replays: 0, message: f.message, ...(f.selector ? { selector: f.selector } : {}), prefix };
            let small = await shrink(prefix, shows, { replays: budget.replays, parallel });
            // Not shown live (the world moved on: time, the server's state): replay the recorded run itself.
            if (!small.reproduced && tape) {
                onTape = true;
                deadline = Date.now() + budget.seconds * 1000;
                small = await shrink(prefix, shows, { replays: budget.replays, parallel });
            }
            if (small.reproduced) {
                const minimal = small.items.map(({ at: _a, ...s }) => s);
                const rel = eye.file ? relative(dir, eye.file).replace(/\\/g, '/') : undefined;
                const spec = join(dir, `${id}.spec.ts`);
                if (onTape && tape)
                    writeFileSync(join(dir, `${id}.tape.json`), JSON.stringify(tape));
                writeFileSync(spec, specFor({ id, kind: f.kind, message: f.message, scenario: sc.name, steps: minimal, eyeImport: rel ? (rel.startsWith('.') ? rel : `./${rel}`) : undefined, replays, from: prefix.length, slow: small.slow, ...(onTape ? { tape: `${id}.tape.json` } : {}) }));
                Object.assign(rec, { reproduced: true, steps: minimal.length, spec, slow: small.slow, mode: onTape ? 'tape' : 'live' });
                // A spec that does not compile is no regression test: keep it aside and say why.
                const errors = await checkSpec(spec);
                if (errors.length) {
                    const broken = spec.replace(/\.spec\.ts$/, '.broken.ts');
                    renameSync(spec, broken);
                    Object.assign(rec, { spec: broken, broken: errors });
                }
            }
            rec.replays = replays;
            writeFileSync(join(dir, `${id}.json`), JSON.stringify(rec, null, 2));
        }
    }
    finally {
        await shared?.close();
    }
}
