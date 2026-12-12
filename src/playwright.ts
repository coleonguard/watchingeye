import { writeFileSync } from 'node:fs';
import type { PlaywrightTestConfig } from '@playwright/test';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KINDS, tag } from './sweeps.js';

export type SweepConfigOptions = {
  /** Where the eye writes (keep it out of git). Relative paths are from the working directory: prefer absolute. */
  out: string;
  /** The folder with the spec file that calls `sweep(eye)`. */
  sweeps: string;
  /** Which files in it (default every *.sweep.ts). */
  match?: string | RegExp | (string | RegExp)[];
  /**
   * The app's own end-to-end specs, run under the eye through `watchFixture`. `timeout` per test (default 60 s).
   * Their tests run file by file, as the specs were written (a beforeAll server on a fixed port runs once per
   * file); `fullyParallel: true` splits a file's tests across workers. Give `timeout` and `expect` as the app's own
   * e2e config has them: the specs were written for those waits.
   */
  flows?: { testDir: string; use?: PlaywrightTestConfig['use']; testMatch?: string | RegExp | (string | RegExp)[]; timeout?: number; expect?: PlaywrightTestConfig['expect']; fullyParallel?: boolean };
  /** The report's heading. */
  title?: string;
  workers?: number;
  /** Merged into every project's `use`. */
  use?: PlaywrightTestConfig['use'];
};

// The reporter and teardown beside this file, .js when built and .ts when run from source.
const here = (name: string) => fileURLToPath(new URL(`./${name}${extname(fileURLToPath(import.meta.url))}`, import.meta.url));
const literal = (s: string) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

/**
 * The Playwright config for a sweep: one project per kind (selftest, routes, monkey, crawl) plus `flows`,
 * the eye's reporter and teardown. Sets WATCHINGEYE and WATCHINGEYE_OUT for the workers.
 */
export function sweepConfig(o: SweepConfigOptions): PlaywrightTestConfig {
  process.env.WATCHINGEYE = '1';
  process.env.WATCHINGEYE_OUT = resolve(o.out);
  // The CLI asks a config where its output goes (`playwright test --list` with this set).
  if (process.env.WATCHINGEYE_WHERE) writeFileSync(process.env.WATCHINGEYE_WHERE, resolve(o.out));
  if (o.title) process.env.WATCHINGEYE_TITLE = o.title;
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
