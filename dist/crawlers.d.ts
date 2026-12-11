import { type Finding } from './findings.js';
/** Where the outside tools are installed (see the README): beside the eye's output, or set by env. */
export declare const qaAgentBin: () => string;
export declare const explorbotBin: () => string;
export type QaFinding = Record<string, unknown> & {
    title?: string;
    description?: string;
    severity?: string;
    category?: string;
    url?: string;
    test_name?: string;
};
/**
 * What qa-agent reports that is not the app's problem, found by checking its findings against the other tools:
 * driver messages from headless WebGL, and 'meter', a valid ARIA 1.2 role its list lacks.
 */
export declare function qaNoise(f: QaFinding): boolean;
/** One qa-agent finding as an eye finding, or null when it is noise. */
export declare function fromQa(f: QaFinding, scenario: string, secrets?: string[]): Finding | null;
/** Run qa-agent's focused suites on the given URLs; returns its findings as eye findings. */
export declare function runQaAgent(urls: string[], dir: string, scenario: string, o?: {
    instructions?: string;
    secrets?: string[];
}): Promise<Finding[]>;
/**
 * Run Explorbot (testomatio/explorbot, Elastic License 2.0: a separate dev tool, never shipped) from a start
 * path. Needs Node 24 beside it and EXPLORBOT_AI_PROVIDER plus that provider's key in the environment.
 */
export declare function runExplorbot(start: string, baseUrl: string, origin: string, dir: string, scenario: string, o: {
    knowledge: string;
    tests?: number;
}): Promise<Finding[]>;
