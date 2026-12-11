import type { Locator, Page } from '@playwright/test';
import { launch, openUrl } from './apps.js';
import type { App, Eye, Scenario } from './config.js';
import { coveredClick, interceptedBy, openAndWait } from './drive.js';
import { type Finding, stableId } from './findings.js';
import { observe } from './observe.js';

/** A control, as a person would find it: by role and name, with a CSS path to fall back on. */
export type Target = { role?: string; name?: string; css?: string };

/** One action the monkey took, as data: replayable, shrinkable, and writable as a Playwright spec. */
export type Step =
  | { op: 'click'; target: Target; at?: number }
  | { op: 'fill'; target: Target; value: string; enter?: boolean; at?: number }
  | { op: 'select'; target: Target; value: string; at?: number }
  | { op: 'drag'; target: Target; to: Target; at?: number }
  | { op: 'press'; key: string; at?: number }
  | { op: 'mouse'; x: number; y: number; at?: number }
  | { op: 'goto'; url: string; at?: number };

/** The control a target names: by role and name if it has them (else its CSS path), the first match. */
export function at(page: Page, t: Target): Locator {
  const css = t.css ? page.locator(t.css) : undefined;
  if (t.role && t.name) {
    const byRole = page.getByRole(t.role as Parameters<Page['getByRole']>[0], { name: t.name, exact: true });
    return (css ? byRole.or(css) : byRole).first();
  }
  return (css ?? page.locator('body')).first();
}

/** Replay steps, skipping any whose control is not there (a shrunk sequence often lacks what opened it). */
export async function play(page: Page, steps: Step[], timeout_ms = 1500, report?: (f: Omit<Finding, 'scenario'>) => void) {
  // Paths in goto steps are on this app, wherever it runs now.
  const origin = new URL(page.url()).origin;
  for (const s of steps) {
    try {
      if (s.op === 'click') {
        // A click something else takes is the monkey's own "covered" finding: report it the same way.
        await at(page, s.target).click({ timeout: timeout_ms }).catch((e: unknown) => {
          const by = interceptedBy(e);
          if (by && report) report(coveredClick(page, s.target.css ?? `${s.target.role}["${s.target.name}"]`, s.target.name ?? s.target.css ?? '', by));
          throw e;
        });
      }
      else if (s.op === 'fill') { await at(page, s.target).fill(s.value, { timeout: timeout_ms }); if (s.enter) await at(page, s.target).press('Enter', { timeout: timeout_ms }); }
      else if (s.op === 'select') await at(page, s.target).selectOption(s.value, { timeout: timeout_ms });
      else if (s.op === 'drag') await at(page, s.target).dragTo(at(page, s.to), { timeout: timeout_ms });
      else if (s.op === 'press') await page.keyboard.press(s.key);
      else if (s.op === 'mouse') await page.mouse.click(s.x, s.y);
      else if (s.op === 'goto') await page.goto(new URL(s.url, origin).href, { timeout: timeout_ms * 4 });
    } catch { /* not there in this replay: skip it */ }
    await page.waitForTimeout(150);
  }
}

/**
 * Delta debugging (Zeller's ddmin): the shortest subsequence (1-minimal) for which `fails` still holds, trying
 * at most `budget` subsequences. Assumes `fails(items)` holds. Order is kept.
 */
export async function ddmin<T>(items: T[], fails: (xs: T[]) => Promise<boolean>, budget: number): Promise<{ items: T[]; tries: number }> {
  let tries = 0;
  const attempt = async (xs: T[]) => { tries++; return fails(xs); };
  if (budget <= 0) return { items, tries };
  if (await attempt([])) return { items: [], tries };
  let cur = items;
  let n = 2;
  while (cur.length >= 2 && tries < budget) {
    const size = Math.ceil(cur.length / n);
    const chunks = Array.from({ length: Math.ceil(cur.length / size) }, (_, i) => cur.slice(i * size, (i + 1) * size));
    let reduced = false;
    for (const c of chunks) {
      if (tries >= budget) break;
      if (await attempt(c)) { cur = c; n = 2; reduced = true; break; }
    }
    if (!reduced && chunks.length > 2) {
      for (let i = 0; i < chunks.length && tries < budget; i++) {
        const rest = chunks.filter((_, j) => j !== i).flat();
        if (await attempt(rest)) { cur = rest; n = Math.max(n - 1, 2); reduced = true; break; }
      }
    }
    if (!reduced) {
      if (n >= cur.length) break;
      n = Math.min(n * 2, cur.length);
    }
  }
  return { items: cur, tries };
}

const q = (s: string) => (s.includes("'") || s.includes('\n') || s.includes('\\') ? JSON.stringify(s) : `'${s}'`);
const lit = (t: Target) => `{ ${[t.role !== undefined && `role: ${q(t.role)}`, t.name !== undefined && `name: ${q(t.name)}`, t.css !== undefined && `css: ${q(t.css)}`].filter(Boolean).join(', ')} }`;

function line(s: Step): string {
  switch (s.op) {
    case 'click': return `await at(page, ${lit(s.target)}).click();`;
    case 'fill': return `await at(page, ${lit(s.target)}).fill(${q(s.value)});${s.enter ? ` await at(page, ${lit(s.target)}).press('Enter');` : ''}`;
    case 'select': return `await at(page, ${lit(s.target)}).selectOption(${q(s.value)});`;
    case 'drag': return `await at(page, ${lit(s.target)}).dragTo(at(page, ${lit(s.to)}));`;
    case 'press': return `await page.keyboard.press(${q(s.key)});`;
    case 'mouse': return `await page.mouse.click(${s.x}, ${s.y});`;
    case 'goto': return `await page.goto(new URL(${q(s.url)}, page.url()).href);`;
  }
}

/** A Playwright spec that replays the steps in a fresh app and fails while the problem (by stable id) is there. */
export function specFor(o: { id: string; kind: string; message: string; scenario: string; steps: Step[]; eyeImport?: string; replays?: number; from?: number }): string {
  const imp = o.eyeImport ? `import eye from ${q(o.eyeImport)};` : `import eye from './eye.config'; // fix this path: the file that exports your defineEye(...)`;
  const one = o.message.replace(/\s+/g, ' ').slice(0, 200);
  return [
    `// watchingeye replay of ${o.id}, found by the monkey${o.from !== undefined ? ` (${o.from} steps, shrunk to ${o.steps.length}${o.replays ? ` in ${o.replays} replays` : ''})` : ''}.`,
    `// It fails while the problem is there. Copy it into your tests as the regression test.`,
    `import { test } from '@playwright/test';`,
    `import { at, reproduce } from 'watchingeye';`,
    imp,
    '',
    `test.describe.configure({ mode: 'serial' });`,
    '',
    `test(${q(`${o.kind} ${o.id} does not come back`)}, async ({ page }) => {`,
    `  const eye_ = await reproduce(page, eye, { scenario: ${q(o.scenario)} });`,
    `  // ${o.kind}: ${one}`,
    ...o.steps.map((s) => `  ${line(s)}`),
    `  await eye_.expectNo(${q(o.id)});`,
    '});',
    '',
  ].join('\n');
}

/**
 * For replay specs: start the scenario's app, open its first page under the observer, and later check that a
 * problem (by stable id) did not show. The app stops when the page closes.
 */
export async function reproduce<A extends App, S extends Scenario<A>>(page: Page, eye: Eye<A, S>, o: { scenario: string }) {
  const sc = eye.scenarios.find((s) => s.name === o.scenario);
  if (!sc) throw new Error(`no scenario named ${o.scenario} in this eye`);
  const app = await launch(eye, sc);
  page.once('close', () => { void app.close(); });
  const seen: Finding[] = [];
  const truth = eye.evidence?.truth ? () => eye.evidence!.truth!(app) : undefined;
  const obs = await observe(page, eye, { scenario: o.scenario, test: 'replay', axe: false, truth, noPass: sc.noPass, expected: sc.expected, sink: (f) => seen.push(f) });
  const paths = await sc.setup(app);
  await openAndWait(page, openUrl(app, paths[0]), eye);
  return {
    /** Add a finding the replay itself made (a click something else took). */
    add: (f: Omit<Finding, 'scenario'>) => { seen.push({ ...f, scenario: o.scenario }); },
    /** Every finding so far (for shrinking). */
    found: async () => { await obs.done(); return seen; },
    async expectNo(id: string) {
      await obs.done();
      const hit = seen.filter((f) => stableId(f) === id);
      if (hit.length) throw new Error(`the problem is still there: ${hit[0]!.kind} ${hit[0]!.selector ?? ''} ${hit[0]!.message}`);
    },
  };
}
