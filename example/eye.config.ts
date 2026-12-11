import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defineEye, type App } from '../src/index.js';

const server = fileURLToPath(new URL('./site/server.mjs', import.meta.url));

/** The example app: a status page whose pass marks must match its /api/checks. */
export default defineEye({
  name: 'Example status page',
  async start(port) {
    const p = spawn(process.execPath, [server, '--port', String(port)]);
    await new Promise<void>((ok, fail) => { p.stdout.on('data', (d: Buffer) => { if (String(d).includes('listening')) ok(); }); p.on('exit', (c) => fail(new Error(`server exited ${c}`))); });
    const url = `http://127.0.0.1:${port}`;
    const app: App = {
      url, pid: p.pid,
      kill: async () => { p.kill(); },
      close: async () => { if (p.exitCode === null) p.kill(); },
    };
    return app;
  },
  scenarios: [
    { name: 'fresh', about: 'Build passed, tests never ran', setup: async () => ['/', '/about'], monkey: true, crawl: true },
    {
      name: 'failing', about: 'Tests failed',
      setup: async (app) => { await fetch(`${app.url}/api/set`, { method: 'POST', body: JSON.stringify({ tests: 'fail' }) }); return ['/']; },
    },
    { name: 'gone', about: 'The server stops while the page is open', setup: async () => ['/'], after: async (app) => app.kill!(), expected: [/ERR_CONNECTION_REFUSED/] },
  ],
  theme: { ground: '#0B0C0E', accents: { pass: '#6CC28F', fail: '#E0625A' }, forbidden: ['purple', 'pink'] },
  evidence: {
    pass: '#6CC28F', scopeAttr: 'data-scope',
    truth: async (app) => (await fetch(`${app.url}/api/checks`)).json(),
  },
  viewports: [{ width: 1280, height: 800 }],
  monkey: { steps: 30 },
});
