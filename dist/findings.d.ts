/** Everything the eye writes: a local loop, keep it out of git. Set by `sweepConfig` (WATCHINGEYE_OUT). */
export declare const out: () => string;
export declare const runDir: () => string;
export declare const baselinesDir: () => string;
export type Severity = 'high' | 'medium' | 'low' | 'info';
export type Finding = {
    /** Which tool found it: invariants, axe, console, keyboard, monkey, qa-agent, explorbot, visual, runner. */
    source: string;
    kind: string;
    severity: Severity;
    /** Scenario and test that reached the state. */
    scenario: string;
    test?: string;
    /** The state's id: its screenshot is run/shots/<state>.png. */
    state?: string;
    url?: string;
    selector?: string;
    message: string;
    /** Box in CSS pixels on the screenshot, drawn on the contact sheet. */
    box?: {
        x: number;
        y: number;
        w: number;
        h: number;
    };
    extra?: Record<string, unknown>;
};
export type StateRecord = {
    state: string;
    scenario: string;
    test: string;
    url: string;
    viewport: {
        width: number;
        height: number;
    };
    shot: string;
    title: string;
    at: number;
};
export declare const record: {
    finding: (f: Finding) => void;
    state: (s: StateRecord) => void;
};
export declare function readJsonl<T>(file: string): T[];
/** The raw findings of the current run (the self-test reads its own back). */
export declare const findings: () => Finding[];
export type Merged = Finding & {
    seen: number;
    sources: string[];
};
/**
 * One finding per problem: the same kind on the same element in the same scenario is one problem, however
 * many states or tools saw it. Keeps the worst severity and the first screenshot, and counts the sightings.
 */
export declare function merge(all: Finding[]): Merged[];
