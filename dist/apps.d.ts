import type { App, Eye, Scenario } from './config.js';
/** A port nothing is listening on right now. */
export declare function freePort(): Promise<number>;
/** Start the app for a scenario on a free port, and remember its process so teardown can stop it. */
export declare function launch<A extends App, S extends Scenario<A>>(eye: Eye<A, S>, scenario: S): Promise<A>;
/** The URL that opens a path logged in. */
export declare const openUrl: (app: App, path?: string) => string;
/**
 * Stop any app a killed test left running: only processes this eye started, and only if each pid still runs
 * the same command (pids get reused).
 */
export declare function stopStrays(): void;
