// Draws the README's pictures from a real demo sweep: findings with the problem boxed, the CLI, a replay and the
// benchmark. Run a demo sweep first (`node bin/bench.mjs kanban-board checkout-wizard`), then:
//
//   node bin/readme-images.mjs
//
// Writes docs/images/*.png. Nothing here is drawn by hand: every word and box comes from a run.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'docs', 'images');
mkdirSync(out, { recursive: true });
const run = (demo) => join(root, 'demos', demo, '.watchingeye', 'run');
const findings = (demo) => JSON.parse(readFileSync(join(run(demo), 'findings.json'), 'utf8'));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** A PNG's size, from its header. */
const size = (p) => { const b = readFileSync(p); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };
const img = (p) => `data:image/png;base64,${readFileSync(p).toString('base64')}`;

const CSS = `
  * { box-sizing: border-box; margin: 0; }
  body { background: #08090A; color: #ECECEC; font: 13px/1.5 Inter, -apple-system, system-ui, sans-serif; padding: 28px; width: max-content; }
  .mono { font-family: 'JetBrains Mono', ui-monospace, Menlo, monospace; }
  .card { border: 1px solid #1B1D20; border-radius: 10px; background: #0E0F11; overflow: hidden; }
  .shot { position: relative; overflow: hidden; border-bottom: 1px solid #1B1D20; }
  .shot img { display: block; }
  .ring { position: absolute; border: 2px solid #ECECEC; border-radius: 4px; box-shadow: 0 0 0 9999px rgba(8,9,10,.55); }
  .body { padding: 16px 18px 18px; }
  .row { display: flex; gap: 10px; align-items: baseline; }
  .kind { font-weight: 600; font-size: 14px; }
  .sev { font-size: 11px; color: #9A9EA5; border: 1px solid #26292D; border-radius: 999px; padding: 1px 8px; }
  .id { color: #5A5F66; font-size: 12px; margin-left: auto; }
  .msg { color: #9A9EA5; margin-top: 6px; max-width: 640px; }
  .meta { color: #7D828A; font-size: 12px; margin-top: 10px; }
  .meta b { color: #ECECEC; font-weight: 500; }
  .label { font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: #7D828A; margin-bottom: 10px; }
  .label.path { text-transform: none; letter-spacing: 0; font-family: 'JetBrains Mono', ui-monospace, Menlo, monospace; font-size: 11.5px; }
  pre { font: 12px/1.6 'JetBrains Mono', ui-monospace, Menlo, monospace; color: #ECECEC; white-space: pre; }
  .dim { color: #5A5F66; } .sub { color: #9A9EA5; }
  table { border-collapse: collapse; font-size: 12.5px; }
  th { text-align: left; font-weight: 500; color: #7D828A; font-size: 11px; padding: 0 18px 8px 0; }
  td { padding: 6px 18px 6px 0; border-top: 1px solid #16181B; }
  td.n { font-family: 'JetBrains Mono', ui-monospace, Menlo, monospace; text-align: right; }
  .grid { display: grid; gap: 16px; }
`;

async function shoot(page, name, html) {
  await page.setContent(`<!doctype html><meta charset=utf-8><style>${CSS}</style><body>${html}</body>`);
  await page.evaluate(() => document.fonts.ready);
  await page.locator('body').screenshot({ path: join(out, `${name}.png`) });
  console.log(`  docs/images/${name}.png`);
}

/** A finding with its screenshot cropped around the problem, the problem boxed. */
function findingCard(demo, f, { w = 760, h = 300, pad = 120, steps } = {}) {
  const shot = join(run(demo), 'shots', `${f.state}.png`);
  if (!existsSync(shot)) throw new Error(`no screenshot for ${f.id}`);
  const raw = f.box ?? { x: 0, y: 0, w: 0, h: 0 };
  // A problem wider than the card (a banner): show the whole screen, scaled to fit. Else crop around it.
  const px = size(shot);
  // The box is measured on the whole page, the screenshot is the screen: a problem below the fold is not in it.
  if (raw.y >= px.h || raw.x >= px.w) throw new Error(`${f.id}: its box is outside its screenshot (${raw.x},${raw.y} on ${px.w}x${px.h})`);
  const k = raw.w > w - 40 ? w / px.w : 1;
  const b = { x: raw.x * k, y: raw.y * k, w: raw.w * k, h: raw.h * k };
  const W = px.w * k, H = px.h * k;
  const x0 = Math.max(0, Math.min(W - w, b.x + b.w / 2 - w / 2));
  const y0 = Math.max(0, Math.min(H - h, b.y + b.h / 2 - h / 2));
  const ring = f.box ? `<div class="ring" style="left:${b.x - x0 - 5}px;top:${b.y - y0 - 5}px;width:${b.w + 10}px;height:${b.h + 10}px"></div>` : '';
  const where = [...new Set([...(f.scenarios ?? [f.scenario])])].join(', ');
  const replay = steps ? ` · replay <b>${steps}</b>` : '';
  void pad;
  return `<div class="card" style="width:${w}px">
    <div class="shot" style="width:${w}px;height:${h}px"><img src="${img(shot)}" style="width:${W}px;margin:-${y0}px 0 0 -${x0}px">${ring}</div>
    <div class="body">
      <div class="row"><span class="kind mono">${esc(f.kind)}</span><span class="sev">${esc(f.severity)}</span><span class="id mono">${esc(f.id)}</span></div>
      <div class="msg">${esc(f.message)}</div>
      <div class="meta">scenario <b>${esc(where)}</b> · ${esc((f.places ?? [f.url]).join(', '))}${replay}</div>
    </div></div>`;
}

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 2 });
console.log('readme images:');

const kb = findings('kanban-board');
const byKind = (fs, kind, test = () => true) => fs.find((f) => f.kind === kind && test(f));
// The replay's own header says how far it was shrunk: "(45 steps, shrunk to 2 in 40 replays)".
const steps = (demo, id) => {
  const p = join(run(demo), 'repro', `${id}.spec.ts`);
  const m = existsSync(p) && /\((\d+) steps, shrunk to (\d+)/.exec(readFileSync(p, 'utf8'));
  return m ? `${m[2]} steps (from ${m[1]})` : undefined;
};

// 1. The headline: a "Saved" tick while every save fails.
const lie = byKind(kb, 'pass-not-backed');
if (lie) await shoot(page, 'finding-saved-lie', findingCard('kanban-board', lie, { w: 760, h: 220 }));

// 2. Text over text, and a card lost by a drop.
const overlap = byKind(kb, 'text-overlap');
if (overlap) await shoot(page, 'finding-text-overlap', findingCard('kanban-board', overlap, { w: 760, h: 240 }));
// A probe finding has no screen of its own to box: its picture is the replay below.
const lost = byKind(kb, 'item-lost');

// One card per demo app, for demos/README.md.
const demoCard = async (demo, id, name, h = 240) => {
  const f = findings(demo).find((x) => x.id === id || x.kind === id);
  if (f?.box && f.state) await shoot(page, name, findingCard(demo, f, { w: 760, h }));
};
await demoCard('checkout-wizard', 'modal-leak', 'demo-checkout-modal-leak', 300);
await demoCard('ops-dashboard', 'stale-claim', 'demo-ops-stale-claim', 220);
// The integrations (docs/design/integrations.md): one card each where the finding has a screen to box.
await demoCard('ops-dashboard', 'verdict-mismatch', 'demo-ops-verdict', 220);
await demoCard('checkout-wizard', 'sideways-scroll', 'demo-checkout-toast', 260);
const ops = findings('ops-dashboard').find((x) => x.kind === 'pass-not-backed' && /operational/.test(x.message));
if (ops?.box && ops.state) await shoot(page, 'demo-ops-operational', findingCard('ops-dashboard', ops, { w: 760, h: 220 }));

// 3. The CLI, as an agent sees it.
const cfg = 'demos/kanban-board/playwright.config.ts';
const cli = execFileSync('node', ['dist/cli.js', 'findings', '--config', cfg, '--severity', 'medium'], { cwd: root, encoding: 'utf8' })
  .split('\n').filter(Boolean).slice(0, 8).map((l) => l.replace(/^(\S+)\s+(\S+)\s+(\S+)\s+(.*)$/, (_, id, sev, kind, rest) => `<span class="dim">${esc(id)}</span>  ${esc(sev.padEnd(6))} ${esc(kind.padEnd(16))} <span class="sub">${esc(rest.slice(0, 64))}</span>`)).join('\n');
await shoot(page, 'cli-findings', `<div class="card" style="width:900px"><div class="body"><div class="label path">$ watchingeye findings --severity medium</div><pre>${cli}</pre></div></div>`);

// 4. The replay it hands you: a Playwright test that fails while the bug is there.
if (lost) {
  const spec = readFileSync(join(run('kanban-board'), 'repro', `${lost.id}.spec.ts`), 'utf8').split('\n')
    .filter((l) => !/^\s*$/.test(l)).slice(0, 22).map((l) => (l.length > 104 ? `${l.slice(0, 103)}…` : l)).map((l) => (/^\s*\/\//.test(l) ? `<span class="dim">${esc(l)}</span>` : esc(l))).join('\n');
  await shoot(page, 'replay-spec', `<div class="card" style="width:900px"><div class="body"><div class="label path">run/repro/${esc(lost.id)}.spec.ts</div><pre>${spec}</pre></div></div>`);
}

// 5. The benchmark, from docs/benchmark.json.
const bench = JSON.parse(readFileSync(join(root, 'docs', 'benchmark.json'), 'utf8'));
const rows = bench.rules.filter((r) => r.planted > 0).sort((a, b) => b.planted - a.planted || a.rule.localeCompare(b.rule))
  .map((r) => `<tr><td class="mono">${esc(r.rule)}</td><td class="n">${r.found}/${r.planted}</td><td class="n">${Math.round((100 * r.found) / r.planted)}%</td><td class="n">${r.reported ? `${Math.round((100 * r.known) / r.reported)}%` : '–'}</td></tr>`).join('');
await shoot(page, 'benchmark', `<div class="card" style="width:max-content"><div class="body"><div class="label">Planted bugs in four demo apps</div>
  <table><tr><th>rule</th><th style="text-align:right">found</th><th style="text-align:right">recall</th><th style="text-align:right">precision</th></tr>${rows}</table></div></div>`);

// 6. A contact sheet, the page a reviewer agent reads.
const sheet = join(root, 'demos', 'kanban-board', '.watchingeye', 'sheets', 'sheet-1.png');
if (existsSync(sheet)) await shoot(page, 'contact-sheet', `<div class="card" style="width:900px"><div class="shot" style="border:0"><img src="${img(sheet)}" style="width:900px"></div></div>`);

await browser.close();
