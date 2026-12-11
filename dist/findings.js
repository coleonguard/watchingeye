import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
/** Everything the eye writes: a local loop, keep it out of git. Set by `sweepConfig` (WATCHINGEYE_OUT). */
export const out = () => resolve(process.env.WATCHINGEYE_OUT ?? '.watchingeye');
export const runDir = () => join(out(), 'run');
export const baselinesDir = () => join(out(), 'baselines');
function append(file, row) {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, JSON.stringify(row) + '\n');
}
export const record = {
    finding: (f) => append(join(runDir(), 'findings.jsonl'), f),
    state: (s) => append(join(runDir(), 'states.jsonl'), s),
};
export function readJsonl(file) {
    if (!existsSync(file))
        return [];
    return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
/** The raw findings of the current run (the self-test reads its own back). */
export const findings = () => readJsonl(join(runDir(), 'findings.jsonl'));
const RANK = { high: 0, medium: 1, low: 2, info: 3 };
/** A selector with attribute values dropped: span[data-tip="Billing: pass"] and span[data-tip="Search: pass"] are one kind of element. */
export const shape = (sel) => sel.replace(/\[([\w:-]+)(?:[~|^$*]?=(?:"[^"]*"|'[^']*'|[^\]]*))?\]/g, '[$1]').replace(/:nth-(of-type|child)\(\d+\)/g, '');
/** A message with what changes between runs taken out: quoted text, and any word with a digit in it (ids, hashes, line numbers). */
export const normalise = (m) => m.replace(/"[^"]*"|'[^']*'|“[^”]*”/g, '""').replace(/[\w.-]*\d[\w.-]*/g, '#').replace(/\s+/g, ' ').trim();
/** A page's path with ids and numbers as :n, so /b/12 and /b/14 are one place. */
export function placeOf(url) {
    let path = url;
    try {
        path = new URL(url, 'http://x').pathname;
    }
    catch { /* keep */ }
    return path.split('/').map((seg) => (/\d/.test(seg) ? ':n' : seg)).join('/') || '/';
}
/**
 * The same problem has the same id in every run: its kind and the shape of its element (or, with no element, its
 * message without ids and numbers; for whole-page kinds like sideways scroll, plus the page). Scenario, width and run do not change it.
 */
/** Kinds about a whole page with no element to name: the page is what tells one apart from another. */
const PAGE_KINDS = new Set(['sideways-scroll', 'visual-change', 'page-unresponsive', 'reload-differs']);
export function stableId(f) {
    const what = f.selector ? shape(f.selector) : `${normalise(f.message)}${PAGE_KINDS.has(f.kind) && f.url ? `|${placeOf(f.url)}` : ''}`;
    return createHash('sha1').update(`${f.kind}|${what}`).digest('hex').slice(0, 10);
}
/**
 * One finding per problem: the same kind on the same kind of element is one problem, however many states,
 * scenarios, widths or tools saw it. Keeps the worst severity and the first screenshot, counts the sightings
 * and says where they were.
 */
export function merge(all, states = []) {
    const width = new Map(states.map((s) => [s.state, s.viewport.width]));
    const by = new Map();
    for (const f of all) {
        const key = stableId(f);
        const place = f.url ? placeOf(f.url) : undefined;
        const w = f.state ? width.get(f.state) : undefined;
        const had = by.get(key);
        if (!had) {
            by.set(key, { ...f, id: key, places: place ? [place] : [], seen: 1, sources: [f.source], scenarios: [f.scenario], viewports: w ? [w] : [], elements: 1, messages: [f.message], sels: new Set([f.selector ?? '']) });
            continue;
        }
        had.seen++;
        if (!had.sources.includes(f.source))
            had.sources.push(f.source);
        if (!had.scenarios.includes(f.scenario))
            had.scenarios.push(f.scenario);
        if (w && !had.viewports.includes(w))
            had.viewports.push(w);
        if (place && !had.places.includes(place))
            had.places.push(place);
        had.sels.add(f.selector ?? '');
        if (had.messages.length < 5 && !had.messages.includes(f.message))
            had.messages.push(f.message);
        had.elements = had.sels.size;
        if (RANK[f.severity] < RANK[had.severity])
            had.severity = f.severity;
    }
    return [...by.values()].map(({ sels: _s, ...m }) => ({ ...m, viewports: m.viewports.sort((a, b) => a - b) }))
        .sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.kind.localeCompare(b.kind));
}
