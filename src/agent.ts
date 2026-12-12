import { spawn } from 'node:child_process';
import { existsSync, readFileSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Merged } from './findings.js';
import { placeOf } from './findings.js';
import { inferStyle, styleYaml, type StyleScan } from './style.js';

export const PROBES = ['screen', 'keys', 'hover', 'axe', 'monkey'] as const;

/** The Playwright projects and environment for one quick check (`watchingeye probe`). */
export function probeRun(check: string, o: { scenario?: string; seed?: number; steps?: number }): { projects: string[]; env: Record<string, string> } {
  if (!(PROBES as readonly string[]).includes(check)) throw new Error(`probe: no check named ${check} (screen, keys, hover, axe, monkey)`);
  const env: Record<string, string> = { WATCHINGEYE_ONLY: check };
  if (o.scenario) env.WATCHINGEYE_SCENARIOS = o.scenario;
  env.WATCHINGEYE_NO_SHRINK = '1';
  if (check === 'monkey') {
    if (o.seed !== undefined) env.WATCHINGEYE_SEEDS = String(o.seed);
    if (o.steps !== undefined) env.WATCHINGEYE_MONKEY_STEPS = String(o.steps);
  }
  return { projects: [check === 'monkey' ? 'monkey' : 'routes'], env };
}

/**
 * The verbs an agent (or a person) drives watchingeye with, from outside: sweep, findings, show, replay and
 * verify. Shared by the CLI and the MCP server. No model runs in here: it reads the run directory and runs
 * Playwright.
 */

/** Runs `playwright test` with these arguments and extra environment; the exit status and what it printed. */
export type Runner = (args: string[], env: Record<string, string>) => Promise<{ status: number; output: string }>;

/** The default runner: `npx playwright test …`, output collected (never on stdout: MCP speaks there). */
export const playwright: Runner = (args, env) => new Promise((done) => {
  const p = spawn('npx', ['playwright', 'test', ...args], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const keep = (b: Buffer) => { output = (output + b.toString()).slice(-20_000); };
  p.stdout.on('data', keep);
  p.stderr.on('data', keep);
  p.on('close', (status) => done({ status: status ?? 1, output }));
  p.on('error', (e) => done({ status: 127, output: String(e) }));
});

const RANK = { high: 0, medium: 1, low: 2, info: 3 } as const;
type Severity = keyof typeof RANK;
type Repro = { id: string; reproduced: boolean; from: number; steps: number; replays: number; spec?: string; slow?: boolean; mode?: 'live' | 'tape'; broken?: string[] };

export class Agent {
  constructor(private o: { out: string; config: string }, private run: Runner = playwright) {}

  private dir = () => join(this.o.out, 'run');
  private read<T>(file: string, fallback: T): T {
    const p = join(this.dir(), file);
    try { return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as T) : fallback; } catch { return fallback; }
  }
  private reached() {
    const p = join(this.dir(), 'states.jsonl');
    if (!existsSync(p)) return new Set<string>();
    return new Set(readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => { try { return placeOf((JSON.parse(l) as { url: string }).url); } catch { return ''; } }));
  }

  /** The last run's problems, worst first; `new` keeps those new or back again since the run before. */
  findings(q: { new?: boolean; severity?: Severity; kind?: string } = {}): Merged[] {
    let fs = this.read<Merged[]>('findings.json', []);
    if (q.new) {
      const d = this.read<{ new?: Merged[]; regressed?: Merged[] } | null>('diff.json', null);
      // No earlier run: everything is new.
      if (d) { const ids = new Set([...(d.new ?? []), ...(d.regressed ?? [])].map((f) => f.id)); fs = fs.filter((f) => ids.has(f.id)); }
    }
    if (q.severity) fs = fs.filter((f) => RANK[f.severity as Severity] <= RANK[q.severity!]);
    if (q.kind) fs = fs.filter((f) => f.kind === q.kind);
    return fs;
  }

  /** One problem: what it is, its screenshot, and how it replays. */
  show(id: string) {
    const finding = this.findings().find((f) => f.id === id);
    if (!finding) return null;
    // Its own state's screenshot, else the last screen of its scenario at its page.
    let state = (finding as Merged & { state?: string }).state;
    if (!state) {
      const p = join(this.dir(), 'states.jsonl');
      const rows = existsSync(p) ? readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) as { state: string; url: string; scenario: string }; } catch { return null; } }).filter((r) => r !== null) : [];
      state = rows.filter((r) => finding.scenarios.includes(r.scenario) && placeOf(r.url) === placeOf(finding.url ?? '')).at(-1)?.state;
    }
    const screenshot = state ? join(this.dir(), 'shots', `${state}.png`) : undefined;
    const replay = this.read<Repro | null>(join('repro', `${id}.json`), null);
    return { finding, screenshot: screenshot && existsSync(screenshot) ? screenshot : undefined, replay };
  }

  /** Sweep (some scenarios, some kinds). Exit 0 nothing new above low, 1 something new above low, 2 the run broke. */
  async sweep(q: { scenarios?: string[]; kinds?: string[]; noShrink?: boolean; env?: Record<string, string> }) {
    const args = ['-c', this.o.config, ...(q.kinds ?? []).flatMap((k) => ['--project', k])];
    const env: Record<string, string> = { ...q.env };
    if (q.scenarios?.length) env.WATCHINGEYE_SCENARIOS = q.scenarios.join(',');
    if (q.noShrink) env.WATCHINGEYE_NO_SHRINK = '1';
    const r = await this.run(args, env);
    const fresh = this.findings({ new: true, severity: 'medium' }).map((f) => f.id);
    // Playwright exits 1 when a test failed (a scenario that threw, a self-test): the sweep itself is suspect.
    const exit = r.status !== 0 ? 2 : fresh.length ? 1 : 0;
    return { exit, new: fresh, total: this.findings().length, ...(r.status !== 0 ? { output: r.output.slice(-4000) } : {}) };
  }

  /** One check in one scenario, at one width, no shrinking: the findings it made. */
  async probe(check: string, o: { scenario?: string; seed?: number; steps?: number }) {
    const run = probeRun(check, o);
    const r = await this.run(['-c', this.o.config, ...run.projects.flatMap((p) => ['--project', p])], run.env);
    return { exit: r.status !== 0 ? 2 : 0, findings: this.findings(), ...(r.status !== 0 ? { output: r.output.slice(-4000) } : {}) };
  }

  /**
   * A draft style spec from what the app uses: a route sweep that measures type, spacing, radius and colour on
   * every screen, rolled up into scales, with the rare values listed as outliers.
   */
  async inferStyle(q: { scenarios?: string[] } = {}) {
    const s = await this.sweep({ scenarios: q.scenarios, kinds: ['routes'], noShrink: true, env: { WATCHINGEYE_STYLE_SCAN: '1' } });
    const p = join(this.dir(), 'style.jsonl');
    const rows = existsSync(p) ? readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { url: string; ground: string; accents?: Record<string, string>; forbidden?: string[]; scan: StyleScan; colors: { value: string; prop: string; count: number }[] }) : [];
    if (!rows.length) return { exit: 2, hint: 'No screens were measured: did the route sweep run?', output: s.output };
    const d = inferStyle(rows.map((r) => r.scan), { ground: rows[0]!.ground, accents: rows[0]!.accents, forbidden: rows[0]!.forbidden, colors: rows.flatMap((r) => r.colors) });
    const notes = [
      `Inferred by watchingeye from ${rows.length} screens. Edit it, then name it style.yaml and give it to defineEye({ style }).`,
      'Rare values were left off the scales. Keep the ones that are deliberate; the rest are what to fix:',
      ...d.outliers.map((o) => `  ${o}`),
    ];
    return { exit: 0, screens: rows.length, spec: d.spec, outliers: d.outliers, yaml: styleYaml(d.spec, notes) };
  }

  /** Run a problem's replay spec: `shows` when the spec fails (it fails while the problem is there). */
  async replay(id: string) {
    const rec = this.read<Repro | null>(join('repro', `${id}.json`), null);
    const spec = join(this.dir(), 'repro', `${id}.spec.ts`);
    if (!rec?.reproduced || !existsSync(spec)) return { id, status: 'no-replay' as const, exit: 2, hint: 'No replay spec for this problem: only problems the monkey found get one. Use verify, which re-sweeps.' };
    this.linkModules(join(this.dir(), 'repro'));
    const r = await this.run(['-c', join(this.dir(), 'repro'), `${id}.spec.ts`], {});
    if (r.status === 0) return { id, status: 'gone' as const, exit: 0, spec, steps: rec.steps };
    // Only the spec's own last line says the problem is there. A spec that did not load, or a step that no longer
    // finds its control (the app changed), says nothing either way.
    const status = /the problem is still there/.test(r.output) ? ('shows' as const) : ('broken' as const);
    return { id, status, exit: status === 'shows' ? 1 : 2, spec, steps: rec.steps, output: r.output.slice(-4000) };
  }

  /**
   * The run folder may sit outside the package that has Playwright (a monorepo root, with pnpm's strict
   * node_modules): give the replay folder the config's node_modules, so its specs' imports resolve.
   */
  private linkModules(repro: string) {
    const has = (d: string) => existsSync(join(d, 'node_modules', '@playwright', 'test'));
    const up = (from: string) => { for (let d = resolve(from); ; d = dirname(d)) { if (has(d)) return d; if (dirname(d) === d) return undefined; } };
    if (up(repro) || existsSync(join(repro, 'node_modules'))) return;
    const home = up(dirname(resolve(this.o.config)));
    if (home) try { symlinkSync(join(home, 'node_modules'), join(repro, 'node_modules'), 'dir'); } catch { /* the replay will say it could not load */ }
  }

  /**
   * Is it fixed? With a replay spec, run it. Without, sweep the scenarios it showed in and look for it; gone only
   * if its pages were reached. Exit 0 gone, 1 still there, 2 not checked (or unknown id).
   */
  async verify(id: string) {
    const before = this.findings().find((f) => f.id === id);
    const rep = await this.replay(id);
    if (rep.status === 'gone') return { id, status: 'gone' as const, exit: 0, by: 'replay' as const, spec: rep.spec };
    if (rep.status === 'shows') return { id, status: 'still' as const, exit: 1, by: 'replay' as const, spec: rep.spec, output: rep.output };
    if (rep.status === 'broken') return { id, status: 'not-checked' as const, exit: 2, by: 'replay' as const, spec: rep.spec, hint: 'The replay did not run to its check (it did not load, or a step no longer finds its control). Sweep again, or read the output.', output: rep.output };
    if (!before) return { id, status: 'unknown' as const, exit: 2, hint: 'No such problem in the last run.' };
    const s = await this.sweep({ scenarios: before.scenarios, noShrink: true });
    if (s.exit === 2) return { id, status: 'not-checked' as const, exit: 2, by: 'sweep' as const, hint: 'The sweep broke.', output: s.output };
    if (this.findings().some((f) => f.id === id)) return { id, status: 'still' as const, exit: 1, by: 'sweep' as const };
    const reached = this.reached();
    const places = before.places ?? [];
    if (places.length && !places.some((p) => reached.has(p))) return { id, status: 'not-checked' as const, exit: 2, by: 'sweep' as const, hint: `None of its pages (${places.join(', ')}) was reached this time.` };
    return { id, status: 'gone' as const, exit: 0, by: 'sweep' as const };
  }
}

/** The tools, as MCP lists them. */
const TOOLS = [
  { name: 'sweep', description: 'Sweep the app: route checks, the monkey with probes, flows. Returns the ids of problems new since the last run (high and medium).', inputSchema: { type: 'object', properties: { scenarios: { type: 'array', items: { type: 'string' } }, kinds: { type: 'array', items: { type: 'string', enum: ['selftest', 'routes', 'monkey', 'crawl', 'flows'] } } } } },
  { name: 'findings', description: "The last sweep's problems, worst first. new: only those new or back again since the run before.", inputSchema: { type: 'object', properties: { new: { type: 'boolean' }, severity: { type: 'string', enum: ['high', 'medium', 'low', 'info'] }, kind: { type: 'string' } } } },
  { name: 'show', description: 'One problem by id: what it is, where, its screenshot, and its replay steps.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'replay', description: "Run a problem's minimal replay spec: shows or gone.", inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'verify', description: 'Is this problem fixed? gone, still, or not-checked (its pages were not reached).', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
];

type Rpc = { jsonrpc: '2.0'; id?: number | string; method: string; params?: Record<string, unknown> };

/** An MCP (JSON-RPC) message handler over the agent's verbs: null for notifications. */
export function mcpHandler(a: Agent) {
  const text = (x: unknown) => ({ type: 'text', text: JSON.stringify(x, null, 2) });
  return async (m: Rpc): Promise<object | null> => {
    if (m.id === undefined) return null;
    const ok = (result: unknown) => ({ jsonrpc: '2.0', id: m.id, result });
    switch (m.method) {
      case 'initialize': return ok({ protocolVersion: (m.params?.protocolVersion as string) ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'watchingeye', version: '0' } });
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: TOOLS });
      case 'tools/call': {
        const name = m.params?.name as string;
        const args = (m.params?.arguments ?? {}) as Record<string, unknown>;
        const id = String(args.id ?? '');
        try {
          if (name === 'sweep') return ok({ content: [text(await a.sweep({ scenarios: args.scenarios as string[], kinds: args.kinds as string[] }))] });
          if (name === 'findings') return ok({ content: [text(a.findings(args as { new?: boolean; severity?: Severity; kind?: string }))] });
          if (name === 'show') {
            const s = a.show(id);
            if (!s) return ok({ content: [text({ error: `no problem ${id} in the last run` })], isError: true });
            const img = s.screenshot ? [{ type: 'image', data: readFileSync(s.screenshot).toString('base64'), mimeType: 'image/png' }] : [];
            return ok({ content: [text(s), ...img] });
          }
          if (name === 'replay') return ok({ content: [text(await a.replay(id))] });
          if (name === 'verify') return ok({ content: [text(await a.verify(id))] });
          return { jsonrpc: '2.0', id: m.id, error: { code: -32602, message: `unknown tool ${name}` } };
        } catch (e) { return ok({ content: [text({ error: String(e) })], isError: true }); }
      }
      default: return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `unknown method ${m.method}` } };
    }
  };
}
