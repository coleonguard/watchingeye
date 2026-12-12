import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defineEye, type App, type Truth } from 'watchingeye';

const server = fileURLToPath(new URL('./site/server.mjs', import.meta.url));
const seed = (app: App, scenario: string) =>
  fetch(`${app.url}/api/seed`, { method: 'POST', body: JSON.stringify({ scenario }) }).then(() => undefined);

export default defineEye({
  name: 'Ops dashboard',
  async start(port) {
    const p = spawn(process.execPath, [server, '--port', String(port)]);
    await new Promise<void>((ok, fail) => {
      p.stdout.on('data', (d: Buffer) => { if (String(d).includes('listening')) ok(); });
      p.on('exit', (c) => fail(new Error(`server exited ${c}`)));
    });
    return { url: `http://127.0.0.1:${port}`, pid: p.pid, kill: async () => { p.kill(); }, close: async () => { if (p.exitCode === null) p.kill(); } };
  },
  scenarios: [
    { name: 'healthy', about: 'All 8 services pass', setup: async (app) => { await seed(app, 'healthy'); return ['/', '/?open=payments']; }, monkey: true },
    { name: 'failing', about: 'billing fails its health check; search never checked', setup: async (app) => { await seed(app, 'failing'); return ['/']; }, monkey: true },
    { name: 'stale', about: 'Every service last reported 15 minutes ago', setup: async (app) => { await seed(app, 'stale'); return ['/']; } },
    { name: 'empty', about: 'Zero services registered', setup: async (app) => { await seed(app, 'empty'); return ['/']; } },
    { name: 'gone', about: 'The API stops answering mid-session', setup: async (app) => { await seed(app, 'healthy'); return ['/']; }, after: async (app) => app.kill!(), expected: [/ERR_CONNECTION_REFUSED|Failed to fetch/] },
  ],
  theme: { ground: '#0F1115', accents: { pass: '#4CC38A', fail: '#E5484D', warn: '#D9A441', panel: '#171A20' }, forbidden: ['purple', 'pink'] },
  // Ready once the first status has drawn: anything before that (the 401 from /api/me) is start-up noise.
  ready: async (page) => { await page.locator('#rows tr, #empty:not([hidden])').first().waitFor({ state: 'attached', timeout: 10_000 }); },
  // Replays (A, the default): the monkey records what the API said, and its replays play that tape back.
  evidence: {
    // Every verdict colour is checked against the API, not only green.
    verdicts: { pass: '#4CC38A', warn: '#D9A441', fail: '#E5484D' },
    scopeAttr: 'data-service',
    // The API is the truth: one scope per service, plus "fleet" for the header summary.
    async truth(app) {
      const api = await (await fetch(`${app.url}/api/status`)).json() as { now: number; staleAfterMs: number; services: { name: string; status: string; updatedAt: number | null }[] };
      const stale = (s: { updatedAt: number | null }) => s.updatedAt == null || api.now - s.updatedAt > api.staleAfterMs;
      const t: Truth = {};
      for (const s of api.services) t[s.name] = { [s.name]: { verdict: s.status, stale: stale(s), title: s.name } };
      const all = api.services.length > 0 && api.services.every((s) => s.status === 'pass' && !stale(s));
      t.fleet = { summary: { verdict: all ? 'pass' : 'fail', stale: api.services.some(stale), title: 'fleet' } };
      return t;
    },
  },
});
