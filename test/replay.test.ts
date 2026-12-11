import { describe, expect, it } from 'vitest';
import { ddmin, specFor, type Step } from '../src/replay.js';

describe('shrinking a sequence of actions (ddmin)', () => {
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
    expect(text).toContain("import eye from '../../eye.config.ts';");
    expect(text).toContain("test.describe.configure({ mode: 'serial' });");
    expect(text).toContain("scenario: 'stale'");
    expect(text).toContain("await at(page, { role: 'button', name: 'Resume polling', css: 'aside > button' }).click();");
    expect(text).toContain(`await at(page, { role: 'textbox', name: 'Search' }).fill("O'Brien");`);
    expect(text).toContain("await at(page, { css: 'select#lang' }).selectOption('de');");
    expect(text).toContain("await page.keyboard.press('Escape');");
    expect(text).toContain("await at(page, { role: 'listitem', name: 'Card 1' }).dragTo(at(page, { css: 'section#done' }));");
    expect(text).toContain('await page.mouse.click(120, 300);');
    expect(text).toContain("await eye_.expectNo('ab12cd34ef');");
    expect(text).toContain('// covered: Resume polling is under aside#drawer');
  });

  it('says where to fix the import when the eye file is not known', () => {
    expect(specFor({ id: 'x', kind: 'k', message: 'm', scenario: 's', steps: [] })).toMatch(/import eye from '\.\/eye\.config';.*fix this path/);
  });
});

describe('goto steps', () => {
  it('are written relative to the app the spec starts', () => {
    expect(specFor({ id: 'x', kind: 'k', message: 'm', scenario: 's', steps: [{ op: 'goto', url: '/?token=dev' }], eyeImport: './e.ts' })).toContain("await page.goto(new URL('/?token=dev', page.url()).href);");
  });
});
