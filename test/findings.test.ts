import { describe, expect, it } from 'vitest';
import { type Finding, merge } from '../src/findings.js';
import { report } from '../src/reporter.js';

const f = (o: Partial<Finding>): Finding => ({ source: 'invariants', kind: 'covered', severity: 'low', scenario: 's', message: 'm', ...o });

describe('merging findings', () => {
  it('one problem per kind, scenario and element, worst severity kept, sources listed', () => {
    const out = merge([f({ selector: '#a' }), f({ selector: '#a', severity: 'high', source: 'monkey' }), f({ selector: '#b' }), f({ selector: '#a', scenario: 'other' })]);
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ selector: '#a', scenario: 's', severity: 'high', seen: 2, sources: ['invariants', 'monkey'] });
  });

  it('sorts by severity', () => {
    expect(merge([f({ severity: 'info', message: '1' }), f({ severity: 'medium', message: '2' })]).map((x) => x.severity)).toEqual(['medium', 'info']);
  });

  it('writes a report worst first, naming the tools and the screenshot', () => {
    const text = report(merge([f({ severity: 'high', kind: 'page-error', message: 'boom', state: 'abc', source: 'console' }), f({ severity: 'low', message: 'meh' })]), [], 2, 'My app');
    expect(text.split('\n')[0]).toBe('# My app');
    expect(text.indexOf('## high')).toBeLessThan(text.indexOf('## low'));
    expect(text).toContain('`run/shots/abc.png`');
    expect(text).toContain('By tool: console 1, invariants 1');
  });
});
