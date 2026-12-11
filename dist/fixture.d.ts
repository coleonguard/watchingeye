import { type App, type Eye, type Scenario } from './config.js';
import { type Looks } from './observe.js';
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
export declare function watchFixture<A extends App, S extends Scenario<A>>(eye: Eye<A, S> | Looks): {
    test: import("@playwright/test").TestType<import("@playwright/test").PlaywrightTestArgs & import("@playwright/test").PlaywrightTestOptions & EyeFixtures<A> & {
        eyeObserver: {
            snap: () => Promise<void>;
        } | null;
    }, import("@playwright/test").PlaywrightWorkerArgs & import("@playwright/test").PlaywrightWorkerOptions>;
    expect: import("@playwright/test").Expect<{}>;
};
