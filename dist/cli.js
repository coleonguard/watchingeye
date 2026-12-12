#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { Agent, mcpHandler } from './agent.js';
const HELP = `watchingeye: tells you when your UI lies, and hands you a test that proves it.

  watchingeye sweep [--scenarios a,b] [--kinds routes,monkey]   exit 0 nothing new above low, 1 new problems, 2 broken run
  watchingeye findings [--new] [--severity medium] [--kind k] [--json]
  watchingeye show <id> [--json]
  watchingeye replay <id>                                       run its minimal replay spec: gone (0), shows (1), did not run (2)
  watchingeye verify <id>                                       exit 0 gone, 1 still there, 2 not checked
  watchingeye probe <check> [--scenario s] [--seed n] [--steps n]   one check (screen, keys, hover, axe, monkey) in one scenario, fast
  watchingeye style --infer [--scenarios a,b] [--write file]   a draft style.yaml from what the app uses
  watchingeye mcp                                               the same verbs as an MCP server on stdio

  --config <file>   the sweep's Playwright config (default: playwright.config.ts here)
  --out <dir>       its output directory (default: WATCHINGEYE_OUT, else .watchingeye beside the config)`;
const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv.splice(i, 2)[1] : undefined; };
const has = (name) => { const i = argv.indexOf(`--${name}`); if (i >= 0)
    argv.splice(i, 1); return i >= 0; };
const config = resolve(opt('config') ?? 'playwright.config.ts');
const outFlag = opt('out');
/** Where the config writes: --out, WATCHINGEYE_OUT, or what the config itself says (asked with `--list`). */
function whereOut() {
    if (outFlag)
        return resolve(outFlag);
    if (process.env.WATCHINGEYE_OUT)
        return resolve(process.env.WATCHINGEYE_OUT);
    if (existsSync(config)) {
        const tmp = join(mkdtempSync(join(tmpdir(), 'eye-where-')), 'out');
        spawnSync('npx', ['playwright', 'test', '-c', config, '--list'], { env: { ...process.env, WATCHINGEYE_WHERE: tmp }, stdio: 'ignore' });
        if (existsSync(tmp))
            return readFileSync(tmp, 'utf8').trim();
    }
    return join(dirname(config), '.watchingeye');
}
const out = whereOut();
const scenarios = opt('scenarios')?.split(',').filter(Boolean);
const kinds = opt('kinds')?.split(',').filter(Boolean);
const severity = opt('severity');
const kind = opt('kind');
const json = has('json');
const infer = has('infer');
const writeTo = opt('write');
const scenario = opt('scenario');
const seed = opt('seed');
const steps = opt('steps');
const fresh = has('new');
const [verb, id] = argv;
const agent = new Agent({ out, config });
const say = (x) => process.stdout.write(`${typeof x === 'string' ? x : JSON.stringify(x, null, 2)}\n`);
async function main() {
    switch (verb) {
        case 'sweep': {
            if (!existsSync(config)) {
                say(`no config at ${config}: pass --config`);
                return 2;
            }
            const r = await agent.sweep({ scenarios, kinds });
            say(r);
            return r.exit;
        }
        case 'probe': {
            if (!existsSync(config)) {
                say(`no config at ${config}: pass --config`);
                return 2;
            }
            const r = await agent.probe(id ?? '', { scenario, seed: seed ? Number(seed) : undefined, steps: steps ? Number(steps) : undefined }).catch((e) => ({ exit: 2, findings: [], output: e.message }));
            if (json)
                say(r);
            else {
                for (const f of r.findings)
                    say(`${f.id}  ${f.severity.padEnd(6)} ${f.kind}  ${f.selector ?? ''}  ${f.message}`.slice(0, 300));
                if ('output' in r && r.output)
                    say(r.output);
            }
            return r.exit;
        }
        case 'findings': {
            const fs = agent.findings({ new: fresh, severity, kind });
            if (json)
                say(fs);
            else
                for (const f of fs)
                    say(`${f.id}  ${f.severity.padEnd(6)} ${f.kind}  ${f.selector ?? ''}  ${f.message.slice(0, 110)}`);
            return 0;
        }
        case 'show': {
            const s = id ? agent.show(id) : null;
            if (!s) {
                say(`no problem ${id ?? '(no id)'} in the last run`);
                return 2;
            }
            if (json)
                say(s);
            else {
                const f = s.finding;
                say(`${f.id} ${f.severity} ${f.kind}\n${f.message}\nwhere: ${(f.places ?? []).join(', ')} in ${f.scenarios.join(', ')}${f.selector ? `\nselector: ${f.selector}` : ''}${s.screenshot ? `\nscreenshot: ${s.screenshot}` : ''}`);
                if (s.replay)
                    say(s.replay.reproduced ? `replay: ${s.replay.steps} steps (from ${s.replay.from})${s.replay.mode === 'tape' ? ' on the recorded tape' : ''}: ${s.replay.spec}${s.replay.broken ? ` (does not compile: ${s.replay.broken[0]})` : ''}` : `replay: did not show again after ${s.replay.from} steps`);
            }
            return 0;
        }
        case 'replay':
        case 'verify': {
            if (!id) {
                say(HELP);
                return 2;
            }
            const r = verb === 'replay' ? await agent.replay(id) : await agent.verify(id);
            say(r);
            return r.exit;
        }
        case 'style': {
            if (!infer) {
                say('watchingeye style --infer: the only style verb (the eye checks a style.yaml on every sweep)');
                return 2;
            }
            const r = await agent.inferStyle({ scenarios });
            if (r.exit) {
                say(r);
                return r.exit;
            }
            const file = resolve(writeTo ?? join(dirname(config), 'style.draft.yaml'));
            writeFileSync(file, r.yaml);
            say(json ? { file, screens: r.screens, outliers: r.outliers } : `${file}: from ${r.screens} screens, ${r.outliers.length} outliers\n${r.yaml}`);
            return 0;
        }
        case 'mcp': {
            const handle = mcpHandler(agent);
            const rl = createInterface({ input: process.stdin });
            for await (const line of rl) {
                if (!line.trim())
                    continue;
                let msg;
                try {
                    msg = JSON.parse(line);
                }
                catch {
                    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } })}\n`);
                    continue;
                }
                const res = await handle(msg);
                if (res)
                    process.stdout.write(`${JSON.stringify(res)}\n`);
            }
            return 0;
        }
        default:
            say(HELP);
            return verb && verb !== 'help' && verb !== '--help' ? 2 : 0;
    }
}
main().then((code) => { process.exitCode = code; }, (e) => { process.stderr.write(`${e?.stack ?? e}\n`); process.exitCode = 2; });
