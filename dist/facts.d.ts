/**
 * Claims and facts: what the screen asserts, and what the app's own data says. Pure functions; the observer
 * collects the inputs (JSON responses the page received, text on screen) and applies the rules.
 */
export type Verdict = 'pass' | 'fail' | 'unknown';
/** One thing the app's data says about one check, service or item. */
export type Fact = {
    id: string;
    title: string;
    verdict: Verdict;
    /** The data says itself that it is out of date. */
    stale: boolean;
    /** When the data was produced (its own time field), else when the page received it (ms). */
    at: number;
    /** Where it came from: a response path, or 'truth' for the eye's truth function. */
    source: string;
};
/**
 * The facts in one JSON response, by guessing: an object with an identity (id, name, key, slug, title, or the key
 * it sits under) and a verdict-like field (status, state, health, ok, …). `received` is when the page got it.
 */
export declare function factsFrom(source: string, json: unknown, received: number): Fact[];
/** A count the screen states: "7 of 8 healthy", "3/4 passing", "2 failing". */
export type CountClaim = {
    n: number;
    of?: number;
    word: string;
};
export declare function countClaims(text: string): CountClaim[];
/** How old the screen says its data is ("updated just now", "3 min ago"), in ms; undefined if it says nothing (or days and more). */
export declare function claimedAge_ms(text: string): number | undefined;
/** Words that claim success whatever colour they are drawn in. */
export declare const DEFAULT_PASS_WORDS: RegExp;
export declare const successWords: (custom?: RegExp) => RegExp;
/** Which of the facts a claim with this context speaks for: those named in it, else the only one, else none. */
export declare function namedIn<F extends {
    id: string;
    title: string;
}>(facts: F[], context: string): F[];
