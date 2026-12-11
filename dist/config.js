/** Identity, for type inference in the eye's config file. */
export function defineEye(eye) {
    return eye;
}
export const DEFAULT_VIEWPORTS = [{ width: 1440, height: 900 }, { width: 1024, height: 700 }];
export const DEFAULT_WORDS = ['', 'R1', 'Zürich ', 'a'.repeat(120), '<b>x</b>', '-1', '1e9', '   ', 'display'];
export const DEFAULT_AVOID = /delete|remove|export|order|upload|purchase|buy|pay|sign out|log out/i;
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
