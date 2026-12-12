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
    /** When it was seen (ms): tells which monkey step came before it. */
    at?: number;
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
    /** The screenshot was taken after the page had moved on from the measured screen. */
    late?: boolean;
};
export declare const record: {
    finding: (f: Finding) => void;
    state: (s: StateRecord) => void;
};
export declare function readJsonl<T>(file: string): T[];
/** The raw findings of the current run (the self-test reads its own back). */
export declare const findings: () => Finding[];
export type Merged = Finding & {
    /** Stable across runs: the same problem has the same id in every run (see stableId). */
    id: string;
    /** The pages it showed on, with ids and numbers as :n (/b/12 → /b/:n). */
    places: string[];
    seen: number;
    sources: string[];
    /** Every scenario it showed in (scenario is the first). */
    scenarios: string[];
    /** Window widths it showed at, when known. */
    viewports: number[];
    /** How many different elements it covers (selectors that differ only in attribute values). */
    elements: number;
    /** The different messages it was reported with (up to 5): one problem can have several causes across scenarios. */
    messages: string[];
    /** What replaying the monkey's steps found out (see run/repro). */
    repro?: {
        reproduced: boolean;
        from: number;
        steps: number;
        replays: number;
        spec?: string;
        mode?: 'live' | 'tape';
        broken?: string[];
    };
};
/** A selector with attribute values dropped: span[data-tip="Billing: pass"] and span[data-tip="Search: pass"] are one kind of element. */
export declare const shape: (sel: string) => string;
/** A message with what changes between runs taken out: quoted text, and any word with a digit in it (ids, hashes, line numbers). */
export declare const normalise: (m: string) => string;
/** A page's path with ids and numbers as :n, so /b/12 and /b/14 are one place. */
export declare function placeOf(url: string): string;
export declare function stableId(f: Pick<Finding, 'kind' | 'selector' | 'message' | 'url'>): string;
/**
 * One finding per problem: the same kind on the same kind of element is one problem, however many states,
 * scenarios, widths or tools saw it. Keeps the worst severity and the first screenshot, counts the sightings
 * and says where they were.
 */
export declare function merge(all: Finding[], states?: Pick<StateRecord, 'state' | 'viewport'>[]): Merged[];
