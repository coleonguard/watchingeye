/**
 * Runs inside the page (added as an init script, so it must not import anything or use anything from outside
 * its own body). It tells the eye when the page has settled, and measures the screen against rules that need
 * no per-feature test.
 */
export type Box = {
    x: number;
    y: number;
    w: number;
    h: number;
};
export type Seen = {
    signature: string;
    title: string;
    covered: {
        selector: string;
        by: string;
        box: Box;
        inLayer: boolean;
    }[];
    clipped: {
        selector: string;
        text: string;
        box: Box;
        axis: 'x' | 'y';
        ellipsis: boolean;
        explained: boolean;
    }[];
    offscreen: {
        selector: string;
        box: Box;
    }[];
    hscroll: number;
    textOverlap: {
        a: string;
        b: string;
        text: string;
        box: Box;
    }[];
    colors: {
        value: string;
        prop: string;
        selector: string;
        count: number;
        box: Box;
    }[];
    pass: {
        selector: string;
        text: string;
        box: Box;
        scope?: string;
        context: string;
    }[];
    brokenImages: {
        selector: string;
        src: string;
        box: Box;
    }[];
};
export type InPageOptions = {
    /** Selectors the rules skip, joined with commas. */
    ignore: string;
    /** The pass colour, or null when the app has none. */
    pass: {
        r: number;
        g: number;
        b: number;
    } | null;
    /** Attribute naming the scope a pass mark is about. */
    scopeAttr: string | null;
    /** Attributes holding a hover tip, in the order they are read. */
    tipAttrs: string[];
    /** Query parameters to hide in image URLs. */
    secrets: string[];
};
export declare function installEye(o: InPageOptions): void;
