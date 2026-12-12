import { describe, expect, it } from 'vitest';
import { type Finding, merge } from '../src/findings.js';
import { report } from '../src/reporter.js';

const f = (o: Partial<Finding>): Finding => ({ source: 'invariants', kind: 'covered', severity: 'low', scenario: 's', message: 'm', ...o });

describe('merging findings', () => {
  it('one problem per kind and element across scenarios and viewports, saying where it was seen', () => {
    const states = [{ state: 'n', viewport: { width: 375, height: 800 } }, { state: 'w', viewport: { width: 1440, height: 900 } }] as never;
    const out = merge([f({ selector: '#a', state: 'n' }), f({ selector: '#a', severity: 'high', source: 'monkey', state: 'w' }), f({ selector: '#b' }), f({ selector: '#a', scenario: 'other', state: 'n' })], states);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ selector: '#a', scenario: 's', scenarios: ['s', 'other'], viewports: [375, 1440], severity: 'high', seen: 3, sources: ['invariants', 'monkey'] });
  });

  it('elements that differ only in attribute values (tips, labels) are one problem, counted', () => {
    const out = merge([f({ selector: 'ul > li > span[data-tip="Billing: pass"].badge' }), f({ selector: 'ul > li > span[data-tip="Search: pass"].badge' }), f({ selector: 'nav > a' })]);
    expect(out).toHaveLength(2);
    expect(out.find((x) => x.selector!.includes('badge'))).toMatchObject({ seen: 2, elements: 2 });
  });

  it('the report says which scenarios and widths a problem showed in', () => {
    const states = [{ state: 'n', viewport: { width: 375, height: 800 } }] as never;
    const text = report(merge([f({ selector: '#a', state: 'n' }), f({ selector: '#a', scenario: 'de', state: 'n' })], states), [], 2);
    expect(text).toContain('[s, de · 375px]');
  });

  it('sorts by severity', () => {
    expect(merge([f({ severity: 'info', message: 'one' }), f({ severity: 'medium', message: 'two' })]).map((x) => x.severity)).toEqual(['medium', 'info']);
  });

  it('writes a report worst first, naming the tools and the screenshot', () => {
    const text = report(merge([f({ severity: 'high', kind: 'page-error', message: 'boom', state: 'abc', source: 'console' }), f({ severity: 'low', message: 'meh' })]), [], 2, 'My app');
    expect(text.split('\n')[0]).toBe('# My app');
    expect(text.indexOf('## high')).toBeLessThan(text.indexOf('## low'));
    expect(text).toContain('`run/shots/abc.png`');
    expect(text).toContain('By tool: console 1, invariants 1');
  });
});

describe('the reporter', () => {
  it('leaves the last report alone when no test ran (playwright test --list)', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, readFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const out = mkdtempSync(join(tmpdir(), 'we-rep-'));
    process.env.WATCHINGEYE_OUT = out;
    mkdirSync(join(out, 'run'), { recursive: true });
    writeFileSync(join(out, 'run', 'report.md'), 'last report');
    const { default: EyeReporter } = await import('../src/reporter.js');
    const r = new EyeReporter({});
    r.onBegin();
    await r.onEnd();
    expect(readFileSync(join(out, 'run', 'report.md'), 'utf8')).toBe('last report');
  });
});

describe('what did not run', () => {
  it('the report lists skipped tests with their reasons', async () => {
    const { mkdtempSync, mkdirSync, readFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const out = mkdtempSync(join(tmpdir(), 'we-skip-'));
    process.env.WATCHINGEYE_OUT = out;
    mkdirSync(join(out, 'run'), { recursive: true });
    const { default: EyeReporter } = await import('../src/reporter.js');
    const r = new EyeReporter({});
    r.onBegin();
    r.onTestEnd({ title: 'qa-agent busy', annotations: [{ type: 'skip', description: 'qa-agent is not installed at /x' }] } as never, { status: 'skipped' } as never);
    await r.onEnd();
    const md = readFileSync(join(out, 'run', 'report.md'), 'utf8');
    expect(md).toContain('## Not run');
    expect(md).toContain('qa-agent busy: qa-agent is not installed at /x');
  });
});

describe('sweepConfig', () => {
  it('runs every test in parallel and gives flows a short timeout', async () => {
    const { sweepConfig } = await import('../src/playwright.js');
    const c = sweepConfig({ out: '/tmp/x', sweeps: 's', flows: { testDir: 'f' } });
    expect(c.fullyParallel).toBe(true);
    expect(c.projects!.find((p) => p.name === 'flows')!.timeout).toBe(60_000);
    expect(sweepConfig({ out: '/tmp/x', sweeps: 's', flows: { testDir: 'f', timeout: 5000 } }).projects!.find((p) => p.name === 'flows')!.timeout).toBe(5000);
  });
  it("keeps an app's own specs together by file: a spec's beforeAll (a server on a fixed port) runs once", async () => {
    const { sweepConfig } = await import('../src/playwright.js');
    const flows = sweepConfig({ out: '/tmp/x', sweeps: 's', flows: { testDir: 'f' } }).projects!.find((p) => p.name === 'flows')!;
    expect(flows.fullyParallel).toBe(false);
    expect(sweepConfig({ out: '/tmp/x', sweeps: 's', flows: { testDir: 'f', fullyParallel: true } }).projects!.find((p) => p.name === 'flows')!.fullyParallel).toBe(true);
    // The app's own expect timeout, as its e2e config has it.
    expect(sweepConfig({ out: '/tmp/x', sweeps: 's', flows: { testDir: 'f', expect: { timeout: 30_000 } } }).projects!.find((p) => p.name === 'flows')!.expect).toEqual({ timeout: 30_000 });
  });
});

describe('replays in the report', () => {
  it('names the replay spec of a shrunk problem, and says when one did not show again', () => {
    const [a, b] = merge([f({ kind: 'covered', selector: '#a', severity: 'high' }), f({ kind: 'covered', selector: '#b', severity: 'high' })]);
    a!.repro = { reproduced: true, from: 41, steps: 3, replays: 12, spec: `${process.cwd()}/.watchingeye/run/repro/${a!.id}.spec.ts` };
    b!.repro = { reproduced: false, from: 9, steps: 9, replays: 1 };
    const text = report([a!, b!], [], 2);
    expect(text).toContain(`replay: 3 steps (shrunk from 41 in 12 replays): \`.watchingeye/run/repro/${a!.id}.spec.ts\``);
    expect(text).toContain('did not show again in a fresh app after the same 9 steps');
  });
});
