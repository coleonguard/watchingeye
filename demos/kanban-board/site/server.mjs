// Kanban board demo for watchingeye: plain Node http, no dependencies.
// Every non-API path returns index.html; the client routes with the History API.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const port = Number(process.argv[process.argv.indexOf('--port') + 1] || 4500);
const here = (f) => new URL(f, import.meta.url);
const files = {
  // The optional watchingeye hook (watchingeye/app), served as a module: it does nothing unless watchingeye opened the page.
  '/eye.js': ['text/javascript', readFileSync(here('../../../dist/app.js'))],
  '/app.js': ['text/javascript', readFileSync(here('./app.js'))],
  '/app.css': ['text/css', readFileSync(here('./app.css'))],
};
const index = readFileSync(here('./index.html'));

const state = { boards: [], next: 1, card: 1, failSaves: false, lastSave: {} };
const LATENCY_MS = 250;
const SAVE_LATENCY_MS = Number(process.env.KANBAN_SAVE_LATENCY_MS || LATENCY_MS); // slow-backend probe

function addBoard(b) {
  const id = `b${state.next++}`;
  const board = {
    id, name: b.name || id, lastOpened: 0,
    columns: (b.columns || []).map((c, i) => ({
      id: `${id}c${i + 1}`, name: c.name,
      cards: (c.cards || []).map((k) => ({ id: `k${state.card++}`, title: k.title, points: k.points ?? 1, label: k.label ?? '' })),
    })),
  };
  state.boards.push(board);
  return board;
}

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const body = (req) => new Promise((ok) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => ok(b ? JSON.parse(b) : {})); });
const later = (fn) => setTimeout(fn, LATENCY_MS);

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (files[p]) { res.writeHead(200, { 'content-type': files[p][0] }); return res.end(files[p][1]); }
  if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }

  if (p === '/api/boards' && req.method === 'GET')
    return later(() => json(res, 200, state.boards.map((b) => ({ id: b.id, name: b.name, cards: b.columns.reduce((n, c) => n + c.cards.length, 0) }))));
  if (p === '/api/boards' && req.method === 'POST') return json(res, 201, addBoard(await body(req)));
  // Test hook, used by scenario setup: make every save fail.
  if (p === '/api/faults' && req.method === 'POST') { Object.assign(state, { failSaves: !!(await body(req)).failSaves }); return json(res, 200, {}); }
  // What the server knows about each board's last save: the ground truth for the "Saved" tick.
  if (p === '/api/status')
    return json(res, 200, Object.fromEntries(state.boards.map((b) => [b.id, {
      save: { verdict: state.lastSave[b.id] ?? 'unknown', stale: false, title: 'Saved' },
    }])));

  const m = p.match(/^\/api\/boards\/([\w-]+)$/);
  if (m) {
    const board = state.boards.find((b) => b.id === m[1]);
    if (!board) return json(res, 404, { error: 'no such board' });
    if (req.method === 'GET') return later(() => json(res, 200, board));
    if (req.method === 'PUT') {
      const next = await body(req);
      if (state.failSaves) { state.lastSave[board.id] = 'fail'; return setTimeout(() => json(res, 500, { error: 'disk full' }), SAVE_LATENCY_MS); }
      Object.assign(board, { columns: next.columns ?? board.columns, lastOpened: next.lastOpened ?? board.lastOpened });
      state.lastSave[board.id] = 'pass';
      return later(() => json(res, 200, board));
    }
  }
  if (p.startsWith('/api/')) return json(res, 404, { error: 'not found' });
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(index);
}).listen(port, '127.0.0.1', () => console.log(`listening ${port}`));
