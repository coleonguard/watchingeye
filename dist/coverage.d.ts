/**
 * What the monkey reached: screens (by signature) are nodes, a control pressed on a screen is an edge to the
 * screen it led to. Drives the monkey toward controls it has not tried, and says what was never reached.
 */
export type GraphJSON = {
    screens: {
        sig: string;
        url: string;
        controls: string[];
        pressed: string[];
        avoided: string[];
    }[];
    edges: {
        from: string;
        control: string;
        to: string;
    }[];
};
export declare class Graph {
    private screens;
    private edges;
    private at;
    /** A screen and the controls on it (role|name). */
    seen(sig: string, url: string, controls: string[]): void;
    /** A control on this screen that the monkey must not press. */
    avoided(sig: string, control: string): void;
    /** Pressed `control` on `from`, and ended up on `to`. */
    pressed(from: string, control: string, to: string): void;
    /** Controls on this screen never pressed (and not avoided). */
    untried(sig: string): string[];
    /** The controls to press, in order, to reach the nearest screen with untried controls; null if none is known. */
    wayToUntried(from: string): string[] | null;
    toJSON(): GraphJSON;
    static from(j: GraphJSON): Graph;
}
export type CoverageSummary = {
    scenario: string;
    screens: number;
    seen: number;
    pressed: number;
    never: {
        url: string;
        controls: string[];
    }[];
    avoided: string[];
};
/** Per scenario, across its monkey runs: how much was reached, and what was never pressed where. */
export declare function summarise(byScenario: Record<string, Graph[]>): CoverageSummary[];
