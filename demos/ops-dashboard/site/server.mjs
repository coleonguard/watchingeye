// ops-dashboard: a live service-status page that polls /api/status. Plain Node http, no dependencies.
// It has planted bugs (see ../PLANTED.md). Each is marked "PLANTED".
import { createServer } from 'node:http';

const port = Number(process.argv[process.argv.indexOf('--port') + 1] || 4500);
const NAMES = ['auth', 'billing', 'search', 'payments', 'email', 'storage', 'queue', 'cdn'];
const STALE_MS = 60_000;

let services = [];
let live = true; // live checks: every service reports fresh on each poll (not in the stale scenario)
function seed(scenario) {
  live = scenario !== 'stale';
  const now = Date.now();
  const svc = (name, status, extra = {}) => ({ name, status, httpCode: 200, latencyMs: 40 + name.length * 7, updatedAt: now, ...extra });
  switch (scenario) {
    case 'failing':
      // billing answers HTTP 200 but its health assertion failed; search has never been checked.
      services = NAMES.map((n) => n === 'billing' ? svc(n, 'fail', { httpCode: 200, error: 'balance check returned 0 rows' })
        : n === 'search' ? svc(n, 'unknown', { updatedAt: null, latencyMs: null })
        // queue's health check failed, and it is slow too.
        : n === 'queue' ? svc(n, 'fail', { httpCode: 503, latencyMs: 900, error: 'consumer lag 40 min' }) : svc(n, 'pass'));
      break;
    case 'stale':
      // Every service last reported 15 minutes ago.
      services = NAMES.map((n) => svc(n, 'pass', { updatedAt: now - 15 * 60_000 }));
      break;
    case 'empty':
      services = [];
      break;
    default:
      services = NAMES.map((n) => svc(n, 'pass'));
  }
}
seed('healthy');

const css = `
  :root { --ground: #0F1115; --panel: #171A20; --line: #262A33; --text: #E6E8EB; --muted: #9BA1AB; --pass: #4CC38A; --fail: #E5484D; --warn: #D9A441; --unknown: #8B8F98; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--ground); color: var(--text); font: 14px/1.4 Arial, "Liberation Sans", sans-serif; }
  header { display: flex; align-items: center; gap: 16px; padding: 12px 20px; border-bottom: 1px solid var(--line); }
  header h1 { font-size: 16px; margin: 0; }
  #summary { font-weight: 600; }
  #summary.ok { color: var(--pass); }
  .spacer { flex: 1; }
  button { background: var(--panel); color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 6px 12px; min-height: 30px; font: inherit; cursor: pointer; }
  button:focus-visible, a:focus-visible, tr:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
  main { padding: 20px; }
  table { width: 100%; max-width: 900px; border-collapse: collapse; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--line); }
  th { color: var(--muted); font-weight: 500; }
  tr.row { cursor: pointer; }
  .badge { display: inline-block; min-width: 64px; text-align: center; padding: 2px 8px; border-radius: 10px; font-weight: 600; font-size: 12px; }
  .badge.pass { color: var(--ground); background: var(--pass); }
  .badge.fail { color: var(--ground); background: var(--fail); }
  .badge.warn { color: var(--ground); background: var(--warn); }
  .badge.unknown { color: var(--ground); background: var(--unknown); }
  .muted { color: var(--muted); }
  #empty { color: var(--muted); }
  #offline { display: none; color: var(--fail); }
  /* The drawer slides in from the right, over the header. */
  #drawer { position: fixed; top: 0; right: 0; width: 380px; height: 100vh; background: var(--panel); border-left: 1px solid var(--line); padding: 20px; transform: translateX(100%); visibility: hidden; }
  #drawer.open { transform: none; visibility: visible; }
  #drawer h2 { margin: 0 0 12px; font-size: 16px; }
  #drawer dl { display: grid; grid-template-columns: 100px 1fr; gap: 6px 12px; }
  #drawer dt { color: var(--muted); }
`;

const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Ops dashboard</title><style>${css}</style></head>
<body>
<header>
  <h1>Ops dashboard</h1>
  <span id="summary" data-service="fleet" data-eye-check="summary">loading…</span>
  <span id="offline">API unreachable</span>
  <span class="spacer"></span>
  <button id="pause" type="button">Pause polling</button>
  <!-- PLANTED axe: an icon-only button with no accessible name. -->
  <button id="refresh" type="button"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M12 7a5 5 0 1 1-1.5-3.5M12 2v3H9" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button>
</header>
<main>
  <table>
    <thead><tr><th>Service</th><th>Status</th><th>Latency</th><th>Updated</th></tr></thead>
    <tbody id="rows"></tbody>
  </table>
  <p id="empty" hidden>No services registered.</p>
  <p id="banner" class="muted"></p>
</main>
<aside id="drawer" aria-label="Service detail"><button id="close" type="button">Close</button><div id="detail"></div></aside>
<script>
const STALE_MS = ${STALE_MS};
let data = null, paused = false, openName = new URLSearchParams(location.search).get('open');
const ago = (t) => t == null ? 'never' : Math.max(0, Math.round((Date.now() - t) / 1000)) + ' s ago';
const isStale = (s) => s.updatedAt == null || Date.now() - s.updatedAt > STALE_MS;
// PLANTED pass-mismatch: the badge is derived from the HTTP code, not the API's own verdict.
// PLANTED verdict colour: a slow service is drawn amber ("slow") before its health is even looked at, so a
// failed one shows as merely degraded.
const shown = (s) => isStale(s) ? 'unknown' : s.status === 'unknown' ? 'unknown' : s.latencyMs > 500 ? 'warn' : (s.httpCode < 500 ? 'pass' : 'fail');

function render() {
  const list = data.services;
  // PLANTED header count: counts the raw status, ignoring staleness and treating unknown as healthy.
  const healthy = list.filter((s) => s.status !== 'fail').length;
  const sum = document.getElementById('summary');
  sum.textContent = healthy + ' of ' + list.length + ' healthy';
  sum.className = healthy === list.length ? 'ok' : '';
  document.getElementById('rows').innerHTML = list.map((s) => {
    const v = shown(s);
    return '<tr class="row" tabindex="0" data-service="' + s.name + '" data-name="' + s.name + '"><td>' + s.name + '</td>' +
      '<td><span class="badge ' + v + '" data-tip="' + s.name + ': ' + v + '">' + v + '</span></td>' +
      '<td>' + (s.latencyMs == null ? '–' : s.latencyMs + ' ms') + '</td>' +
      '<td class="muted ago" data-t="' + (s.updatedAt ?? '') + '">' + ago(s.updatedAt) + '</td></tr>';
  }).join('');
  document.getElementById('empty').hidden = list.length > 0;
  // PLANTED expected miss: a success claim in plain text (no pass colour) that ignores staleness and unknowns.
  document.getElementById('banner').textContent = list.length && !list.some((s) => s.status === 'fail') ? 'All systems operational' : '';
  // PLANTED console error: with zero services this reads list[0].name and throws.
  if (!openName) document.title = 'Ops dashboard · ' + list[0].name;
  if (openName) openDrawer(openName);
}

function openDrawer(name) {
  const s = data.services.find((x) => x.name === name);
  if (!s) return;
  openName = name;
  const v = shown(s);
  document.getElementById('detail').innerHTML = '<div data-service="' + s.name + '"><h2>' + s.name + '</h2><dl>' +
    '<dt>Status</dt><dd><span class="badge ' + v + '" data-tip="' + s.name + ': ' + v + '">' + v + '</span></dd>' +
    '<dt>Latency</dt><dd>' + (s.latencyMs == null ? '–' : s.latencyMs + ' ms') + '</dd>' +
    '<dt>Updated</dt><dd>' + ago(s.updatedAt) + '</dd>' +
    '<dt>Error</dt><dd>' + (s.error || 'none') + '</dd></dl></div>';
  document.getElementById('drawer').classList.add('open');
}

async function poll() {
  if (paused) return;
  try {
    const r = await fetch('/api/status');
    data = await r.json();
  } catch (e) {
    // PLANTED pass-not-backed: on a failed poll the old badges stay as they were.
    document.getElementById('offline').style.display = 'inline';
    return;
  }
  document.getElementById('offline').style.display = 'none';
  render();
}

document.getElementById('rows').addEventListener('click', (e) => { const tr = e.target.closest('tr'); if (tr) openDrawer(tr.dataset.name); });
document.getElementById('rows').addEventListener('keydown', (e) => { const tr = e.target.closest('tr'); if (tr && e.key === 'Enter') openDrawer(tr.dataset.name); });
document.getElementById('close').addEventListener('click', () => { openName = null; document.getElementById('drawer').classList.remove('open'); });
document.getElementById('pause').addEventListener('click', (e) => { paused = !paused; e.target.textContent = paused ? 'Resume polling' : 'Pause polling'; });
document.getElementById('refresh').addEventListener('click', () => { const p = paused; paused = false; poll(); paused = p; });
setInterval(() => document.querySelectorAll('.ago').forEach((td) => { td.textContent = ago(td.dataset.t ? Number(td.dataset.t) : null); }), 1000);
setInterval(poll, 3000);
// Who is signed in: answers 401 until the session cookie is set by the first status poll. Common start-up
// noise: watchingeye reports it as info (before the page was ready), never as a finding.
fetch('/api/me').catch(() => {});
poll();
</script>
</body></html>`;

createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/status') {
    if (live) { const t = Date.now(); for (const s of services) if (s.updatedAt != null) s.updatedAt = t; }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ now: Date.now(), staleAfterMs: STALE_MS, services }));
  }
  if (url.pathname === '/api/me') { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":"no session yet"}'); }
  if (url.pathname === '/api/seed' && req.method === 'POST') {
    let b = ''; req.on('data', (d) => (b += d));
    req.on('end', () => { seed(JSON.parse(b || '{}').scenario); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); });
    return;
  }
  if (url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
  res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found');
}).listen(port, '127.0.0.1', () => console.log(`listening ${port}`));
