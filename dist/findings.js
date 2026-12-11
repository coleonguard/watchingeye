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
/**
 * One finding per problem: the same kind on the same element in the same scenario is one problem, however
 * many states or tools saw it. Keeps the worst severity and the first screenshot, and counts the sightings.
 */
export function merge(all) {
    const by = new Map();
    for (const f of all) {
        const key = [f.kind, f.scenario, f.selector ?? f.message].join('|');
        const had = by.get(key);
        if (!had) {
            by.set(key, { ...f, seen: 1, sources: [f.source] });
            continue;
        }
        had.seen++;
        if (!had.sources.includes(f.source))
            had.sources.push(f.source);
        if (RANK[f.severity] < RANK[had.severity])
            had.severity = f.severity;
    }
    return [...by.values()].sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.kind.localeCompare(b.kind));
}
