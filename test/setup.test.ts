import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import setup from '../src/setup.js';

describe('the run folder', () => {
  afterEach(() => { delete process.env.WATCHINGEYE_KEEP; });
  it('is emptied before every run whatever reporters are used, and gets a run id', async () => {
    const out = mkdtempSync(join(tmpdir(), 'we-setup-'));
    process.env.WATCHINGEYE_OUT = out;
    mkdirSync(join(out, 'run'), { recursive: true });
    writeFileSync(join(out, 'run', 'findings.jsonl'), '{"old":true}\n');
    await setup();
    expect(existsSync(join(out, 'run', 'findings.jsonl'))).toBe(false);
    const run = JSON.parse(readFileSync(join(out, 'run', 'run.json'), 'utf8'));
    expect(run.id).toMatch(/\w{6,}/);
    expect(process.env.WATCHINGEYE_RUN).toBe(run.id);
  });
  it('is kept with WATCHINGEYE_KEEP=1', async () => {
    const out = mkdtempSync(join(tmpdir(), 'we-setup-'));
    process.env.WATCHINGEYE_OUT = out;
    process.env.WATCHINGEYE_KEEP = '1';
    mkdirSync(join(out, 'run'), { recursive: true });
    writeFileSync(join(out, 'run', 'findings.jsonl'), '{"old":true}\n');
    await setup();
    expect(existsSync(join(out, 'run', 'findings.jsonl'))).toBe(true);
  });
});

describe('the teardown', () => {
  it('writes findings.json and report.md when the eye reporter did not run (another --reporter)', async () => {
    const out = mkdtempSync(join(tmpdir(), 'we-td-'));
    process.env.WATCHINGEYE_OUT = out;
    process.env.WATCHINGEYE_TITLE = 'Demo';
    mkdirSync(join(out, 'run'), { recursive: true });
    writeFileSync(join(out, 'run', 'findings.jsonl'), JSON.stringify({ source: 'console', kind: 'page-error', severity: 'high', scenario: 's', message: 'boom' }) + '\n');
    const { default: teardown } = await import('../src/teardown.js');
    await teardown();
    expect(JSON.parse(readFileSync(join(out, 'run', 'findings.json'), 'utf8'))[0].kind).toBe('page-error');
    expect(readFileSync(join(out, 'run', 'report.md'), 'utf8')).toMatch(/^# Demo/);
  });
});
