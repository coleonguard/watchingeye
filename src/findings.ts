import { createHash } from 'node:crypto';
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
  /** When it was seen (ms): tells which monkey step came before it. */
  at?: number;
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
  /** The screenshot was taken after the page had moved on from the measured screen. */
  late?: boolean;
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

export type Merged = Finding & {
  /** Stable across runs: the same problem has the same id in every run (see stableId). */
  id: string;
  /** The pages it showed on, with ids and numbers as :n (/b/12 → /b/:n). */
  places: string[];
  seen: number;
  sources: string[];
  /** Every scenario it showed in (scenario is the first). */
  scenarios: string[];
  /** Window widths it showed at, when known. */
  viewports: number[];
  /** How many different elements it covers (selectors that differ only in attribute values). */
  elements: number;
  /** The different messages it was reported with (up to 5): one problem can have several causes across scenarios. */
  messages: string[];
  /** What replaying the monkey's steps found out (see run/repro). */
  repro?: { reproduced: boolean; from: number; steps: number; replays: number; spec?: string; mode?: 'live' | 'tape'; broken?: string[] };
};

/** A selector with attribute values dropped: span[data-tip="Billing: pass"] and span[data-tip="Search: pass"] are one kind of element. */
export const shape = (sel: string) => sel.replace(/\[([\w:-]+)(?:[~|^$*]?=(?:"[^"]*"|'[^']*'|[^\]]*))?\]/g, '[$1]').replace(/:nth-(of-type|child)\(\d+\)/g, '');

/** A message with what changes between runs taken out: quoted text, and any word with a digit in it (ids, hashes, line numbers). */
export const normalise = (m: string) => m.replace(/"[^"]*"|'[^']*'|“[^”]*”/g, '""').replace(/[\w.-]*\d[\w.-]*/g, '#').replace(/\s+/g, ' ').trim();

/** A page's path with ids and numbers as :n, so /b/12 and /b/14 are one place. */
export function placeOf(url: string): string {
  let path = url;
  try { path = new URL(url, 'http://x').pathname; } catch { /* keep */ }
  return path.split('/').map((seg) => (/\d/.test(seg) ? ':n' : seg)).join('/') || '/';
}

/**
 * The same problem has the same id in every run: its kind and the shape of its element (or, with no element, its
 * message without ids and numbers; for whole-page kinds like sideways scroll, plus the page). Scenario, width and run do not change it.
 */
/** Kinds about a whole page with no element to name: the page is what tells one apart from another. */
const PAGE_KINDS = new Set(['sideways-scroll', 'visual-change', 'page-unresponsive', 'reload-differs']);

export function stableId(f: Pick<Finding, 'kind' | 'selector' | 'message' | 'url'>): string {
  const what = f.selector ? shape(f.selector) : `${normalise(f.message)}${PAGE_KINDS.has(f.kind) && f.url ? `|${placeOf(f.url)}` : ''}`;
  return createHash('sha1').update(`${f.kind}|${what}`).digest('hex').slice(0, 10);
}

/**
 * One finding per problem: the same kind on the same kind of element is one problem, however many states,
 * scenarios, widths or tools saw it. Keeps the worst severity and the first screenshot, counts the sightings
 * and says where they were.
 */
export function merge(all: Finding[], states: Pick<StateRecord, 'state' | 'viewport'>[] = []): Merged[] {
  const width = new Map(states.map((s) => [s.state, s.viewport.width]));
  const by = new Map<string, Merged & { sels: Set<string> }>();
  for (const f of all) {
    const key = stableId(f);
    const place = f.url ? placeOf(f.url) : undefined;
    const w = f.state ? width.get(f.state) : undefined;
    const had = by.get(key);
    if (!had) { by.set(key, { ...f, id: key, places: place ? [place] : [], seen: 1, sources: [f.source], scenarios: [f.scenario], viewports: w ? [w] : [], elements: 1, messages: [f.message], sels: new Set([f.selector ?? '']) }); continue; }
    had.seen++;
    if (!had.sources.includes(f.source)) had.sources.push(f.source);
    if (!had.scenarios.includes(f.scenario)) had.scenarios.push(f.scenario);
    if (w && !had.viewports.includes(w)) had.viewports.push(w);
    if (place && !had.places.includes(place)) had.places.push(place);
    had.sels.add(f.selector ?? '');
    if (had.messages.length < 5 && !had.messages.includes(f.message)) had.messages.push(f.message);
    had.elements = had.sels.size;
    if (RANK[f.severity] < RANK[had.severity]) had.severity = f.severity;
  }
  return [...by.values()].map(({ sels: _s, ...m }) => ({ ...m, viewports: m.viewports.sort((a, b) => a - b) }))
    .sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.kind.localeCompare(b.kind));
}
