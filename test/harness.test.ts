import { createServer } from 'node:net';
import { createSocket } from 'node:dgram';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { portsFree, startProcess } from '../src/apps.js';
import { probeRun } from '../src/agent.js';
import setup from '../src/setup.js';

const port = () => new Promise<number>((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); }); });

describe('ports', () => {
  it('a TCP or UDP port in use is not free; once let go it is', async () => {
    const p = await port();
    const tcp = createServer(); await new Promise<void>((ok) => tcp.listen(p, '0.0.0.0', ok));
    expect(await portsFree([p], [], 300)).toBe(false);
    tcp.close();
    const u = createSocket('udp4'); await new Promise<void>((ok) => u.bind(p + 1, '0.0.0.0', ok));
    expect(await portsFree([], [p + 1], 300)).toBe(false);
    u.close();
    expect(await portsFree([p], [p + 1], 2000)).toBe(true);
  });
});

describe('startProcess', () => {
  it('starts again an app that exits before it answers (a port the last run still held)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'eye-retry-'));
    const marker = join(dir, 'tried');
    const script = join(dir, 'app.mjs');
    writeFileSync(script, `import { existsSync, writeFileSync } from 'node:fs'; import { createServer } from 'node:http';
      if (!existsSync(${JSON.stringify(marker)})) { writeFileSync(${JSON.stringify(marker)}, '1'); process.exit(2); }
      createServer((q, r) => r.end('ok')).listen(Number(process.env.PORT), '127.0.0.1');`);
    const app = await startProcess({ command: process.execPath, args: [script], port: await port(), retries: 2 });
    expect(await (await fetch(app.url)).text()).toBe('ok');
    await app.close();
    expect(readFileSync(marker, 'utf8')).toBe('1');
  });
});

describe('the output folder', () => {
  it('is kept out of git and out of the Spotlight index', async () => {
    const out = mkdtempSync(join(tmpdir(), 'eye-out-'));
    const was = process.env.WATCHINGEYE_OUT;
    process.env.WATCHINGEYE_OUT = out;
    try { await setup(); } finally { process.env.WATCHINGEYE_OUT = was; }
    expect(existsSync(join(out, '.metadata_never_index'))).toBe(true);
    expect(readFileSync(join(out, '.gitignore'), 'utf8').trim()).toBe('*');
  });
});

describe('probe: one check, one scenario, quickly', () => {
  it('a screen check runs the route sweep at one width with nothing else', () => {
    expect(probeRun('screen', { scenario: 'quiet' })).toEqual({ projects: ['routes'], env: { WATCHINGEYE_ONLY: 'screen', WATCHINGEYE_SCENARIOS: 'quiet', WATCHINGEYE_NO_SHRINK: '1' } });
  });
  it('the monkey runs one seed for the steps asked', () => {
    expect(probeRun('monkey', { scenario: 'quiet', seed: 3, steps: 20 })).toEqual({ projects: ['monkey'], env: { WATCHINGEYE_ONLY: 'monkey', WATCHINGEYE_SCENARIOS: 'quiet', WATCHINGEYE_NO_SHRINK: '1', WATCHINGEYE_SEEDS: '3', WATCHINGEYE_MONKEY_STEPS: '20' } });
  });
  it('an unknown check is refused', () => {
    expect(() => probeRun('nope', {})).toThrow(/screen, keys, hover, axe, monkey/);
  });
});
