import { describe, expect, it } from 'vitest';
import { scrub } from '../src/config.js';
import { fromQa } from '../src/crawlers.js';

describe('qa-agent findings', () => {
  it('drops headless WebGL driver chatter and the valid meter role', () => {
    expect(fromQa({ category: 'console_error', title: 'Console errors', metadata: { warnings: ['GL Driver Message (OpenGL, Performance)'] } }, 's')).toBeNull();
    expect(fromQa({ title: 'Invalid ARIA role', description: "role 'meter' is not valid" }, 's')).toBeNull();
  });

  it('keeps a real finding, lowers the AAA target rule, and hides tokens everywhere', () => {
    const real = fromQa({ category: 'accessibility', title: 'Input without label', severity: 'high', url: 'http://127.0.0.1:4000/p/x?token=s3cret', element_selector: 'textarea' }, 'board');
    expect(real).toMatchObject({ source: 'qa-agent', kind: 'qa:accessibility', severity: 'high', scenario: 'board', url: '/p/x?token=…', selector: 'textarea' });
    expect(JSON.stringify(real)).not.toContain('s3cret');
    expect(fromQa({ title: 'Small click targets', severity: 'high' }, 's')?.severity).toBe('low');
  });
});

describe('scrubbing URLs', () => {
  it('hides each named secret and drops the local origin', () => {
    expect(scrub('http://127.0.0.1:4410/p/a?token=abc&x=1')).toBe('/p/a?token=…&x=1');
    expect(scrub('https://example.com/?key=k&token=t', ['key', 'token'])).toBe('https://example.com/?key=…&token=…');
  });
});

describe('on/off environment switches', () => {
  it('reads 0, false and empty as off', async () => {
    const { flag } = await import('../src/config.js');
    for (const [v, on] of [['1', true], ['yes', true], ['0', false], ['false', false], ['', false], [undefined, false]] as const) {
      if (v === undefined) delete process.env.WE_T; else process.env.WE_T = v;
      expect(flag('WE_T')).toBe(on);
    }
  });
});
