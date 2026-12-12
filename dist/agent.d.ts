import type { Merged } from './findings.js';
export declare const PROBES: readonly ["screen", "keys", "hover", "axe", "monkey"];
/** The Playwright projects and environment for one quick check (`watchingeye probe`). */
export declare function probeRun(check: string, o: {
    scenario?: string;
    seed?: number;
    steps?: number;
}): {
    projects: string[];
    env: Record<string, string>;
};
/**
 * The verbs an agent (or a person) drives watchingeye with, from outside: sweep, findings, show, replay and
 * verify. Shared by the CLI and the MCP server. No model runs in here: it reads the run directory and runs
 * Playwright.
 */
/** Runs `playwright test` with these arguments and extra environment; the exit status and what it printed. */
export type Runner = (args: string[], env: Record<string, string>) => Promise<{
    status: number;
    output: string;
}>;
/** The default runner: `npx playwright test …`, output collected (never on stdout: MCP speaks there). */
export declare const playwright: Runner;
declare const RANK: {
    readonly high: 0;
    readonly medium: 1;
    readonly low: 2;
    readonly info: 3;
};
type Severity = keyof typeof RANK;
type Repro = {
    id: string;
    reproduced: boolean;
    from: number;
    steps: number;
    replays: number;
    spec?: string;
    slow?: boolean;
    mode?: 'live' | 'tape';
    broken?: string[];
};
export declare class Agent {
    private o;
    private run;
    constructor(o: {
        out: string;
        config: string;
    }, run?: Runner);
    private dir;
    private read;
    private reached;
    /** The last run's problems, worst first; `new` keeps those new or back again since the run before. */
    findings(q?: {
        new?: boolean;
        severity?: Severity;
        kind?: string;
    }): Merged[];
    /** One problem: what it is, its screenshot, and how it replays. */
    show(id: string): {
        finding: Merged;
        screenshot: string | undefined;
        replay: Repro | null;
    } | null;
    /** Sweep (some scenarios, some kinds). Exit 0 nothing new above low, 1 something new above low, 2 the run broke. */
    sweep(q: {
        scenarios?: string[];
        kinds?: string[];
        noShrink?: boolean;
        env?: Record<string, string>;
    }): Promise<{
        output?: string | undefined;
        exit: number;
        new: string[];
        total: number;
    }>;
    /** One check in one scenario, at one width, no shrinking: the findings it made. */
    probe(check: string, o: {
        scenario?: string;
        seed?: number;
        steps?: number;
    }): Promise<{
        output?: string | undefined;
        exit: number;
        findings: Merged[];
    }>;
    /**
     * A draft style spec from what the app uses: a route sweep that measures type, spacing, radius and colour on
     * every screen, rolled up into scales, with the rare values listed as outliers.
     */
    inferStyle(q?: {
        scenarios?: string[];
    }): Promise<{
        exit: number;
        hint: string;
        output: string | undefined;
        screens?: undefined;
        spec?: undefined;
        outliers?: undefined;
        yaml?: undefined;
    } | {
        exit: number;
        screens: number;
        spec: import("./style.js").StyleSpec;
        outliers: string[];
        yaml: string;
        hint?: undefined;
        output?: undefined;
    }>;
    /** Run a problem's replay spec: `shows` when the spec fails (it fails while the problem is there). */
    replay(id: string): Promise<{
        id: string;
        status: "no-replay";
        exit: number;
        hint: string;
        spec?: undefined;
        steps?: undefined;
        output?: undefined;
    } | {
        id: string;
        status: "gone";
        exit: number;
        spec: string;
        steps: number;
        hint?: undefined;
        output?: undefined;
    } | {
        id: string;
        status: "shows" | "broken";
        exit: number;
        spec: string;
        steps: number;
        output: string;
        hint?: undefined;
    }>;
    /**
     * The run folder may sit outside the package that has Playwright (a monorepo root, with pnpm's strict
     * node_modules): give the replay folder the config's node_modules, so its specs' imports resolve.
     */
    private linkModules;
    /**
     * Is it fixed? With a replay spec, run it. Without, sweep the scenarios it showed in and look for it; gone only
     * if its pages were reached. Exit 0 gone, 1 still there, 2 not checked (or unknown id).
     */
    verify(id: string): Promise<{
        id: string;
        status: "gone";
        exit: number;
        by: "replay";
        spec: string;
        output?: undefined;
        hint?: undefined;
    } | {
        id: string;
        status: "still";
        exit: number;
        by: "replay";
        spec: string;
        output: string;
        hint?: undefined;
    } | {
        id: string;
        status: "not-checked";
        exit: number;
        by: "replay";
        spec: string;
        hint: string;
        output: string;
    } | {
        id: string;
        status: "unknown";
        exit: number;
        hint: string;
        by?: undefined;
        spec?: undefined;
        output?: undefined;
    } | {
        id: string;
        status: "not-checked";
        exit: number;
        by: "sweep";
        hint: string;
        output: string | undefined;
        spec?: undefined;
    } | {
        id: string;
        status: "still";
        exit: number;
        by: "sweep";
        spec?: undefined;
        output?: undefined;
        hint?: undefined;
    } | {
        id: string;
        status: "not-checked";
        exit: number;
        by: "sweep";
        hint: string;
        spec?: undefined;
        output?: undefined;
    } | {
        id: string;
        status: "gone";
        exit: number;
        by: "sweep";
        spec?: undefined;
        output?: undefined;
        hint?: undefined;
    }>;
}
type Rpc = {
    jsonrpc: '2.0';
    id?: number | string;
    method: string;
    params?: Record<string, unknown>;
};
/** An MCP (JSON-RPC) message handler over the agent's verbs: null for notifications. */
export declare function mcpHandler(a: Agent): (m: Rpc) => Promise<object | null>;
export {};
