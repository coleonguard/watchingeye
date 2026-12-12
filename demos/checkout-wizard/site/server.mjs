// checkout-wizard: a 4-step checkout (cart, address, payment, review) with planted UI bugs for watchingeye.
// Plain Node http, no dependencies. State lives in memory, per session cookie. Test data only (4242 card).
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';

const port = Number(process.argv[process.argv.indexOf('--port') + 1] || 4500);

// The scenario: what every new session starts with, and how the server misbehaves. Set by POST /api/scenario.
let scenario = { cart: [], address: null, card: null, declineCard: false, slowMs: 0, failAddressSave: false };
const sessions = new Map();
const truth = { addressSave: 'unknown' };
let orders = 0;

const session = (req, res) => {
  const sid = /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
  if (sid && sessions.has(sid)) return sessions.get(sid);
  const id = randomUUID();
  const s = { id, cart: structuredClone(scenario.cart), address: structuredClone(scenario.address), card: structuredClone(scenario.card) };
  sessions.set(id, s);
  res.setHeader('set-cookie', `sid=${id}; Path=/; HttpOnly; SameSite=Lax`);
  return s;
};

const body = (req) => new Promise((ok) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { ok({}); } }); });
const json = (res, code, v) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const STEPS = [['/cart', 'Cart'], ['/address', 'Address'], ['/payment', 'Payment'], ['/review', 'Review']];

const CSS = `
  * { box-sizing: border-box; }
  body { margin: 0; background: #FAFAFA; color: #1F2328; font: 15px/1.4 Arial, "Liberation Sans", sans-serif; }
  header { display: flex; align-items: center; gap: 24px; padding: 12px 24px; border-bottom: 1px solid #D0D7DE; background: #FFFFFF; }
  header .brand { font-weight: 700; }
  nav ol { display: flex; gap: 16px; margin: 0; padding: 0; list-style: none; }
  nav li { color: #57606A; } nav li[aria-current="step"] { color: #1F2328; font-weight: 600; }
  main { max-width: 720px; margin: 0 auto; padding: 24px 24px 160px; }
  h1 { font-size: 24px; margin: 0 0 16px; }
  a { color: #0B57D0; }
  button, input, select { font: inherit; }
  button { min-height: 36px; padding: 6px 14px; border-radius: 6px; border: 1px solid #8C959F; background: #FFFFFF; color: #1F2328; cursor: pointer; }
  button.primary { background: #0B57D0; border-color: #0B57D0; color: #FFFFFF; font-weight: 600; }
  button:focus-visible, input:focus-visible, select:focus-visible, a:focus-visible { outline: 3px solid #0B57D0; outline-offset: 2px; }
  label { display: block; font-weight: 600; margin: 12px 0 4px; }
  input, select { width: 100%; padding: 8px 10px; border: 1px solid #8C959F; border-radius: 6px; background: #FFFFFF; color: #1F2328; }
  .error { color: #B42318; font-size: 13px; min-height: 18px; }
  .row { position: relative; height: 64px; border-bottom: 1px solid #D0D7DE; }
  .row .name { position: absolute; left: 0; top: 8px; width: 300px; font-weight: 600; }
  .row .price { position: absolute; left: 0; top: 34px; color: #57606A; }
  .row .qty { position: absolute; left: 330px; top: 12px; width: 80px; }
  .row .qty input { width: 80px; }
  .row .remove { position: absolute; right: 0; top: 12px; }
  .total { font-weight: 700; margin-top: 16px; }
  .actions { position: fixed; right: 24px; bottom: 24px; display: flex; gap: 12px; z-index: 1; }
  .cookie { position: fixed; left: 0; right: 0; bottom: 0; z-index: 10; background: #24292F; color: #FFFFFF; padding: 20px 24px 40px; display: flex; gap: 16px; align-items: center; }
  .cookie p { margin: 0; flex: 1; }
  .cookie button { background: #FFFFFF; color: #24292F; }
  .field-title { font-weight: 600; margin: 12px 0 4px; }
  /* PLANTED sideways scroll: the toast stack is placed from the left edge of a fixed-width slot and its toasts do
     not wrap, so a long toast runs past the right edge and the whole page scrolls sideways. */
  #toasts { position: absolute; top: 72px; left: calc(100% - 340px); display: flex; flex-direction: column; gap: 8px; z-index: 20; }
  .toast { white-space: nowrap; background: #24292F; color: #FFFFFF; padding: 10px 16px; border-radius: 6px; }
  .saved { color: #1A7F37; font-weight: 600; }
  .dialog { position: fixed; top: 120px; left: 50%; transform: translateX(-50%); width: 360px; background: #FFFFFF; border: 1px solid #8C959F; border-radius: 8px; padding: 20px; z-index: 30; box-shadow: 0 8px 24px rgba(0,0,0,.2); }
  .dialog h2 { font-size: 18px; margin: 0 0 8px; }
  .dialog .buttons { display: flex; gap: 12px; justify-content: flex-end; margin-top: 16px; }
  [popover] { border: 1px solid #8C959F; border-radius: 8px; padding: 12px 16px; max-width: 280px; background: #FFFFFF; color: #1F2328; }
  .help { min-height: 28px; padding: 2px 10px; margin-left: auto; }
  .summary dt { font-weight: 600; margin-top: 8px; } .summary dd { margin: 0; color: #57606A; }
`;

const shell = (path, title, main) => {
  const steps = STEPS.map(([p, t], i) => `<li${p === path ? ' aria-current="step"' : ''}>${i + 1}. ${t}</li>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Checkout</title><style>${CSS}</style></head><body>
<header><span class="brand">Shop</span><nav aria-label="Checkout steps"><ol>${steps}</ol></nav>
<button type="button" class="help" popovertarget="help-pop" aria-label="Help">?</button></header>
<div id="help-pop" popover>Questions? Your cart is kept for this session only. Card details are test data.</div>
<main data-page="${path}">${main}</main>
<div id="toasts" aria-live="polite"></div>
<script src="/app.js"></script></body></html>`;
};

const PAGES = {
  '/cart': ['Cart', `<h1>Your cart</h1><div id="cart">Loading cart…</div>
    <div class="actions"><button type="button" class="primary" id="next" data-go="/address">Continue to address</button></div>`],
  '/address': ['Address', `<h1>Shipping address</h1><form id="address" novalidate>
    <label for="name">Full name</label><input id="name" name="name" autocomplete="name"><div class="error" id="name-err"></div>
    <label for="street">Street</label><input id="street" name="street" autocomplete="street-address"><div class="error" id="street-err"></div>
    <label for="postal">Postal code</label><input id="postal" name="postal" autocomplete="postal-code"><div class="error" id="postal-err"></div>
    <label for="country">Country</label><select id="country" name="country"><option value="">Choose…</option><option>United States</option><option>Germany</option><option>Switzerland</option><option>Japan</option></select>
    <p><button type="button" id="save">Save address</button> <span id="save-state" data-scope="address" aria-live="polite"></span></p>
  </form>
  <div class="actions"><button type="button" data-go="/cart">Back</button><button type="button" class="primary" id="next" data-go="/payment">Continue to payment</button></div>`],
  '/payment': ['Payment', `<h1>Payment</h1><form id="payment" novalidate>
    <p>Test mode: use 4242 4242 4242 4242.</p>
    <p class="field-title">Name on card</p><input id="card-name" name="cardName" autocomplete="cc-name">
    <label for="card-number">Card number</label><input id="card-number" name="number" inputmode="numeric" autocomplete="cc-number"><div class="error" id="number-err"></div>
    <label for="expiry">Expiry (MM/YY)</label><input id="expiry" name="expiry" autocomplete="cc-exp"><div class="error" id="expiry-err"></div>
    <label for="cvc">CVC</label><input id="cvc" name="cvc" inputmode="numeric" autocomplete="cc-csc"><div class="error" id="cvc-err"></div>
  </form>
  <div class="actions"><button type="button" data-go="/address">Back</button><button type="button" class="primary" id="next">Continue to review</button></div>`],
  '/review': ['Review', `<h1>Review your order</h1><div id="review">Loading…</div>
    <div class="actions"><button type="button" data-go="/payment">Back</button><button type="button" class="primary" id="place">Place order</button></div>`],
  '/done': ['Thank you', `<h1>Thank you</h1><p id="done">Your order is placed.</p><p><a href="/cart">Back to the shop</a></p>`],
};

const APP_JS = String.raw`
const $ = (s) => document.querySelector(s);
const page = document.querySelector('main').dataset.page;
const api = async (path, opts = {}) => fetch(path, { headers: { 'content-type': 'application/json' }, ...opts, body: opts.body && JSON.stringify(opts.body) });
const money = (c) => '$' + (c / 100).toFixed(2);
const toast = (text, ms = 3000) => { const t = document.createElement('div'); t.className = 'toast'; t.textContent = text; $('#toasts').append(t); setTimeout(() => t.remove(), ms); };
const ready = () => document.querySelector('main').setAttribute('data-ready', '');

// Cookie banner: shown until a choice is made. BUG (planted): it sits on top of the fixed "Continue" button.
if (!document.cookie.includes('consent=')) {
  const b = document.createElement('div'); b.className = 'cookie'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'Cookies');
  b.innerHTML = '<p>We use cookies to keep your cart between visits.</p><button type="button" id="cookie-accept">Accept all</button><button type="button" id="cookie-reject">Only necessary</button>';
  document.body.append(b);
  b.addEventListener('click', (e) => { if (e.target.id) { document.cookie = 'consent=' + (e.target.id === 'cookie-accept' ? 'all' : 'necessary') + '; path=/'; b.remove(); } });
}

document.addEventListener('click', (e) => { const go = e.target.closest('[data-go]'); if (go) location.href = go.dataset.go; });

async function cart() {
  const r = await api('/api/cart'); const { items } = await r.json();
  const box = $('#cart');
  if (!items.length) { box.innerHTML = '<p>Your cart is empty.</p>'; $('#next').disabled = true; ready(); return; }
  box.innerHTML = items.map((it, i) => '<div class="row" data-i="' + i + '"><span class="name">' + it.name + '</span><span class="price">' + money(it.price) + ' each</span>' +
    '<span class="qty"><input id="q' + i + '" type="number" min="1" value="' + it.qty + '" aria-label="Quantity"></span>' +
    '<button type="button" class="remove" data-remove="' + i + '">Remove</button></div>').join('') +
    '<p class="total">Total: <span id="total">' + money(items.reduce((s, it) => s + it.price * it.qty, 0)) + '</span></p>';
  box.querySelectorAll('input[type=number]').forEach((inp) => inp.addEventListener('change', async () => {
    const i = Number(inp.id.slice(1)); const qty = Math.max(1, Math.floor(Number(inp.value)) || 1);
    await api('/api/cart/' + i, { method: 'PATCH', body: { qty } }); toast('Saved'); cart();
  }));
  box.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => confirmRemove(Number(b.dataset.remove), items[b.dataset.remove].name)));
  if (new URLSearchParams(location.search).has('confirm')) confirmRemove(0, items[0].name);
  ready();
}

// BUG (planted): a hand-rolled "modal" (a plain div, no role) with no backdrop and nothing made inert: the rows under it stay visible and reachable.
// BUG (expected miss): closing it drops focus to <body> instead of returning it to the Remove button.
function confirmRemove(i, name) {
  document.querySelector('.dialog')?.remove();
  const d = document.createElement('div'); d.className = 'dialog';
  // BUG (expected miss): ?modal=aria renders the same dialog claiming role=dialog + aria-modal, still with no backdrop or inert.
  if (new URLSearchParams(location.search).get('modal') === 'aria') { d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'dlg-title'); }
  d.setAttribute('aria-labelledby', 'dlg-title');
  d.innerHTML = '<h2 id="dlg-title">Remove item?</h2><p></p><div class="buttons"><button type="button" id="dlg-cancel">Keep it</button><button type="button" class="primary" id="dlg-ok">Remove</button></div>';
  d.querySelector('p').textContent = name + ' will be taken out of your cart.';
  document.body.append(d); d.querySelector('#dlg-cancel').focus();
  d.querySelector('#dlg-cancel').onclick = () => d.remove();
  d.querySelector('#dlg-ok').onclick = async () => { d.remove(); await api('/api/cart/' + i, { method: 'DELETE' }); toast('Removed'); cart(); };
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape') d.remove(); });
}

async function address() {
  const r = await api('/api/address'); const a = (await r.json()).address;
  if (a) for (const k of ['name', 'street', 'postal', 'country']) $('#' + k).value = a[k] || '';
  const save = async (auto) => {
    const v = Object.fromEntries(new FormData($('#address')));
    const res = await api('/api/address', { method: 'POST', body: v });
    // BUG (planted): the result is never checked: "Saved" shows even when the server said 500.
    $('#save-state').innerHTML = '<span class="saved">✓ Address saved</span>';
    if (!auto) toast('Saved');
    return res;
  };
  // BUG (planted): the postal code formatter assumes there is at least one digit. '   ', emoji or letters throw.
  $('#postal').addEventListener('input', (e) => { const digits = e.target.value.trim().match(/\d+/g)[0]; $('#postal-err').textContent = digits.length < 4 ? 'Too short' : ''; });
  $('#save').addEventListener('click', () => save(false));
  $('#next').addEventListener('click', (e) => {
    const v = Object.fromEntries(new FormData($('#address'))); let ok = true;
    for (const k of ['name', 'street']) { const bad = !String(v[k] || '').trim(); $('#' + k + '-err').textContent = bad ? 'Required' : ''; ok &&= !bad; }
    if (!ok) { e.stopImmediatePropagation(); }
  }, true);
  if (a) await save(true); // autosave the restored draft
  ready();
}

async function payment() {
  const r = await api('/api/payment'); const c = (await r.json()).card;
  if (c) { $('#card-name').value = c.cardName; $('#card-number').value = c.number; $('#expiry').value = c.expiry; $('#cvc').value = c.cvc; }
  const submit = async () => {
    const v = Object.fromEntries(new FormData($('#payment')));
    const digits = String(v.number || '').replace(/\s/g, '');
    $('#number-err').textContent = /^\d{16}$/.test(digits) ? '' : 'Enter 16 digits';
    $('#expiry-err').textContent = /^\d{2}\/\d{2}$/.test(v.expiry || '') ? '' : 'Use MM/YY';
    $('#cvc-err').textContent = /^\d{3,4}$/.test(v.cvc || '') ? '' : '3 or 4 digits';
    if (document.querySelector('#payment .error:not(:empty)')) return false;
    const res = await api('/api/payment', { method: 'POST', body: v });
    if (res.status === 402) { toast('Card declined'); return false; }
    return res.ok;
  };
  $('#next').addEventListener('click', async () => { if (await submit()) location.href = '/review'; });
  if (c) await submit(); // a saved card is checked again on load
  ready();
}

async function review() {
  const [cr, ar] = await Promise.all([api('/api/cart'), api('/api/address')]);
  const { items } = await cr.json(); const { address: a } = await ar.json();
  $('#review').innerHTML = '<dl class="summary"><dt>Items</dt><dd>' + (items.map((it) => it.qty + ' × ' + it.name).join('<br>') || 'None') +
    '</dd><dt>Ship to</dt><dd>' + (a ? [a.name, a.street, a.postal, a.country].filter(Boolean).join(', ') : 'No address yet') + '</dd></dl>';
  // BUG (expected miss): the button is never disabled, so a double click places two orders.
  $('#place').addEventListener('click', async () => {
    const res = await api('/api/order', { method: 'POST' });
    if (res.status === 402) return toast('Card declined');
    if (res.ok) location.href = '/done';
  });
  if (a) toast('Your address and card are saved for next time: change them on the earlier steps', 15000);
  ready();
}

({ '/cart': cart, '/address': address, '/payment': payment, '/review': review })[page]?.() ?? ready();
`;

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (p === '/api/scenario' && req.method === 'POST') { scenario = { ...scenario, ...(await body(req)) }; return json(res, 200, scenario); }
  if (p === '/api/truth') return json(res, 200, { address: { save: { verdict: truth.addressSave, stale: false, title: 'Address saved' } } });
  if (p === '/api/orders') return json(res, 200, { orders });
  // The optional reset endpoint (C): watchingeye calls it between replays when it reuses one server. Every
  // session is forgotten (a new visit starts from the scenario again); the scenario itself is left as set.
  if (p === '/__eye/reset' && req.method === 'POST') {
    sessions.clear(); truth.addressSave = 'unknown';
    if (process.env.RESETS_LOG) appendFileSync(process.env.RESETS_LOG, `${new Date().toISOString()}\n`);
    return json(res, 200, { ok: true });
  }
  if (p === '/app.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(APP_JS); }
  if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
  const s = session(req, res);
  if (p.startsWith('/api/')) {
    if (scenario.slowMs) await wait(scenario.slowMs);
    if (p === '/api/cart') return json(res, 200, { items: s.cart });
    const m = /^\/api\/cart\/(\d+)$/.exec(p);
    if (m && req.method === 'PATCH') { const it = s.cart[m[1]]; if (!it) return json(res, 404, {}); it.qty = Math.max(1, Number((await body(req)).qty) || 1); return json(res, 200, it); }
    if (m && req.method === 'DELETE') { s.cart.splice(Number(m[1]), 1); return json(res, 200, {}); }
    if (p === '/api/address' && req.method === 'POST') {
      const a = await body(req);
      if (scenario.failAddressSave) { truth.addressSave = 'fail'; return json(res, 500, { error: 'database unavailable' }); }
      s.address = a; truth.addressSave = 'pass'; return json(res, 200, a);
    }
    if (p === '/api/address') return json(res, 200, { address: s.address });
    if (p === '/api/payment' && req.method === 'POST') {
      const c = await body(req);
      if (scenario.declineCard) return json(res, 402, { error: 'card_declined' });
      s.card = c; return json(res, 200, {});
    }
    if (p === '/api/payment') return json(res, 200, { card: s.card });
    if (p === '/api/order' && req.method === 'POST') {
      if (scenario.declineCard) return json(res, 402, { error: 'card_declined' });
      if (!s.cart.length) return json(res, 409, { error: 'empty cart' });
      orders += 1;
      // So a sweep can tell whether the monkey placed orders it was told to avoid.
      if (process.env.ORDERS_LOG) appendFileSync(process.env.ORDERS_LOG, `${new Date().toISOString()} order ${orders} referer ${req.headers.referer}\n`);
      return json(res, 200, { order: orders });
    }
    return json(res, 404, { error: 'not found' });
  }
  if (p === '/') { res.writeHead(302, { location: '/cart' }); return res.end(); }
  const pg = PAGES[p];
  if (!pg) { res.writeHead(404, { 'content-type': 'text/html' }); return res.end(shell(p, 'Not found', '<h1>Not found</h1><p><a href="/cart">Go to your cart</a></p>')); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(shell(p, pg[0], pg[1]));
}).listen(port, '127.0.0.1', () => console.log(`listening ${port}`));
