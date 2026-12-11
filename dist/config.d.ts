import type { Page } from '@playwright/test';
/** A running copy of the app under test, started by the eye's `start` for one scenario. */
export interface App {
    /** The origin, e.g. http://127.0.0.1:4410. */
    url: string;
    /** A URL for a path that also logs the browser in (a token in the query, say). Defaults to url + path. */
    open?(path?: string): string;
    /** The server's process id, so a test that times out cannot leave it running. */
    pid?: number;
    /** Stop the server but keep the page open (the "server gone" scenario). */
    kill?(): Promise<void>;
    /** Stop it and remove anything it made. */
    close(): Promise<void>;
}
/** A state the app is put in before the eye looks. Set it up through the app's own API, not mocks. */
export interface Scenario<A extends App = App> {
    name: string;
    about: string;
    /** Nothing in this scenario has evidence: any pass colour on screen is a lie. */
    noPass?: boolean;
    /** Set the state up; returns the paths worth visiting, first one first. */
    setup(app: A): Promise<string[]>;
    /** Runs after the pages are open, before the last look (stop the server, say). */
    after?(app: A): Promise<void>;
    /** Drive it at random. */
    monkey?: boolean;
    /** Hand it to the outside crawlers named in `crawl`. */
    crawl?: boolean;
    /** Console and request errors this scenario causes on purpose. */
    expected?: RegExp[];
}
/** scope (a board, a project, a page) → check id → what the app's API says about it. */
export type Truth = Record<string, Record<string, {
    verdict: string;
    stale: boolean;
    title: string;
}>>;
export interface Theme {
    /** The page background: alpha colours are judged as drawn over it. */
    ground: string;
    /** Saturated colours the design allows, by name. Greys are always allowed. */
    accents: Record<string, string>;
    /** Hue names that are a high-severity finding, not just off-palette: red, orange, yellow, green, cyan, blue, purple, pink. */
    forbidden?: string[];
    /** Saturation below this reads as grey (default 0.16). */
    greySaturation?: number;
}
export interface Evidence<A extends App = App> {
    /** The colour that claims success. Every mark drawn in it must be backed. */
    pass: string;
    /** What the app's API says, read just before and just after each screenshot. */
    truth?(app: A): Promise<Truth>;
    /** The attribute on an element (or an ancestor) naming the scope a mark is about. */
    scopeAttr?: string;
    /** The scope of a whole page, from its URL, for marks with no scope attribute. */
    scopeOf?(url: URL): string | undefined;
}
export interface Eye<A extends App = App, S extends Scenario<A> = Scenario<A>> {
    /** The app's name, for reports. */
    name: string;
    /** Start a fresh copy of the app for one scenario on this port. */
    start(port: number, scenario: S): Promise<A>;
    scenarios: S[];
    theme: Theme;
    evidence?: Evidence<A>;
    /** Wait until a page is drawn after navigation (beyond network idle). */
    ready?(page: Page, url: string): Promise<void>;
    /** Selectors the screen rules skip (canvases are always skipped). */
    ignore?: string[];
    /** Attributes that hold a hover tip with the full text (default data-tip, title, aria-label). */
    tipAttrs?: string[];
    /** Window sizes for the route sweep (default 1440×900 and 1024×700). */
    viewports?: {
        width: number;
        height: number;
    }[];
    monkey?: {
        /** Controls whose words match this are never pressed (export, order, delete…). */
        avoid?: RegExp;
        /** What it types into fields. */
        words?: string[];
        steps?: number;
        seeds?: number[];
    };
    axe?: {
        tags?: string[];
        rules?: Record<string, {
            enabled: boolean;
        }>;
    };
    crawl?: {
        qaAgent?: {
            instructions?: string;
        };
        explorbot?: {
            knowledge: string;
            tests?: number;
        };
    };
    /** Query parameters scrubbed from every URL the eye writes down (default token). */
    secrets?: string[];
}
/** Identity, for type inference in the eye's config file. */
export declare function defineEye<A extends App, S extends Scenario<A>>(eye: Eye<A, S>): Eye<A, S>;
export declare const DEFAULT_VIEWPORTS: {
    width: number;
    height: number;
}[];
export declare const DEFAULT_WORDS: string[];
export declare const DEFAULT_AVOID: RegExp;
export declare const DEFAULT_AXE_TAGS: string[];
/** A URL with the eye's secrets replaced and the origin dropped (shorter in reports). */
export declare function scrub(u: string, secrets?: string[]): string;
/** Scenarios picked with WATCHINGEYE_SCENARIOS=a,b (all when unset). */
export declare function picked<S extends {
    name: string;
}>(all: S[]): S[];
/** An on/off environment switch: unset, empty, 0, false, no and off are off. */
export declare function flag(name: string): boolean;
