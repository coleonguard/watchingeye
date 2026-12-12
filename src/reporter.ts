import { Graph, summarise as covSummary, type CoverageSummary, type GraphJSON } from './coverage.js';
import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { flag } from './config.js';
import { type Finding, merge, type Merged, out, placeOf, readJsonl, runDir, stableId, type StateRecord } from './findings.js';
import { compare, type Diff, loadHistory, type RunRecord, saveRun } from './history.js';

/** Clears the last run, then turns findings and states into report.md, findings.json and contact sheets. */
export default class EyeReporter implements Reporter {
  private failed: string[] = [];
  private ran = 0;
  private skipped: string[] = [];
  constructor(private readonly opts: { title?: string } = {}) {}
  // The run folder is emptied by the global setup (sweepConfig), so other reporters cannot leave it stale.
  onBegin() { mkdirSync(runDir(), { recursive: true }); }
  onTestEnd(test: TestCase, result: TestResult) {
    this.ran++;
    if (result.status === 'skipped') this.skipped.push(`${test.title}: ${test.annotations?.find((a) => a.type === 'skip')?.description ?? 'skipped'}`);
    if (result.status !== 'passed' && result.status !== 'skipped') this.failed.push(`${test.title}: ${result.error?.message?.split('\n')[0] ?? result.status}`);
  }
  async onEnd(_r?: FullResult) {
    // Nothing ran (playwright test --list, or a filter that matched nothing): keep the last report.
    if (!this.ran) return;
    await summarise({ title: this.opts.title, failed: this.failed, skipped: this.skipped });
  }
}

/**
 * Merge the run's findings into findings.json, report.md and contact sheets. Called by the reporter, and by the
 * global teardown when the reporter did not run (another --reporter replaced it).
 */
export async function summarise(o: { title?: string; failed?: string[]; skipped?: string[] } = {}) {
  const run = runDir();
  const raw = readJsonl<Finding>(join(run, 'findings.jsonl')).filter((f) => f.scenario !== 'selftest');
  for (const f of o.failed ?? []) raw.push({ source: 'runner', kind: 'test-failed', severity: 'high', scenario: 'runner', message: f });
  const states = readJsonl<StateRecord>(join(run, 'states.jsonl'));
  const merged = merge(raw, states);
  mkdirSync(run, { recursive: true });
  // What the monkey's replays found out, by stable id.
  const reproDir = join(run, 'repro');
  if (existsSync(reproDir)) for (const file of readdirSync(reproDir).filter((x) => x.endsWith('.json'))) {
    const r = JSON.parse(readFileSync(join(reproDir, file), 'utf8')) as { id: string } & NonNullable<Merged['repro']>;
    const f = merged.find((m) => m.id === r.id);
    if (f) f.repro = { reproduced: r.reproduced, from: r.from, steps: r.steps, replays: r.replays, ...(r.spec ? { spec: r.spec } : {}), ...(r.mode ? { mode: r.mode } : {}), ...(r.broken ? { broken: r.broken } : {}) };
  }
  // Run to run: compare with the kept runs, then keep this one.
  const runFile = join(run, 'run.json');
  const id = (existsSync(runFile) ? (JSON.parse(readFileSync(runFile, 'utf8')) as { id?: string }).id : undefined) ?? process.env.WATCHINGEYE_RUN ?? `${Date.now()}`;
  const now: RunRecord = { id, findings: merged, places: [...new Set(states.map((s) => placeOf(s.url)))] };
  const history = loadHistory(out()).filter((r) => r.id !== id);
  const diff = history.length ? compare(history, now) : undefined;
  if (diff) writeFileSync(join(run, 'diff.json'), JSON.stringify(diff, null, 2));
  saveRun(out(), now);
  writeFileSync(join(run, 'findings.json'), JSON.stringify(merged, null, 2));
  // What the monkey reached, per scenario, across its seeds.
  const covDir = join(run, 'coverage');
  const graphs: Record<string, Graph[]> = {};
  if (existsSync(covDir)) for (const file of readdirSync(covDir).filter((x) => x.endsWith('.json'))) {
    const j = JSON.parse(readFileSync(join(covDir, file), 'utf8')) as GraphJSON & { scenario: string };
    (graphs[j.scenario] ??= []).push(Graph.from(j));
  }
  const coverage = covSummary(graphs);
  if (coverage.length) writeFileSync(join(run, 'coverage.json'), JSON.stringify(coverage, null, 2));
  writeFileSync(join(run, 'report.md'), report(merged, states, raw.length, o.title ?? process.env.WATCHINGEYE_TITLE, o.skipped ?? [], diff, coverage));
  const pages = await sheets(merged, raw, states);
  const count = (s: string) => merged.filter((f) => f.severity === s).length;
  console.log(`\nwatchingeye: ${states.length} states, ${merged.length} problems (high ${count('high')}, medium ${count('medium')}, low ${count('low')}, info ${count('info')})`);
  console.log(`  report  ${relative(process.cwd(), join(run, 'report.md'))}`);
  for (const p of pages) console.log(`  sheet   ${relative(process.cwd(), p)}`);
}

/** The report as Markdown: every problem, worst first, with the tools that saw it and its screenshot. */
export function report(merged: Merged[], states: StateRecord[], raw: number, title = 'UI sweep', skipped: string[] = [], diff?: Diff, coverage: CoverageSummary[] = []) {
  const lines = [`# ${title}`, '', `${states.length} screens checked across ${new Set(states.map((s) => s.scenario)).size} scenarios; ${raw} sightings merged into ${merged.length} problems.`, ''];
  const by = new Map<string, number>();
  for (const f of merged) for (const s of f.sources) by.set(s, (by.get(s) ?? 0) + 1);
  lines.push(`By tool: ${[...by].map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`, '');
  if (diff) {
    const n = (k: keyof Diff) => diff[k].length;
    lines.push('## Since the last run', '', `${n('new')} new, ${n('fixed')} fixed, ${n('regressed')} back again, ${n('still')} still there, ${n('flaky')} flaky, ${n('notChecked')} not checked (their pages were not reached).`, '');
    const list = (head: string, fs: Merged[], how?: (f: Merged) => string) => { if (fs.length) lines.push(`${head}:`, ...fs.map((f) => `- \`${f.id}\` ${f.kind}${f.selector ? ` \`${f.selector}\`` : ''} — ${f.message.slice(0, 120)}${how ? how(f) : ''}`), ''); };
    // Not checked says how it was reached before: the scenarios (and tests) to run, or seed, to reach it again.
    const reach = (f: Merged) => `\n  - last reached by ${f.scenarios.map((x) => `\`${x}\``).join(', ')}${f.test ? ` (${f.test})` : ''} at ${f.places.slice(0, 3).join(', ')}: run ${f.scenarios.length > 1 ? 'one of those scenarios' : 'that scenario'} again, or seed one that reaches it`;
    list('New', diff.new); list('Back again', diff.regressed); list('Fixed', diff.fixed); list('Not checked', diff.notChecked, reach); list('Flaky', diff.flaky);
  }
  for (const sev of ['high', 'medium', 'low', 'info'] as const) {
    const fs = merged.filter((f) => f.severity === sev);
    if (!fs.length) continue;
    lines.push(`## ${sev} (${fs.length})`, '');
    for (const f of fs) {
      const shot = f.state ? ` — shot \`run/shots/${f.state}.png\`` : '';
      const where = `${(f.scenarios ?? [f.scenario]).join(', ')}${f.viewports?.length ? ` · ${f.viewports.map((w) => `${w}px`).join(', ')}` : ''}${f.test && (f.scenarios?.length ?? 1) === 1 ? ` / ${f.test}` : ''}`;
      const many = (f.elements ?? 1) > 1 ? `, ${f.elements} elements like it` : '';
      lines.push(`- \`${f.id}\` **${f.kind}** [${where}] ${f.message}${f.selector ? ` — \`${f.selector}\`` : ''} (${f.seen}× via ${f.sources.join(', ')}${many})${shot}`);
      for (const other of (f.messages ?? []).slice(1)) lines.push(`  - also: ${other}`);
      if (f.repro?.reproduced) lines.push(`  - replay: ${f.repro.steps} step${f.repro.steps === 1 ? '' : 's'} (shrunk from ${f.repro.from} in ${f.repro.replays} replays${f.repro.mode === 'tape' ? ', on the recorded tape: it does not show on a fresh app' : ''}): \`${relative(process.cwd(), f.repro.spec ?? '')}\`${f.repro.broken ? ` (does not compile: ${f.repro.broken[0]})` : ''}`);
      else if (f.repro) lines.push(`  - replay: did not show again in a fresh app after the same ${f.repro.from} steps (flaky, or it needs timing the replay lacks)`);
    }
    lines.push('');
  }
  // What did not run says how much a quiet report is worth.
  if (coverage.length) {
    // How much the monkey reached: a quiet report means little if it pressed a fraction of the controls.
    lines.push('## Coverage (monkey)', '');
    for (const c of coverage) {
      const pct = c.seen ? Math.round((100 * c.pressed) / c.seen) : 0;
      lines.push(`- \`${c.scenario}\`: ${c.screens} screens, ${c.pressed} of ${c.seen} controls pressed (${pct}%)${c.avoided.length ? `; ${c.avoided.length} avoided on purpose (${c.avoided.slice(0, 4).map((x) => x.split('|')[1]).join(', ')})` : ''}`);
      for (const n of c.never.slice(0, 8)) lines.push(`  - never pressed on ${n.url}: ${n.controls.slice(0, 6).map((x) => `"${x.split('|')[1]}"`).join(', ')}${n.controls.length > 6 ? `, and ${n.controls.length - 6} more` : ''}`);
      if (c.never.length > 8) lines.push(`  - and ${c.never.length - 8} more screens with controls never pressed`);
    }
    lines.push('');
  }
  if (skipped.length) lines.push('## Not run', '', ...skipped.map((x) => `- ${x}`), '');
  return lines.join('\n');
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const COLOR: Record<string, string> = { high: '#E5675F', medium: '#ECECEC', low: '#9A9EA5', info: '#7D828A' };

/** Contact sheets: every screen with a problem (boxes drawn on it) first, then the clean ones, 6 to a page. */
async function sheets(merged: Merged[], raw: Finding[], states: StateRecord[]) {
  const keep = new Set(merged.filter((f) => f.severity !== 'info').map((f) => f.id));
  const onState = new Map<string, Finding[]>();
  for (const f of raw) if (f.state && keep.has(stableId(f))) onState.set(f.state, [...(onState.get(f.state) ?? []), f]);
  const unique = [...new Map(states.map((s) => [s.state, s])).values()].filter((s) => existsSync(s.shot));
  const ordered = [...unique.filter((s) => onState.has(s.state)), ...unique.filter((s) => !onState.has(s.state))];
  const tiles = ordered.map((s) => {
    const fs = onState.get(s.state) ?? [];
    const k = 680 / s.viewport.width;
    const boxes = fs.filter((f) => f.box).map((f) => `<div class="b" style="left:${f.box!.x * k}px;top:${f.box!.y * k}px;width:${Math.max(4, f.box!.w * k)}px;height:${Math.max(4, f.box!.h * k)}px;border-color:${COLOR[f.severity]}"></div>`).join('');
    const notes = [...new Set(fs.map((f) => `<li style="color:${COLOR[f.severity]}">${esc(f.kind)}: ${esc(f.message.slice(0, 110))}</li>`))].slice(0, 6).join('');
    return `<figure><div class="img" style="height:${s.viewport.height * k}px"><img src="file://${s.shot}" width="680">${boxes}</div><figcaption><b>${esc(s.scenario)}</b> · ${esc(s.test)} · ${esc(s.url.split('?')[0]!)} · ${s.viewport.width}px<ul>${notes}</ul></figcaption></figure>`;
  });
  const made: string[] = [];
  const dir = join(out(), 'sheets');
  rmSync(dir, { recursive: true, force: true });
  if (!tiles.length) return made;
  mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch();
  try {
    for (let i = 0; i < tiles.length; i += 6) {
      const html = `<!doctype html><meta charset=utf-8><style>body{margin:0;padding:16px;background:#08090A;color:#ECECEC;font:12px Inter,system-ui;display:grid;grid-template-columns:repeat(2,680px);gap:16px}
figure{margin:0}.img{position:relative;overflow:hidden;border:1px solid #1B1D20}.b{position:absolute;border:2px solid}figcaption{padding:6px 0;color:#9A9EA5}ul{margin:4px 0;padding-left:16px}</style>${tiles.slice(i, i + 6).join('')}`;
      const file = join(dir, `sheet-${i / 6 + 1}.html`);
      writeFileSync(file, html);
      const page = await browser.newPage({ viewport: { width: 1408, height: 900 } });
      await page.goto(`file://${file}`);
      await page.waitForLoadState('load');
      const png = file.replace(/\.html$/, '.png');
      await page.screenshot({ path: png, fullPage: true });
      await page.close();
      made.push(png);
    }
  } finally { await browser.close(); }
  return made;
}
