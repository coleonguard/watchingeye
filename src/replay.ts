import { type Locator, type Page, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { launch, openUrl, resetApp } from './apps.js';
import { appReset } from './hook.js';
import { playTape, type Tape } from './tape.js';
import type { App, Eye, Scenario } from './config.js';
import { coveredClick, interceptedBy, openAndWait, readyAgain } from './drive.js';
import { type Finding, stableId } from './findings.js';
import { observe } from './observe.js';
import { Prober, snap, type Snap } from './probes.js';

/** A control, as a person would find it: by role and name, with a CSS path to fall back on. */
/** How a step finds its control: role and name first, then `css` (unique on the page). `sel` is the readable selector findings name it by. */
export type Target = { role?: string; name?: string; css?: string; sel?: string };

/** One action the monkey took, as data: replayable, shrinkable, and writable as a Playwright spec. */
export type Step =
  | { op: 'click'; target: Target; at?: number }
  | { op: 'fill'; target: Target; value: string; enter?: boolean; at?: number }
  | { op: 'select'; target: Target; value: string; at?: number }
  | { op: 'drag'; target: Target; to: Target; at?: number }
  | { op: 'press'; key: string; at?: number }
  | { op: 'mouse'; x: number; y: number; at?: number }
  | { op: 'goto'; url: string; at?: number }
  // Probes: actions with a check (see probes.ts).
  | { op: 'reload'; at?: number }
  | { op: 'dblclick'; target: Target; at?: number }
  | { op: 'close'; opener: string; at?: number }
  | { op: 'undo'; target: Target; at?: number };

/** The control a target names: by role and name if it has them (else its CSS path), the first match. */
export function at(page: Page, t: Target): Locator {
  const css = t.css ? page.locator(t.css) : undefined;
  if (t.role && t.name) {
    const byRole = page.getByRole(t.role as Parameters<Page['getByRole']>[0], { name: t.name, exact: true });
    return (css ? byRole.or(css) : byRole).first();
  }
  return (css ?? page.locator('body')).first();
}

const selOf = (t: Target) => t.sel ?? t.css ?? `${t.role}["${t.name}"]`;

/**
 * Replay steps, skipping any whose control is not there (a shrunk sequence often lacks what opened it). Probe
 * steps run their checks through `probe`, and report what they find, as do clicks something else takes.
 */
export async function play(page: Page, steps: Step[], timeout_ms = 1500, report?: (f: Omit<Finding, 'scenario'>) => void, pause_ms = 150, probe?: Prober) {
  // Paths in goto steps are on this app, wherever it runs now.
  const origin = new URL(page.url()).origin;
  const p = probe ?? new Prober(page, (f) => report?.(f), () => page.waitForLoadState('domcontentloaded'));
  let before: Snap | null = null;
  for (const s of steps) {
    // Undo compares with the screen before the step it undoes.
    const pre = s.op === 'undo' ? null : await snap(page);
    p.see(pre);
    try {
      if (s.op === 'click') {
        // A click something else takes is the monkey's own "covered" finding: report it the same way.
        await at(page, s.target).click({ timeout: timeout_ms }).catch((e: unknown) => {
          const by = interceptedBy(e);
          if (by && report) report(coveredClick(page, selOf(s.target), s.target.name ?? s.target.css ?? '', by));
          throw e;
        });
      }
      else if (s.op === 'fill') { await at(page, s.target).fill(s.value, { timeout: timeout_ms }); if (s.enter) await at(page, s.target).press('Enter', { timeout: timeout_ms }); }
      else if (s.op === 'select') await at(page, s.target).selectOption(s.value, { timeout: timeout_ms });
      else if (s.op === 'drag') await p.drag(at(page, s.target), at(page, s.to), selOf(s.target));
      else if (s.op === 'press') await page.keyboard.press(s.key);
      else if (s.op === 'mouse') await page.mouse.click(s.x, s.y);
      else if (s.op === 'goto') await page.goto(new URL(s.url, origin).href, { timeout: timeout_ms * 4 });
      else if (s.op === 'reload') await p.reload();
      else if (s.op === 'dblclick') await p.dblclick(at(page, s.target), selOf(s.target));
      else if (s.op === 'close') await p.close(s.opener);
      else if (s.op === 'undo' && before) await p.undo(at(page, s.target), selOf(s.target), before);
    } catch { /* not there in this replay: skip it */ }
    if (pre) before = pre;
    await page.waitForTimeout(pause_ms);
  }
}

/** Test candidates `parallel` at a time, within the budget; the first that holds, in the given order, or -1. */
async function firstThatHolds<T>(cands: T[][], test: (xs: T[]) => Promise<boolean>, parallel: number, left: () => number): Promise<number> {
  for (let i = 0; i < cands.length && left() > 0; i += parallel) {
    const batch = cands.slice(i, i + Math.min(parallel, left()));
    const ok = await Promise.all(batch.map((c) => test(c)));
    const k = ok.indexOf(true);
    if (k >= 0) return i + k;
  }
  return -1;
}

/**
 * Delta debugging (Zeller's ddmin): the shortest subsequence (1-minimal) for which `fails` still holds, trying
 * at most `budget` subsequences, `parallel` at a time. Assumes `fails(items)` holds. Order is kept.
 */
export async function ddmin<T>(items: T[], fails: (xs: T[]) => Promise<boolean>, budget: number, parallel = 1): Promise<{ items: T[]; tries: number }> {
  let tries = 0;
  const attempt = async (xs: T[]) => { tries++; return fails(xs); };
  const left = () => budget - tries;
  if (budget <= 0) return { items, tries };
  if (await attempt([])) return { items: [], tries };
  let cur = items;
  let n = 2;
  while (cur.length >= 2 && left() > 0) {
    const size = Math.ceil(cur.length / n);
    const chunks = Array.from({ length: Math.ceil(cur.length / size) }, (_, i) => cur.slice(i * size, (i + 1) * size));
    let k = await firstThatHolds(chunks, attempt, parallel, left);
    if (k >= 0) { cur = chunks[k]!; n = 2; continue; }
    if (chunks.length > 2) {
      const rests = chunks.map((_, i) => chunks.filter((_, j) => j !== i).flat());
      k = await firstThatHolds(rests, attempt, parallel, left);
      if (k >= 0) { cur = rests[k]!; n = Math.max(n - 1, 2); continue; }
    }
    if (n >= cur.length) break;
    n = Math.min(n * 2, cur.length);
  }
  return { items: cur, tries };
}

/**
 * The longest shrinking can take. Each problem gets two rounds of `seconds`, live and then on the recorded tape, and the
 * replay under way when a round ends still finishes (up to 30 s).
 */
export const shrinkTime_ms = (b: { max: number; seconds: number }): number => b.max * 2 * (b.seconds + 30) * 1000;

/**
 * Shrink a sequence that showed a problem: replay it whole (and once more, slowly, if it did not show: timing),
 * then the last 1, 2, 4, … steps (the cause is usually just before the finding), then ddmin on what is left.
 * `shows(xs, slow)` replays xs in a fresh app; `slow` asks for a slower pace.
 */
export async function shrink<T>(items: T[], shows: (xs: T[], slow?: boolean) => Promise<boolean>, o: { replays: number; parallel: number }) {
  let tries = 0;
  let slow = false;
  const test = async (xs: T[]) => { tries++; return shows(xs, slow); };
  const left = () => o.replays - tries;
  if (!(await test(items))) {
    slow = true;
    if (!(await test(items))) return { reproduced: false, items, tries, slow };
  }
  let cur = items;
  const tails: T[][] = [];
  for (let k = 1; k < cur.length; k *= 2) tails.push(cur.slice(cur.length - k));
  const t = await firstThatHolds(tails, test, o.parallel, left);
  if (t >= 0) cur = tails[t]!;
  const d = await ddmin(cur, (xs) => test(xs), Math.max(0, left()), o.parallel);
  // ddmin counted its own tries through `test`: tries is already the total.
  return { reproduced: true, items: d.items, tries, slow };
}

const q = (s: string) => (s.includes("'") || s.includes('\n') || s.includes('\\') ? JSON.stringify(s) : `'${s}'`);
const lit = (t: Target) => `{ ${[t.role !== undefined && `role: ${q(t.role)}`, t.name !== undefined && `name: ${q(t.name)}`, t.css !== undefined && `css: ${q(t.css)}`].filter(Boolean).join(', ')} }`;

function line(s: Step): string {
  switch (s.op) {
    case 'click': return `await at(page, ${lit(s.target)}).click();`;
    case 'fill': return `await at(page, ${lit(s.target)}).fill(${q(s.value)});${s.enter ? ` await at(page, ${lit(s.target)}).press('Enter');` : ''}`;
    case 'select': return `await at(page, ${lit(s.target)}).selectOption(${q(s.value)});`;
    case 'drag': return `await eye_.probe.drag(at(page, ${lit(s.target)}), at(page, ${lit(s.to)}), ${q(selOf(s.target))});`;
    case 'reload': return 'await eye_.probe.reload();';
    case 'dblclick': return `await eye_.probe.dblclick(at(page, ${lit(s.target)}), ${q(selOf(s.target))});`;
    case 'close': return `await eye_.probe.close(${q(s.opener)});`;
    case 'undo': return `await eye_.probe.undo(at(page, ${lit(s.target)}), ${q(selOf(s.target))}, before);`;
    case 'press': return `await page.keyboard.press(${q(s.key)});`;
    case 'mouse': return `await page.mouse.click(${s.x}, ${s.y});`;
    case 'goto': return `await page.goto(new URL(${q(s.url)}, page.url()).href);`;
  }
}

/** The eye in an eye file's exports: its default, or the one named export that is an eye. */
export function eyeOf<E = Eye>(m: Record<string, unknown>): E {
  const isEye = (x: unknown) => !!x && typeof x === 'object' && 'scenarios' in x && 'theme' in x;
  const e = isEye(m.default) ? m.default : Object.values(m).find(isEye);
  if (!e) throw new Error('eyeOf: no eye in this file (export defineEye(...) as default, or by name)');
  return e as E;
}

/** A Playwright spec that replays the steps in a fresh app and fails while the problem (by stable id) is there. */
export function specFor(o: { id: string; kind: string; message: string; scenario: string; steps: Step[]; eyeImport?: string; replays?: number; from?: number; slow?: boolean; tape?: string }): string {
  const imp = o.eyeImport ? `import * as eyeFile from ${q(o.eyeImport)};` : `import * as eyeFile from './eye.config'; // fix this path: the file that exports your defineEye(...)`;
  const one = o.message.replace(/\s+/g, ' ').slice(0, 200);
  return [
    `// watchingeye replay of ${o.id}, found by the monkey${o.from !== undefined ? ` (${o.from} steps, shrunk to ${o.steps.length}${o.replays ? ` in ${o.replays} replays` : ''})` : ''}.`,
    `// It fails while the problem is there. Copy it into your tests as the regression test.`,
    `import { test } from '@playwright/test';`,
    `import { at, eyeOf, reproduce${o.steps.some((x) => x.op === 'undo') ? ', snap' : ''} } from 'watchingeye';`,
    imp,
    '',
    'const eye = eyeOf(eyeFile);',
    '',
    `test.describe.configure({ mode: 'serial' });`,
    '',
    `test(${q(`${o.kind} ${o.id} does not come back`)}, async ({ page }) => {`,
    ...(o.tape ? ['  // It showed only on the recorded tape (what the page was told during the run, at the time it was told).'] : []),
    `  const eye_ = await reproduce(page, eye, { scenario: ${q(o.scenario)}${o.tape ? `, tape: ${q(o.tape)}` : ''} });`,
    `  // ${o.kind}: ${one}`,
    // The screen before an undo, to compare with after it: declared once, set before each undo.
    ...(o.steps.some((x) => x.op === 'undo') ? ['  let before: NonNullable<Awaited<ReturnType<typeof snap>>>;'] : []),
    // A reload checks the change the step before it made: the probe looks at the screen between steps.
    ...o.steps.flatMap((s, i) => [...(o.steps[i + 1]?.op === 'undo' ? ['  before = (await snap(page))!;'] : []), ...(o.steps.some((x) => x.op === 'reload') ? ['  await eye_.probe.look();'] : []), `  ${line(s)}${o.slow ? ' await page.waitForTimeout(600);' : ''}`]),
    ...(o.slow ? ['  // It showed only at a slow pace: it needs time between steps.', '  await page.waitForTimeout(1500);'] : []),
    `  await eye_.expectNo(${q(o.id)});`,
    '});',
    '',
  ].join('\n');
}

/**
 * For replay specs: start the scenario's app, open its first page under the observer, and later check that a
 * problem (by stable id) did not show. The app stops when the page closes.
 */
export async function reproduce<A extends App, S extends Scenario<A>>(page: Page, eye: Eye<A, S>, o: { scenario: string; tape?: string | Tape; app?: A }) {
  const sc = eye.scenarios.find((s) => s.name === o.scenario);
  if (!sc) throw new Error(`no scenario named ${o.scenario} in this eye`);
  // A running app handed in (shrinking with `reuse`) is reset through the eye's reset; otherwise a fresh one starts.
  const app = o.app ?? (await launch(eye, sc));
  if (o.app) await resetApp(eye, app); else page.once('close', () => { void app.close(); });
  if (o.tape) await playTape(page, typeof o.tape === 'string' ? (JSON.parse(readFileSync(tapePath(o.tape), 'utf8')) as Tape) : o.tape);
  const seen: Finding[] = [];
  const truth = eye.evidence?.truth ? () => eye.evidence!.truth!(app) : undefined;
  const obs = await observe(page, eye, { scenario: o.scenario, test: 'replay', axe: false, truth, noPass: sc.noPass, expected: sc.expected, sink: (f) => seen.push(f) });
  const paths = await sc.setup(app);
  await openAndWait(page, openUrl(app, paths[0]), eye);
  // The app's own browser-side state back to a fresh start (watchingeye/app), then its first page again.
  if (await appReset(page)) await openAndWait(page, openUrl(app, paths[0]), eye);
  const add = (f: Omit<Finding, 'scenario'>) => { seen.push({ ...f, scenario: o.scenario }); };
  const probe = new Prober(page, add, () => readyAgain(page, eye), eye.secrets);
  probe.idle = () => obs.idle();
  return {
    /** The multi-action checks, reporting into this replay. */
    probe,
    /** Add a finding the replay itself made (a click something else took). */
    add,
    /** Every finding so far (for shrinking). */
    found: async () => { await obs.done(); return seen; },
    async expectNo(id: string) {
      await obs.done();
      const hit = seen.filter((f) => stableId(f) === id);
      if (hit.length) throw new Error(`the problem is still there: ${hit[0]!.kind} ${hit[0]!.selector ?? ''} ${hit[0]!.message}`);
    },
  };
}

/** A tape named in a replay spec: relative to the spec file when run as a test, else to the working directory. */
function tapePath(p: string): string {
  if (isAbsolute(p)) return p;
  let base = process.cwd();
  try { base = dirname(test.info().file); } catch { /* not inside a test */ }
  return resolve(base, p);
}
