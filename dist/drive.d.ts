import type { Page } from '@playwright/test';
import { type Eye } from './config.js';
import { type Finding } from './findings.js';
/** Open a URL and wait until the app says it is drawn (the eye's `ready`), then for the network to calm. */
export declare function openAndWait(page: Page, url: string, eye?: Pick<Eye, 'ready'>): Promise<void>;
/**
 * Tab through the page: every stop should be a visible element with a visible focus mark. Reports the stops
 * that are not, once each.
 */
export declare function keyboardWalk(page: Page, base: Pick<Finding, 'scenario' | 'test'>, stops?: number): Promise<void>;
/** A small seeded random generator, so a monkey run can be replayed. */
export declare function rng(seed: number): () => number;
export type MonkeyOptions = {
    avoid?: RegExp;
    words?: string[];
    onStep?: (line: string) => void;
};
/**
 * Drive the page at random for `steps` actions: clicks on what is on screen, typing into fields, Escape and
 * Tab. Stays on the app's origin and never presses a control whose words match `avoid`. Returns the log, so a
 * finding can be replayed.
 */
export declare function monkey(page: Page, origin: string, seed: number, steps: number, o?: MonkeyOptions): Promise<string[]>;
