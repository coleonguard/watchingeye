import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { palette, parseColor, type Palette } from './color.js';
import { DEFAULT_AXE_TAGS, flag, scrub, type App, type Eye, type Truth } from './config.js';
import { baselinesDir, type Finding, record, runDir } from './findings.js';
import { installEye, type InPageOptions, type Seen } from './inpage.js';

export type ObserveOptions = {
  scenario: string;
  test: string;
  /** Nothing in this scenario has evidence: any pass colour on screen is a lie. */
  noPass?: boolean;
  /** Compare each state with its saved baseline (deterministic route sweeps only). */
  baseline?: boolean;
  /** Stop recording new states after this many (monkey runs can find hundreds). */
  maxStates?: number;
  /** Run axe on every new state (default) or not. */
  axe?: boolean;
  /** Errors the scenario causes on purpose: console and request findings matching these are dropped. */
  expected?: RegExp[];
  /** What the app's API says, read at capture time: every pass mark must match it. */
  truth?: () => Promise<Truth>;
};

/** The parts of an eye the observer needs: a whole eye works, and so does a bare theme. */
export type Looks = Pick<Eye, 'theme'> & Partial<Pick<Eye, 'evidence' | 'ignore' | 'tipAttrs' | 'axe' | 'secrets'>>;

type Add = (f: Omit<Finding, 'scenario' | 'test'>) => void;
type Ctx = { o: ObserveOptions; looks: Looks; pal: Palette; secrets: string[] };

const id = (...parts: string[]) => createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 12);

export function inPageOptions(looks: Looks): InPageOptions {
  const pass = looks.evidence?.pass ? parseColor(looks.evidence.pass) : null;
  return {
    ignore: (looks.ignore ?? []).join(', '),
    pass: pass ? { r: pass.r, g: pass.g, b: pass.b } : null,
    scopeAttr: looks.evidence?.scopeAttr ?? null,
    tipAttrs: looks.tipAttrs ?? ['data-tip', 'title', 'aria-label'],
    secrets: looks.secrets ?? ['token'],
  };
}

/**
 * Watch a page for its whole life: every time it settles in a state not seen before, screenshot it and check
 * it. Works under any test that drives the page, whoever wrote it. Call `done()` at the end.
 */
export async function observe<A extends App>(page: Page, looks: Looks | Eye<A>, o: ObserveOptions) {
  const seen = new Set<string>();
  let chain: Promise<void> = Promise.resolve();
  let closed = false;
  const secrets = looks.secrets ?? ['token'];
  const ctx: Ctx = { o, looks: looks as Looks, pal: palette(looks.theme), secrets };
  const base = { scenario: o.scenario, test: o.test };
  const add: Add = (f) => {
    if (f.source === 'console' && o.expected?.some((r) => r.test(f.message))) return;
    record.finding({ ...base, ...f });
  };
  const clean = (u: string) => scrub(u, secrets);

  // The browser logs every 4xx/5xx as "Failed to load resource"; the response listener reports those with the URL.
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) add({ source: 'console', kind: 'console-error', severity: 'high', url: clean(page.url()), message: m.text().slice(0, 300) }); });
  page.on('pageerror', (e) => add({ source: 'console', kind: 'page-error', severity: 'high', url: clean(page.url()), message: `${e.name}: ${e.message}`.slice(0, 300), extra: { stack: (e.stack ?? '').split('\n').slice(1, 6).map((l) => l.trim()).join(' | ') } }));
  page.on('requestfailed', (r) => {
    const why = r.failure()?.errorText ?? '';
    if (/ERR_ABORTED|NS_BINDING_ABORTED/.test(why) || closed) return; // navigation and teardown cancel requests
    add({ source: 'console', kind: 'request-failed', severity: 'medium', url: clean(page.url()), message: `${r.method()} ${clean(r.url())}: ${why}` });
  });
  page.on('response', (r) => { if (r.status() >= 400) add({ source: 'console', kind: 'http-error', severity: r.status() >= 500 ? 'high' : 'low', url: clean(page.url()), message: `${r.status()} ${r.request().method()} ${clean(r.url())}` }); });

  await page.exposeBinding('__eyeSettled', (_src, sig: string) => {
    if (closed || seen.has(sig) || seen.size >= (o.maxStates ?? 60)) return;
    seen.add(sig);
    chain = chain.then(() => bounded(page, sig, ctx, add)).catch(() => { /* the page moved on mid-capture */ });
  });
  await page.addInitScript(installEye, inPageOptions(ctx.looks));

  return {
    /** Check the page as it is now, even if it never went quiet. `again` checks it even if it looks unchanged. */
    async snap(again = false) {
      const raw = await within(page.evaluate(() => (window as unknown as { __eyeSignature?: () => string }).__eyeSignature?.() ?? ''), 10_000).catch(() => '');
      const sig = raw && again ? `${raw}+${seen.size}` : raw;
      if (sig && !seen.has(sig) && seen.size < (o.maxStates ?? 60)) { seen.add(sig); chain = chain.then(() => bounded(page, sig, ctx, add)).catch(() => {}); }
      await chain;
    },
    async done() { await this.snap(); closed = true; await chain; },
    states: () => seen.size,
  };
}

export type Observer = Awaited<ReturnType<typeof observe>>;

export const CAPTURE_MS = 45_000;

export function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  return Promise.race([p, new Promise<T>((_, no) => { t = setTimeout(() => no(new Error(`no answer in ${ms} ms`)), ms); })]).finally(() => clearTimeout(t));
}

/** One capture may not hold up the rest: a page that stops answering is itself a finding. */
async function bounded(page: Page, sig: string, ctx: Ctx, add: Add) {
  const url = scrub(page.url(), ctx.secrets);
  await within(capture(page, sig, ctx, add), CAPTURE_MS).catch((e: Error) => {
    if (/no answer in/.test(e.message)) add({ source: 'invariants', kind: 'page-unresponsive', severity: 'high', url, state: sig, message: `Checking this screen took over ${CAPTURE_MS / 1000} s: the page stopped answering (${url})` });
    else throw e;
  });
}

async function capture(page: Page, sig: string, { o, looks, pal, secrets }: Ctx, add: Add) {
  const truthBefore = o.truth ? await o.truth().catch(() => undefined) : undefined;
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const m = (await page.evaluate(() => (window as unknown as { __eyeMeasure: () => Seen }).__eyeMeasure())) as Seen;
  const vp = page.viewportSize() ?? { width: 0, height: 0 };
  const state = id(o.scenario, o.test, sig, `${vp.width}x${vp.height}`);
  const shots = join(runDir(), 'shots');
  const shot = join(shots, `${state}.png`);
  mkdirSync(shots, { recursive: true });
  const png = await page.screenshot({ path: shot, scale: 'css', animations: 'disabled', caret: 'hide' });
  const url = scrub(page.url(), secrets);
  record.state({ state, scenario: o.scenario, test: o.test, url, viewport: vp, shot, title: m.title, at: Date.now() });
  const at = { state, url };

  for (const c of m.covered) add({ ...at, source: 'invariants', kind: 'covered', severity: c.inLayer ? 'high' : 'medium', selector: c.selector, box: c.box, message: `${c.selector} is under ${c.by}${c.inLayer ? ' (inside an open menu or dialog)' : ''}` });
  for (const c of m.clipped) {
    if (c.ellipsis) add({ ...at, source: 'invariants', kind: 'truncated', severity: c.explained ? 'info' : 'low', selector: c.selector, box: c.box, message: `"${c.text}" is cut with an ellipsis${c.explained ? ' (full text on hover)' : ' and the full text is not available on hover'}` });
    else add({ ...at, source: 'invariants', kind: 'clipped', severity: 'medium', selector: c.selector, box: c.box, message: `"${c.text}" is cut off (${c.axis === 'x' ? 'sideways' : 'at the bottom'}) with no ellipsis` });
  }
  for (const c of m.offscreen) add({ ...at, source: 'invariants', kind: 'offscreen', severity: 'medium', selector: c.selector, box: c.box, message: `${c.selector} is partly outside the window at ${vp.width}px` });
  if (m.hscroll > 1) add({ ...at, source: 'invariants', kind: 'sideways-scroll', severity: 'medium', message: `The page scrolls sideways by ${m.hscroll}px at ${vp.width}px wide` });
  for (const t of m.textOverlap) add({ ...at, source: 'invariants', kind: 'text-overlap', severity: 'medium', selector: `${t.a} ⨯ ${t.b}`, box: t.box, message: `Text drawn over text: ${t.text}` });
  for (const i of m.brokenImages) add({ ...at, source: 'invariants', kind: 'broken-image', severity: 'high', selector: i.selector, box: i.box, message: `Image did not load: ${i.src}` });
  if (o.noPass) for (const p of m.pass) add({ ...at, source: 'invariants', kind: 'pass-without-evidence', severity: 'high', selector: p.selector, box: p.box, message: `Pass colour on "${p.text}" in a scenario with no evidence` });
  else if (o.truth && m.pass.length) {
    // Read before and after: a check that finished in between is not a lie, so only flag what both readings contradict.
    const after = await o.truth().catch(() => undefined);
    const [t1, t2] = [truthBefore ?? {}, after ?? {}];
    // The app cannot answer at all (it stopped): nothing backs any pass mark on screen.
    if (!truthBefore && !after) for (const p of m.pass) add({ ...at, source: 'invariants', kind: 'pass-not-backed', severity: 'high', selector: p.selector, box: p.box, message: `Pass colour on "${p.text}" while the app cannot be reached, so nothing backs it` });
    const here = looks.evidence?.scopeOf?.(new URL(page.url()));
    for (const p of m.pass) {
      const scope = p.scope ?? here;
      if (!scope) continue;
      const lies = (t: Truth) => Object.entries(t[scope] ?? {}).filter(([id, v]) => new RegExp(`\\b(${esc(id)}|${esc(v.title)})\\b`, 'i').test(p.context) && (v.verdict !== 'pass' || v.stale));
      const both = lies(t1).filter(([id]) => lies(t2).some(([j]) => j === id));
      for (const [id, v] of both) add({ ...at, source: 'invariants', kind: 'pass-not-backed', severity: 'high', selector: p.selector, box: p.box, message: `Pass colour for ${v.title} on ${scope}, but the app says ${v.stale ? 'its result is stale' : v.verdict} (near "${p.context.slice(0, 50)}")`, extra: { check: id } });
    }
  }
  for (const c of m.colors) {
    const v = parseColor(c.value); if (!v) continue;
    const bad = pal.offPalette(pal.overGround(v));
    if (bad) add({ ...at, source: 'invariants', kind: bad.forbidden ? 'forbidden-colour' : 'off-palette', severity: bad.forbidden ? 'high' : 'low', selector: c.selector, box: c.box, message: `${bad.hue} ${c.prop} ${c.value} (on ${c.count} element${c.count > 1 ? 's' : ''}) is not a theme colour` });
  }
  pixels(png, vp, pal, add, at);
  if (o.axe !== false) {
    try {
      let axe = new AxeBuilder({ page }).exclude('canvas');
      for (const sel of looks.ignore ?? []) axe = axe.exclude(sel);
      // WCAG A/AA through 2.2 (target size included) by default, plus one heading per page.
      const r = await axe.options({ runOnly: { type: 'tag', values: looks.axe?.tags ?? DEFAULT_AXE_TAGS }, rules: looks.axe?.rules ?? { 'page-has-heading-one': { enabled: true } } }).analyze();
      for (const v of r.violations) {
        const sev = v.impact === 'critical' || v.impact === 'serious' ? 'medium' : 'low';
        for (const n of v.nodes.slice(0, 5)) add({ ...at, source: 'axe', kind: `axe:${v.id}`, severity: sev, selector: n.target.join(' '), message: `${v.help}: ${n.failureSummary?.split('\n').slice(1, 2).join(' ').trim() ?? ''}`.slice(0, 300) });
      }
    } catch { /* axe cannot run mid-navigation */ }
  }
  if (o.baseline) diff(png, o, sig, vp, add, at);
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Canvas and images included: count saturated pixels outside the palette, by hue, on a sampling grid. */
function pixels(png: Buffer, vp: { width: number; height: number }, pal: Palette, add: Add, at: { state: string; url: string }) {
  const img = PNG.sync.read(png);
  const hues = new Map<string, { n: number; x0: number; y0: number; x1: number; y1: number; forbidden: boolean }>();
  let total = 0;
  for (let y = 0; y < img.height; y += 3) for (let x = 0; x < img.width; x += 3) {
    total++;
    const i = (y * img.width + x) * 4;
    const bad = pal.offPalette({ r: img.data[i]!, g: img.data[i + 1]!, b: img.data[i + 2]! });
    if (!bad) continue;
    const h = hues.get(bad.hue) ?? { n: 0, x0: x, y0: y, x1: x, y1: y, forbidden: bad.forbidden };
    h.n++; h.x0 = Math.min(h.x0, x); h.y0 = Math.min(h.y0, y); h.x1 = Math.max(h.x1, x); h.y1 = Math.max(h.y1, y);
    hues.set(bad.hue, h);
  }
  const sx = vp.width / img.width, sy = vp.height / img.height;
  for (const [hue, h] of hues) {
    const share = h.n / total;
    if (share < (h.forbidden ? 0.0005 : 0.004) || h.n < 8) continue;
    add({ ...at, source: 'invariants', kind: h.forbidden ? 'forbidden-colour' : 'off-palette', severity: h.forbidden ? 'high' : 'low', selector: `pixels:${hue}`,
      box: { x: Math.round(h.x0 * sx), y: Math.round(h.y0 * sy), w: Math.round((h.x1 - h.x0) * sx), h: Math.round((h.y1 - h.y0) * sy) },
      message: `${(share * 100).toFixed(2)}% of the screen is ${hue}, which is not a theme colour` });
  }
}

/** Compare with the saved baseline of the same state; a new state becomes its own baseline. */
function diff(png: Buffer, o: ObserveOptions, sig: string, vp: { width: number; height: number }, add: Add, at: { state: string; url: string }) {
  const dir = baselinesDir();
  const file = join(dir, `${id(o.scenario, o.test, sig, `${vp.width}x${vp.height}`)}.png`);
  mkdirSync(dir, { recursive: true });
  if (flag('WATCHINGEYE_UPDATE') || !existsSync(file)) { writeFileSync(file, png); return; }
  const a = PNG.sync.read(readFileSync(file)), b = PNG.sync.read(png);
  if (a.width !== b.width || a.height !== b.height) { add({ ...at, source: 'visual', kind: 'visual-change', severity: 'info', message: `Size changed from ${a.width}x${a.height} to ${b.width}x${b.height}` }); return; }
  const out = new PNG({ width: a.width, height: a.height });
  const n = pixelmatch(a.data, b.data, out.data, a.width, a.height, { threshold: 0.12 });
  const share = n / (a.width * a.height);
  if (share > 0.002) {
    const d = join(runDir(), 'diffs', `${at.state}.png`);
    mkdirSync(join(runDir(), 'diffs'), { recursive: true });
    writeFileSync(d, PNG.sync.write(out));
    add({ ...at, source: 'visual', kind: 'visual-change', severity: 'info', message: `${(share * 100).toFixed(1)}% of the screen changed since the baseline`, extra: { diff: d, baseline: file } });
  }
}
