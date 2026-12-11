import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { placeOf } from './findings.js';
import { inferStyle, styleYaml } from './style.js';
/** The default runner: `npx playwright test …`, output collected (never on stdout: MCP speaks there). */
export const playwright = (args, env) => new Promise((done) => {
    const p = spawn('npx', ['playwright', 'test', ...args], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const keep = (b) => { output = (output + b.toString()).slice(-20_000); };
    p.stdout.on('data', keep);
    p.stderr.on('data', keep);
    p.on('close', (status) => done({ status: status ?? 1, output }));
    p.on('error', (e) => done({ status: 127, output: String(e) }));
});
const RANK = { high: 0, medium: 1, low: 2, info: 3 };
export class Agent {
    o;
    run;
    constructor(o, run = playwright) {
        this.o = o;
        this.run = run;
    }
    dir = () => join(this.o.out, 'run');
    read(file, fallback) {
        const p = join(this.dir(), file);
        try {
            return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback;
        }
        catch {
            return fallback;
        }
    }
    reached() {
        const p = join(this.dir(), 'states.jsonl');
        if (!existsSync(p))
            return new Set();
        return new Set(readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => { try {
            return placeOf(JSON.parse(l).url);
        }
        catch {
            return '';
        } }));
    }
    /** The last run's problems, worst first; `new` keeps those new or back again since the run before. */
    findings(q = {}) {
        let fs = this.read('findings.json', []);
        if (q.new) {
            const d = this.read('diff.json', null);
            // No earlier run: everything is new.
            if (d) {
                const ids = new Set([...(d.new ?? []), ...(d.regressed ?? [])].map((f) => f.id));
                fs = fs.filter((f) => ids.has(f.id));
            }
        }
        if (q.severity)
            fs = fs.filter((f) => RANK[f.severity] <= RANK[q.severity]);
        if (q.kind)
            fs = fs.filter((f) => f.kind === q.kind);
        return fs;
    }
    /** One problem: what it is, its screenshot, and how it replays. */
    show(id) {
        const finding = this.findings().find((f) => f.id === id);
        if (!finding)
            return null;
        // Its own state's screenshot, else the last screen of its scenario at its page.
        let state = finding.state;
        if (!state) {
            const p = join(this.dir(), 'states.jsonl');
            const rows = existsSync(p) ? readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => { try {
                return JSON.parse(l);
            }
            catch {
                return null;
            } }).filter((r) => r !== null) : [];
            state = rows.filter((r) => finding.scenarios.includes(r.scenario) && placeOf(r.url) === placeOf(finding.url ?? '')).at(-1)?.state;
        }
        const screenshot = state ? join(this.dir(), 'shots', `${state}.png`) : undefined;
        const replay = this.read(join('repro', `${id}.json`), null);
        return { finding, screenshot: screenshot && existsSync(screenshot) ? screenshot : undefined, replay };
    }
    /** Sweep (some scenarios, some kinds). Exit 0 nothing new above low, 1 something new above low, 2 the run broke. */
    async sweep(q) {
        const args = ['-c', this.o.config, ...(q.kinds ?? []).flatMap((k) => ['--project', k])];
        const env = { ...q.env };
        if (q.scenarios?.length)
            env.WATCHINGEYE_SCENARIOS = q.scenarios.join(',');
        if (q.noShrink)
            env.WATCHINGEYE_NO_SHRINK = '1';
        const r = await this.run(args, env);
        const fresh = this.findings({ new: true, severity: 'medium' }).map((f) => f.id);
        // Playwright exits 1 when a test failed (a scenario that threw, a self-test): the sweep itself is suspect.
        const exit = r.status !== 0 ? 2 : fresh.length ? 1 : 0;
        return { exit, new: fresh, total: this.findings().length, ...(r.status !== 0 ? { output: r.output.slice(-4000) } : {}) };
    }
    /**
     * A draft style spec from what the app uses: a route sweep that measures type, spacing, radius and colour on
     * every screen, rolled up into scales, with the rare values listed as outliers.
     */
    async inferStyle(q = {}) {
        const s = await this.sweep({ scenarios: q.scenarios, kinds: ['routes'], noShrink: true, env: { WATCHINGEYE_STYLE_SCAN: '1' } });
        const p = join(this.dir(), 'style.jsonl');
        const rows = existsSync(p) ? readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
        if (!rows.length)
            return { exit: 2, hint: 'No screens were measured: did the route sweep run?', output: s.output };
        const d = inferStyle(rows.map((r) => r.scan), { ground: rows[0].ground, colors: rows.flatMap((r) => r.colors) });
        const notes = [
            `Inferred by watchingeye from ${rows.length} screens. Edit it, then name it style.yaml and give it to defineEye({ style }).`,
            'Rare values were left off the scales. Keep the ones that are deliberate; the rest are what to fix:',
            ...d.outliers.map((o) => `  ${o}`),
        ];
        return { exit: 0, screens: rows.length, spec: d.spec, outliers: d.outliers, yaml: styleYaml(d.spec, notes) };
    }
    /** Run a problem's replay spec: `shows` when the spec fails (it fails while the problem is there). */
    async replay(id) {
        const rec = this.read(join('repro', `${id}.json`), null);
        const spec = join(this.dir(), 'repro', `${id}.spec.ts`);
        if (!rec?.reproduced || !existsSync(spec))
            return { id, status: 'no-replay', exit: 2, hint: 'No replay spec for this problem: only problems the monkey found get one. Use verify, which re-sweeps.' };
        const r = await this.run(['-c', join(this.dir(), 'repro'), `${id}.spec.ts`], {});
        return { id, status: r.status === 0 ? 'gone' : 'shows', exit: 0, spec, steps: rec.steps, ...(r.status !== 0 ? { output: r.output.slice(-4000) } : {}) };
    }
    /**
     * Is it fixed? With a replay spec, run it. Without, sweep the scenarios it showed in and look for it; gone only
     * if its pages were reached. Exit 0 gone, 1 still there, 2 not checked (or unknown id).
     */
    async verify(id) {
        const before = this.findings().find((f) => f.id === id);
        const rep = await this.replay(id);
        if (rep.status === 'gone')
            return { id, status: 'gone', exit: 0, by: 'replay', spec: rep.spec };
        if (rep.status === 'shows')
            return { id, status: 'still', exit: 1, by: 'replay', spec: rep.spec, output: rep.output };
        if (!before)
            return { id, status: 'unknown', exit: 2, hint: 'No such problem in the last run.' };
        const s = await this.sweep({ scenarios: before.scenarios, noShrink: true });
        if (s.exit === 2)
            return { id, status: 'not-checked', exit: 2, by: 'sweep', hint: 'The sweep broke.', output: s.output };
        if (this.findings().some((f) => f.id === id))
            return { id, status: 'still', exit: 1, by: 'sweep' };
        const reached = this.reached();
        const places = before.places ?? [];
        if (places.length && !places.some((p) => reached.has(p)))
            return { id, status: 'not-checked', exit: 2, by: 'sweep', hint: `None of its pages (${places.join(', ')}) was reached this time.` };
        return { id, status: 'gone', exit: 0, by: 'sweep' };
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
/** An MCP (JSON-RPC) message handler over the agent's verbs: null for notifications. */
export function mcpHandler(a) {
    const text = (x) => ({ type: 'text', text: JSON.stringify(x, null, 2) });
    return async (m) => {
        if (m.id === undefined)
            return null;
        const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result });
        switch (m.method) {
            case 'initialize': return ok({ protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'watchingeye', version: '0' } });
            case 'ping': return ok({});
            case 'tools/list': return ok({ tools: TOOLS });
            case 'tools/call': {
                const name = m.params?.name;
                const args = (m.params?.arguments ?? {});
                const id = String(args.id ?? '');
                try {
                    if (name === 'sweep')
                        return ok({ content: [text(await a.sweep({ scenarios: args.scenarios, kinds: args.kinds }))] });
                    if (name === 'findings')
                        return ok({ content: [text(a.findings(args))] });
                    if (name === 'show') {
                        const s = a.show(id);
                        if (!s)
                            return ok({ content: [text({ error: `no problem ${id} in the last run` })], isError: true });
                        const img = s.screenshot ? [{ type: 'image', data: readFileSync(s.screenshot).toString('base64'), mimeType: 'image/png' }] : [];
                        return ok({ content: [text(s), ...img] });
                    }
                    if (name === 'replay')
                        return ok({ content: [text(await a.replay(id))] });
                    if (name === 'verify')
                        return ok({ content: [text(await a.verify(id))] });
                    return { jsonrpc: '2.0', id: m.id, error: { code: -32602, message: `unknown tool ${name}` } };
                }
                catch (e) {
                    return ok({ content: [text({ error: String(e) })], isError: true });
                }
            }
            default: return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `unknown method ${m.method}` } };
        }
    };
}
