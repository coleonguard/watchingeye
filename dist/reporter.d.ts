import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { type Merged, type StateRecord } from './findings.js';
/** Clears the last run, then turns findings and states into report.md, findings.json and contact sheets. */
export default class EyeReporter implements Reporter {
    private readonly opts;
    private failed;
    constructor(opts?: {
        title?: string;
    });
    onBegin(): void;
    onTestEnd(test: TestCase, result: TestResult): void;
    onEnd(_r: FullResult): Promise<void>;
}
/** The report as Markdown: every problem, worst first, with the tools that saw it and its screenshot. */
export declare function report(merged: Merged[], states: StateRecord[], raw: number, title?: string): string;
