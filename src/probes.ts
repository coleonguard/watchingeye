import type { Locator, Page, Request } from '@playwright/test';
import { scrub } from './config.js';
import type { Finding } from './findings.js';

/**
 * Checks that span several actions. Each one is an action plus a before/after comparison, run by the monkey, by
 * replays and by replay specs alike, so a probe finding shrinks into a spec like any other.
 */

export type Report = (f: Omit<Finding, 'scenario' | 'test'>) => void;

/** Which probes run, per eye or scenario. */
export type ProbeOptions = {
  /** Reload after the page saved something (a write request or storage), and compare. Default true. */
  reload?: boolean;
  /** Close dialogs the monkey opened with Escape and check where focus went. Default true. */
  focus?: boolean;
  /** Drag and count items. Default true. */
  count?: boolean;
  /** Press Undo when it appears and compare. Default true. */
  undo?: boolean;
  /** Controls (by their words) the monkey double-clicks to check they submit once. Pressed even if `avoid` matches. Off by default. */
  submit?: RegExp;
  /**
   * Writes that are not saves, matched against "METHOD url body": telling others what the person is looking at,
   * telemetry. They do not make the next reload a check that a change was saved.
   */
  notSaves?: RegExp;
};

/** What a screen holds, for comparing across an action: its words, field values, items and focus. */
export type Snap = {
  texts: string[];
  /** Shown text by element position (its path from body), and every position on the page, shown or not. */
  els: Record<string, string>;
  dom: string[];
  items: number; focus: string; dialogs: number; writes: number; doc: string; url: string; undo: boolean;
  /** Where focus is, by position (as in `els`), or '' on the page itself. */
  focusAt: string;
};

/** Read the page's content outside menus, dialogs, tips and live regions (which come and go on purpose). */
export async function snap(page: Page): Promise<Snap | null> {
  return page.evaluate(() => {
    const w = window as unknown as { __eyeSelectorOf?: (e: Element) => string; __eyeWrites?: number; __eyeDoc?: string };
    w.__eyeDoc ??= Math.random().toString(36).slice(2);
    const transient = '[role=menu], [role=listbox], [role=dialog], [role=alertdialog], dialog, [role=tooltip], [popover], [role=status], [role=alert], [aria-live], [data-eye-volatile], time, [role=timer], [role=marquee], [role=log]';
    const shown = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const texts = new Set<string>();
    const els: Record<string, string> = {};
    const dom: string[] = [];
    const path = (el: Element): string => {
      const parts: string[] = [];
      for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
        if (e.id) { parts.unshift(`#${e.id}`); break; }
        const same = e.parentElement ? [...e.parentElement.children].filter((x) => x.tagName === e!.tagName) : [];
        parts.unshift(same.length > 1 ? `${e.tagName.toLowerCase()}:nth-of-type(${same.indexOf(e) + 1})` : e.tagName.toLowerCase());
      }
      return parts.join(' > ');
    };
    // Digits and times change on their own (counters, "3 s ago"): compare the words.
    const norm = (t: string) => t.replace(/\s+/g, ' ').replace(/\d+/g, '#').replace(/\b(just now|# ?[a-z]+ ago)\b/gi, '').trim();
    for (const el of document.querySelectorAll('body *')) {
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) continue;
      // Every position on the page, text or not: an empty error line filled in later was there all along.
      const at = path(el);
      if (dom.length < 6000) dom.push(at);
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join(' ');
      const t = norm(own);
      if (!t) continue;
      if (el.closest(transient) || !shown(el)) continue;
      texts.add(t);
      els[at] = t;
    }
    const items = [...document.querySelectorAll('[data-eye-item], [draggable="true"], [role=listitem]')].filter(shown).length;
    const a = document.activeElement;
    const focus = !a || a === document.body || a === document.documentElement || !a.isConnected ? 'body' : (w.__eyeSelectorOf?.(a) ?? a.tagName.toLowerCase());
    const focusAt = !a || a === document.body || a === document.documentElement || !a.isConnected ? '' : path(a);
    const dialogs = [...document.querySelectorAll('[role=dialog], [role=alertdialog], dialog[open]')].filter(shown).length;
    const undo = [...document.querySelectorAll('button, [role=button], a')].some((b) => /^\s*undo\b/i.test(b.textContent ?? '') && shown(b));
    return { texts: [...texts].sort(), els, dom, items, focus, focusAt, dialogs, writes: w.__eyeWrites ?? 0, doc: w.__eyeDoc!, url: location.href, undo };
  }).catch(() => null);
}

/** Wait for the page's finite animations to end (a second at most). */
export async function settled(page: Page) {
  await page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(Number(a.effect?.getComputedTiming().endTime))).map((a) => a.finished.catch(() => undefined))),
    new Promise((r) => setTimeout(r, 1000)),
  ])).catch(() => undefined);
}

/** Words and values in one snapshot and not the other. */
export function textDiff(a: Snap, b: Snap) {
  const A = new Set(a.texts), B = new Set(b.texts);
  return { gone: a.texts.filter((t) => !B.has(t)), came: b.texts.filter((t) => !A.has(t)) };
}

const list = (xs: string[]) => xs.slice(0, 4).map((x) => `"${x.slice(0, 40)}"`).join(', ') + (xs.length > 4 ? `, and ${xs.length - 4} more` : '');

/**
 * The probes for one page. `ready` waits until a page is drawn (the eye's own ready, or load). Writes are counted
 * from non-GET requests and storage writes (the observer's init script wraps localStorage and sessionStorage).
 */
export class Prober {
  private writes = 0;
  private recent: { key: string; at: number; ok?: boolean }[] = [];
  /** Data requests (fetch, XHR) not answered yet. */
  private pending = new Set<Request>();
  /** Data reads seen so far: one that starts during a count means the page may redraw under it (a write, such as
   * the save a drop sends, does not). */
  private started = 0;

  /** Writes that are not saves (ProbeOptions.notSaves): not counted by writeCount. */
  notSaves?: RegExp;

  /** Set by whoever observes the page: a reload waits for its checks, so it never pulls the page from under one. */
  idle: () => Promise<void> = async () => undefined;

  constructor(private page: Page, private report: Report, private ready: () => Promise<void>, private secrets: string[] = ['token']) {
    const isWrite = (r: Request) => !/^(GET|HEAD|OPTIONS)$/.test(r.method()) && ['fetch', 'xhr', 'document'].includes(r.resourceType());
    const isData = (r: Request) => ['fetch', 'xhr'].includes(r.resourceType());
    page.on('request', (r) => { if (isData(r)) { this.pending.add(r); if (!isWrite(r)) this.started++; } });
    const done = (r: Request) => { this.pending.delete(r); };
    page.on('requestfinished', done);
    page.on('requestfailed', done);
    page.on('request', (r) => {
      if (!isWrite(r)) return;
      const key = `${r.method()} ${r.url()} ${r.postData() ?? ''}`;
      if (!this.notSaves?.test(key)) this.writes++;
      this.recent.push({ key, at: Date.now() });
    });
    page.on('requestfinished', async (r) => {
      if (!isWrite(r)) return;
      const ok = ((await r.response().catch(() => null))?.status() ?? 0) < 400;
      const e = this.recent.find((x) => x.key === `${r.method()} ${r.url()} ${r.postData() ?? ''}` && x.ok === undefined);
      if (e) e.ok = ok;
    });
  }

  /** Network and storage writes so far. */
  async writeCount() { return this.writes + ((await snap(this.page))?.writes ?? 0); }

  private where() { return scrub(this.page.url(), this.secrets); }

  private prior: Snap | null = null;
  private current: Snap | null = null;

  /** Note the screen between actions: the last two looks bracket the last action, which a reload checks. */
  see(s: Snap | null) { if (s) { this.prior = this.current; this.current = s; } }
  /** The same, reading the screen itself (replay specs call this before each step). */
  async look() { this.see(await snap(this.page)); }

  /**
   * Reload and compare. What the last action changed on screen (it saved something) must survive a reload: new
   * text that vanishes, or removed text that comes back, means the app showed a change it never saved. Text that
   * ends in an ellipsis ("Saving…") is progress, and a place that was already there, hidden or empty, is the
   * page's own state (a drawer, an error line): neither counts.
   */
  async reload(why = '') {
    const prior = this.prior, cur = (await snap(this.page)) ?? this.current;
    await this.idle().catch(() => undefined);
    await this.page.reload({ waitUntil: 'domcontentloaded' }).catch(() => undefined);
    await this.ready().catch(() => undefined);
    // Wait for the page to finish drawing (data fetched after load): what was on screen both before and after the
    // action is what a reload must draw again; once it is back (or after 3 s), compare.
    const kept = Object.keys(cur?.els ?? {}).filter((at) => prior?.els[at] !== undefined);
    let after = await snap(this.page);
    for (let waited = 0; waited < 3000 && kept.some((at) => after?.els[at] === undefined); waited += 150) {
      await this.page.waitForTimeout(150);
      after = await snap(this.page);
    }
    this.prior = null; this.current = after;
    if (!prior || !cur || !after || prior.url !== cur.url || cur.url !== after.url) return;
    const moving = await this.drift(prior, cur, after);
    const now = new Set(after.texts), was = new Set(cur.texts), before = new Set(prior.texts), had = new Set(prior.dom), has = new Set(cur.dom);
    const busy = (t: string) => /(…|\.\.\.)$/.test(t);
    const parent = (at: string) => at.includes(' > ') ? at.slice(0, at.lastIndexOf(' > ')) : '';
    const kind = (at: string) => at.slice(at.lastIndexOf(' > ') + 3).replace(/:nth-of-type\(\d+\)$/, '');
    // A new row in a list that was there: a sibling of the same kind existed before the action.
    const newRow = (at: string) => { const up = parent(at); return !!up && prior.dom.some((d) => d !== at && parent(d) === up && kind(d) === kind(at)); };
    // Text found anywhere on the page counts as kept (it moved), unless it has no letters: numbers are written as
    // "#", so a name that is a number would match every counter on the page. Those are judged at their place.
    const words = (t: string) => /\p{L}/u.test(t);
    const lost: string[] = [], back: string[] = [];
    for (const [at, t] of Object.entries(cur.els)) {
      if (prior.els[at] === t || busy(t) || (words(t) && (now.has(t) || before.has(t))) || after.els[at] === t || (words(t) ? moving.has(t) : !!moving.places?.has(at))) continue;
      if (prior.els[at] === undefined && after.els[at] === undefined) {
        // Not a change in place: it counts only as a row added to a list. A panel or form the action opened is
        // page state that a reload may close. (A place the reload draws with other text is a change in place,
        // even if the action had swapped it out for a moment: an inline rename's field.)
        if (had.has(at) || !newRow(at)) continue;
      }
      lost.push(t);
    }
    for (const [at, t] of Object.entries(prior.els)) {
      if (cur.els[at] !== undefined || (words(t) && was.has(t)) || busy(t) || (words(t) ? moving.has(t) : !!moving.places?.has(at))) continue;
      // Taken out of a container that is still there (a row deleted), not a whole panel closed.
      if (!has.has(parent(at))) continue;
      if (after.els[at] === t) back.push(t);
    }
    if (!lost.length && !back.length) return;
    const parts = [lost.length ? `added and then lost: ${list(lost)}` : '', back.length ? `removed and then back: ${list(back)}` : ''].filter(Boolean).join('; ');
    this.report({ at: Date.now(), source: 'probe', kind: 'reload-differs', severity: 'high', url: this.where(), message: `A reload undoes the last change on this page${why ? ` (${why})` : ''}: ${parts}. The screen showed a change that was not saved`, extra: { lost, back } });
  }

  /** Whether every data request has been answered, waiting up to `ms`. */
  private async quiet(ms: number): Promise<boolean> {
    const end = Date.now() + ms;
    while (this.pending.size && Date.now() < end) await this.page.waitForTimeout(50);
    if (this.pending.size) return false;
    await this.page.waitForTimeout(50);
    return true;
  }

  /** Drag and count: an item moved is neither lost nor copied. */
  async drag(from: Locator, to: Locator, selector: string) {
    // A load already on its way (a board that answers late) would redraw the list mid-count: let it land first,
    // and if it does not, do not count.
    if (!(await this.quiet(1500))) { await from.dragTo(to, { timeout: 2000 }); return; }
    const before = await snap(this.page);
    const n0 = this.started;
    await from.dragTo(to, { timeout: 2000 });
    await this.page.waitForTimeout(300);
    // A load that started during the drag (a debounced fetch, a poll) may have redrawn the list: let it land and
    // do not count, rather than call its redraw a lost or copied item.
    if (this.started !== n0) { await this.quiet(1500); return; }
    const after = await snap(this.page);
    if (!before || !after || before.items === after.items || before.url !== after.url || before.doc !== after.doc) return;
    const lost = after.items < before.items;
    this.report({ at: Date.now(), source: 'probe', kind: lost ? 'item-lost' : 'item-duplicated', severity: 'high', url: this.where(), selector, message: `Dragging ${selector} ${lost ? 'lost' : 'added'} ${Math.abs(before.items - after.items)} item${Math.abs(before.items - after.items) > 1 ? 's' : ''} (${before.items} before, ${after.items} after)` });
  }

  /** Double-click a control that writes: two identical writes, neither refused, is a double submit. */
  async dblclick(el: Locator, selector: string) {
    const t0 = Date.now();
    await el.dblclick({ timeout: 2000 });
    await this.page.waitForTimeout(1200);
    // Sent twice and not refused: a response the page stopped waiting for (it navigated) still placed the order.
    const writes = this.recent.filter((x) => x.at >= t0 && x.ok !== false);
    const by = new Map<string, number>();
    for (const x of writes) by.set(x.key, (by.get(x.key) ?? 0) + 1);
    const twice = [...by].find(([, n]) => n >= 2);
    if (twice) this.report({ at: Date.now(), source: 'probe', kind: 'double-submit', severity: 'high', url: this.where(), selector, message: `A double click on ${selector} sent ${twice[0].split(' ').slice(0, 2).map((x, i) => (i === 1 ? scrub(x, this.secrets) : x)).join(' ')} ${twice[1]} times, and none was refused: the control is not disabled while it works` });
  }

  /**
   * Close an open dialog with Escape: focus goes back to what opened it, not to the page. A dialog is anything
   * with a dialog role, or new content a click moved focus into (hand-rolled dialogs often have no role).
   */
  async close(opener: string) {
    // Nothing was focused (focus already on the page): there is no focus to lose.
    if ((await snap(this.page))?.focus === 'body') return;
    await this.page.keyboard.press('Escape');
    await this.page.waitForTimeout(250);
    let after = await snap(this.page);
    // Still closing (an exit animation, focus parked on the page meanwhile): let it end, then look again.
    if (after && (after.focus === 'body' || after.dialogs > 0)) {
      await settled(this.page);
      await this.page.waitForTimeout(500);
      after = await snap(this.page);
    }
    if (!after || after.dialogs > 0) return; // Escape did not close it: nothing to check
    if (after.focus === 'body') this.report({ at: Date.now(), source: 'probe', kind: 'focus-lost', severity: 'medium', url: this.where(), selector: opener, message: `Closing the dialog opened by ${opener} left focus on the page, not on ${opener}: a keyboard user starts over` });
  }

  /** Places whose text changes with no action (a clock, a polled status): per page, how many looks it changed in. */
  private volatile = new Map<string, Map<string, number>>();

  /**
   * Look twice with no action between: what changes on its own is volatile on this page (see below). Returns
   * every text seen at a volatile place, in these snapshots or the ones given.
   */
  private async drift(...others: (Snap | null)[]): Promise<Set<string> & { places?: Set<string> }> {
    const a = await snap(this.page);
    await this.page.waitForTimeout(600);
    const b = await snap(this.page);
    const url = (b ?? a)?.url.split('#')[0] ?? '';
    // Volatile: changed in this look, or in two earlier ones. Text that changes on its own (a clock) keeps
    // changing; a late load that redrew a heading once does not make that heading volatile for good.
    const seen = this.volatile.get(url) ?? new Map<string, number>();
    const now = new Set<string>();
    // Only text that was there in both looks and differs: text appearing or going is the page loading.
    if (a && b) for (const at of Object.keys(a.els)) if (b.els[at] !== undefined && a.els[at] !== b.els[at]) { now.add(at); seen.set(at, (seen.get(at) ?? 0) + 1); }
    this.volatile.set(url, seen);
    const places = new Set([...now, ...[...seen].filter(([, n]) => n >= 2).map(([at]) => at)]);
    const texts = new Set<string>() as Set<string> & { places?: Set<string> };
    for (const x of [a, b, ...others]) if (x) for (const at of places) if (x.els[at] !== undefined) texts.add(x.els[at]!);
    texts.places = places;
    return texts;
  }

  /** Press Undo and compare with the screen before the action it undoes. */
  async undo(el: Locator, selector: string, before: Snap) {
    await el.click({ timeout: 2000 });
    await this.page.waitForTimeout(400);
    const after0 = await snap(this.page);
    if (!after0) return;
    const moving = await this.drift(before, after0);
    const after = (await snap(this.page)) ?? after0;
    const d0 = textDiff(before, after);
    const d = { gone: d0.gone.filter((t) => !moving.has(t)), came: d0.came.filter((t) => !moving.has(t)) };
    if (!d.gone.length && !d.came.length) return;
    this.report({ at: Date.now(), source: 'probe', kind: 'undo-differs', severity: 'medium', url: this.where(), selector, message: `Undo did not bring back the screen before the action: ${[d.gone.length ? `gone: ${list(d.gone)}` : '', d.came.length ? `new: ${list(d.came)}` : ''].filter(Boolean).join('; ')}` });
  }
}

/**
 * Whether an Undo on screen undoes the last action: only one that action brought up (a toast after a delete).
 * One that was there already (an editor's "Undo vertex") may undo something else entirely.
 */
export function undoFollows(prev: { undo: boolean } | null, now: { undo: boolean }): boolean {
  return !!prev && now.undo && !prev.undo;
}
