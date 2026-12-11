// A tiny app for watchingeye's own end-to-end run: a status page whose marks come from its API.
import { createServer } from 'node:http';

const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
const state = { checks: { build: 'pass', tests: 'unknown' } };

const page = (body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Status</title><style>
  body { margin: 0; background: #0B0C0E; color: #E8E8E8; font: 14px system-ui, sans-serif; }
  header { display: flex; gap: 16px; padding: 14px 20px; border-bottom: 1px solid #1E2024; }
  a { color: #E8E8E8; } a:focus-visible, button:focus-visible { outline: 2px solid #E8E8E8; outline-offset: 2px; }
  main { padding: 20px; max-width: 640px; } li { margin: 8px 0; list-style: none; }
  .pass { color: #6CC28F; } .fail { color: #E0625A; } .unknown { color: #8A8F96; }
  button { background: #16181B; color: #E8E8E8; border: 1px solid #2A2D31; border-radius: 6px; padding: 6px 12px; min-height: 28px; }
</style></head><body><header><a href="/">Status</a><a href="/about">About</a></header><main>${body}</main></body></html>`;

const status = () => page(`<h1>Checks</h1><ul>${Object.entries(state.checks).map(([k, v]) =>
  `<li data-scope="site"><span class="${v}" data-tip="${k}: ${v}">${k}</span> <span class="unknown">${v}</span></li>`).join('')}</ul>
  <button type="button" onclick="this.textContent='Asked again'">Ask again</button>`);

createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/checks') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ site: Object.fromEntries(Object.entries(state.checks).map(([k, v]) => [k, { verdict: v, stale: false, title: k }])) }));
  }
  if (url.pathname === '/api/set' && req.method === 'POST') {
    let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { Object.assign(state.checks, JSON.parse(b)); res.writeHead(200); res.end('{}'); });
    return;
  }
  if (url.pathname !== '/' && url.pathname !== '/about') { res.writeHead(404, { 'content-type': 'text/html' }); return res.end(page('<h1>Not found</h1>')); }
  res.writeHead(200, { 'content-type': 'text/html' });
  // The planted broken link: /changelog does not exist.
  res.end(url.pathname === '/about' ? page('<h1>About</h1><p>A status page for watchingeye to look at. See the <a href="/changelog">changelog</a>.</p>') : status());
}).listen(port, '127.0.0.1', () => console.log(`listening ${port}`));
