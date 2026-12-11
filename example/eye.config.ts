import { fileURLToPath } from 'node:url';
import { defineEye, startProcess } from 'watchingeye';

const server = fileURLToPath(new URL('./site/server.mjs', import.meta.url));

/** The example app: a status page whose pass marks must match its /api/checks. */
export default defineEye({
  name: 'Example status page',
  start: (port) => startProcess({ command: process.execPath, args: [server, '--port', String(port)], port }),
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
  // Follow links from the listed pages: finds the About page's link to a page that doesn't exist.
  discover: true,
  monkey: { steps: 30 },
});
