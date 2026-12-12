import type { Page } from '@playwright/test';
import { type App, type Eye, type Truth } from './config.js';
import { type Finding } from './findings.js';
import { type InPageOptions } from './inpage.js';
export type ObserveOptions = {
    scenario: string;
    test: string;
    /** Nothing in this scenario has evidence: any pass colour on screen is a lie. */
    noPass?: boolean;
    /** Compare each state with its saved baseline (deterministic route sweeps only). */
    baseline?: boolean;
    /** Stop recording new states after this many (monkey runs can find hundreds). */
    maxStates?: number;
    /** Run axe on every new state (default) or not. */
    axe?: boolean;
    /** Errors the scenario causes on purpose: console and request findings matching these are dropped. */
    expected?: RegExp[];
    /** What the app's API says, read at capture time: every pass mark must match it. */
    truth?: () => Promise<Truth>;
    /** Hand findings here instead of recording them in the run (replays check for one problem without adding to the report). */
    sink?: (f: Finding) => void;
};
/** The parts of an eye the observer needs: a whole eye works, and so does a bare theme. */
export type Looks = Pick<Eye, 'theme'> & Partial<Pick<Eye, 'evidence' | 'ignore' | 'tipAttrs' | 'axe' | 'secrets' | 'ready' | 'layers' | 'style'>>;
export declare function inPageOptions(looks: Looks): InPageOptions;
/**
 * Watch a page for its whole life: every time it settles in a state not seen before, screenshot it and check
 * it. Works under any test that drives the page, whoever wrote it. Call `done()` at the end.
 */
export declare function observe<A extends App>(page: Page, looks: Looks | Eye<A>, o: ObserveOptions): Promise<{
    /** Check the page as it is now, even if it never went quiet. `again` checks it even if it looks unchanged. */
    snap(again?: boolean): Promise<void>;
    done(): Promise<void>;
    /** Wait for the checks in progress (before reloading the page under them). */
    idle(): Promise<void>;
    states: () => number;
}>;
export type Observer = Awaited<ReturnType<typeof observe>>;
export declare const CAPTURE_MS = 45000;
/** A screenshot that gives up: one started just before the page navigates can otherwise wait forever. */
export declare function shoot(page: Page, opts?: Parameters<Page['screenshot']>[0], ms?: number): Promise<Buffer>;
export declare function within<T>(p: Promise<T>, ms: number): Promise<T>;
