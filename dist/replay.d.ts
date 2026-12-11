import type { Locator, Page } from '@playwright/test';
import type { App, Eye, Scenario } from './config.js';
import { type Finding } from './findings.js';
/** A control, as a person would find it: by role and name, with a CSS path to fall back on. */
export type Target = {
    role?: string;
    name?: string;
    css?: string;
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
};
/** The control a target names: by role and name if it has them (else its CSS path), the first match. */
export declare function at(page: Page, t: Target): Locator;
/** Replay steps, skipping any whose control is not there (a shrunk sequence often lacks what opened it). */
export declare function play(page: Page, steps: Step[], timeout_ms?: number, report?: (f: Omit<Finding, 'scenario'>) => void): Promise<void>;
/**
 * Delta debugging (Zeller's ddmin): the shortest subsequence (1-minimal) for which `fails` still holds, trying
 * at most `budget` subsequences. Assumes `fails(items)` holds. Order is kept.
 */
export declare function ddmin<T>(items: T[], fails: (xs: T[]) => Promise<boolean>, budget: number): Promise<{
    items: T[];
    tries: number;
}>;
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
}): string;
/**
 * For replay specs: start the scenario's app, open its first page under the observer, and later check that a
 * problem (by stable id) did not show. The app stops when the page closes.
 */
export declare function reproduce<A extends App, S extends Scenario<A>>(page: Page, eye: Eye<A, S>, o: {
    scenario: string;
}): Promise<{
    /** Add a finding the replay itself made (a click something else took). */
    add: (f: Omit<Finding, "scenario">) => void;
    /** Every finding so far (for shrinking). */
    found: () => Promise<Finding[]>;
    expectNo(id: string): Promise<void>;
}>;
