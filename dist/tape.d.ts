import type { Page } from '@playwright/test';
/** One answered request, as the page received it. `url` is path and query on the app's own origin. */
export type TapeResponse = {
    method: string;
    url: string;
    status: number;
    type: string;
    body: string;
    t: number;
};
/** One event-stream message: its stream's path, its type ('message' unless named) and data, ms after the stream opened. */
export type TapeEvent = {
    url: string;
    type: string;
    data: string;
    t: number;
};
/** What a page was told during a run: replayable, so a replay sees the same world. */
export type Tape = {
    startedAt: number;
    responses: TapeResponse[];
    events: TapeEvent[];
};
/** Answers requests from a tape: the nth request for a method and URL gets the nth response, later ones the last. */
export declare class TapePlayer {
    private used;
    private by;
    constructor(tape: Tape);
    next(method: string, url: string): TapeResponse | undefined;
}
/**
 * Record what the page is told from now on: same-origin fetch and XHR responses, and event-stream messages. Call
 * before the first navigation.
 */
export declare function recordTape(page: Page): Promise<{
    tape(): Tape;
}>;
/** Replay a tape on a page: the clock starts where the run's did, requests the tape knows are answered from it, and event streams play back. */
export declare function playTape(page: Page, tape: Tape): Promise<void>;
