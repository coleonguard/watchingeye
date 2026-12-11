import { loadStyle, themeOf } from './style.js';
import { fileURLToPath } from 'node:url';
import { dirname, isAbsolute, resolve } from 'node:path';
/** Identity, for type inference in the eye's config file. */
export function defineEye(input) {
    // Replay specs import the eye: remember the file that defined it (WATCHINGEYE_EYE overrides).
    const file = process.env.WATCHINGEYE_EYE ?? callerFile();
    // A style spec by path is read relative to the eye's file; it gives the theme and the tip attribute.
    const style = typeof input.style === 'string' ? loadStyle(isAbsolute(input.style) || !file ? input.style : resolve(dirname(file), input.style)) : input.style;
    const theme = input.theme ?? (style ? themeOf(style) : undefined);
    if (!theme)
        throw new Error('defineEye: give a theme, or a style spec (style.yaml) with colors');
    const eye = { ...input, theme, ...(style ? { style } : {}), ...(!input.tipAttrs && style?.tips ? { tipAttrs: [style.tips.attr, 'title', 'aria-label'] } : {}) };
    if (file && !eye.file)
        Object.defineProperty(eye, 'file', { value: file, enumerable: false });
    return eye;
}
/** The file that called into this module, from the stack. */
function callerFile() {
    const here = fileURLToPath(import.meta.url);
    for (const l of (new Error().stack ?? '').split('\n').slice(1)) {
        const m = /((?:file:\/\/)?\/[^():]+?):\d+:\d+\)?$/.exec(l.trim());
        if (!m)
            continue;
        const f = m[1].startsWith('file://') ? fileURLToPath(m[1]) : m[1];
        if (f !== here && !/[\\/]node_modules[\\/]/.test(f))
            return f;
    }
    return undefined;
}
export const DEFAULT_VIEWPORTS = [{ width: 1440, height: 900 }, { width: 1024, height: 700 }];
export const DEFAULT_WORDS = ['', 'R1', 'Zürich ', 'a'.repeat(120), '<b>x</b>', '-1', '1e9', '   ', 'display', '😀🎉', '12345678901234567890', 'a\u200bb', "O'Brien"];
/** Whole words, so "Continue to payment" is pressed and "Pay now" is not. An eye's own `monkey.avoid` replaces this. */
export const DEFAULT_AVOID = /\b(delete|export|place order|order now|submit order|upload|purchase|buy|pay|pay now|sign out|log out|unsubscribe)\b/i;
export const DEFAULT_AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
/** A URL with the eye's secrets replaced and the origin dropped (shorter in reports). */
export function scrub(u, secrets = ['token']) {
    let s = u;
    for (const k of secrets)
        s = s.replace(new RegExp(`([?&]${k}=)[^&"]+`, 'g'), '$1…');
    return s.replace(/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+/, '');
}
/** Scenarios picked with WATCHINGEYE_SCENARIOS=a,b (all when unset). */
export function picked(all) {
    const only = process.env.WATCHINGEYE_SCENARIOS?.split(',').map((x) => x.trim()).filter(Boolean);
    return only?.length ? all.filter((s) => only.includes(s.name)) : all;
}
/** An on/off environment switch: unset, empty, 0, false, no and off are off. */
export function flag(name) {
    const v = (process.env[name] ?? '').trim().toLowerCase();
    return v !== '' && !['0', 'false', 'no', 'off'].includes(v);
}
