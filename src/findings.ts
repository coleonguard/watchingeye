import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** Everything the eye writes: a local loop, keep it out of git. Set by `sweepConfig` (WATCHINGEYE_OUT). */
export const out = () => resolve(process.env.WATCHINGEYE_OUT ?? '.watchingeye');
export const runDir = () => join(out(), 'run');
export const baselinesDir = () => join(out(), 'baselines');

export type Severity = 'high' | 'medium' | 'low' | 'info';

export type Finding = {
  /** Which tool found it: invariants, axe, console, keyboard, monkey, qa-agent, explorbot, visual, runner. */
  source: string;
  kind: string;
  severity: Severity;
  /** Scenario and test that reached the state. */
  scenario: string;
  test?: string;
  /** The state's id: its screenshot is run/shots/<state>.png. */
  state?: string;
  url?: string;
  selector?: string;
  message: string;
  /** Box in CSS pixels on the screenshot, drawn on the contact sheet. */
  box?: { x: number; y: number; w: number; h: number };
  extra?: Record<string, unknown>;
};

export type StateRecord = {
  state: string;
  scenario: string;
  test: string;
  url: string;
  viewport: { width: number; height: number };
  shot: string;
  title: string;
  at: number;
};

function append(file: string, row: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, JSON.stringify(row) + '\n');
}

export const record = {
  finding: (f: Finding) => append(join(runDir(), 'findings.jsonl'), f),
  state: (s: StateRecord) => append(join(runDir(), 'states.jsonl'), s),
};

export function readJsonl<T>(file: string): T[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as T);
}

/** The raw findings of the current run (the self-test reads its own back). */
export const findings = () => readJsonl<Finding>(join(runDir(), 'findings.jsonl'));

const RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2, info: 3 };

export type Merged = Finding & { seen: number; sources: string[] };

/**
 * One finding per problem: the same kind on the same element in the same scenario is one problem, however
 * many states or tools saw it. Keeps the worst severity and the first screenshot, and counts the sightings.
 */
export function merge(all: Finding[]): Merged[] {
  const by = new Map<string, Merged>();
  for (const f of all) {
    const key = [f.kind, f.scenario, f.selector ?? f.message].join('|');
    const had = by.get(key);
    if (!had) { by.set(key, { ...f, seen: 1, sources: [f.source] }); continue; }
    had.seen++;
    if (!had.sources.includes(f.source)) had.sources.push(f.source);
    if (RANK[f.severity] < RANK[had.severity]) had.severity = f.severity;
  }
  return [...by.values()].sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.kind.localeCompare(b.kind));
}
