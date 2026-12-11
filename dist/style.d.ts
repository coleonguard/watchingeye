import type { Theme } from './config.js';
/**
 * A style spec: the design system an app declares, in one file (style.yaml). Agents build from it, the eye
 * checks what is drawn against it, and the reviewer reads its principles. Conformance to a declared spec, not
 * another set of opinions.
 */
export type StyleSpec = {
    name?: string;
    colors?: {
        ground: string;
        surfaces?: string[];
        text?: string[];
        accents?: Record<string, string>;
        forbidden?: string[];
    };
    type?: {
        families?: string[];
        sizes?: number[];
        weights?: number[];
    };
    /** Padding, margin and gap, in px. 0 is always allowed. */
    space?: number[];
    radii?: number[];
    tips?: {
        attr: string;
    };
    /** For the reviewer: not machine-checked. */
    principles?: string[];
};
/** What a screen uses, by property: each distinct value, how many elements, and the first one's selector. */
export type StyleScan = Record<'size' | 'weight' | 'family' | 'space' | 'radius', Record<string, {
    count: number;
    selector: string;
}>>;
/** Parse the YAML subset a style spec is written in. */
export declare function parseYaml(text: string): unknown;
/** Write a style spec as YAML (readable by parseYaml). */
export declare function styleYaml(spec: StyleSpec, notes?: string[]): string;
/** Read a style spec file. */
export declare function loadStyle(path: string): StyleSpec;
/** The theme the colour rules use, from a style spec. */
export declare function themeOf(spec: StyleSpec): Theme;
/** Report what a screen uses that the spec does not declare: one finding per value. */
export declare function checkStyle(scan: StyleScan, spec: StyleSpec, add: (f: {
    source: string;
    kind: string;
    severity: 'medium' | 'low';
    selector: string;
    message: string;
}) => void): void;
/**
 * A draft spec from what an app actually uses: values used often enough (2% of uses, and more than once) make
 * the scales; the rest are outliers, listed for a person to decide on.
 */
export declare function inferStyle(scans: StyleScan[], seen: {
    ground: string;
    colors: {
        value: string;
        prop: string;
        count: number;
    }[];
    accents?: Record<string, string>;
    forbidden?: string[];
}): {
    spec: StyleSpec;
    outliers: string[];
};
