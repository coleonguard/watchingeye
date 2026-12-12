import type { Page } from '@playwright/test';
import { type Eye } from './config.js';
import { type Finding } from './findings.js';
import type { Step } from './replay.js';
import { type Prober, type ProbeOptions } from './probes.js';
import type { Graph } from './coverage.js';
/** Open a URL and wait until the app says it is drawn (the eye's `ready`), then for the network to calm. */
export declare function openAndWait(page: Page, url: string, eye?: Pick<Eye, 'ready'>): Promise<void>;
/** After a reload: the eye's own ready, then a quiet network. */
export declare function readyAgain(page: Page, eye?: Pick<Eye, 'ready'>): Promise<void>;
/**
 * Tab through the page: every stop should be a visible element with a visible focus mark. Reports the stops
 * that are not, once each.
 */
/**
 * Hover what may show a tip, and check that its words are also reachable by keyboard: the element (or the control
 * around it) takes focus and focus shows them, or its accessible name or description holds them. Words shown only
 * on hover are `hover-only`. A title attribute counts as shown on hover.
 */
export declare function hoverWalk(page: Page, base: Pick<Finding, 'scenario' | 'test'>, max?: number, tipAttrs?: string[]): Promise<void>;
export declare function keyboardWalk(page: Page, base: Pick<Finding, 'scenario' | 'test'>, stops?: number): Promise<void>;
/** A small seeded random generator, so a monkey run can be replayed. */
export declare function rng(seed: number): () => number;
/** Who took a click, from Playwright's error ("<div id=drawer> intercepts pointer events"), or null. */
export declare function interceptedBy(e: unknown): string | null;
/** The finding for a click something else took: the monkey's, and a replay's, so both have the same id. */
export declare const coveredClick: (page: Page, selector: string, label: string, by: string) => {
    at: number;
    source: string;
    kind: string;
    severity: "medium";
    url: string;
    selector: string;
    message: string;
};
export type MonkeyOptions = {
    /** Replaces DEFAULT_AVOID. */
    avoid?: RegExp;
    /** Replaces DEFAULT_WORDS. */
    words?: string[];
    onStep?: (line: string) => void;
    /** Where findings the monkey makes itself (a click something else took) are filed. */
    base?: Pick<Finding, 'scenario' | 'test'>;
    /** Where to go back to when the screen stops changing for a while (default: where it started). */
    home?: string;
    /** Every action as data, with the time it was taken: what a finding is shrunk and replayed from. */
    steps?: Step[];
    /** Checks across actions (reload, focus, drag count, undo, double submit), and which to run. */
    probe?: Prober;
    probes?: ProbeOptions;
    /** Screens and controls reached: when given, the monkey drives toward controls it has not pressed yet. */
    graph?: Graph;
};
/**
 * Drive the page at random for `steps` actions: clicks on what is on screen, typing into fields, Escape and
 * Tab. Stays on the app's origin and never presses a control whose words match `avoid`. Returns the log, so a
 * finding can be replayed.
 */
export declare function monkey(page: Page, origin: string, seed: number, steps: number, o?: MonkeyOptions): Promise<string[]>;
