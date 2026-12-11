import { type App, type Eye, type Scenario } from './config.js';
import { type Looks } from './observe.js';
/**
 * A drop-in for `@playwright/test`'s `test`: when the eye is running (WATCHINGEYE=1, set by `sweepConfig`),
 * every page a test drives is observed (states, rules, axe, console). Hand-written specs, agent-written specs
 * and recorded flows all get the same checks; outside a sweep it is plain Playwright.
 */
export declare function watchFixture<A extends App, S extends Scenario<A>>(eye: Eye<A, S> | Looks): {
    test: import("@playwright/test").TestType<import("@playwright/test").PlaywrightTestArgs & import("@playwright/test").PlaywrightTestOptions & {
        eye: void;
    }, import("@playwright/test").PlaywrightWorkerArgs & import("@playwright/test").PlaywrightWorkerOptions>;
    expect: import("@playwright/test").Expect<{}>;
};
