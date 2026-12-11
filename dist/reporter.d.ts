import { type CoverageSummary } from './coverage.js';
import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { type Merged, type StateRecord } from './findings.js';
import { type Diff } from './history.js';
/** Clears the last run, then turns findings and states into report.md, findings.json and contact sheets. */
export default class EyeReporter implements Reporter {
    private readonly opts;
    private failed;
    private ran;
    private skipped;
    constructor(opts?: {
        title?: string;
    });
    onBegin(): void;
    onTestEnd(test: TestCase, result: TestResult): void;
    onEnd(_r?: FullResult): Promise<void>;
}
/**
 * Merge the run's findings into findings.json, report.md and contact sheets. Called by the reporter, and by the
 * global teardown when the reporter did not run (another --reporter replaced it).
 */
export declare function summarise(o?: {
    title?: string;
    failed?: string[];
    skipped?: string[];
}): Promise<void>;
/** The report as Markdown: every problem, worst first, with the tools that saw it and its screenshot. */
export declare function report(merged: Merged[], states: StateRecord[], raw: number, title?: string, skipped?: string[], diff?: Diff, coverage?: CoverageSummary[]): string;
