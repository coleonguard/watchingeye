import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Merged, placeOf } from './findings.js';

/** One run as history keeps it: its merged findings and the pages it reached. */
export type RunRecord = { id: string; findings: Merged[]; places: string[] };

/** What changed since the last run. Every list holds findings (from this run, or from the last for fixed and notChecked). */
export type Diff = {
  /** Never seen in a kept run before. */
  new: Merged[];
  /** In the last run and this one. */
  still: Merged[];
  /** Not in the last run, but in an earlier one. */
  regressed: Merged[];
  /** In the last run, not in this one, and this run reached a page it was on. */
  fixed: Merged[];
  /** In the last run, not in this one, but this run did not reach any page it was on: not known to be fixed. */
  notChecked: Merged[];
  /** Came and went at least three times over the last five runs: not counted as new, regressed or fixed. */
  flaky: Merged[];
};

const KEEP = 20;
const WINDOW = 5;
const dir = (out: string) => join(out, 'history');

/** Keep this run's findings, and only the last 20 runs. Run ids sort by time. */
export function saveRun(out: string, run: RunRecord) {
  mkdirSync(dir(out), { recursive: true });
  writeFileSync(join(dir(out), `${run.id}.json`), JSON.stringify(run));
  const files = readdirSync(dir(out)).filter((f) => f.endsWith('.json')).sort();
  for (const f of files.slice(0, Math.max(0, files.length - KEEP))) rmSync(join(dir(out), f), { force: true });
}

/** The kept runs, oldest first. */
export function loadHistory(out: string): RunRecord[] {
  if (!existsSync(dir(out))) return [];
  return readdirSync(dir(out)).filter((f) => f.endsWith('.json')).sort()
    .map((f) => JSON.parse(readFileSync(join(dir(out), f), 'utf8')) as RunRecord);
}

/** Compare this run with the kept ones (this run must not be among them yet). */
export function compare(history: RunRecord[], now: RunRecord): Diff {
  const d: Diff = { new: [], still: [], regressed: [], fixed: [], notChecked: [], flaky: [] };
  const last = history.at(-1);
  const ids = (r: RunRecord) => new Set(r.findings.map((f) => f.id));
  const lastIds = last ? ids(last) : new Set<string>();
  const nowIds = ids(now);
  const runs = [...history.slice(-(WINDOW - 1)).map(ids), nowIds];
  const flaky = (id: string) => {
    let flips = 0;
    for (let i = 1; i < runs.length; i++) if (runs[i - 1]!.has(id) !== runs[i]!.has(id)) flips++;
    return flips >= 3;
  };
  const everSeen = new Set(history.flatMap((r) => r.findings.map((f) => f.id)));
  for (const f of now.findings) {
    if (flaky(f.id)) d.flaky.push(f);
    else if (lastIds.has(f.id)) d.still.push(f);
    else if (everSeen.has(f.id)) d.regressed.push(f);
    else d.new.push(f);
  }
  const reached = new Set(now.places.map(placeOf));
  for (const f of last?.findings ?? []) {
    if (nowIds.has(f.id)) continue;
    if (flaky(f.id)) { d.flaky.push(f); continue; }
    const places = f.places ?? [];
    const checked = places.length ? places.some((p) => reached.has(placeOf(p))) : reached.size > 0;
    (checked ? d.fixed : d.notChecked).push(f);
  }
  return d;
}
