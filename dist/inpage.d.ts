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
    /** Where the screen was measured: the page may move on before its check runs. */
    href?: string;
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
    /** What sticks out past the right edge when the page scrolls sideways: the deepest elements, widest first. */
    wide?: {
        selector: string;
        box?: Box;
        right: number;
        layer: boolean;
    }[];
    /** What the person was pointing at and focused on when this screen was measured. */
    context?: {
        hover: string;
        focus: string;
        pointer: {
            x: number;
            y: number;
        } | null;
    };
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
        boxes?: Box[];
    }[];
    pass: {
        selector: string;
        text: string;
        box: Box;
        scope?: string;
        context: string;
        check?: string;
    }[];
    /** Marks in any verdict colour (pass included), and the check they name with data-eye-check. */
    marks?: {
        verdict: string;
        selector: string;
        text: string;
        box: Box;
        scope?: string;
        context: string;
        check?: string;
    }[];
    /** Text drawn smaller than 9 px on screen. */
    tiny?: {
        selector: string;
        text: string;
        px: number;
        box: Box;
    }[];
    /** Text that claims something in words: success ("All systems operational"), a count ("7 of 8 healthy"), freshness ("updated just now"). */
    claims: {
        selector: string;
        text: string;
        box: Box;
        scope?: string;
        context: string;
    }[];
    /** Type, spacing and radius values in use, when a style spec is checked or inferred. */
    style?: Record<'size' | 'weight' | 'family' | 'space' | 'radius', Record<string, {
        count: number;
        selector: string;
    }>>;
    brokenImages: {
        selector: string;
        src: string;
        box: Box;
    }[];
    /** A dialog that says aria-modal while the page around it still takes clicks. */
    modalLeaks: {
        selector: string;
        label: string;
        box: Box;
    }[];
    /** Boxes of the regions the eye was told to ignore: the pixel scan skips them too. */
    ignored: Box[];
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
    /** A colour per verdict (pass included): marks drawn in one are checked against the truth. */
    verdicts?: {
        name: string;
        r: number;
        g: number;
        b: number;
    }[];
    /** Attribute naming the scope a pass mark is about. */
    scopeAttr: string | null;
    /** Attributes holding a hover tip, in the order they are read. */
    tipAttrs: string[];
    /** Query parameters to hide in image URLs. */
    secrets: string[];
    /** The app's own overlays (selectors) beyond menus, dialogs and tooltips. */
    layers?: string;
    /** Success words (a regex source, case-insensitive), or null when the app has no evidence to check claims against. */
    claimWords?: string | null;
    /** Measure type, spacing and radius values (for a style spec). */
    styleScan?: boolean;
};
export declare function installEye(o: InPageOptions): void;
