import type { Page, Request } from '@playwright/test';

/** One answered request, as the page received it. `url` is path and query on the app's own origin. */
export type TapeResponse = { method: string; url: string; status: number; type: string; body: string; t: number };
/** One event-stream message: its stream's path, its type ('message' unless named) and data, ms after the stream opened. */
export type TapeEvent = { url: string; type: string; data: string; t: number };
/** What a page was told during a run: replayable, so a replay sees the same world. */
export type Tape = { startedAt: number; responses: TapeResponse[]; events: TapeEvent[] };

/** Answers requests from a tape: the nth request for a method and URL gets the nth response, later ones the last. */
export class TapePlayer {
  private used = new Map<string, number>();
  private by = new Map<string, TapeResponse[]>();
  constructor(tape: Tape) {
    for (const r of tape.responses) { const k = `${r.method} ${r.url}`; const xs = this.by.get(k) ?? []; xs.push(r); this.by.set(k, xs); }
  }
  next(method: string, url: string): TapeResponse | undefined {
    const k = `${method} ${url}`;
    const xs = this.by.get(k);
    if (!xs?.length) return undefined;
    const i = this.used.get(k) ?? 0;
    this.used.set(k, i + 1);
    return xs[Math.min(i, xs.length - 1)];
  }
}

const local = (u: string) => { const x = new URL(u); return x.pathname + x.search; };

/** Runs in the page: reports every event-stream message the app listens to (named events included). */
function recordEvents() {
  const w = window as unknown as { EventSource?: typeof EventSource; __eyeTapeEvent?: (url: string, type: string, data: string, t: number) => void; __eyeEsWrapped?: boolean };
  if (!w.EventSource || w.__eyeEsWrapped) return;
  w.__eyeEsWrapped = true;
  const opened = new WeakMap<EventSource, number>();
  const seen = new WeakSet<Event>();
  const proto = w.EventSource.prototype;
  const add = proto.addEventListener;
  const note = (es: EventSource, e: Event) => {
    if (seen.has(e) || !(e instanceof MessageEvent)) return;
    seen.add(e);
    if (!opened.has(es)) opened.set(es, performance.now());
    try { w.__eyeTapeEvent?.(new URL(es.url).pathname + new URL(es.url).search, e.type, String(e.data), Math.round(performance.now() - opened.get(es)!)); } catch { /* page leaving */ }
  };
  proto.addEventListener = function (this: EventSource, type: string, fn: EventListenerOrEventListenerObject | null, o?: boolean | AddEventListenerOptions) {
    if (!opened.has(this)) opened.set(this, performance.now());
    const self = this;
    const wrapped = fn && type !== 'open' && type !== 'error' ? function (this: unknown, e: Event) { note(self, e); return typeof fn === 'function' ? fn.call(this, e) : fn.handleEvent(e); } : fn;
    return add.call(this, type, wrapped as EventListener, o);
  } as typeof proto.addEventListener;
  const d = Object.getOwnPropertyDescriptor(proto, 'onmessage');
  if (d?.set) Object.defineProperty(proto, 'onmessage', { configurable: true, get: d.get, set(this: EventSource, fn: ((e: MessageEvent) => unknown) | null) { const self = this; if (!opened.has(this)) opened.set(this, performance.now()); d.set!.call(this, fn ? (e: MessageEvent) => { note(self, e); return fn.call(self, e); } : null); } });
}

/**
 * Record what the page is told from now on: same-origin fetch and XHR responses, and event-stream messages. Call
 * before the first navigation.
 */
export async function recordTape(page: Page): Promise<{ tape(): Tape }> {
  const tape: Tape = { startedAt: 0, responses: [], events: [] };
  let origin = '';
  const t0 = Date.now();
  page.on('framenavigated', (f) => { if (f === page.mainFrame() && !origin) { origin = new URL(f.url()).origin; tape.startedAt = Date.now(); } });
  await page.exposeBinding('__eyeTapeEvent', (_s, url: string, type: string, data: string, t: number) => { if (tape.events.length < 5000) tape.events.push({ url, type, data, t }); });
  await page.addInitScript(recordEvents);
  page.on('response', async (r) => {
    const req: Request = r.request();
    if (!['fetch', 'xhr'].includes(req.resourceType()) || tape.responses.length >= 5000) return;
    if (origin && new URL(r.url()).origin !== origin) return;
    const body = await r.body().catch(() => null);
    if (!body || body.length > 2_000_000) return;
    tape.responses.push({ method: req.method(), url: local(r.url()), status: r.status(), type: r.headers()['content-type'] ?? '', body: body.toString('base64'), t: Date.now() - t0 });
  });
  return { tape: () => ({ ...tape, startedAt: tape.startedAt || t0 }) };
}

/** Runs in the page: event streams replay the tape's messages at their recorded pace instead of connecting. */
function fakeEvents(events: TapeEvent[]) {
  const w = window as unknown as { EventSource: unknown };
  class Fake extends EventTarget {
    static CONNECTING = 0; static OPEN = 1; static CLOSED = 2;
    readyState = 0; url: string; withCredentials = false;
    onopen: ((e: Event) => unknown) | null = null; onmessage: ((e: MessageEvent) => unknown) | null = null; onerror: ((e: Event) => unknown) | null = null;
    private timers: number[] = [];
    constructor(url: string) {
      super();
      this.url = new URL(url, location.href).href;
      const path = new URL(this.url).pathname + new URL(this.url).search;
      this.timers.push(window.setTimeout(() => { this.readyState = 1; const e = new Event('open'); this.onopen?.(e); this.dispatchEvent(e); }, 0));
      for (const ev of events.filter((x) => x.url === path)) this.timers.push(window.setTimeout(() => {
        if (this.readyState === 2) return;
        const e = new MessageEvent(ev.type, { data: ev.data });
        if (ev.type === 'message') this.onmessage?.(e);
        this.dispatchEvent(e);
      }, ev.t + 1));
    }
    close() { this.readyState = 2; for (const t of this.timers) clearTimeout(t); }
  }
  w.EventSource = Fake;
}

/** Replay a tape on a page: the clock starts where the run's did, requests the tape knows are answered from it, and event streams play back. */
export async function playTape(page: Page, tape: Tape) {
  await page.clock.install({ time: tape.startedAt });
  await page.addInitScript(fakeEvents, tape.events);
  const player = new TapePlayer(tape);
  await page.route('**/*', async (route) => {
    const req = route.request();
    if (!['fetch', 'xhr'].includes(req.resourceType())) return route.fallback();
    const r = player.next(req.method(), local(req.url()));
    if (!r) return route.fallback();
    await route.fulfill({ status: r.status, contentType: r.type || undefined, body: Buffer.from(r.body, 'base64') });
  });
}
