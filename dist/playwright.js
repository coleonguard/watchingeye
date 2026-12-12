import { writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KINDS, tag } from './sweeps.js';
// The reporter and teardown beside this file, .js when built and .ts when run from source.
const here = (name) => fileURLToPath(new URL(`./${name}${extname(fileURLToPath(import.meta.url))}`, import.meta.url));
const literal = (s) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
/**
 * The Playwright config for a sweep: one project per kind (selftest, routes, monkey, crawl) plus `flows`,
 * the eye's reporter and teardown. Sets WATCHINGEYE and WATCHINGEYE_OUT for the workers.
 */
export function sweepConfig(o) {
    process.env.WATCHINGEYE = '1';
    process.env.WATCHINGEYE_OUT = resolve(o.out);
    // The CLI asks a config where its output goes (`playwright test --list` with this set).
    if (process.env.WATCHINGEYE_WHERE)
        writeFileSync(process.env.WATCHINGEYE_WHERE, resolve(o.out));
    if (o.title)
        process.env.WATCHINGEYE_TITLE = o.title;
    return {
        timeout: 600_000,
        // Each seed, scenario and flow is its own test: run them side by side, not one file at a time.
        fullyParallel: true,
        workers: Number(process.env.WATCHINGEYE_WORKERS ?? o.workers ?? 3),
        reporter: [['list'], [here('reporter'), { title: o.title }]],
        globalSetup: here('setup'),
        globalTeardown: here('teardown'),
        // Software WebGL, so canvases draw the same on every machine.
        use: { launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }, ...o.use },
        projects: [
            ...KINDS.map((k) => ({ name: k, testDir: o.sweeps, testMatch: o.match ?? '**/*.sweep.ts', grep: literal(tag(k)) })),
            ...(o.flows ? [{ name: 'flows', testDir: o.flows.testDir, timeout: o.flows.timeout ?? 60_000, fullyParallel: o.flows.fullyParallel ?? false, ...(o.flows.expect ? { expect: o.flows.expect } : {}), ...(o.flows.testMatch ? { testMatch: o.flows.testMatch } : {}), use: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...o.flows.use } }] : []),
        ],
    };
}
