/** Answers requests from a tape: the nth request for a method and URL gets the nth response, later ones the last. */
export class TapePlayer {
    used = new Map();
    by = new Map();
    constructor(tape) {
        for (const r of tape.responses) {
            const k = `${r.method} ${r.url}`;
            const xs = this.by.get(k) ?? [];
            xs.push(r);
            this.by.set(k, xs);
        }
    }
    next(method, url) {
        const k = `${method} ${url}`;
        const xs = this.by.get(k);
        if (!xs?.length)
            return undefined;
        const i = this.used.get(k) ?? 0;
        this.used.set(k, i + 1);
        return xs[Math.min(i, xs.length - 1)];
    }
}
const local = (u) => { const x = new URL(u); return x.pathname + x.search; };
/** Runs in the page: reports every event-stream message the app listens to (named events included). */
function recordEvents() {
    const w = window;
    if (!w.EventSource || w.__eyeEsWrapped)
        return;
    w.__eyeEsWrapped = true;
    const opened = new WeakMap();
    const seen = new WeakSet();
    const proto = w.EventSource.prototype;
    const add = proto.addEventListener;
    const note = (es, e) => {
        if (seen.has(e) || !(e instanceof MessageEvent))
            return;
        seen.add(e);
        if (!opened.has(es))
            opened.set(es, performance.now());
        try {
            w.__eyeTapeEvent?.(new URL(es.url).pathname + new URL(es.url).search, e.type, String(e.data), Math.round(performance.now() - opened.get(es)));
        }
        catch { /* page leaving */ }
    };
    proto.addEventListener = function (type, fn, o) {
        if (!opened.has(this))
            opened.set(this, performance.now());
        const self = this;
        const wrapped = fn && type !== 'open' && type !== 'error' ? function (e) { note(self, e); return typeof fn === 'function' ? fn.call(this, e) : fn.handleEvent(e); } : fn;
        return add.call(this, type, wrapped, o);
    };
    const d = Object.getOwnPropertyDescriptor(proto, 'onmessage');
    if (d?.set)
        Object.defineProperty(proto, 'onmessage', { configurable: true, get: d.get, set(fn) { const self = this; if (!opened.has(this))
                opened.set(this, performance.now()); d.set.call(this, fn ? (e) => { note(self, e); return fn.call(self, e); } : null); } });
}
/**
 * Record what the page is told from now on: same-origin fetch and XHR responses, and event-stream messages. Call
 * before the first navigation.
 */
export async function recordTape(page) {
    const tape = { startedAt: 0, responses: [], events: [] };
    let origin = '';
    const t0 = Date.now();
    page.on('framenavigated', (f) => { if (f === page.mainFrame() && !origin) {
        origin = new URL(f.url()).origin;
        tape.startedAt = Date.now();
    } });
    await page.exposeBinding('__eyeTapeEvent', (_s, url, type, data, t) => { if (tape.events.length < 5000)
        tape.events.push({ url, type, data, t }); });
    await page.addInitScript(recordEvents);
    page.on('response', async (r) => {
        const req = r.request();
        if (!['fetch', 'xhr'].includes(req.resourceType()) || tape.responses.length >= 5000)
            return;
        if (origin && new URL(r.url()).origin !== origin)
            return;
        const body = await r.body().catch(() => null);
        if (!body || body.length > 2_000_000)
            return;
        tape.responses.push({ method: req.method(), url: local(r.url()), status: r.status(), type: r.headers()['content-type'] ?? '', body: body.toString('base64'), t: Date.now() - t0 });
    });
    return { tape: () => ({ ...tape, startedAt: tape.startedAt || t0 }) };
}
/** Runs in the page: event streams replay the tape's messages at their recorded pace instead of connecting. */
function fakeEvents(events) {
    const w = window;
    class Fake extends EventTarget {
        static CONNECTING = 0;
        static OPEN = 1;
        static CLOSED = 2;
        readyState = 0;
        url;
        withCredentials = false;
        onopen = null;
        onmessage = null;
        onerror = null;
        timers = [];
        constructor(url) {
            super();
            this.url = new URL(url, location.href).href;
            const path = new URL(this.url).pathname + new URL(this.url).search;
            this.timers.push(window.setTimeout(() => { this.readyState = 1; const e = new Event('open'); this.onopen?.(e); this.dispatchEvent(e); }, 0));
            for (const ev of events.filter((x) => x.url === path))
                this.timers.push(window.setTimeout(() => {
                    if (this.readyState === 2)
                        return;
                    const e = new MessageEvent(ev.type, { data: ev.data });
                    if (ev.type === 'message')
                        this.onmessage?.(e);
                    this.dispatchEvent(e);
                }, ev.t + 1));
        }
        close() { this.readyState = 2; for (const t of this.timers)
            clearTimeout(t); }
    }
    w.EventSource = Fake;
}
/** Replay a tape on a page: the clock starts where the run's did, requests the tape knows are answered from it, and event streams play back. */
export async function playTape(page, tape) {
    await page.clock.install({ time: tape.startedAt });
    await page.addInitScript(fakeEvents, tape.events);
    const player = new TapePlayer(tape);
    await page.route('**/*', async (route) => {
        const req = route.request();
        if (!['fetch', 'xhr'].includes(req.resourceType()))
            return route.fallback();
        const r = player.next(req.method(), local(req.url()));
        if (!r)
            return route.fallback();
        await route.fulfill({ status: r.status, contentType: r.type || undefined, body: Buffer.from(r.body, 'base64') });
    });
}
