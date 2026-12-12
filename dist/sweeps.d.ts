import { type App, type Eye, type Scenario } from './config.js';
import { type Step } from './replay.js';
/** The tag each kind of sweep puts in its titles; `sweepConfig` makes one Playwright project per tag. */
export declare const KINDS: readonly ["selftest", "routes", "monkey", "crawl"];
export type Kind = (typeof KINDS)[number];
export declare const tag: (k: Kind) => string;
/**
 * Register every sweep for an app. Call it from one spec file (e.g. `sweeps/eye.sweep.ts`):
 * `sweep(eye)`. `sweepConfig` runs each kind as its own project.
 */
export declare function sweep<A extends App, S extends Scenario<A>>(eye: Eye<A, S>): void;
/** Every scenario, every page it names, at each width: screenshot, rules, axe, keyboard, baseline diff. */
export declare function routes<A extends App, S extends Scenario<A>>(eye: Eye<A, S>): void;
/** Random driving under the observer: crashes, errors and states nobody scripted. Seeded, so replayable. */
export declare function monkeys<A extends App, S extends Scenario<A>>(eye: Eye<A, S>): void;
/** Outside crawlers on the scenarios marked `crawl`: qa-agent when installed, Explorbot when installed and given a key. */
export declare function crawl<A extends App, S extends Scenario<A>>(eye: Eye<A, S>): void;
/** What a replay found out about one problem: written as run/repro/<id>.json, read by the report. */
export type ReproRecord = {
    id: string;
    kind: string;
    scenario: string;
    reproduced: boolean;
    from: number;
    steps: number;
    replays: number;
    spec?: string;
    message: string;
    selector?: string;
    prefix: Step[];
    slow?: boolean;
    /** live: a fresh app shows it; tape: only the recorded run does (what the page was told, when). */
    mode?: 'live' | 'tape';
    /** Why the written spec does not compile (it is kept as <id>.broken.ts). */
    broken?: string[];
};
