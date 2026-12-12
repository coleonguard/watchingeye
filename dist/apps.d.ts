import type { App, Eye, Scenario } from './config.js';
/** A port nothing is listening on right now. */
export declare function freePort(): Promise<number>;
/**
 * Wait until every listed TCP and UDP port can be bound (a stopped app may hold a UDP port for a moment after its
 * HTTP port is gone). True when they are all free within `timeout_ms`.
 */
export declare function portsFree(tcp: number[], udp?: number[], timeout_ms?: number): Promise<boolean>;
/** Start the app for a scenario on a free port, and remember its process so teardown can stop it. */
export declare function launch<A extends App, S extends Scenario<A>>(eye: Eye<A, S>, scenario: S): Promise<A>;
/**
 * Put a running app back to a fresh state through the eye's `reset`: a path is POSTed to the app (or a full URL
 * is), a function is called with the app. Does nothing when the eye has no reset.
 */
export declare function resetApp<A extends App>(eye: {
    reset?: string | ((app: A) => Promise<void>);
}, app: A): Promise<void>;
/** The URL that opens a path logged in. */
export declare const openUrl: (app: App, path?: string) => string;
/**
 * Stop any app a killed test left running: only processes this eye started, and only if each pid still runs
 * the same command (pids get reused).
 */
export declare function stopStrays(): void;
export type StartProcessOptions = {
    /** The program, e.g. process.execPath for node, or 'npm'. */
    command: string;
    args?: string[];
    /** The port the app will listen on (pass the one start() was given). */
    port: number;
    /** Path that answers once the app is ready (default '/'): any HTTP status counts as answering. */
    ready?: string;
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    /** How long to wait for the app to answer (default 30 s). */
    timeout_ms?: number;
    /** UDP ports the app binds (CoAP, say): waited for until free before it starts, like its TCP port. */
    udp?: number[];
    /** Start again an app that exits before it answers, this many times (default 2). */
    retries?: number;
};
/**
 * Start an app as a child process for `Eye.start`: waits until http://127.0.0.1:<port><ready> answers, fails
 * with the process's output if it exits first or never answers, and returns an App whose `kill` and `close`
 * stop it. A scenario's `after` can call `app.kill()` to take the server away mid-test.
 */
export declare function startProcess(o: StartProcessOptions): Promise<App>;
