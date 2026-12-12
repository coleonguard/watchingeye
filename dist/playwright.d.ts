import type { PlaywrightTestConfig } from '@playwright/test';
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
    flows?: {
        testDir: string;
        use?: PlaywrightTestConfig['use'];
        testMatch?: string | RegExp | (string | RegExp)[];
        timeout?: number;
        expect?: PlaywrightTestConfig['expect'];
        fullyParallel?: boolean;
    };
    /** The report's heading. */
    title?: string;
    workers?: number;
    /** Merged into every project's `use`. */
    use?: PlaywrightTestConfig['use'];
};
/**
 * The Playwright config for a sweep: one project per kind (selftest, routes, monkey, crawl) plus `flows`,
 * the eye's reporter and teardown. Sets WATCHINGEYE and WATCHINGEYE_OUT for the workers.
 */
export declare function sweepConfig(o: SweepConfigOptions): PlaywrightTestConfig;
