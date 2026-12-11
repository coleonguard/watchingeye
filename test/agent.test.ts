import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Agent, mcpHandler, type Runner } from '../src/agent.js';

const finding = (id: string, severity: string, extra: Record<string, unknown> = {}) => ({ id, kind: 'covered', severity, message: `problem ${id}`, scenario: 'shop', scenarios: ['shop'], test: 'routes', sources: ['eye'], places: ['/cart'], url: '/cart', state: `s-${id}`, count: 1, messages: [`problem ${id}`], ...extra });

function fixture() {
  const out = mkdtempSync(join(tmpdir(), 'eye-agent-'));
  const run = join(out, 'run');
  mkdirSync(join(run, 'repro'), { recursive: true });
  mkdirSync(join(run, 'shots'), { recursive: true });
  writeFileSync(join(run, 'findings.json'), JSON.stringify([finding('aaa', 'high'), finding('bbb', 'medium'), finding('ccc', 'low')]));
  writeFileSync(join(run, 'diff.json'), JSON.stringify({ new: [finding('aaa', 'high')], regressed: [], still: [finding('bbb', 'medium')], fixed: [], notChecked: [], flaky: [] }));
  writeFileSync(join(run, 'states.jsonl'), `${JSON.stringify({ url: 'http://x/cart', scenario: 'shop' })}\n`);
  writeFileSync(join(run, 'shots', 's-aaa.png'), 'png');
  writeFileSync(join(run, 'repro', 'aaa.json'), JSON.stringify({ id: 'aaa', reproduced: true, from: 9, steps: 2, replays: 7, spec: join(run, 'repro', 'aaa.spec.ts'), prefix: [] }));
  writeFileSync(join(run, 'repro', 'aaa.spec.ts'), '// spec');
  return out;
}

/** A runner that records what it was asked and answers with a fixed exit status. */
const runner = (status: number, after?: () => void, output = '') => {
  const calls: { args: string[]; env: Record<string, string> }[] = [];
  const run: Runner = async (args, env) => { calls.push({ args, env }); after?.(); return { status, output }; };
  return { run, calls };
};

describe('agent verbs', () => {
  it('findings: all, the new ones (new and back again), and by least severity', () => {
    const a = new Agent({ out: fixture(), config: 'pw.config.ts' }, runner(0).run);
    expect(a.findings().map((f) => f.id)).toEqual(['aaa', 'bbb', 'ccc']);
    expect(a.findings({ new: true }).map((f) => f.id)).toEqual(['aaa']);
    expect(a.findings({ severity: 'medium' }).map((f) => f.id)).toEqual(['aaa', 'bbb']);
  });

  it('show: the finding, its screenshot and its replay', () => {
    const out = fixture();
    const s = new Agent({ out, config: 'pw.config.ts' }, runner(0).run).show('aaa');
    expect(s?.finding.id).toBe('aaa');
    expect(s?.screenshot).toBe(join(out, 'run', 'shots', 's-aaa.png'));
    expect(s?.replay?.steps).toBe(2);
    expect(new Agent({ out, config: 'pw.config.ts' }, runner(0).run).show('nope')).toBeNull();
  });

  it('verify with a replay spec: the spec passing means gone (0), failing means still there (1)', async () => {
    const out = fixture();
    const pass = runner(0);
    expect(await new Agent({ out, config: 'pw.config.ts' }, pass.run).verify('aaa')).toMatchObject({ status: 'gone', exit: 0, by: 'replay' });
    expect(pass.calls[0]!.args).toEqual(['-c', join(out, 'run', 'repro'), 'aaa.spec.ts']);
    expect(await new Agent({ out, config: 'pw.config.ts' }, runner(1, undefined, 'Error: the problem is still there: covered').run).verify('aaa')).toMatchObject({ status: 'still', exit: 1 });
  });

  it('verify: a replay that cannot load, or whose step no longer finds its control, is not a verdict (2)', async () => {
    const out = fixture();
    const load = "Error: Cannot find package '@playwright/test' imported from /x/repro/aaa.spec.ts\nError: No tests found.";
    expect(await new Agent({ out, config: 'pw.config.ts' }, runner(1, undefined, load).run).verify('aaa')).toMatchObject({ status: 'not-checked', exit: 2, by: 'replay' });
    const drift = 'locator.click: Timeout 5000ms exceeded.\n  waiting for getByRole(\'button\', { name: \'Save\' })';
    expect(await new Agent({ out, config: 'pw.config.ts' }, runner(1, undefined, drift).run).verify('aaa')).toMatchObject({ status: 'not-checked', exit: 2 });
  });

  it('replay specs find @playwright/test and watchingeye where the config does (a run folder outside the package)', async () => {
    const out = fixture();
    const pkg = mkdtempSync(join(tmpdir(), 'eye-pkg-'));
    mkdirSync(join(pkg, 'node_modules', '@playwright', 'test'), { recursive: true });
    writeFileSync(join(pkg, 'node_modules', '@playwright', 'test', 'package.json'), '{"name":"@playwright/test"}');
    await new Agent({ out, config: join(pkg, 'pw.config.ts') }, runner(0).run).replay('aaa');
    const link = join(out, 'run', 'repro', 'node_modules');
    expect(existsSync(join(link, '@playwright', 'test', 'package.json'))).toBe(true);
    expect(realpathSync(link)).toBe(realpathSync(join(pkg, 'node_modules')));
  });

  it('verify without a spec: sweeps the scenarios it showed in, then gone only if its pages were reached', async () => {
    const out = fixture();
    // The re-sweep finds nothing, and reaches /cart: gone.
    const clean = runner(0, () => writeFileSync(join(out, 'run', 'findings.json'), '[]'));
    expect(await new Agent({ out, config: 'pw.config.ts' }, clean.run).verify('bbb')).toMatchObject({ status: 'gone', exit: 0, by: 'sweep' });
    expect(clean.calls[0]!.env.WATCHINGEYE_SCENARIOS).toBe('shop');
    expect(clean.calls[0]!.args).toEqual(['-c', 'pw.config.ts']);
    // The re-sweep reaches nothing: not checked.
    const out2 = fixture();
    const away = runner(0, () => { writeFileSync(join(out2, 'run', 'findings.json'), '[]'); writeFileSync(join(out2, 'run', 'states.jsonl'), ''); });
    expect(await new Agent({ out: out2, config: 'pw.config.ts' }, away.run).verify('bbb')).toMatchObject({ status: 'not-checked', exit: 2 });
  });

  it('sweep: kinds become projects; exit 1 when there is anything new above low, 2 when the run broke', async () => {
    const r = runner(0);
    const res = await new Agent({ out: fixture(), config: 'pw.config.ts' }, r.run).sweep({ scenarios: ['shop'], kinds: ['routes', 'monkey'] });
    expect(r.calls[0]!.args).toEqual(['-c', 'pw.config.ts', '--project', 'routes', '--project', 'monkey']);
    expect(res).toMatchObject({ exit: 1, new: ['aaa'] });
    expect((await new Agent({ out: fixture(), config: 'pw.config.ts' }, runner(3).run).sweep({})).exit).toBe(2);
  });
});

describe('mcp', () => {
  it('answers initialize, lists the tools, and calls one', async () => {
    const h = mcpHandler(new Agent({ out: fixture(), config: 'pw.config.ts' }, runner(0).run));
    const init = await h({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
    expect(init).toMatchObject({ id: 1, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'watchingeye' } } });
    expect(await h({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
    const list = (await h({ jsonrpc: '2.0', id: 2, method: 'tools/list' })) as { result: { tools: { name: string }[] } };
    expect(list.result.tools.map((t) => t.name)).toEqual(['sweep', 'findings', 'show', 'replay', 'verify']);
    const call = (await h({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'findings', arguments: { new: true } } })) as { result: { content: { type: string; text: string }[] } };
    expect(JSON.parse(call.result.content[0]!.text).map((f: { id: string }) => f.id)).toEqual(['aaa']);
    const bad = await h({ jsonrpc: '2.0', id: 4, method: 'nope' });
    expect(bad).toMatchObject({ id: 4, error: { code: -32601 } });
  });
});
