import { type Merged } from './findings.js';
/** One run as history keeps it: its merged findings and the pages it reached. */
export type RunRecord = {
    id: string;
    findings: Merged[];
    places: string[];
};
/** What changed since the last run. Every list holds findings (from this run, or from the last for fixed and notChecked). */
export type Diff = {
    /** Never seen in a kept run before. */
    new: Merged[];
    /** In the last run and this one. */
    still: Merged[];
    /** Not in the last run, but in an earlier one. */
    regressed: Merged[];
    /** In the last run, not in this one, and this run reached a page it was on. */
    fixed: Merged[];
    /** In the last run, not in this one, but this run did not reach any page it was on: not known to be fixed. */
    notChecked: Merged[];
    /** Came and went at least three times over the last five runs: not counted as new, regressed or fixed. */
    flaky: Merged[];
};
/** Keep this run's findings, and only the last 20 runs. Run ids sort by time. */
export declare function saveRun(out: string, run: RunRecord): void;
/** The kept runs, oldest first. */
export declare function loadHistory(out: string): RunRecord[];
/** Compare this run with the kept ones (this run must not be among them yet). */
export declare function compare(history: RunRecord[], now: RunRecord): Diff;
