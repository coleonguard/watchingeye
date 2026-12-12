import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resetApp } from '../src/apps.js';
import { specFor } from '../src/replay.js';
import { checkSpec } from '../src/speccheck.js';
import { TapePlayer, type Tape } from '../src/tape.js';

const tape: Tape = {
  startedAt: 1_700_000_000_000,
  responses: [
    { method: 'GET', url: '/api/state', status: 200, type: 'application/json', body: Buffer.from('{"n":1}').toString('base64'), t: 10 },
    { method: 'GET', url: '/api/state', status: 200, type: 'application/json', body: Buffer.from('{"n":2}').toString('base64'), t: 20 },
    { method: 'POST', url: '/api/arm', status: 202, type: 'application/json', body: Buffer.from('{}').toString('base64'), t: 30 },
  ],
  events: [],
};

describe('a tape answers requests as they were answered', () => {
  it('the nth request for a method and URL gets the nth response, and later ones the last', () => {
    const p = new TapePlayer(tape);
    const body = (r?: { body: string }) => (r ? Buffer.from(r.body, 'base64').toString() : undefined);
    expect(body(p.next('GET', '/api/state'))).toBe('{"n":1}');
    expect(body(p.next('GET', '/api/state'))).toBe('{"n":2}');
    expect(body(p.next('GET', '/api/state'))).toBe('{"n":2}');
    expect(p.next('POST', '/api/arm')?.status).toBe(202);
    expect(p.next('GET', '/api/other')).toBeUndefined();
  });
});

describe('a replay that needs its tape', () => {
  it('loads the tape next to it', () => {
    const text = specFor({ id: 'ab12', kind: 'k', message: 'm', scenario: 's', steps: [{ op: 'press', key: 'Tab' }], eyeImport: './e.ts', tape: 'ab12.tape.json' });
    expect(text).toContain("reproduce(page, eye, { scenario: 's', tape: 'ab12.tape.json' })");
  });
});

describe('written replay specs are compiled before they are kept', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eye-spec-'));
  it('a spec that declares a name twice does not compile', async () => {
    const f = join(dir, 'bad.spec.ts');
    writeFileSync(f, "const before = 1;\nconst before = 2;\nconsole.log(before);\n");
    expect((await checkSpec(f)).join('\n')).toMatch(/before/);
  });
  it('a sound spec does', async () => {
    const f = join(dir, 'good.spec.ts');
    writeFileSync(f, "let before = 1;\nbefore = 2;\nconsole.log(before);\n");
    expect(await checkSpec(f)).toEqual([]);
  });
});

describe('the app is reset through the eye\'s reset', () => {
  it('a path is POSTed to the app; a function is called with it', async () => {
    const hits: string[] = [];
    const srv = createServer((req, res) => { hits.push(`${req.method} ${req.url}`); res.end('ok'); });
    await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
    const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    const app = { url, close: async () => undefined };
    await resetApp({ reset: '/__eye/reset' }, app);
    let called = '';
    await resetApp({ reset: async (a: { url: string }) => { called = a.url; } }, app);
    srv.close();
    expect(hits).toEqual(['POST /__eye/reset']);
    expect(called).toBe(url);
  });
});
