import { describe, expect, it } from 'vitest';
import { ddmin, eyeOf, shrink, shrinkTime_ms, specFor, type Step } from '../src/replay.js';

describe('shrinking a sequence of actions (ddmin)', () => {
  it('reserves time for both rounds of every problem, live and on the tape', () => {
    expect(shrinkTime_ms({ max: 3, seconds: 120 })).toBeGreaterThanOrEqual(3 * (120 + 120) * 1000);
  });

  const needs = (...want: number[]) => async (xs: number[]) => want.every((w) => xs.includes(w));

  it('finds the two steps that matter out of sixteen', async () => {
    const r = await ddmin([...Array(16).keys()], needs(3, 11), 60);
    expect(r.items).toEqual([3, 11]);
    expect(r.tries).toBeLessThanOrEqual(60);
  });

  it('keeps order, and a bug that needs no step at all shrinks to none', async () => {
    expect((await ddmin([5, 1, 9, 2], needs(9, 5), 30)).items).toEqual([5, 9]);
    expect((await ddmin([1, 2, 3], async () => true, 30)).items).toEqual([]);
  });

  it('stops at the budget and returns the smallest failing sequence so far', async () => {
    let calls = 0;
    const r = await ddmin([...Array(64).keys()], async (xs) => { calls++; return xs.includes(7) && xs.includes(50); }, 5);
    expect(calls).toBeLessThanOrEqual(5);
    expect(r.tries).toBe(calls);
    expect(r.items).toContain(7);
    expect(r.items).toContain(50);
  });
});

describe('the replay spec', () => {
  const steps: Step[] = [
    { op: 'click', target: { role: 'button', name: 'Resume polling', css: 'aside > button' } },
    { op: 'fill', target: { role: 'textbox', name: 'Search' }, value: "O'Brien" },
    { op: 'select', target: { css: 'select#lang' }, value: 'de' },
    { op: 'press', key: 'Escape' },
    { op: 'drag', target: { role: 'listitem', name: 'Card 1' }, to: { css: 'section#done' } },
    { op: 'mouse', x: 120, y: 300 },
  ];

  it('is a plain Playwright test that replays the steps and fails while the problem is there', () => {
    const text = specFor({ id: 'ab12cd34ef', kind: 'covered', message: 'Resume polling is under aside#drawer', scenario: 'stale', steps, eyeImport: '../../eye.config.ts' });
    // The eye may be the file's default export or a named one (export const eye = defineEye(...)).
    expect(text).toContain("import * as eyeFile from '../../eye.config.ts';");
    expect(text).toContain('const eye = eyeOf(eyeFile);');
    expect(text).toContain("test.describe.configure({ mode: 'serial' });");
    expect(text).toContain("scenario: 'stale'");
    expect(text).toContain("await at(page, { role: 'button', name: 'Resume polling', css: 'aside > button' }).click();");
    expect(text).toContain(`await at(page, { role: 'textbox', name: 'Search' }).fill("O'Brien");`);
    expect(text).toContain("await at(page, { css: 'select#lang' }).selectOption('de');");
    expect(text).toContain("await page.keyboard.press('Escape');");
    expect(text).toContain(`await eye_.probe.drag(at(page, { role: 'listitem', name: 'Card 1' }), at(page, { css: 'section#done' }), 'listitem["Card 1"]');`);
    expect(text).toContain('await page.mouse.click(120, 300);');
    expect(text).toContain("await eye_.expectNo('ab12cd34ef');");
    expect(text).toContain('// covered: Resume polling is under aside#drawer');
  });

  it('says where to fix the import when the eye file is not known', () => {
    expect(specFor({ id: 'x', kind: 'k', message: 'm', scenario: 's', steps: [] })).toMatch(/import \* as eyeFile from '\.\/eye\.config';.*fix this path/);
  });
});

describe('goto steps', () => {
  it('are written relative to the app the spec starts', () => {
    expect(specFor({ id: 'x', kind: 'k', message: 'm', scenario: 's', steps: [{ op: 'goto', url: '/?token=dev' }], eyeImport: './e.ts' })).toContain("await page.goto(new URL('/?token=dev', page.url()).href);");
  });
});

describe('shrink: tail first, in parallel', () => {
  it('tries the steps right before the finding first, so a bug in the last few steps costs a few replays', async () => {
    let calls = 0;
    const r = await shrink([...Array(60).keys()], async (xs) => { calls++; return xs.includes(58) && xs.includes(59); }, { replays: 30, parallel: 1 });
    expect(r.items).toEqual([58, 59]);
    expect(r.reproduced).toBe(true);
    expect(calls).toBeLessThanOrEqual(10);
  });

  it('runs replays side by side, never more than `parallel` at once, and keeps the answer the same', async () => {
    let now = 0, most = 0;
    const r = await shrink([...Array(32).keys()], async (xs) => { now++; most = Math.max(most, now); await new Promise((ok) => setTimeout(ok, 5)); now--; return xs.includes(3) && xs.includes(20); }, { replays: 100, parallel: 3 });
    expect(r.items).toEqual([3, 20]);
    expect(most).toBe(3);
  });

  it('gives a finding that did not show a second, slower try before calling it flaky', async () => {
    const paces: boolean[] = [];
    const r = await shrink([1, 2, 3], async (xs, slow) => { paces.push(!!slow); return !!slow && xs.includes(2); }, { replays: 20, parallel: 1 });
    expect(paces.slice(0, 2)).toEqual([false, true]);
    expect(r.reproduced).toBe(true);
    expect(r.slow).toBe(true);
    expect(r.items).toEqual([2]);
    const never = await shrink([1, 2, 3], async () => false, { replays: 20, parallel: 1 });
    expect(never).toMatchObject({ reproduced: false, tries: 2 });
  });
});

describe('eyeOf', () => {
  const e = { name: 'x', theme: { ground: '#000' }, scenarios: [] };
  it('takes the default export, or the one named export that is an eye', () => {
    expect(eyeOf({ default: e })).toBe(e);
    expect(eyeOf({ SCENARIOS: [], eye: e })).toBe(e);
    expect(() => eyeOf({ other: 1 })).toThrow(/no eye/);
  });
});

describe('undo steps', () => {
  it('declare the screen before them once, so a spec with two undos still compiles', () => {
    const undo: Step = { op: 'undo', target: { role: 'button', name: 'Undo' } };
    const text = specFor({ id: 'x', kind: 'undo-differs', message: 'm', scenario: 's', steps: [{ op: 'press', key: 'Tab' }, undo, { op: 'press', key: 'Escape' }, undo], eyeImport: './e.ts' });
    expect(text.match(/\b(const|let) before\b/g)).toEqual(['let before']);
    expect(text.match(/ before = \(await snap\(page\)\)!;/g)).toHaveLength(2);
  });
});
