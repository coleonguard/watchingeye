import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defineEye, type App } from 'watchingeye';

const server = fileURLToPath(new URL('./site/server.mjs', import.meta.url));

// ---- seed data, posted through the app's own API --------------------------------------------------------
type Card = { title: string; points?: number; label?: string };
const post = (app: App, path: string, body: unknown) =>
  fetch(`${app.url}${path}`, { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json());
const board = (app: App, name: string, cols: [string, Card[]][]) =>
  post(app, '/api/boards', { name, columns: cols.map(([n, cards]) => ({ name: n, cards })) }) as Promise<{ id: string }>;
const cards = (n: number, label = '') => Array.from({ length: n }, (_, i) => ({ title: `Task ${i + 1}`, points: [1, 2, 3, 5][i % 4], label: i % 3 ? '' : label }));
const LONG = 'Migrate the legacy notification preferences service to the new event bus without dropping queued digests';
/** The board every flow starts from: Blocked is empty on purpose. */
export const small = (app: App) => board(app, 'Sprint 12', [
  ['Todo', [{ title: 'Write release notes', points: 2, label: 'docs' }, { title: 'Fix login redirect', points: 3 }, { title: 'Tidy CSS', points: 1 }]],
  ['Doing', [{ title: 'Ship drag and drop', points: 5, label: 'ui' }]],
  ['Blocked', []],
  ['Done', [{ title: 'Set up CI', points: 2 }, { title: 'Pick a font', points: 1 }]],
]);
const other = (app: App) => board(app, 'Ops', [['Todo', [{ title: 'Rotate keys', points: 2 }]], ['Done', []]]);

export default defineEye({
  name: 'Kanban board',
  async start(port) {
    const p = spawn(process.execPath, [server, '--port', String(port)]);
    await new Promise<void>((ok, fail) => {
      p.stdout.on('data', (d: Buffer) => { if (String(d).includes('listening')) ok(); });
      p.on('exit', (c) => fail(new Error(`server exited ${c}`)));
    });
    return { url: `http://127.0.0.1:${port}`, pid: p.pid, close: async () => { if (p.exitCode === null) p.kill(); } };
  },
  scenarios: [
    { name: 'empty', about: 'A board with no cards', setup: async (app) => {
      const b = await board(app, 'Empty', [['Todo', []], ['Doing', []], ['Done', []]]);
      return ['/', `/b/${b.id}`];
    } },
    { name: 'fresh', about: 'A small sprint board (one column empty) and a second board', monkey: true, setup: async (app) => {
      const b = await small(app); await other(app);
      return ['/', `/b/${b.id}`];
    } },
    { name: 'busy', about: 'A board with 60 cards', monkey: true, crawl: true, setup: async (app) => {
      const b = await board(app, 'Big sprint', [['Backlog', cards(24, 'api')], ['Todo', cards(16, 'ui')], ['Doing', cards(8)], ['Done', cards(12)]]);
      await other(app);
      return [`/b/${b.id}`];
    } },
    { name: 'long-titles', about: 'Cards with very long titles', setup: async (app) => {
      const b = await board(app, 'Long', [['Todo', [{ title: LONG, points: 8, label: 'backend' }, { title: 'Short one', points: 1 }]], ['Done', [{ title: LONG.toUpperCase(), points: 3 }]]]);
      return [`/b/${b.id}`];
    } },
    { name: 'save-fails', about: 'Every save to the API fails', setup: async (app) => {
      const b = await small(app);
      await post(app, '/api/faults', { failSaves: true });
      return [`/b/${b.id}`];
    }, expected: [/PUT \/api\/boards\//] },
  ],
  // `chart` is only here because `ignore: ['#burndown']` does not stop the canvas pixel scan (see FRICTION.md):
  // without it, the burndown's orange line is a high `forbidden-colour` on every screen.
  theme: { ground: '#111317', accents: { pass: '#5FBF86', fail: '#E06C5F', info: '#6EA8FE', chart: '#F28C28' }, forbidden: ['purple'] },
  // The "✓ Saved" tick claims the board is saved: the server's record of the last save must agree.
  evidence: {
    pass: '#5FBF86', scopeAttr: 'data-board',
    truth: async (app) => (await fetch(`${app.url}/api/status`)).json(),
  },
  ready: (page) => page.locator('main[data-ready]').waitFor(),
  ignore: ['#burndown'],
  monkey: { avoid: /delete|clear/i },
});
