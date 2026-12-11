import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Finding, merge, stableId } from '../src/findings.js';
import { compare, loadHistory, saveRun } from '../src/history.js';

const f = (o: Partial<Finding>): Finding => ({ source: 'invariants', kind: 'covered', severity: 'medium', scenario: 's', message: 'm', ...o });

describe('stable finding ids', () => {
  it('are the same across runs, scenarios, widths and attribute values, and differ by kind and element', () => {
    const a = stableId(f({ selector: 'ul > li > span[data-tip="Billing: pass"].badge', scenario: 'a', state: 'x' }));
    expect(stableId(f({ selector: 'ul > li > span[data-tip="Search: pass"].badge', scenario: 'b', state: 'y' }))).toBe(a);
    expect(stableId(f({ selector: 'ul > li > span.badge' }))).not.toBe(a);
    expect(stableId(f({ kind: 'clipped', selector: 'ul > li > span[data-tip="x"].badge' }))).not.toBe(a);
    expect(a).toMatch(/^[0-9a-f]{10}$/);
  });

  it('ignore numbers, quoted text and hex in messages of findings with no element', () => {
    const one = stableId(f({ kind: 'page-error', message: 'TypeError: no project project-11 at index-CmA1P5bT.js:66' }));
    expect(stableId(f({ kind: 'page-error', message: 'TypeError: no project project-14 at index-9f0aa21b.js:70' }))).toBe(one);
    expect(stableId(f({ kind: 'page-error', message: "TypeError: Cannot read properties of undefined (reading 'name')" }))).not.toBe(one);
  });

  it('page-level problems with no element (sideways scroll) are one per page, not one per run', () => {
    const a = stableId(f({ kind: 'sideways-scroll', message: 'The page scrolls sideways by 312px at 375px wide', url: 'http://h/changelog' }));
    expect(stableId(f({ kind: 'sideways-scroll', message: 'The page scrolls sideways by 40px at 375px wide', url: 'http://h/changelog?lang=de' }))).toBe(a);
    expect(stableId(f({ kind: 'sideways-scroll', message: 'The page scrolls sideways by 312px at 375px wide', url: 'http://h/api' }))).not.toBe(a);
    expect(stableId(f({ kind: 'page-error', message: 'TypeError: x', url: 'http://h/a' }))).toBe(stableId(f({ kind: 'page-error', message: 'TypeError: x', url: 'http://h/b' })));
  });

  it('merged findings carry the id they were merged by', () => {
    const [m] = merge([f({ selector: '#a' }), f({ selector: '#a', scenario: 'other' })]);
    expect(m!.id).toBe(stableId(f({ selector: '#a' })));
  });
});

describe('run to run', () => {
  const run = (id: string, found: Partial<Finding>[], places: string[]) => ({ id, findings: merge(found.map(f)), places });

  it('says what is new, fixed, still there, regressed, and not checked', () => {
    const out = mkdtempSync(join(tmpdir(), 'we-hist-'));
    saveRun(out, run('r1', [{ selector: '#gone', url: '/a' }, { selector: '#stays', url: '/a' }, { selector: '#unseen', url: '/b' }, { selector: '#back', url: '/a' }], ['/a', '/b']));
    saveRun(out, run('r2', [{ selector: '#stays', url: '/a' }, { selector: '#unseen', url: '/b' }], ['/a', '/b']));
    const now = run('r3', [{ selector: '#stays', url: '/a' }, { selector: '#new', url: '/a' }, { selector: '#back', url: '/a' }], ['/a']);
    const d = compare(loadHistory(out), now);
    const ids = (k: keyof typeof d) => d[k].map((x) => x.selector).sort();
    expect(ids('new')).toEqual(['#new']);
    expect(ids('still')).toEqual(['#stays']);
    expect(ids('regressed')).toEqual(['#back']);
    expect(ids('fixed')).toEqual([]); // #gone was already fixed in r2
    expect(ids('notChecked')).toEqual(['#unseen']); // its screen (/b) was not reached this run
  });

  it('a finding fixed since the last run is fixed only if its screen was reached', () => {
    const out = mkdtempSync(join(tmpdir(), 'we-hist-'));
    saveRun(out, run('r1', [{ selector: '#x', url: '/a/12' }, { selector: '#y', url: '/c' }], ['/a/12', '/c']));
    const d = compare(loadHistory(out), run('r2', [], ['/a/:n']));
    expect(d.fixed.map((x) => x.selector)).toEqual(['#x']);
    expect(d.notChecked.map((x) => x.selector)).toEqual(['#y']);
  });

  it('a finding that comes and goes across recent runs is flaky', () => {
    const out = mkdtempSync(join(tmpdir(), 'we-hist-'));
    saveRun(out, run('r1', [{ selector: '#f', url: '/a' }], ['/a']));
    saveRun(out, run('r2', [], ['/a']));
    saveRun(out, run('r3', [{ selector: '#f', url: '/a' }], ['/a']));
    saveRun(out, run('r4', [], ['/a']));
    const d = compare(loadHistory(out), run('r5', [{ selector: '#f', url: '/a' }], ['/a']));
    expect(d.flaky.map((x) => x.selector)).toEqual(['#f']);
    expect(d.regressed).toEqual([]);
  });

  it('keeps the last 20 runs', () => {
    const out = mkdtempSync(join(tmpdir(), 'we-hist-'));
    for (let i = 0; i < 25; i++) saveRun(out, run(`r${String(i).padStart(2, '0')}`, [], ['/']));
    expect(loadHistory(out).map((r) => r.id)).toHaveLength(20);
    expect(loadHistory(out).at(-1)!.id).toBe('r24');
  });
});

describe('the run summary', () => {
  it('keeps history, writes diff.json, and the report says what changed since the last run', async () => {
    const { summarise } = await import('../src/reporter.js');
    const { writeFileSync, mkdirSync, readFileSync, rmSync } = await import('node:fs');
    const out = mkdtempSync(join(tmpdir(), 'we-sum-'));
    process.env.WATCHINGEYE_OUT = out;
    const run = (id: string, fs: Partial<Finding>[]) => {
      rmSync(join(out, 'run'), { recursive: true, force: true });
      mkdirSync(join(out, 'run'), { recursive: true });
      writeFileSync(join(out, 'run', 'run.json'), JSON.stringify({ id }));
      writeFileSync(join(out, 'run', 'findings.jsonl'), fs.map((x) => JSON.stringify(f(x))).join('\n') + '\n');
      writeFileSync(join(out, 'run', 'states.jsonl'), JSON.stringify({ state: 'a', scenario: 's', test: 't', url: 'http://h/a', viewport: { width: 800, height: 600 }, shot: '', title: '', at: 0 }) + '\n');
    };
    run('20261210T100000-aaaaaa', [{ selector: '#old', url: 'http://h/a' }]);
    await summarise();
    run('20261210T110000-bbbbbb', [{ selector: '#fresh', url: 'http://h/a' }]);
    await summarise();
    const diff = JSON.parse(readFileSync(join(out, 'run', 'diff.json'), 'utf8'));
    expect(diff.new.map((x: Finding) => x.selector)).toEqual(['#fresh']);
    expect(diff.fixed.map((x: Finding) => x.selector)).toEqual(['#old']);
    const text = readFileSync(join(out, 'run', 'report.md'), 'utf8');
    expect(text).toMatch(/## Since the last run/);
    expect(text).toMatch(/1 new, 1 fixed/);
    expect(text).toContain(`\`${stableId(f({ selector: '#fresh' }))}\``);
  });
});

import { stableId as sid } from '../src/findings.js';
import { describe as d2, expect as e2, it as i2 } from 'vitest';
d2('ids and positions', () => {
  i2('one problem on the third and the fourth "+" of a row is one problem', () => {
    const f = (n: number) => ({ scenario: 's', source: 'monkey', kind: 'covered', severity: 'medium' as const, message: 'Clicking "+" hits <div> instead', selector: `#main > div > section:nth-of-type(${n}) > button` });
    e2(sid(f(3))).toBe(sid(f(4)));
  });
});
