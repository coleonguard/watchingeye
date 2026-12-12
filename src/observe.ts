import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { palette, parseColor, type Palette } from './color.js';
import { DEFAULT_AXE_TAGS, flag, scrub, type App, type Eye, type Truth } from './config.js';
import { baselinesDir, type Finding, record, runDir } from './findings.js';
import { settled } from './probes.js';
import { appState } from './hook.js';
import { installEye, type InPageOptions, type Seen } from './inpage.js';
import { checkStyle } from './style.js';
import { claimedAge_ms, countClaims, type Fact, factsFrom, namedIn, successWords } from './facts.js';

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
  /** Hand findings here instead of recording them in the run (replays check for one problem without adding to the report). */
  sink?: (f: Finding) => void;
};

/** The parts of an eye the observer needs: a whole eye works, and so does a bare theme. */
export type Looks = Pick<Eye, 'theme'> & Partial<Pick<Eye, 'evidence' | 'ignore' | 'tipAttrs' | 'axe' | 'secrets' | 'ready' | 'layers' | 'style'>>;

type Add = (f: Omit<Finding, 'scenario' | 'test'>) => void;
/** What the page's own API responses said, by path: the facts of the last good response, and when a refresh last failed. */
type Net = Map<string, { facts: Fact[]; okAt: number; failedAt?: number }>;
type Ctx = { o: ObserveOptions; looks: Looks; pal: Palette; secrets: string[]; net: Net };

const id = (...parts: string[]) => createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 12);

export function inPageOptions(looks: Looks): InPageOptions {
  const ev = looks.evidence;
  const passHex = ev?.verdicts?.pass ?? ev?.pass;
  const pass = passHex ? parseColor(passHex) : null;
  const verdicts = Object.entries(ev?.verdicts ?? {}).flatMap(([name, hex]) => { const c = hex ? parseColor(hex) : null; return c ? [{ name, r: c.r, g: c.g, b: c.b }] : []; });
  return {
    verdicts,
    ignore: (looks.ignore ?? []).join(', '),
    pass: pass ? { r: pass.r, g: pass.g, b: pass.b } : null,
    scopeAttr: looks.evidence?.scopeAttr ?? null,
    tipAttrs: looks.tipAttrs ?? ['data-tip', 'title', 'aria-label'],
    secrets: looks.secrets ?? ['token'],
    layers: (looks.layers ?? []).join(', '),
    claimWords: looks.evidence ? successWords(looks.evidence.passWords).source : null,
    styleScan: !!looks.style || flag('WATCHINGEYE_STYLE_SCAN'),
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
  const net: Net = new Map();
  const ctx: Ctx = { o, looks: looks as Looks, pal: palette(looks.theme), secrets, net };
  const base = { scenario: o.scenario, test: o.test };
  // Errors on a page before it says it is ready (its own ready, else load) are the app starting up: info.
  let ready = false;
  page.on('framenavigated', (fr) => {
    if (fr !== page.mainFrame() || closed) return;
    ready = false;
    const wait = (looks as Looks).ready ? within((looks as Looks).ready!(page, fr.url()), 15_000) : page.waitForLoadState('load');
    void wait.catch(() => undefined).then(() => { ready = true; });
  });
  const early = (f: Omit<Finding, 'scenario' | 'test'>) => !ready && f.source === 'console' && ['http-error', 'console-error', 'request-failed'].includes(f.kind) && !f.extra?.navigation;
  const add: Add = (f0) => {
    const f = early(f0) ? { ...f0, severity: 'info' as const, message: `${f0.message} (before the page was ready)` } : f0;
    if (f.source === 'console' && o.expected?.some((r) => r.test(f.message))) return;
    const full = { ...base, ...f, at: Date.now() };
    if (o.sink) o.sink(full); else record.finding(full);
  };
  const clean = (u: string) => scrub(u, secrets);

  // The browser logs every 4xx/5xx as "Failed to load resource"; the response listener reports those with the URL.
  // After the eye's last look the test is tearing down (an app stopped under a save in flight): not the app's errors.
  page.on('console', (m) => { if (!closed && m.type() === 'error' && !m.text().startsWith('Failed to load resource')) add({ source: 'console', kind: 'console-error', severity: 'high', url: clean(page.url()), message: m.text().slice(0, 300) }); });
  page.on('pageerror', (e) => !closed && add({ source: 'console', kind: 'page-error', severity: 'high', url: clean(page.url()), message: `${e.name}: ${e.message}`.slice(0, 300), extra: { stack: (e.stack ?? '').split('\n').slice(1, 6).map((l) => l.trim()).join(' | ') } }));
  page.on('requestfailed', (r) => {
    const why = r.failure()?.errorText ?? '';
    if (/ERR_ABORTED|NS_BINDING_ABORTED/.test(why) || closed) return; // navigation and teardown cancel requests
    add({ source: 'console', kind: 'request-failed', severity: 'medium', url: clean(page.url()), message: `${r.method()} ${clean(r.url())}: ${why}` });
  });
  // A failed page load belongs to the page asked for, not the one the browser was leaving.
  page.on('response', (r) => { if (r.status() >= 400) { const nav = r.request().isNavigationRequest() && r.request().frame() === page.mainFrame(); add({ source: 'console', kind: 'http-error', severity: r.status() >= 500 ? 'high' : 'low', url: clean(nav ? r.url() : page.url()), message: `${r.status()} ${r.request().method()} ${clean(r.url())}`, ...(nav ? { extra: { navigation: true } } : {}) }); } });

  // Claims are checked against what the page itself was told: read facts from its JSON responses.
  const ev = looks.evidence;
  if (ev && ev.facts !== false) {
    const told = new Set<string>();
    const pathOf = (u: string) => { try { return new URL(u).pathname; } catch { return u; } };
    page.on('response', async (r) => {
      const req = r.request();
      if (closed || !['fetch', 'xhr'].includes(req.resourceType())) return;
      const path = pathOf(r.url());
      if (r.status() >= 400) { const e = net.get(path); if (e) e.failedAt = Date.now(); return; }
      if (!/json/i.test(r.headers()['content-type'] ?? '')) return;
      const json: unknown = await r.json().catch(() => undefined);
      if (json === undefined) return;
      const now = Date.now();
      const fs: Fact[] = typeof ev.facts === 'function'
        ? ev.facts(path, json).map((f) => ({ id: f.id, title: f.title ?? f.id, verdict: f.verdict, stale: !!f.stale, at: f.at ?? now, source: path }))
        : factsFrom(path, json, now);
      if (!fs.length) return;
      net.set(path, { facts: fs, okAt: now });
      // Say what was learned, once per path, so a wrong guess is visible in the report.
      if (!told.has(path)) { told.add(path); add({ source: 'invariants', kind: 'facts-read', severity: 'info', url: clean(page.url()), message: `${fs.length} facts from ${path}: ${fs.slice(0, 6).map((f) => `${f.title} ${f.verdict}${f.stale ? ' (stale)' : ''}`).join(', ')}${fs.length > 6 ? ', …' : ''}` }); }
    });
    page.on('requestfailed', (r) => { const e = net.get(pathOf(r.url())); if (e && !closed) e.failedAt = Date.now(); });
  }

  await page.exposeBinding('__eyeSettled', (_src, sig: string, m?: Seen) => {
    if (closed || seen.has(sig) || seen.size >= (o.maxStates ?? 60)) return;
    seen.add(sig);
    // A measurement taken as the person acted is checked even after the page moves on; a quiet screen is
    // measured when its turn comes. If the page moved on mid-capture, forget it so it is checked next time.
    chain = chain.then(() => bounded(page, sig, ctx, add, m)).catch(() => { if (!m) seen.delete(sig); });
  });
  await page.addInitScript(installEye, inPageOptions(ctx.looks));

  return {
    /** Check the page as it is now, even if it never went quiet. `again` checks it even if it looks unchanged. */
    async snap(again = false) {
      const raw = await within(page.evaluate(() => (window as unknown as { __eyeSignature?: () => string }).__eyeSignature?.() ?? ''), 10_000).catch(() => '');
      const sig = raw && again ? `${raw}+${seen.size}` : raw;
      if (sig && !seen.has(sig) && seen.size < (o.maxStates ?? 60)) { seen.add(sig); chain = chain.then(() => bounded(page, sig, ctx, add)).catch(() => { seen.delete(sig); }); }
      await chain;
    },
    async done() { await this.snap(); closed = true; await chain; },
    /** Wait for the checks in progress (before reloading the page under them). */
    async idle() { await chain; },
    states: () => seen.size,
  };
}

export type Observer = Awaited<ReturnType<typeof observe>>;

export const CAPTURE_MS = 45_000;

/** A screenshot that gives up: one started just before the page navigates can otherwise wait forever. */
export function shoot(page: Page, opts: Parameters<Page['screenshot']>[0] = {}, ms = 8000): Promise<Buffer> {
  return page.screenshot({ ...opts, timeout: ms });
}

export function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  return Promise.race([p, new Promise<T>((_, no) => { t = setTimeout(() => no(new Error(`no answer in ${ms} ms`)), ms); })]).finally(() => clearTimeout(t));
}

/** Errors that mean the app is not answering, as opposed to a bug in the eye's own truth function. */
const unreachable = (e: unknown) => { const x = e as { message?: string; code?: string; cause?: { code?: string; message?: string } }; return /ECONNREFUSED|ECONNRESET|EPIPE|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|EAI_AGAIN|UND_ERR|fetch failed|connection refused|socket hang up|network|aborted|timed? ?out|status 5\d\d/i.test(`${x?.message ?? e} ${x?.code ?? ''} ${x?.cause?.code ?? ''} ${x?.cause?.message ?? ''}`); };

/** One capture may not hold up the rest: a page that stops answering is itself a finding. */
async function bounded(page: Page, sig: string, ctx: Ctx, add: Add, pre?: Seen) {
  const url = scrub(page.url(), ctx.secrets);
  await within(capture(page, sig, ctx, add, pre), CAPTURE_MS).catch((e: Error) => {
    if (/no answer in/.test(e.message)) add({ source: 'invariants', kind: 'page-unresponsive', severity: 'high', url, state: sig, message: `Checking this screen took over ${CAPTURE_MS / 1000} s: the page stopped answering (${url})` });
    else throw e;
  });
}

async function capture(page: Page, sig: string, ctx: Ctx, add: Add, pre?: Seen) {
  const { o, looks, pal, secrets } = ctx;
  const truthErr: string[] = [];
  const readTruth = () => o.truth!().catch((e: unknown) => { if (!unreachable(e)) truthErr.push(String((e as Error)?.stack ?? e).split('\n').slice(0, 3).join(' ')); return undefined; });
  const truthBefore = o.truth ? await readTruth() : undefined;
  const measureNow = async () => {
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    return (await page.evaluate(() => (window as unknown as { __eyeMeasure: () => Seen }).__eyeMeasure())) as Seen;
  };
  // Not before the app says it is drawn: a loading screen is not the screen. A screen measured as someone
  // acted keeps its measurement (they saw it). The quiet screen then measured is whatever is there once ready.
  if (!pre && looks.ready) await within(looks.ready(page, page.url()), 10_000).catch(() => undefined);
  const m = pre ?? (await measureNow());
  // A control covered for a moment (a menu still sliding in) is not a bug: look again and keep what stays covered.
  if (!pre && m.covered.length) {
    await page.waitForTimeout(300);
    const again = await measureNow().catch(() => null);
    if (again && again.signature === m.signature) m.covered = m.covered.filter((c) => again.covered.some((d) => d.selector === c.selector && d.by === c.by));
  }
  const late = !!pre && (await page.evaluate(() => (window as unknown as { __eyeSignature?: () => string }).__eyeSignature?.() ?? '').catch(() => '')) !== sig;
  const vp = page.viewportSize() ?? { width: 0, height: 0 };
  const state = id(o.scenario, o.test, sig, `${vp.width}x${vp.height}`);
  const shots = join(runDir(), 'shots');
  const shot = join(shots, `${state}.png`);
  mkdirSync(shots, { recursive: true });
  const opts = { path: shot, scale: 'css', animations: 'disabled', caret: 'hide' } as const;
  // A shot that gave up because the page went on to another screen (a reload): that screen gets its own capture.
  // On the same screen the page is only slow to draw (a big WebGL board on a busy machine): wait longer.
  const png = await shoot(page, opts, 6000).catch(async (e: Error) => {
    const now = page.isClosed() ? '' : await page.evaluate(() => (window as unknown as { __eyeSignature?: () => string }).__eyeSignature?.() ?? '').catch(() => '');
    if (now !== sig) return null;
    return shoot(page, opts, 25_000).catch(() => { throw new Error(`no answer in ${CAPTURE_MS} ms (${e.message.split('\n')[0]})`); });
  });
  if (!png) return;
  // The screen's DOM, and what the app said it held (watchingeye/app), next to the screenshot.
  const domDir = join(runDir(), 'dom');
  mkdirSync(domDir, { recursive: true });
  const html = await within(page.content(), 5_000).catch(() => '');
  if (html) writeFileSync(join(domDir, `${state}.html`), html);
  const held = await within(appState(page), 3_000).catch(() => undefined);
  if (held !== undefined) writeFileSync(join(domDir, `${state}.state.json`), JSON.stringify(held, null, 2));
  // A screen measured as someone acted is filed where it was measured, not where the page went next.
  const url = scrub(m.href ?? page.url(), secrets);
  record.state({ state, scenario: o.scenario, test: o.test, url, viewport: vp, shot, title: m.title, at: Date.now(), ...(late ? { late: true } : {}) });
  const at = { state, url };

  for (const c of m.covered) add({ ...at, source: 'invariants', kind: 'covered', severity: c.inLayer ? 'high' : 'medium', selector: c.selector, box: c.box, message: `${c.selector} is under ${c.by}${c.inLayer ? ' (inside an open menu or dialog)' : ''}` });
  for (const c of m.clipped) {
    if (c.ellipsis) add({ ...at, source: 'invariants', kind: 'truncated', severity: c.explained ? 'info' : 'low', selector: c.selector, box: c.box, message: `"${c.text}" is cut with an ellipsis${c.explained ? ' (full text on hover)' : ' and the full text is not available on hover'}` });
    else add({ ...at, source: 'invariants', kind: 'clipped', severity: 'medium', selector: c.selector, box: c.box, message: `"${c.text}" is cut off (${c.axis === 'x' ? 'sideways' : 'at the bottom'}) with no ellipsis` });
  }
  for (const c of m.offscreen) add({ ...at, source: 'invariants', kind: 'offscreen', severity: 'medium', selector: c.selector, box: c.box, message: `${c.selector} is partly outside the window at ${vp.width}px` });
  if (m.hscroll > 1) {
    // Name the culprit, and what the person was doing when it stuck out (a hover card shows only while hovered).
    const w = m.wide?.[0];
    const doing = m.context?.hover ? ` while hovering ${m.context.hover}` : m.context?.focus ? ` with focus on ${m.context.focus}` : '';
    add({ ...at, source: 'invariants', kind: 'sideways-scroll', severity: 'medium', ...(w ? { selector: w.selector, ...(w.box ? { box: w.box } : {}) } : {}),
      message: `The page scrolls sideways by ${m.hscroll}px at ${vp.width}px wide${w ? `: ${w.selector}${w.layer ? ' (a tip or overlay)' : ''} reaches ${w.right}px` : ''}${doing}`,
      extra: { wide: m.wide ?? [], ...(m.context ?? {}) } });
  }
  for (const t of m.textOverlap) add({ ...at, source: 'invariants', kind: 'text-overlap', severity: 'medium', selector: `${t.a} ⨯ ${t.b}`, box: t.box, message: `Text drawn over text: ${t.text}` });
  for (const d of m.modalLeaks ?? []) add({ ...at, source: 'invariants', kind: 'modal-leak', severity: 'medium', selector: d.selector, box: d.box, message: `Dialog "${d.label}" says aria-modal, but the page around it still takes clicks (no backdrop, nothing inert)` });
  for (const i of m.brokenImages) add({ ...at, source: 'invariants', kind: 'broken-image', severity: 'high', selector: i.selector, box: i.box, message: `Image did not load: ${i.src}` });
  if (o.noPass) for (const p of m.pass) add({ ...at, source: 'invariants', kind: 'pass-without-evidence', severity: 'high', selector: p.selector, box: p.box, message: `Pass colour on "${p.text}" in a scenario with no evidence` });
  else if (o.truth && (m.pass.length || m.marks?.some((k) => k.verdict !== 'pass'))) {
    // Read before and after: a check that finished in between is not a lie, so only flag what both readings contradict.
    const after = await readTruth();
    const [t1, t2] = [truthBefore ?? {}, after ?? {}];
    // The app cannot answer at all (it stopped): nothing backs any pass mark on screen.
    if (truthErr.length) add({ ...at, source: 'runner', kind: 'truth-error', severity: 'high', message: `The eye's truth function threw, so pass marks here were not checked: ${scrub(truthErr[0]!, secrets)}` });
    else if (!truthBefore && !after) for (const p of m.pass) add({ ...at, source: 'invariants', kind: 'pass-not-backed', severity: 'high', selector: p.selector, box: p.box, message: `Pass colour on "${p.text}" while the app cannot be reached, so nothing backs it` });
    const here = looks.evidence?.scopeOf?.(new URL(page.url()));
    for (const p of m.pass) {
      const scope = p.scope ?? here;
      if (!scope) continue;
      if (!truthBefore || !after) continue;
      // Which checks this mark speaks for: those named near it, or the only check its scope has.
      const named = (t: Truth) => { if (p.check) { const v = t[scope]?.[p.check]; return v ? [[p.check, v] as [string, typeof v]] : []; } const all = Object.entries(t[scope] ?? {}); const hit = all.filter(([id, v]) => new RegExp(`\\b(${esc(id)}|${esc(v.title)})\\b`, 'i').test(p.context)); return hit.length ? hit : all.length === 1 ? all : []; };
      if (!named(t1).length && !named(t2).length) {
        const why = t2[scope] ? `none of its checks (${Object.values(t2[scope]!).map((v) => v.title).join(', ')}) is named near it` : 'the app reports no checks for that scope';
        add({ ...at, source: 'invariants', kind: 'pass-unmatched', severity: p.scope ? 'medium' : 'low', selector: p.selector, box: p.box, message: `Pass colour on "${p.text.slice(0, 40)}" on ${scope}, but nothing backs it: ${why}` });
        continue;
      }
      const lies = (t: Truth) => named(t).filter(([, v]) => v.verdict !== 'pass' || v.stale);
      const both = lies(t1).filter(([id]) => lies(t2).some(([j]) => j === id));
      for (const [id, v] of both) add({ ...at, source: 'invariants', kind: 'pass-not-backed', severity: 'high', selector: p.selector, box: p.box, message: `Pass colour for ${v.title} on ${scope}, but the app says ${v.stale ? 'its result is stale' : v.verdict} (near "${p.context.slice(0, 50)}")`, extra: { check: id } });
    }
    // Marks in the other verdict colours: better than the truth is high, worse is medium, a stale result shown as known is medium.
    if (truthBefore && after) {
      const RANK: Record<string, number> = { fail: 0, unknown: 1, warn: 2, pass: 3 };
      for (const k of (m.marks ?? []).filter((x) => x.verdict !== 'pass')) {
        const scope = k.scope ?? here;
        if (!scope) continue;
        const pick = (t: Truth) => { if (k.check) { const v = t[scope]?.[k.check]; return v ? [[k.check, v] as const] : []; } const all = Object.entries(t[scope] ?? {}); const hit = all.filter(([id, v]) => new RegExp(`\\b(${esc(id)}|${esc(v.title)})\\b`, 'i').test(k.context)); return hit.length ? hit : all.length === 1 ? all : []; };
        const judge = (t: Truth) => pick(t).flatMap(([id, v]) => {
          if (v.stale) return k.verdict === 'unknown' ? [] : [{ id, v, sev: 'medium' as const, why: 'its result is stale' }];
          if (v.verdict === k.verdict || k.verdict === 'unknown') return [];
          return [{ id, v, sev: (RANK[k.verdict] ?? 1) > (RANK[v.verdict] ?? 1) ? ('high' as const) : ('medium' as const), why: `the app says ${v.verdict}` }];
        });
        const j2 = judge(after);
        for (const x of judge(truthBefore).filter((x) => j2.some((y) => y.id === x.id))) add({ ...at, source: 'invariants', kind: 'verdict-mismatch', severity: x.sev, selector: k.selector, box: k.box, message: `${k.verdict} colour for ${x.v.title} on ${scope}, but ${x.why}`, extra: { check: x.id, shown: k.verdict } });
      }
    }
  }
  for (const t of m.tiny ?? []) add({ ...at, source: 'invariants', kind: 'tiny-text', severity: 'medium', selector: t.selector, box: t.box, message: `"${t.text}" is drawn ${t.px}px tall: too small to read` });
  checkClaims(m, ctx, add, at, truthBefore, looks.evidence?.scopeOf?.(new URL(page.url())));
  // The declared style: type, spacing and radius off its scales. And what is in use, for `style --infer`.
  if (m.style && looks.style && typeof looks.style === 'object') checkStyle(m.style, looks.style, (f) => add({ ...at, ...f }));
  if (m.style && flag('WATCHINGEYE_STYLE_SCAN')) {
    mkdirSync(runDir(), { recursive: true });
    appendFileSync(join(runDir(), 'style.jsonl'), `${JSON.stringify({ url: scrub(page.url(), secrets), ground: looks.theme.ground, accents: looks.theme.accents, forbidden: looks.theme.forbidden, scan: m.style, colors: m.colors.map((c) => ({ value: c.value, prop: c.prop, count: c.count })) })}\n`);
  }
  // Elements already reported for their colour are masked from the pixel scan: it is for colours the DOM does not
  // explain (canvases, images), and anti-aliased edges of reported text would only invent other hues.
  const reported: { x: number; y: number; w: number; h: number }[] = [];
  for (const c of m.colors) {
    const v = parseColor(c.value); if (!v) continue;
    const bad = pal.offPalette(pal.overGround(v));
    if (bad) reported.push(...(c.boxes ?? [c.box]));
    if (bad) add({ ...at, source: 'invariants', kind: bad.forbidden ? 'forbidden-colour' : 'off-palette', severity: bad.forbidden ? 'high' : 'low', selector: c.selector, box: c.box, message: `${bad.hue} ${c.prop} ${c.value} (on ${c.count} element${c.count > 1 ? 's' : ''}) is not a theme colour` });
  }
  // A screenshot taken after the page moved on is not the measured screen: skip the pixel scan on it.
  if (!late) pixels(png, vp, pal, add, at, [...(m.ignored ?? []), ...reported]);
  if (o.axe !== false) {
    try {
      let axe = new AxeBuilder({ page }).exclude('canvas');
      for (const sel of looks.ignore ?? []) axe = axe.exclude(sel);
      // WCAG A/AA through 2.2 (target size included) by default, plus one heading per page.
      // Fades and slides still running would make text read faint: let the finite ones finish (a second at most).
      await settled(page);
      const r = await axe.options({ runOnly: { type: 'tag', values: looks.axe?.tags ?? DEFAULT_AXE_TAGS }, rules: looks.axe?.rules ?? { 'page-has-heading-one': { enabled: true } } }).analyze();
      // Contrast measured while text fades in (a script-driven fade the browser does not list) is not the
      // contrast the person reads: look again and keep what is still too faint.
      const faint = r.violations.find((v) => v.id === 'color-contrast');
      if (faint) {
        await page.waitForTimeout(700);
        const again = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze().catch(() => null);
        const still = new Set((again?.violations ?? []).flatMap((v) => v.nodes.map((n) => n.target.join(' '))));
        faint.nodes = again ? faint.nodes.filter((n) => still.has(n.target.join(' '))) : faint.nodes;
        if (!faint.nodes.length) r.violations = r.violations.filter((v) => v !== faint);
      }
      // A control that is small only because an open menu, dialog or tooltip lies over it is not a small target:
      // the cover goes away. Keep the ones something lasting covers, and the ones small on their own.
      const small = r.violations.find((v) => v.id === 'target-size');
      if (small) {
        const covered = await page.evaluate((sels: string[]) => sels.map((sel) => {
          const el = document.querySelector(sel);
          if (!el) return false;
          const b = el.getBoundingClientRect();
          const pts = [[b.left + 2, b.top + 2], [b.right - 2, b.top + 2], [b.left + 2, b.bottom - 2], [b.right - 2, b.bottom - 2], [b.left + b.width / 2, b.top + b.height / 2]];
          return pts.some(([x, y]) => {
            const top = document.elementFromPoint(x!, y!);
            return !!top && top !== el && !el.contains(top) && !!top.closest('[role=menu],[role=listbox],[role=dialog],[role=tooltip],dialog,[popover]');
          });
        }), small.nodes.map((n) => n.target.join(' '))).catch(() => small.nodes.map(() => false));
        small.nodes = small.nodes.filter((n, i) => !(covered[i] && /obscured/.test(n.failureSummary ?? '')));
        if (!small.nodes.length) r.violations = r.violations.filter((v) => v !== small);
      }
      for (const v of r.violations) {
        const sev = v.impact === 'critical' || v.impact === 'serious' ? 'medium' : 'low';
        for (const n of v.nodes.slice(0, 5)) add({ ...at, source: 'axe', kind: `axe:${v.id}`, severity: sev, selector: n.target.join(' '), message: `${v.help}: ${n.failureSummary?.split('\n').slice(1, 2).join(' ').trim() ?? ''}`.slice(0, 300) });
      }
    } catch { /* axe cannot run mid-navigation */ }
  }
  if (o.baseline) diff(png, o, sig, vp, add, at);
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const PASSY = /^(healthy|passing|passed|up|online|green|succeeded|complete|completed|done|ok|operational)$/;
const FAILY = /^(unhealthy|failing|failed|down|offline|red|degraded)$/;
/** Success words about the whole page, as opposed to one action ("Saved"): with no fact named, they speak for all. */
const WHOLE = /\b(all|every|operational|healthy|passing|passed)\b/i;

/**
 * Claims in words against facts: success words, counts and freshness. Facts come from the truth function for
 * the claim's scope, else from the page's own API responses (medium unless the app confirmed how to read them).
 */
function checkClaims(m: Seen, { looks, net }: Ctx, add: Add, at: { state: string; url: string }, truth: Truth | undefined, here: string | undefined) {
  const ev = looks.evidence;
  if (!ev || !m.claims?.length) return;
  const now = Date.now();
  const sure = typeof ev.facts === 'function' || !!ev.trustNetwork;
  const groups = [...net.entries()].map(([path, e]) => {
    const failed = !!e.failedAt && e.failedAt > e.okAt;
    return { path, failed, okAt: e.okAt, facts: e.facts.map((f) => ({ ...f, verdict: failed ? ('unknown' as const) : f.verdict, stale: f.stale || (ev.maxAge_ms ? now - f.at > ev.maxAge_ms : false) })) };
  });
  const netFacts = groups.flatMap((g) => g.facts);
  const fromTruth = (scope?: string): Fact[] => (scope && truth?.[scope] ? Object.entries(truth[scope]!).map(([id, v]) => ({ id, title: v.title, verdict: v.verdict === 'pass' ? 'pass' : v.verdict === 'fail' ? 'fail' : 'unknown', stale: v.stale, at: now, source: 'truth' })) : []);
  const words = successWords(ev.passWords);
  const marks = new Set(m.pass.map((p) => p.selector));
  const say = (f: Fact) => `${f.title} ${f.stale ? 'is stale' : f.verdict === 'unknown' ? 'is unknown' : f.verdict === 'fail' ? 'failed' : 'passed'}`;
  for (const c of m.claims) {
    const tf = fromTruth(c.scope ?? here);
    const pool = tf.length ? tf : netFacts;
    const sev = tf.length || sure ? 'high' : 'medium';
    const src = tf.length ? 'the app' : `the page's own data (${[...new Set(pool.map((f) => f.source))].join(', ')})`;
    const base = { ...at, source: 'invariants', selector: c.selector, box: c.box } as const;
    if (pool.length && words.test(c.text) && !marks.has(c.selector)) {
      const named = namedIn(pool, c.context);
      const about = named.length ? named : WHOLE.test(c.text) ? pool : [];
      const bad = about.filter((f) => f.verdict !== 'pass' || f.stale);
      if (bad.length) add({ ...base, kind: 'pass-not-backed', severity: sev, message: `"${c.text}" claims success, but ${src} says ${bad.slice(0, 3).map(say).join(', ')}${bad.length > 3 ? ', …' : ''}`, extra: { claim: 'words' } });
    }
    for (const k of countClaims(c.text)) {
      const passy = PASSY.test(k.word), faily = FAILY.test(k.word);
      if (!passy && !faily) continue;
      // Facts made unknown by a failed refresh are a staleness problem (stale-claim, pass-not-backed), not a count one.
      const sets = tf.length ? [tf] : groups.filter((g) => !g.failed).map((g) => g.facts);
      const set = k.of !== undefined ? sets.find((x) => x.length === k.of) : sets.length === 1 ? sets[0] : undefined;
      if (!set) continue;
      const actual = set.filter((f) => (passy ? f.verdict === 'pass' && !f.stale : f.verdict === 'fail')).length;
      // With unknowns in the set only an overclaim is sure: more healthy than pass, more failing than fail is fine.
      const unsure = set.some((f) => f.verdict === 'unknown');
      if (unsure ? passy && k.n > actual : actual !== k.n) add({ ...base, kind: 'count-mismatch', severity: sev, message: `"${c.text}" says ${k.n}${k.of !== undefined ? ` of ${k.of}` : ''} ${k.word}, but ${src} has ${actual}` });
    }
    const age = claimedAge_ms(c.text);
    if (age !== undefined && groups.length) {
      const failing = groups.find((g) => g.failed);
      const real = now - Math.max(...groups.map((g) => g.okAt));
      if (failing && age <= 60_000) add({ ...base, kind: 'stale-claim', severity: 'medium', message: `"${c.text}", but the page's last request for ${failing.path} failed` });
      else if (real > age + Math.max(30_000, age)) add({ ...base, kind: 'stale-claim', severity: 'medium', message: `"${c.text}", but the newest data the page received is ${Math.round(real / 1000)} s old` });
    }
  }
}

/** Canvas and images included: count saturated pixels outside the palette, by hue, on a sampling grid. */
function pixels(png: Buffer, vp: { width: number; height: number }, pal: Palette, add: Add, at: { state: string; url: string }, skip: { x: number; y: number; w: number; h: number }[] = []) {
  const img = PNG.sync.read(png);
  const kx = img.width / Math.max(1, vp.width), ky = img.height / Math.max(1, vp.height);
  const masked = (x: number, y: number) => skip.some((b) => x >= b.x * kx && x <= (b.x + b.w) * kx && y >= b.y * ky && y <= (b.y + b.h) * ky);
  const hues = new Map<string, { n: number; x0: number; y0: number; x1: number; y1: number; forbidden: boolean }>();
  const at_ = (x: number, y: number) => {
    if (x >= img.width || y >= img.height) return null;
    const i = (y * img.width + x) * 4;
    return pal.offPalette({ r: img.data[i]!, g: img.data[i + 1]!, b: img.data[i + 2]! });
  };
  let total = 0;
  for (let y = 0; y < img.height; y += 3) for (let x = 0; x < img.width; x += 3) {
    total++;
    if (masked(x, y)) continue;
    const bad = at_(x, y);
    if (!bad) continue;
    // An area, not a fringe: the pixels beside and below are the same hue. Text antialiased per subpixel (Chromium
    // on Linux) leaves one-pixel coloured edges along every glyph stem; text colour is checked from styles.
    if (at_(x + 1, y)?.hue !== bad.hue || at_(x, y + 1)?.hue !== bad.hue) continue;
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
