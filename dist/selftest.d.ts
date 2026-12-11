import type { App, Eye, Scenario } from './config.js';
import { type Looks } from './observe.js';
/** A saturated colour the theme does not allow: forbidden if it forbids any, else just off-palette. */
export declare function plantedColour(looks: Pick<Eye, 'theme'>): {
    hex: string;
    kind: 'forbidden-colour' | 'off-palette';
    hue: string;
};
/**
 * A page with one planted bug per rule, drawn in the app's own theme. Every rule must fire on its bug and
 * stay quiet on the clean twin, or a quiet sweep means nothing. Registered by `sweep`; also callable alone.
 */
export declare function selftest<A extends App, S extends Scenario<A>>(eye: Eye<A, S> | Looks): void;
