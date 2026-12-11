import type { Theme } from './config.js';
/** Colour rules from the theme: greys are free; saturated colour must be one of the accents. */
export type Rgb = {
    r: number;
    g: number;
    b: number;
};
export declare function parseColor(css: string): (Rgb & {
    a: number;
}) | null;
export declare function hsl({ r, g, b }: Rgb): {
    h: number;
    s: number;
    l: number;
};
/** A rough name for a hue, for messages ("purple", "orange"). */
export declare function hueName(h: number): string;
export declare const GREY_S = 0.16;
/** Below this chroma (max − min channel, 0..1) a colour reads as grey whatever its HSL saturation: near-black and near-white neutrals. */
export declare const GREY_CHROMA = 0.07;
/** A theme's colour rules, ready to judge colours. */
export declare function palette(theme: Theme): {
    classify: (c: Rgb) => string | null;
    /** Off-palette colour worth reporting; forbidden hues are named so the message says what the rule says. */
    offPalette(c: Rgb): {
        hue: string;
        forbidden: boolean;
    } | null;
    /** Blend a colour with alpha over the ground, which is what the eye sees. */
    overGround(c: Rgb & {
        a: number;
    }): Rgb;
};
export type Palette = ReturnType<typeof palette>;
