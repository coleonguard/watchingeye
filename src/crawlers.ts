import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { scrub } from './config.js';
import { type Finding, out } from './findings.js';

const run = promisify(execFile);

/** Where the outside tools are installed (see the README): beside the eye's output, or set by env. */
export const qaAgentBin = () => process.env.WATCHINGEYE_QA_AGENT ?? join(out(), 'venv/bin/qa-agent');
export const explorbotBin = () => process.env.WATCHINGEYE_EXPLORBOT ?? join(out(), 'explorbot/node_modules/.bin');

export type QaFinding = Record<string, unknown> & { title?: string; description?: string; severity?: string; category?: string; url?: string; test_name?: string };

const SEV: Record<string, Finding['severity']> = { critical: 'high', high: 'high', medium: 'medium', low: 'low', info: 'info' };

/**
 * What qa-agent reports that is not the app's problem, found by checking its findings against the other tools:
 * driver messages from headless WebGL, and 'meter', a valid ARIA 1.2 role its list lacks.
 */
export function qaNoise(f: QaFinding): boolean {
  const warnings = (f.metadata as { warnings?: string[] } | undefined)?.warnings ?? [];
  if (f.category === 'console_error' && warnings.length && warnings.every((w) => /GL Driver Message/.test(w))) return true;
  if (/Invalid ARIA role/i.test(String(f.title)) && /'meter'/.test(String(f.description))) return true;
  return false;
}

/** One qa-agent finding as an eye finding, or null when it is noise. */
export function fromQa(f: QaFinding, scenario: string, secrets: string[] = ['token']): Finding | null {
  if (qaNoise(f)) return null;
  let sev = SEV[String(f.severity ?? 'low').toLowerCase()] ?? 'low';
  // qa-agent asks for 44 px targets (WCAG AAA) and skip links; axe already holds the 24 px AA minimum.
  if (/Small click targets|skip navigation/i.test(String(f.title))) sev = 'low';
  const selector = String(f.element_selector ?? f.element_text ?? f.title ?? '').slice(0, 160) || undefined;
  const hide = (s: string) => secrets.reduce((x, k) => x.replace(new RegExp(`(${k}=)[^&"]+`, 'g'), '$1…'), s);
  return {
    source: 'qa-agent', kind: `qa:${String(f.category ?? f.test_name ?? 'finding').toLowerCase().replace(/\s+/g, '-')}`, severity: sev, scenario, test: 'qa-agent',
    url: scrub(String(f.url ?? ''), secrets), selector,
    message: `${f.title ?? ''}${f.description ? `: ${f.description}` : ''}`.slice(0, 400), extra: { raw: JSON.parse(hide(JSON.stringify(f))) },
  };
}

/** Run qa-agent's focused suites on the given URLs; returns its findings as eye findings. */
export async function runQaAgent(urls: string[], dir: string, scenario: string, o: { instructions?: string; secrets?: string[] } = {}): Promise<Finding[]> {
  const args = ['--mode', 'focused', '--output', 'json', '--output-dir', dir, '--screenshots', '--max-interactions', '25', '--rate-limit', '0', '--timeout', '20000',
    ...(o.instructions && (process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY) ? ['--instructions', o.instructions] : []),
    ...urls];
  const res = await run(qaAgentBin(), args, { maxBuffer: 64 * 1024 * 1024, timeout: 840_000 }).catch((e: { stdout?: string; stderr?: string }) => e);
  const json = newest(dir, (n) => n.endsWith('.json'));
  if (!json) return [{ source: 'qa-agent', kind: 'tool-failed', severity: 'medium', scenario, message: `qa-agent wrote no report: ${String((res as { stderr?: string }).stderr ?? '').slice(-300)}` }];
  const data = JSON.parse(readFileSync(json, 'utf8')) as { findings?: QaFinding[]; pages?: { url: string; findings?: QaFinding[] }[] };
  const all = [...(data.findings ?? []), ...(data.pages ?? []).flatMap((p) => (p.findings ?? []).map((f) => ({ url: p.url, ...f })))];
  return all.map((f) => fromQa(f, scenario, o.secrets)).filter((x): x is Finding => x !== null);
}

/**
 * Run Explorbot (testomatio/explorbot, Elastic License 2.0: a separate dev tool, never shipped) from a start
 * path. Needs Node 24 beside it and EXPLORBOT_AI_PROVIDER plus that provider's key in the environment.
 */
export async function runExplorbot(start: string, baseUrl: string, origin: string, dir: string, scenario: string, o: { knowledge: string; tests?: number }): Promise<Finding[]> {
  const bin = explorbotBin();
  const res = await run(join(bin, 'explorbot'), ['explore', start, '--base-url', baseUrl, '--headless', '--max-tests', String(o.tests ?? Number(process.env.WATCHINGEYE_EXPLORBOT_TESTS ?? 5)), '--max-duration', '20'], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, EXPLORBOT_URL: origin, EXPLORBOT_OUTPUT: dir, EXPLORBOT_NO_BANNER: '1', EXPLORBOT_KNOWLEDGE: o.knowledge },
    maxBuffer: 64 * 1024 * 1024, timeout: 1_440_000,
  }).catch((e: { stdout?: string; stderr?: string }) => e);
  const reports = files(dir).filter((f) => f.endsWith('.md') && /report/i.test(f));
  if (!reports.length) return [{ source: 'explorbot', kind: 'tool-failed', severity: 'medium', scenario, message: `Explorbot wrote no report: ${String(res.stderr ?? res.stdout ?? '').slice(-400)}` }];
  // Its report lists each test with a verdict; a failed one is a finding with the report to look at.
  const found: Finding[] = [];
  for (const r of reports) for (const line of readFileSync(r, 'utf8').split('\n')) {
    if (/\b(fail(ed)?|✗|✘|error)\b/i.test(line) && line.trim().length > 8) found.push({ source: 'explorbot', kind: 'explorbot-failed-test', severity: 'medium', scenario, test: 'explorbot', message: line.replace(/[#*`|]/g, '').trim().slice(0, 300), extra: { report: r } });
  }
  return found;
}

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else found.push(p); } };
  walk(dir);
  return found;
}

function newest(dir: string, keep: (name: string) => boolean): string | undefined {
  return files(dir).filter((f) => keep(f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}
