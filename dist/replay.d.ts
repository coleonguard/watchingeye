import { type Locator, type Page } from '@playwright/test';
import { type Tape } from './tape.js';
import type { App, Eye, Scenario } from './config.js';
import { type Finding } from './findings.js';
import { Prober } from './probes.js';
/** A control, as a person would find it: by role and name, with a CSS path to fall back on. */
/** How a step finds its control: role and name first, then `css` (unique on the page). `sel` is the readable selector findings name it by. */
export type Target = {
    role?: string;
    name?: string;
    css?: string;
    sel?: string;
};
/** One action the monkey took, as data: replayable, shrinkable, and writable as a Playwright spec. */
export type Step = {
    op: 'click';
    target: Target;
    at?: number;
} | {
    op: 'fill';
    target: Target;
    value: string;
    enter?: boolean;
    at?: number;
} | {
    op: 'select';
    target: Target;
    value: string;
    at?: number;
} | {
    op: 'drag';
    target: Target;
    to: Target;
    at?: number;
} | {
    op: 'press';
    key: string;
    at?: number;
} | {
    op: 'mouse';
    x: number;
    y: number;
    at?: number;
} | {
    op: 'goto';
    url: string;
    at?: number;
} | {
    op: 'reload';
    at?: number;
} | {
    op: 'dblclick';
    target: Target;
    at?: number;
} | {
    op: 'close';
    opener: string;
    at?: number;
} | {
    op: 'undo';
    target: Target;
    at?: number;
};
/** The control a target names: by role and name if it has them (else its CSS path), the first match. */
export declare function at(page: Page, t: Target): Locator;
/**
 * Replay steps, skipping any whose control is not there (a shrunk sequence often lacks what opened it). Probe
 * steps run their checks through `probe`, and report what they find, as do clicks something else takes.
 */
export declare function play(page: Page, steps: Step[], timeout_ms?: number, report?: (f: Omit<Finding, 'scenario'>) => void, pause_ms?: number, probe?: Prober): Promise<void>;
/**
 * Delta debugging (Zeller's ddmin): the shortest subsequence (1-minimal) for which `fails` still holds, trying
 * at most `budget` subsequences, `parallel` at a time. Assumes `fails(items)` holds. Order is kept.
 */
export declare function ddmin<T>(items: T[], fails: (xs: T[]) => Promise<boolean>, budget: number, parallel?: number): Promise<{
    items: T[];
    tries: number;
}>;
/**
 * The longest shrinking can take. Each problem gets two rounds of `seconds`, live and then on the recorded tape, and the
 * replay under way when a round ends still finishes (up to 30 s).
 */
export declare const shrinkTime_ms: (b: {
    max: number;
    seconds: number;
}) => number;
/**
 * Shrink a sequence that showed a problem: replay it whole (and once more, slowly, if it did not show: timing),
 * then the last 1, 2, 4, … steps (the cause is usually just before the finding), then ddmin on what is left.
 * `shows(xs, slow)` replays xs in a fresh app; `slow` asks for a slower pace.
 */
export declare function shrink<T>(items: T[], shows: (xs: T[], slow?: boolean) => Promise<boolean>, o: {
    replays: number;
    parallel: number;
}): Promise<{
    reproduced: boolean;
    items: T[];
    tries: number;
    slow: boolean;
}>;
/** The eye in an eye file's exports: its default, or the one named export that is an eye. */
export declare function eyeOf<E = Eye>(m: Record<string, unknown>): E;
/** A Playwright spec that replays the steps in a fresh app and fails while the problem (by stable id) is there. */
export declare function specFor(o: {
    id: string;
    kind: string;
    message: string;
    scenario: string;
    steps: Step[];
    eyeImport?: string;
    replays?: number;
    from?: number;
    slow?: boolean;
    tape?: string;
}): string;
/**
 * For replay specs: start the scenario's app, open its first page under the observer, and later check that a
 * problem (by stable id) did not show. The app stops when the page closes.
 */
export declare function reproduce<A extends App, S extends Scenario<A>>(page: Page, eye: Eye<A, S>, o: {
    scenario: string;
    tape?: string | Tape;
    app?: A;
}): Promise<{
    /** The multi-action checks, reporting into this replay. */
    probe: Prober;
    /** Add a finding the replay itself made (a click something else took). */
    add: (f: Omit<Finding, "scenario">) => void;
    /** Every finding so far (for shrinking). */
    found: () => Promise<Finding[]>;
    expectNo(id: string): Promise<void>;
}>;
