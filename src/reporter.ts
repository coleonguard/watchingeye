import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { flag } from './config.js';
import { type Finding, merge, type Merged, out, readJsonl, runDir, type StateRecord } from './findings.js';

/** Clears the last run, then turns findings and states into report.md, findings.json and contact sheets. */
export default class EyeReporter implements Reporter {
  private failed: string[] = [];
  constructor(private readonly opts: { title?: string } = {}) {}
  onBegin() { if (!flag('WATCHINGEYE_KEEP')) rmSync(runDir(), { recursive: true, force: true }); mkdirSync(runDir(), { recursive: true }); }
  onTestEnd(test: TestCase, result: TestResult) {
    if (result.status !== 'passed' && result.status !== 'skipped') this.failed.push(`${test.title}: ${result.error?.message?.split('\n')[0] ?? result.status}`);
  }
  async onEnd(_r: FullResult) {
    const run = runDir();
    const raw = readJsonl<Finding>(join(run, 'findings.jsonl')).filter((f) => f.scenario !== 'selftest');
    for (const f of this.failed) raw.push({ source: 'runner', kind: 'test-failed', severity: 'high', scenario: 'runner', message: f });
    const states = readJsonl<StateRecord>(join(run, 'states.jsonl'));
    const merged = merge(raw);
    writeFileSync(join(run, 'findings.json'), JSON.stringify(merged, null, 2));
    writeFileSync(join(run, 'report.md'), report(merged, states, raw.length, this.opts.title));
    const pages = await sheets(merged, raw, states);
    const count = (s: string) => merged.filter((f) => f.severity === s).length;
    console.log(`\nwatchingeye: ${states.length} states, ${merged.length} problems (high ${count('high')}, medium ${count('medium')}, low ${count('low')}, info ${count('info')})`);
    console.log(`  report  ${relative(process.cwd(), join(run, 'report.md'))}`);
    for (const p of pages) console.log(`  sheet   ${relative(process.cwd(), p)}`);
  }
}

/** The report as Markdown: every problem, worst first, with the tools that saw it and its screenshot. */
export function report(merged: Merged[], states: StateRecord[], raw: number, title = 'UI sweep') {
  const lines = [`# ${title}`, '', `${states.length} screens checked across ${new Set(states.map((s) => s.scenario)).size} scenarios; ${raw} sightings merged into ${merged.length} problems.`, ''];
  const by = new Map<string, number>();
  for (const f of merged) for (const s of f.sources) by.set(s, (by.get(s) ?? 0) + 1);
  lines.push(`By tool: ${[...by].map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`, '');
  for (const sev of ['high', 'medium', 'low', 'info'] as const) {
    const fs = merged.filter((f) => f.severity === sev);
    if (!fs.length) continue;
    lines.push(`## ${sev} (${fs.length})`, '');
    for (const f of fs) {
      const shot = f.state ? ` — shot \`run/shots/${f.state}.png\`` : '';
      lines.push(`- **${f.kind}** [${f.scenario}${f.test ? ` / ${f.test}` : ''}] ${f.message}${f.selector ? ` — \`${f.selector}\`` : ''} (${f.seen}× via ${f.sources.join(', ')})${shot}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const COLOR: Record<string, string> = { high: '#E5675F', medium: '#ECECEC', low: '#9A9EA5', info: '#7D828A' };

/** Contact sheets: every screen with a problem (boxes drawn on it) first, then the clean ones, 6 to a page. */
async function sheets(merged: Merged[], raw: Finding[], states: StateRecord[]) {
  const keep = new Set(merged.filter((f) => f.severity !== 'info').map((f) => `${f.kind}|${f.scenario}|${f.selector ?? f.message}`));
  const onState = new Map<string, Finding[]>();
  for (const f of raw) if (f.state && keep.has(`${f.kind}|${f.scenario}|${f.selector ?? f.message}`)) onState.set(f.state, [...(onState.get(f.state) ?? []), f]);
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
