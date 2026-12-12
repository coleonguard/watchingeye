import type { Locator, Page } from '@playwright/test';
import type { Finding } from './findings.js';
/**
 * Checks that span several actions. Each one is an action plus a before/after comparison, run by the monkey, by
 * replays and by replay specs alike, so a probe finding shrinks into a spec like any other.
 */
export type Report = (f: Omit<Finding, 'scenario' | 'test'>) => void;
/** Which probes run, per eye or scenario. */
export type ProbeOptions = {
    /** Reload after the page saved something (a write request or storage), and compare. Default true. */
    reload?: boolean;
    /** Close dialogs the monkey opened with Escape and check where focus went. Default true. */
    focus?: boolean;
    /** Drag and count items. Default true. */
    count?: boolean;
    /** Press Undo when it appears and compare. Default true. */
    undo?: boolean;
    /** Controls (by their words) the monkey double-clicks to check they submit once. Pressed even if `avoid` matches. Off by default. */
    submit?: RegExp;
    /**
     * Writes that are not saves, matched against "METHOD url body": telling others what the person is looking at,
     * telemetry. They do not make the next reload a check that a change was saved.
     */
    notSaves?: RegExp;
};
/** What a screen holds, for comparing across an action: its words, field values, items and focus. */
export type Snap = {
    texts: string[];
    /** Shown text by element position (its path from body), and every position on the page, shown or not. */
    els: Record<string, string>;
    dom: string[];
    items: number;
    focus: string;
    dialogs: number;
    writes: number;
    doc: string;
    url: string;
    undo: boolean;
    /** Where focus is, by position (as in `els`), or '' on the page itself. */
    focusAt: string;
};
/** Read the page's content outside menus, dialogs, tips and live regions (which come and go on purpose). */
export declare function snap(page: Page): Promise<Snap | null>;
/** Wait for the page's finite animations to end (a second at most). */
export declare function settled(page: Page): Promise<void>;
/** Words and values in one snapshot and not the other. */
export declare function textDiff(a: Snap, b: Snap): {
    gone: string[];
    came: string[];
};
/**
 * The probes for one page. `ready` waits until a page is drawn (the eye's own ready, or load). Writes are counted
 * from non-GET requests and storage writes (the observer's init script wraps localStorage and sessionStorage).
 */
export declare class Prober {
    private page;
    private report;
    private ready;
    private secrets;
    private writes;
    private recent;
    /** Data requests (fetch, XHR) not answered yet. */
    private pending;
    /** Data reads seen so far: one that starts during a count means the page may redraw under it (a write, such as
     * the save a drop sends, does not). */
    private started;
    /** Writes that are not saves (ProbeOptions.notSaves): not counted by writeCount. */
    notSaves?: RegExp;
    /** Set by whoever observes the page: a reload waits for its checks, so it never pulls the page from under one. */
    idle: () => Promise<void>;
    constructor(page: Page, report: Report, ready: () => Promise<void>, secrets?: string[]);
    /** Network and storage writes so far. */
    writeCount(): Promise<number>;
    private where;
    private prior;
    private current;
    /** Note the screen between actions: the last two looks bracket the last action, which a reload checks. */
    see(s: Snap | null): void;
    /** The same, reading the screen itself (replay specs call this before each step). */
    look(): Promise<void>;
    /**
     * Reload and compare. What the last action changed on screen (it saved something) must survive a reload: new
     * text that vanishes, or removed text that comes back, means the app showed a change it never saved. Text that
     * ends in an ellipsis ("Saving…") is progress, and a place that was already there, hidden or empty, is the
     * page's own state (a drawer, an error line): neither counts.
     */
    reload(why?: string): Promise<void>;
    /** Whether every data request has been answered, waiting up to `ms`. */
    private quiet;
    /** Drag and count: an item moved is neither lost nor copied. */
    drag(from: Locator, to: Locator, selector: string): Promise<void>;
    /** Double-click a control that writes: two identical writes, neither refused, is a double submit. */
    dblclick(el: Locator, selector: string): Promise<void>;
    /**
     * Close an open dialog with Escape: focus goes back to what opened it, not to the page. A dialog is anything
     * with a dialog role, or new content a click moved focus into (hand-rolled dialogs often have no role).
     */
    close(opener: string): Promise<void>;
    /** Places whose text changes with no action (a clock, a polled status): per page, how many looks it changed in. */
    private volatile;
    /**
     * Look twice with no action between: what changes on its own is volatile on this page (see below). Returns
     * every text seen at a volatile place, in these snapshots or the ones given.
     */
    private drift;
    /** Press Undo and compare with the screen before the action it undoes. */
    undo(el: Locator, selector: string, before: Snap): Promise<void>;
}
/**
 * Whether an Undo on screen undoes the last action: only one that action brought up (a toast after a delete).
 * One that was there already (an editor's "Undo vertex") may undo something else entirely.
 */
export declare function undoFollows(prev: {
    undo: boolean;
} | null, now: {
    undo: boolean;
}): boolean;
